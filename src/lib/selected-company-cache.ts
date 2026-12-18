import type {
  getCompanySalarySummary,
  listCompanyJobs,
} from '../server/queries';
import type { PublicCompanyDetail } from '@cavuno/board';

export type CompanySalarySummaryResult = Awaited<
  ReturnType<typeof getCompanySalarySummary>
>;

export interface CachedSelectedCompanyState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  company?: PublicCompanyDetail;
  jobs?: Awaited<ReturnType<typeof listCompanyJobs>>;
  salarySummary?: CompanySalarySummaryResult;
  error?: Error;
}

interface SelectedCompanyCacheEntry {
  expiresAt: number;
  value: CachedSelectedCompanyState;
}

export interface SelectedCompanyCache {
  read: (key: string) => CachedSelectedCompanyState | null;
  write: (key: string, value: CachedSelectedCompanyState) => void;
  clear: () => void;
  generation: () => number;
  beginPrefetch: (key: string) => number | null;
  endPrefetch: (key: string, generation: number) => void;
}

const CACHE_MAX_ENTRIES = 30;
const CACHE_TTL_MS = 60_000;

/**
 * Include whether salary summary data was fetched (`0` when explicitly skipped
 * via `hasSalaries: false`, `1` when resolved via `hasSalaries: true` or
 * `company.salarySampleCount`), so skipping salaries on a zero-sample card can
 * never poison a subsequent read that expects salary data.
 */
export function selectedCompanyCacheKey(
  companySlug: string,
  hasSalariesHint: boolean | undefined,
): string {
  return `${companySlug}::${hasSalariesHint === false ? '0' : '1'}`;
}

export function createSelectedCompanyCache(): SelectedCompanyCache {
  const entries = new Map<string, SelectedCompanyCacheEntry>();
  const inFlight = new Map<string, number>();
  let version = 0;

  return {
    read(key: string): CachedSelectedCompanyState | null {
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
    write(key: string, value: CachedSelectedCompanyState): void {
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

export const defaultSelectedCompanyCache: SelectedCompanyCache =
  createSelectedCompanyCache();

export function clearSelectedCompanyCache(): void {
  defaultSelectedCompanyCache.clear();
}
