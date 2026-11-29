/**
 * Per-isolate + per-request memo for `board.taxonomy.places.list()`.
 *
 * The places tree is board-global (~30–60 KiB) and read by `/jobs/locations`
 * and every `/jobs/locations/$location[/$keyword|/skills/$skill]` page to
 * build the location hierarchy breadcrumb trail. Caching the settled response
 * for 60s (via `createSettledCache`, keyed by data source) avoids re-fetching
 * the full taxonomy tree on every cold location request, while
 * `createRequestMemo` coalesces concurrent calls within the same incoming
 * `Request`. Personalized (authed / board-password) reads bypass the cache.
 */
import { getBoard } from './board';
import { tryGetRequest } from './current-request.server';
import { getDataSource } from './data-source.server';
import { hasPersonalizedHeaders } from './personalized-headers';
import { createRequestMemo } from './request-memo';
import { createSettledCache } from './settled-cache';

type PlacesTreeResponse = Awaited<
  ReturnType<ReturnType<typeof getBoard>['taxonomy']['places']['list']>
>;

export const PLACES_TREE_TTL_MS = 60_000;

export const placesTreeCache = createSettledCache<string, PlacesTreeResponse>({
  ttlMs: PLACES_TREE_TTL_MS,
});
const requestPlacesTree = createRequestMemo<Promise<PlacesTreeResponse>>();

export function readPlacesTree(
  headers: Record<string, string>,
): Promise<PlacesTreeResponse> {
  if (hasPersonalizedHeaders(headers)) {
    return getBoard().taxonomy.places.list(undefined, { headers });
  }
  const sourceKey = getDataSource();
  const cached = placesTreeCache.get(sourceKey);
  if (cached) return Promise.resolve(cached);

  const fetchTree = async (): Promise<PlacesTreeResponse> => {
    const readAt = Date.now();
    const result = await getBoard().taxonomy.places.list(undefined, {
      headers,
    });
    placesTreeCache.set(sourceKey, result, readAt);
    return result;
  };

  const scope = tryGetRequest();
  if (!scope) return fetchTree();
  return requestPlacesTree.getOrCreate(scope, sourceKey, fetchTree);
}
