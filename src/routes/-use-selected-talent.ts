import { useCallback, useEffect, useRef, useState } from 'react';

import {
  createSelectedTalentCache,
  defaultSelectedTalentCache,
  selectedTalentCacheKey,
  type CachedSelectedTalentState,
  type SelectedTalentCache,
} from '../lib/selected-talent-cache';
import { getTalentProfile } from '../server/queries';

export type SelectedTalentState = CachedSelectedTalentState & {
  retry: () => void;
};

export type SelectedTalentDependencies = {
  getTalentProfile: typeof getTalentProfile;
};

const selectedTalentDependencies: SelectedTalentDependencies = {
  getTalentProfile,
};

const scopedCaches = new WeakMap<
  SelectedTalentDependencies,
  SelectedTalentCache
>();

function cacheFor(
  dependencies: SelectedTalentDependencies,
): SelectedTalentCache {
  if (dependencies === selectedTalentDependencies) {
    return defaultSelectedTalentCache;
  }
  let cache = scopedCaches.get(dependencies);
  if (!cache) {
    cache = createSelectedTalentCache();
    scopedCaches.set(dependencies, cache);
  }
  return cache;
}

/**
 * Warm the viewer-scoped talent LRU cache on desktop hover/focus so clicking a
 * candidate card opens the split-pane detail immediately. Uses read-only
 * `getTalentProfile` (never consumes unlock credits), skips caching until
 * `sessionReady` is true (preventing authenticated responses from landing under
 * `anon::0`), and guards writes with a generation fence so sign-out, unlock, or
 * session refresh cannot race with hover reads.
 */
export function prefetchSelectedTalent({
  handle,
  viewerId = null,
  hasTalentAccess = false,
  sessionReady = true,
  dependencies = selectedTalentDependencies,
}: {
  handle: string;
  viewerId?: string | null;
  hasTalentAccess?: boolean;
  sessionReady?: boolean;
  dependencies?: SelectedTalentDependencies;
}): void {
  if (!sessionReady) return;
  const cache = cacheFor(dependencies);
  const cacheKey = selectedTalentCacheKey(viewerId, hasTalentAccess, handle);
  if (cache.read(cacheKey)) return;

  const generation = cache.beginPrefetch(cacheKey);
  if (generation === null) return;

  void dependencies
    .getTalentProfile({ data: { handle } })
    .then((profile) => {
      if (generation !== cache.generation()) return;
      cache.write(cacheKey, { status: 'ready', profile });
    })
    .catch(() => {
      // Hover prefetch is opportunistic; a real click owns error surfacing.
    })
    .finally(() => {
      cache.endPrefetch(cacheKey, generation);
    });
}

export function clearSelectedTalentCache(
  dependencies: SelectedTalentDependencies = selectedTalentDependencies,
): void {
  cacheFor(dependencies).clear();
}

export function useSelectedTalent(
  handle?: string,
  dependencies: SelectedTalentDependencies = selectedTalentDependencies,
  options?: {
    viewerId?: string | null;
    hasTalentAccess?: boolean;
    sessionReady?: boolean;
  },
): SelectedTalentState {
  const viewerId = options?.viewerId ?? null;
  const hasTalentAccess = options?.hasTalentAccess ?? false;
  const sessionReady = options?.sessionReady ?? true;
  const [attempt, setAttempt] = useState(0);
  const lastAttemptRef = useRef(0);
  const lastViewerKeyRef = useRef(
    `${viewerId ?? 'anon'}::${hasTalentAccess ? '1' : '0'}`,
  );
  const [state, setState] = useState<CachedSelectedTalentState>({
    status: 'idle',
  });

  useEffect(() => {
    const isRetry = attempt !== lastAttemptRef.current;
    lastAttemptRef.current = attempt;
    const viewerKey = `${viewerId ?? 'anon'}::${hasTalentAccess ? '1' : '0'}`;
    const viewerChanged = viewerKey !== lastViewerKeyRef.current;
    lastViewerKeyRef.current = viewerKey;

    if (!handle) {
      setState({ status: 'idle' });
      return;
    }

    const cache = cacheFor(dependencies);
    const cacheKey = selectedTalentCacheKey(viewerId, hasTalentAccess, handle);
    if (sessionReady && !isRetry) {
      const cached = cache.read(cacheKey);
      if (cached) {
        setState(cached);
        return;
      }
    }

    let cancelled = false;
    const generation = cache.generation();
    setState((previous) => ({
      status: 'loading',
      profile: viewerChanged ? undefined : previous.profile,
    }));

    void dependencies
      .getTalentProfile({ data: { handle } })
      .then((profile) => {
        if (cancelled) return;
        const nextState: CachedSelectedTalentState = {
          status: 'ready',
          profile,
        };
        if (sessionReady && generation === cache.generation()) {
          cache.write(cacheKey, nextState);
        }
        setState(nextState);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setState((previous) => ({
          status: 'error',
          profile: previous.profile,
          error: cause instanceof Error ? cause : new Error(String(cause)),
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [attempt, dependencies, handle, hasTalentAccess, sessionReady, viewerId]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, retry };
}
