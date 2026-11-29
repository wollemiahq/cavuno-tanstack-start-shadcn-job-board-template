import { getBoard } from './board';
import { tryGetRequest } from './current-request.server';
import { getDataSource } from './data-source.server';
import { hasPersonalizedHeaders } from './personalized-headers';
import { boardGlobalReadCache } from './read-cache';
import { createRequestMemo } from './request-memo';

type PlansListResponse = Awaited<
  ReturnType<ReturnType<typeof getBoard>['plans']['list']>
>;

const plansRequestMemo = createRequestMemo<Promise<PlansListResponse>>();

/**
 * Read the board's public plan catalogue (`GET /v1/boards/:pk/plans`).
 *
 * Unfiltered `plans.list({})` already returns all public plans including
 * `employer_service` and `membership` tiers. For anonymous reads, coalesces
 * concurrent root-shell (`readPlanOfferGate`) and page-loader (`/employers`,
 * `/pricing`, `/job-seekers`) calls within the same incoming request to ONE
 * Board API round trip without sharing in-flight promises across requests.
 */
export function readPublicPlans(
  headers: Record<string, string> = {},
): Promise<PlansListResponse> {
  if (hasPersonalizedHeaders(headers)) {
    return getBoard().plans.list({}, { headers });
  }
  const scope = tryGetRequest();
  const fetchPlans = () => getBoard().plans.list({}, boardGlobalReadCache());
  if (!scope) return fetchPlans();
  return plansRequestMemo.getOrCreate(scope, getDataSource(), fetchPlans);
}
