import { useCallback, useEffect, useRef, useState } from 'react';

import {
  createSelectedCompanyCache,
  defaultSelectedCompanyCache,
  selectedCompanyCacheKey,
  type CachedSelectedCompanyState,
  type CompanySalarySummaryResult,
  type SelectedCompanyCache,
} from '../lib/selected-company-cache';
import {
  getCompany,
  getCompanySalarySummary,
  listCompanyJobs,
} from '../server/queries';

const EMPTY_SALARY_SUMMARY: CompanySalarySummaryResult = {
  overallSalary: null,
  byCategory: [],
  currency: null,
};

export type SelectedCompanyState = CachedSelectedCompanyState & {
  retry: () => void;
};

export type SelectedCompanyDependencies = {
  getCompany: typeof getCompany;
  getCompanySalarySummary: typeof getCompanySalarySummary;
  listCompanyJobs: typeof listCompanyJobs;
};

const selectedCompanyDependencies: SelectedCompanyDependencies = {
  getCompany,
  getCompanySalarySummary,
  listCompanyJobs,
};

const scopedCaches = new WeakMap<
  SelectedCompanyDependencies,
  SelectedCompanyCache
>();

function cacheFor(
  dependencies: SelectedCompanyDependencies,
): SelectedCompanyCache {
  if (dependencies === selectedCompanyDependencies) {
    return defaultSelectedCompanyCache;
  }
  let cache = scopedCaches.get(dependencies);
  if (!cache) {
    cache = createSelectedCompanyCache();
    scopedCaches.set(dependencies, cache);
  }
  return cache;
}

function fetchSelectedCompany(
  companySlug: string,
  dependencies: SelectedCompanyDependencies,
  hasSalariesHint: boolean | undefined,
): Promise<CachedSelectedCompanyState> {
  const companyP = dependencies.getCompany({ data: { companySlug } });
  // Skip the salary summary RPC when the card already tells us the company
  // has 0 salary samples (95%+ of companies). When `hasSalaries` is true,
  // fetch in parallel; when omitted, gate on `company.salarySampleCount`.
  const salarySummaryP: Promise<CompanySalarySummaryResult> =
    hasSalariesHint === false
      ? Promise.resolve(EMPTY_SALARY_SUMMARY)
      : hasSalariesHint === true
        ? dependencies.getCompanySalarySummary({ data: { companySlug } })
        : companyP.then((company) =>
            (company.salarySampleCount ?? 0) > 0
              ? dependencies.getCompanySalarySummary({
                  data: { companySlug },
                })
              : EMPTY_SALARY_SUMMARY,
          );

  return Promise.all([
    companyP,
    dependencies.listCompanyJobs({ data: { companySlug, limit: 4 } }),
    salarySummaryP,
  ]).then(([company, jobs, salarySummary]) => ({
    status: 'ready',
    company,
    jobs,
    salarySummary,
  }));
}

/**
 * Warm the selected-company LRU cache on desktop hover/focus so clicking a
 * company card opens the split-pane detail immediately.
 */
export function prefetchSelectedCompany({
  companySlug,
  hasSalaries,
  dependencies = selectedCompanyDependencies,
}: {
  companySlug: string;
  hasSalaries?: boolean;
  dependencies?: SelectedCompanyDependencies;
}): void {
  const cache = cacheFor(dependencies);
  const cacheKey = selectedCompanyCacheKey(companySlug, hasSalaries);
  if (cache.read(cacheKey)) return;

  const generation = cache.beginPrefetch(cacheKey);
  if (generation === null) return;

  void fetchSelectedCompany(companySlug, dependencies, hasSalaries)
    .then((nextState) => {
      if (generation !== cache.generation()) return;
      cache.write(cacheKey, nextState);
    })
    .catch(() => {
      // Hover prefetch is opportunistic; a real click owns error surfacing.
    })
    .finally(() => {
      cache.endPrefetch(cacheKey, generation);
    });
}

export function clearSelectedCompanyCache(
  dependencies: SelectedCompanyDependencies = selectedCompanyDependencies,
): void {
  cacheFor(dependencies).clear();
}

export function useSelectedCompany(
  companySlug?: string,
  dependencies: SelectedCompanyDependencies = selectedCompanyDependencies,
  options?: { hasSalaries?: boolean },
): SelectedCompanyState {
  const hasSalariesHint = options?.hasSalaries;
  const [attempt, setAttempt] = useState(0);
  const lastAttemptRef = useRef(0);
  const [state, setState] = useState<CachedSelectedCompanyState>({
    status: 'idle',
  });

  useEffect(() => {
    const isRetry = attempt !== lastAttemptRef.current;
    lastAttemptRef.current = attempt;

    if (!companySlug) {
      setState({ status: 'idle' });
      return;
    }

    const cache = cacheFor(dependencies);
    const cacheKey = selectedCompanyCacheKey(companySlug, hasSalariesHint);
    if (!isRetry) {
      const cached =
        cache.read(cacheKey) ??
        (hasSalariesHint === false
          ? cache.read(selectedCompanyCacheKey(companySlug, true))
          : null);
      if (cached) {
        setState(cached);
        return;
      }
    }

    let cancelled = false;
    const generation = cache.generation();
    setState((previous) => ({
      status: 'loading',
      company: previous.company,
      jobs: previous.jobs,
      salarySummary: previous.salarySummary,
    }));

    void fetchSelectedCompany(companySlug, dependencies, hasSalariesHint)
      .then((nextState) => {
        if (cancelled) return;
        if (generation === cache.generation()) {
          cache.write(cacheKey, nextState);
        }
        setState(nextState);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setState((previous) => ({
          status: 'error',
          company: previous.company,
          jobs: previous.jobs,
          salarySummary: previous.salarySummary,
          error: cause instanceof Error ? cause : new Error(String(cause)),
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [attempt, companySlug, dependencies, hasSalariesHint]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { ...state, retry };
}
