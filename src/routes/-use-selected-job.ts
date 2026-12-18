import { useCallback, useEffect, useRef, useState } from 'react';

import { isConfidentialCompanySlug } from '@cavuno/board/paths';

import {
  createSelectedJobCache,
  defaultSelectedJobCache,
  selectedJobCacheKey,
  type CachedSelectedJobState,
  type SelectedJobCache,
} from '../lib/selected-job-cache';
import { myApplicationForJob } from '../server/applications';
import { getCompany, getJob } from '../server/queries';

export type SelectedJobState = CachedSelectedJobState & {
  retry: () => void;
};

export type SelectedJobDependencies = {
  getCompany: typeof getCompany;
  getJob: typeof getJob;
  myApplicationForJob: typeof myApplicationForJob;
};

const selectedJobDependencies: SelectedJobDependencies = {
  getCompany,
  getJob,
  myApplicationForJob,
};

const scopedCaches = new WeakMap<SelectedJobDependencies, SelectedJobCache>();

function cacheFor(dependencies: SelectedJobDependencies): SelectedJobCache {
  if (dependencies === selectedJobDependencies) {
    return defaultSelectedJobCache;
  }
  let cache = scopedCaches.get(dependencies);
  if (!cache) {
    cache = createSelectedJobCache();
    scopedCaches.set(dependencies, cache);
  }
  return cache;
}

const inFlightPrefetchKeys = new Set<string>();

/**
 * Warm the selected-job LRU cache on desktop hover/focus so clicking a job
 * card opens the split-pane detail immediately. Tracks only active string keys
 * (never Promises in module scope) and guards writes with a generation fence so
 * a sign-out or apply invalidation never races with an older hover read.
 */
export function prefetchSelectedJob({
  jobSlug,
  companySlug,
  includeApplicationState = false,
  viewerId = null,
  dependencies = selectedJobDependencies,
}: {
  jobSlug: string;
  companySlug?: string | null;
  includeApplicationState?: boolean;
  viewerId?: string | null;
  dependencies?: SelectedJobDependencies;
}): void {
  const normalizedViewer = viewerId ?? null;
  const cache = cacheFor(dependencies);
  const cacheKey = selectedJobCacheKey(
    normalizedViewer,
    jobSlug,
    includeApplicationState,
  );
  if (cache.read(cacheKey) || inFlightPrefetchKeys.has(cacheKey)) return;

  const generation = cache.generation();
  inFlightPrefetchKeys.add(cacheKey);

  const rawCompany = companySlug?.trim() || null;
  const knownCompany =
    rawCompany && !isConfidentialCompanySlug(rawCompany) ? rawCompany : null;

  const applicationP = includeApplicationState
    ? dependencies
        .myApplicationForJob({ data: { jobSlug } })
        .then((application) =>
          application === null
            ? ({ status: 'not-applied' } as const)
            : ({ status: 'applied' } as const),
        )
        .catch(() => ({ status: 'unknown' }) as const)
    : Promise.resolve({ status: 'not-requested' } as const);

  void (async () => {
    try {
      const [job, fetchedCompany, application] = knownCompany
        ? await Promise.all([
            dependencies.getJob({ data: { jobSlug } }),
            dependencies
              .getCompany({ data: { companySlug: knownCompany } })
              .catch(() => null),
            applicationP,
          ])
        : await (async () => {
            const [j, app] = await Promise.all([
              dependencies.getJob({ data: { jobSlug } }),
              applicationP,
            ]);
            const resolvedSlug =
              j.isConfidential === true ? null : (j.company?.slug ?? null);
            const c = resolvedSlug
              ? await dependencies
                  .getCompany({ data: { companySlug: resolvedSlug } })
                  .catch(() => null)
              : null;
            return [j, c, app] as const;
          })();
      if (
        generation !== cache.generation() ||
        application.status === 'unknown'
      ) {
        return;
      }
      const isConfidential = job.isConfidential === true;
      cache.write(cacheKey, {
        status: 'ready',
        job,
        companySummary: isConfidential
          ? null
          : (fetchedCompany?.summary ?? null),
        companyMembershipPlanName: isConfidential
          ? null
          : (fetchedCompany?.membership?.planName ?? null),
        companyHasSalaries: isConfidential
          ? false
          : (fetchedCompany?.salarySampleCount ?? 0) > 0,
        applicationState: application.status,
      });
    } catch {
      // Hover prefetch is opportunistic; a real click owns error surfacing.
    } finally {
      inFlightPrefetchKeys.delete(cacheKey);
    }
  })();
}

/** Clear the selected-job LRU cache (e.g. on sign-out or in tests). */
export function clearSelectedJobCache(
  dependencies: SelectedJobDependencies = selectedJobDependencies,
): void {
  cacheFor(dependencies).clear();
}

/** Invalidate cached entries for one job slug (e.g. after applying). */
export function invalidateSelectedJobCache(
  jobSlug: string,
  dependencies: SelectedJobDependencies = selectedJobDependencies,
): void {
  cacheFor(dependencies).invalidate(jobSlug);
}

