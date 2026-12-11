/**
 * Per-isolate + per-request memo for `board.talent.places.list()`.
 *
 * Mirrors `places-tree-cache.ts`: caches the anonymous talent-places list for
 * 60s keyed by data source and coalesces concurrent reads within one incoming
 * `Request`. Personalized reads (authed / board-password) bypass the cache, and
 * failed/restricted reads are never stored.
 */
import { TALENT_PLACES_LIMIT } from '../board/talent-places';
import { getBoard } from './board';
import { tryGetRequest } from './current-request.server';
import { getDataSource } from './data-source.server';
import { hasPersonalizedHeaders } from './personalized-headers';
import { createRequestMemo } from './request-memo';
import { createSettledCache } from './settled-cache';

type TalentPlacesListResponse = Awaited<
  ReturnType<ReturnType<typeof getBoard>['talent']['places']['list']>
>;

export const TALENT_PLACES_TTL_MS = 60_000;

export const talentPlacesCache = createSettledCache<
  string,
  TalentPlacesListResponse
>({
  ttlMs: TALENT_PLACES_TTL_MS,
  maxEntries: 4,
});
const requestTalentPlaces =
  createRequestMemo<Promise<TalentPlacesListResponse>>();

export function readTalentPlaces(
  headers: Record<string, string>,
): Promise<TalentPlacesListResponse> {
  if (hasPersonalizedHeaders(headers)) {
    return getBoard().talent.places.list(
      { limit: TALENT_PLACES_LIMIT },
      { headers },
    );
  }
  const sourceKey = getDataSource();
  const cached = talentPlacesCache.get(sourceKey);
  if (cached) return Promise.resolve(cached);

  const fetchPlaces = async (): Promise<TalentPlacesListResponse> => {
    const readAt = Date.now();
    const result = await getBoard().talent.places.list(
      { limit: TALENT_PLACES_LIMIT },
      { headers },
    );
    talentPlacesCache.set(sourceKey, result, readAt);
    return result;
  };

  const scope = tryGetRequest();
  if (!scope) return fetchPlaces();
  return requestTalentPlaces.getOrCreate(scope, sourceKey, fetchPlaces);
}
