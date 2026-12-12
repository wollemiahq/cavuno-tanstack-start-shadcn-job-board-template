/**
 * Per-isolate + per-request memo for `board.salaries.locations.list({ locale })`.
 *
 * The salary locations tree is board-global per locale and read by `/salaries`,
 * `/salaries/locations`, and every `/salaries/locations/$location` page to build
 * the breadcrumb hierarchy. Mirrors `places-tree-cache.ts`: 60s settled cache
 * keyed by data source + locale, plus per-request coalescing, bypassing on
 * personalized headers.
 */
import { getBoard } from './board';
import { tryGetRequest } from './current-request.server';
import { getDataSource } from './data-source.server';
import { hasPersonalizedHeaders } from './personalized-headers';
import { createRequestMemo } from './request-memo';
import { createSettledCache } from './settled-cache';

type SalaryLocationsListResponse = Awaited<
  ReturnType<ReturnType<typeof getBoard>['salaries']['locations']['list']>
>;

export const SALARY_LOCATIONS_TTL_MS = 60_000;

export const salaryLocationsCache = createSettledCache<
  string,
  SalaryLocationsListResponse
>({
  ttlMs: SALARY_LOCATIONS_TTL_MS,
  maxEntries: 16,
});
const requestSalaryLocations =
  createRequestMemo<Promise<SalaryLocationsListResponse>>();

export function readSalaryLocations(
  locale: string,
  headers: Record<string, string>,
): Promise<SalaryLocationsListResponse> {
  if (hasPersonalizedHeaders(headers)) {
    return getBoard().salaries.locations.list({ locale }, { headers });
  }
  const cacheKey = `${getDataSource()}:${locale}`;
  const cached = salaryLocationsCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  const fetchLocations = async (): Promise<SalaryLocationsListResponse> => {
    const readAt = Date.now();
    const result = await getBoard().salaries.locations.list(
      { locale },
      { headers },
    );
    salaryLocationsCache.set(cacheKey, result, readAt);
    return result;
  };

  const scope = tryGetRequest();
  if (!scope) return fetchLocations();
  return requestSalaryLocations.getOrCreate(scope, cacheKey, fetchLocations);
}