/**
 * Load the master–detail job pane for a URL-selected slug.
 *
 * When the listing already knows `companySlug`, job + company + optional
 * application state fan out in one parallel wave. Recent selections are cached
 * in a bounded 30-entry / 60s viewer-scoped client LRU cache so revisiting a
 * job resolves immediately without re-fetching.
 */
export function useSelectedJob(
  jobSlug?: string,
  includeApplicationState = false,
  companySlug?: string | null,
  dependencies: SelectedJobDependencies = selectedJobDependencies,
  enabled = true,
  viewerId?: string | null,
): SelectedJobState {
  const [attempt, setAttempt] = useState(0);
  const lastAttemptRef = useRef(0);
  const lastViewerRef = useRef(viewerId ?? null);
  const [state, setState] = useState<CachedSelectedJobState>({
    status: 'idle',
    companySummary: null,
    companyMembershipPlanName: null,
    applicationState: 'not-requested',
  });

  useEffect(() => {
    const isRetry = attempt !== lastAttemptRef.current;
    lastAttemptRef.current = attempt;
    const normalizedViewer = viewerId ?? null;
    const viewerChanged = normalizedViewer !== lastViewerRef.current;
    lastViewerRef.current = normalizedViewer;

    if (!enabled || !jobSlug) {
      setState({
        status: 'idle',
        companySummary: null,
        companyMembershipPlanName: null,
        applicationState: 'not-requested',
      });
      return;
    }

    const cache = cacheFor(dependencies);
    const cacheKey = selectedJobCacheKey(
      normalizedViewer,
      jobSlug,
      includeApplicationState,
    );
    if (!isRetry) {
      const cached = cache.read(cacheKey);
      if (cached) {
        setState(cached);
        return;
      }
    }

    let cancelled = false;
    setState((previous) => ({
      status: 'loading',
      job: viewerChanged ? undefined : previous.job,
      companySummary: viewerChanged ? null : previous.companySummary,
      companyMembershipPlanName: viewerChanged
        ? null
        : previous.companyMembershipPlanName,
      companyHasSalaries: viewerChanged
        ? undefined
        : previous.companyHasSalaries,
      applicationState: includeApplicationState ? 'unknown' : 'not-requested',
    }));

    const applicationP = includeApplicationState
      ? dependencies
          .myApplicationForJob({ data: { jobSlug } })
          .then((application) =>
            application === null
              ? ({ status: 'not-applied' } as const)
              : ({ status: 'applied' } as const),
          )
          .catch(() => ({ status: 'unknown' }) as const)
      : Promise.resolve({ status: 'not-requested' } as const);

    const rawCompany = companySlug?.trim() || null;
    const knownCompany =
      rawCompany && !isConfidentialCompanySlug(rawCompany) ? rawCompany : null;

    void (async () => {
      try {
        if (knownCompany) {
          const [job, company, application] = await Promise.all([
            dependencies.getJob({ data: { jobSlug } }),
            dependencies
              .getCompany({ data: { companySlug: knownCompany } })
              .catch(() => null),
            applicationP,
          ]);
          if (cancelled) return;
          const isConfidential = job.isConfidential === true;
          const nextState: CachedSelectedJobState = {
            status: 'ready',
            job,
            companySummary: isConfidential ? null : (company?.summary ?? null),
            companyMembershipPlanName: isConfidential
              ? null
              : (company?.membership?.planName ?? null),
            companyHasSalaries: isConfidential
              ? false
              : (company?.salarySampleCount ?? 0) > 0,
            applicationState: application.status,
          };
          if (application.status !== 'unknown') {
            cache.write(cacheKey, nextState);
          }
          setState(nextState);
          return;
        }

        const [job, application] = await Promise.all([
          dependencies.getJob({ data: { jobSlug } }),
          applicationP,
        ]);
        const isConfidential = job.isConfidential === true;
        const resolvedCompanySlug = isConfidential
          ? null
          : (job.company?.slug ?? null);
        const company = resolvedCompanySlug
          ? await dependencies
              .getCompany({
                data: { companySlug: resolvedCompanySlug },
              })
              .catch(() => null)
          : null;
        if (cancelled) return;
        const nextState: CachedSelectedJobState = {
          status: 'ready',
          job,
          companySummary: isConfidential ? null : (company?.summary ?? null),
          companyMembershipPlanName: isConfidential
            ? null
            : (company?.membership?.planName ?? null),
          companyHasSalaries: isConfidential
            ? false
            : (company?.salarySampleCount ?? 0) > 0,
          applicationState: application.status,
        };
        if (application.status !== 'unknown') {
          cache.write(cacheKey, nextState);
        }
        setState(nextState);
      } catch (cause: unknown) {
        if (cancelled) return;
        setState((previous) => ({
          status: 'error',
          job: previous.job,
          companySummary: previous.companySummary,
          companyMembershipPlanName: previous.companyMembershipPlanName,
          companyHasSalaries: previous.companyHasSalaries,
          applicationState: previous.applicationState,
          error: cause instanceof Error ? cause : new Error(String(cause)),
        }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    attempt,
    companySlug,
    dependencies,
    enabled,
    includeApplicationState,
    jobSlug,
    viewerId,
  ]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, retry };
}
