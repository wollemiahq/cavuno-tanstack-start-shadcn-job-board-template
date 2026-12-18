import type { PublicJob } from '@cavuno/board';

export interface CachedSelectedJobState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  job?: PublicJob;
  /** Platform company `summary` for the about-card intro (never HTML body). */
  companySummary: string | null;
  /** The company's membership plan name — public identity on the about card. */
  companyMembershipPlanName: string | null;
  /**
   * The company has salary data, so its (always indexable) salaries page
   * exists; read from the company's `salarySampleCount`.
   */
  companyHasSalaries?: boolean;
  /**
   * The private candidate read is independent from the public job. `unknown`
   * keeps the detail readable without turning a failed lookup into permission
   * to submit another application.
   */
  applicationState: 'not-requested' | 'applied' | 'not-applied' | 'unknown';
  error?: Error;
}

interface SelectedJobCacheEntry {
  expiresAt: number;
  value: CachedSelectedJobState;
}

export interface SelectedJobCache {
  read: (key: string) => CachedSelectedJobState | null;
  write: (key: string, value: CachedSelectedJobState) => void;
  clear: () => void;
  invalidate: (jobSlug: string) => void;
  /** Monotonic counter bumped on `clear()` / `invalidate()` so async prefetches cannot write stale data across invalidations. */
  generation: () => number;
}

const CACHE_MAX_ENTRIES = 30;
const CACHE_TTL_MS = 60_000;

/**
 * Scope cache entries by viewer identity so private `applicationState` and
 * gated job details can never leak across sign-out or persona switches.
 */
export function selectedJobCacheKey(
  viewerId: string | null | undefined,
  jobSlug: string,
  includeApplicationState: boolean,
): string {
  const viewer = viewerId?.trim() || 'anon';
  return `${viewer}::${jobSlug}::${includeApplicationState ? '1' : '0'}`;
}

export function createSelectedJobCache(): SelectedJobCache {
  const entries = new Map<string, SelectedJobCacheEntry>();
  let version = 0;

  return {
    read(key: string): CachedSelectedJobState | null {
      const entry = entries.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        entries.delete(key);
        return null;
      }
      // Refresh LRU recency.
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    write(key: string, value: CachedSelectedJobState): void {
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
    },
    invalidate(jobSlug: string): void {
      version += 1;
      const suffix0 = `::${jobSlug}::0`;
      const suffix1 = `::${jobSlug}::1`;
      for (const key of Array.from(entries.keys())) {
        if (key.endsWith(suffix0) || key.endsWith(suffix1)) {
          entries.delete(key);
        }
      }
    },
    generation(): number {
      return version;
    },
  };
}

export const defaultSelectedJobCache: SelectedJobCache =
  createSelectedJobCache();

/** Clear all cached job-pane entries (e.g. on sign-out or viewer switch). */
export function clearSelectedJobCache(): void {
  defaultSelectedJobCache.clear();
}

/** Invalidate cached entries for one job slug (e.g. after applying). */
export function invalidateSelectedJobCache(jobSlug: string): void {
  defaultSelectedJobCache.invalidate(jobSlug);
}
