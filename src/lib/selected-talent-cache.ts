import type { TalentProfile } from '@cavuno/board';

export interface CachedSelectedTalentState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  profile?: TalentProfile;
  error?: Error;
}

interface SelectedTalentCacheEntry {
  expiresAt: number;
  value: CachedSelectedTalentState;
}

export interface SelectedTalentCache {
  read: (key: string) => CachedSelectedTalentState | null;
  write: (key: string, value: CachedSelectedTalentState) => void;
  clear: () => void;
  generation: () => number;
  beginPrefetch: (key: string) => number | null;
  endPrefetch: (key: string, generation: number) => void;
}

const CACHE_MAX_ENTRIES = 30;
const CACHE_TTL_MS = 60_000;

/**
 * Scope cached talent profiles by viewer identity and talent-access tier so
 * redacted vs unlocked profiles can never leak across sign-out, account
 * switches, or employer plan upgrades.
 */
export function selectedTalentCacheKey(
  viewerId: string | null | undefined,
  hasTalentAccess: boolean,
  handle: string,
): string {
  const viewer = viewerId?.trim() || 'anon';
  return `${viewer}::${hasTalentAccess ? '1' : '0'}::${handle}`;
}

export function createSelectedTalentCache(): SelectedTalentCache {
  const entries = new Map<string, SelectedTalentCacheEntry>();
  const inFlight = new Map<string, number>();
  let version = 0;

  return {
    read(key: string): CachedSelectedTalentState | null {
      const entry = entries.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        entries.delete(key);
        return null;
      }
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    write(key: string, value: CachedSelectedTalentState): void {
      entries.delete(key);
      entries.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
      if (entries.size > CACHE_MAX_ENTRIES) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
    },
    clear(): void {
      version += 1;
      entries.clear();
      inFlight.clear();
    },
    generation(): number {
      return version;
    },
    beginPrefetch(key: string): number | null {
      if (inFlight.has(key)) return null;
      inFlight.set(key, version);
      return version;
    },
    endPrefetch(key: string, generation: number): void {
      if (inFlight.get(key) === generation) {
        inFlight.delete(key);
      }
    },
  };
}

export const defaultSelectedTalentCache: SelectedTalentCache =
  createSelectedTalentCache();

/** Clear cached talent detail entries on sign-out, unlock, or session refresh. */
export function clearSelectedTalentCache(): void {
  defaultSelectedTalentCache.clear();
}
