/**
 * The shared `@cavuno/board` client(s).
 *
 * One module-scoped, stateless instance serves every request for a given
 * data source: the server default storage is `nostore`, so NO token ever
 * lives on the instance — authenticated calls pass
 * `{ headers: { authorization } }` per call from the session middleware.
 * This is the SSR pattern the SDK is designed for: one shared, tokenless
 * client, per-request auth.
 *
 * Dual-source (DMO-01): when `CAVUNO_DEMO_BOARD` is set, a second lazily-
 * created singleton (and its own session refresher) serves
 * the demo tenant. `getActiveBoard()` selects by the data-source cookie;
 * `getPreviewBoard()` always prefers the demo client when configured
 * (personas live on the demo tenant). `getBoard()` is an alias of
 * `getActiveBoard()` so every existing data-fetch call site respects the
 * cookie without a mass rename — when the demo key is absent the alias is
 * byte-identical to the pre-dual-source primary-only client.
 */
import {
  createBoardClient,
  type BoardSdk,
  type CreateBoardClientOptions,
  type JobRetrieveQuery,
} from '@cavuno/board';
import { createSessionRefresher } from '@cavuno/board/server';
import {
  appendResponseHeader,
  getRequest,
  getRequestHeader,
} from '@tanstack/react-start/server';

import {
  APPLY_GATEWAY_CAPABILITY,
  APPLY_GATEWAY_CAPABILITY_HEADER,
  withApplyGatewayReads,
} from './apply-gateway-capability';
import { applyAudienceAttribution } from './audience-request';
import { createBoardClientRegistry } from './board-client-registry';
import {
  clearSessionForSource,
  getDataSource,
  parseSessionForSource,
  serializeSessionForSource,
} from './data-source.server';
import { getServerEnv } from './env';
import { applyReadCache } from './read-cache';
import { createRequestGetDedupe } from './request-get-dedupe';
import { createRequestMemo } from './request-memo';
import { requestCountry } from './request-near';
import { collapseRefreshesPerRequest } from './session-decision';
import { createSessionRecovery } from './session-recovery';
import { VIEW_AS_HEADER } from './view-as';
import { currentSample } from './view-as-request.server';

import type { DataSource } from './data-source';

/** The incoming request, the scope of per-request memos; `null` outside one. */
function currentRequest(): Request | null {
  try {
    return getRequest();
  } catch {
    return null;
  }
}

/**
 * Revoked-session recovery (see `session-recovery.ts`): a call whose bearer is
 * this source's cookie session and that the API rejects gets one refresh, then
 * one retry with the new bearer or anonymously after the cookie is cleared.
 */
const sessionRecovery = createSessionRecovery({
  getRequestScope: currentRequest,
  readSession: (source) =>
    parseSessionForSource(getRequestHeader('cookie') ?? null, source),
  refresherFor: (source) => getSessionRefresherFor(source),
  serializeSession: serializeSessionForSource,
  clearSession: clearSessionForSource,
  setCookie: (value) => appendResponseHeader('Set-Cookie', value),
});

/**
 * This request's recovery outcome for a source's rejected access token:
 * `null` = signed out, a session = rotated, `undefined` = none ran.
 */
export function getSessionRecoveryOutcome(
  source: DataSource,
  accessToken: string,
) {
  return sessionRecovery.outcomeFor(source, accessToken);
}

const requestGetDedupe = createRequestGetDedupe({
  getRequestScope: currentRequest,
});

const registry = createBoardClientRegistry({
  createClient: (options: CreateBoardClientOptions, source) => {
    const board = createBoardClient(options);
    const recoveringFetch = sessionRecovery.wrapFetch(
      board.client.fetch.bind(board.client),
      source,
    );
    board.client.fetch = requestGetDedupe.wrapFetch(recoveringFetch, source);
    // Every job read declares the Apply gateway, so Sponsored jobs are listed.
    return withApplyGatewayReads(board);
  },
  createRefresher: (board) =>
    collapseRefreshesPerRequest(createSessionRefresher(board), currentRequest),
  getDataSource,
  getServerEnv,
  onRequest: (request) =>
    applyReadCache(
      applyAudienceAttribution(
        request,
        () => getRequestHeader('cookie'),
        // cf on Workers, else the dispatcher's geo header on live boards; a
        // local server has neither and leaves country unknown.
        () => requestCountry(getRequest()),
      ),
    ),
});

/**
 * Job-detail reads opt in to the upgraded Apply contract as a query
 * parameter. It selects the same country-gated Apply shape as the header, but
 * the opt-in is part of the URL, so the response stays shared-cacheable at the
 * edge instead of being fetched from the Board API on every render. The board
 * client adds it to every job read anyway (`withApplyGatewayReads`); call
 * sites keep it so the detail contract reads where it is used.
 */
export const APPLY_GATEWAY_QUERY: JobRetrieveQuery = {
  capabilities: [APPLY_GATEWAY_CAPABILITY],
};

/**
 * Advertise the upgraded Apply contract only at its controlled seams. The
 * header form is never edge-cached; apply writes and the apply route's
 * trusted re-read use it so they always see the current job.
 */
export function withApplyGatewayCapability(
  headers: Record<string, string> = {},
) {
  return {
    ...headers,
    [APPLY_GATEWAY_CAPABILITY_HEADER]: APPLY_GATEWAY_CAPABILITY,
  };
}

/** Primary (operator) board client — real tenant data. */
export function getPrimaryBoard(): BoardSdk {
  return registry.getPrimaryBoard();
}

/**
 * Demo-tenant client when `CAVUNO_DEMO_BOARD` is set; otherwise `null` and
 * never constructs a client (T1).
 */
export function getDemoBoard(): BoardSdk | null {
  return registry.getDemoBoard();
}

const sampleClients = createRequestMemo<BoardSdk>();

/**
 * Client for the current request's data source. Cookie `demo` + configured
 * demo key → demo client; otherwise primary.
 */
export function getActiveBoard(): BoardSdk {
  const sample = currentSample();
  if (!sample) return registry.getActiveBoard();
  // No shared session recovery, audience cookie, or public edge cache.
  return sampleClients.getOrCreate(getRequest(), sample.scenario, () =>
    withApplyGatewayReads(
      createBoardClient({
        baseUrl: getServerEnv().apiUrl,
        board: sample.board,
        onRequest(request) {
          if ((request.init.method ?? 'GET') !== 'GET')
            throw new Error('VIEW_AS_READ_ONLY');
          const headers = new Headers(request.init.headers);
          headers.delete('authorization');
          headers.delete('x-board-access');
          headers.set(VIEW_AS_HEADER, sample.scenario);
          request.init.headers = headers;
          request.init.cache = 'no-store';
          return applyReadCache(request);
        },
      }),
    ),
  );
}

/**
 * Board client for data-fetching call sites. Routes through the active
 * data source so switching the cookie switches all board data. When no
 * demo key is configured this is always the primary client.
 */
export function getBoard(): BoardSdk {
  return getActiveBoard();
}

/**
 * Client persona/preview server functions must use: always the demo
 * tenant when a demo key is configured (sandbox personas live there),
 * else the primary board (legacy sandbox-on-primary).
 */
export function getPreviewBoard(): BoardSdk {
  return registry.getPreviewBoard();
}

/**
 * The session refresher per data source. The SDK refresher holds no shared
 * state and the API converges concurrent refreshes of one token; the wrapper
 * collapses refreshes of one token to a single call per incoming request
 * (never across requests) so one page render spends one refresh against the
 * API's auth rate limit. See `collapseRefreshesPerRequest`.
 */
export function getPrimarySessionRefresher(): ReturnType<
  typeof createSessionRefresher
> {
  return registry.getPrimarySessionRefresher();
}

export function getDemoSessionRefresher(): ReturnType<
  typeof createSessionRefresher
> {
  return registry.getDemoSessionRefresher();
}

export function getActiveSessionRefresher(): ReturnType<
  typeof createSessionRefresher
> {
  return registry.getActiveSessionRefresher();
}

/**
 * Session refresher for the active data source (alias so existing middleware
 * keeps working and automatically scopes refresh to the right tenant).
 */
export function getSessionRefresher(): ReturnType<
  typeof createSessionRefresher
> {
  return getActiveSessionRefresher();
}

/** Session refresher matching a concrete data source. */
export function getSessionRefresherFor(
  source: DataSource,
): ReturnType<typeof createSessionRefresher> {
  return registry.getSessionRefresherFor(source);
}

/** Bearer headers for one authenticated call. */
export function authHeaders(accessToken: string) {
  return { authorization: `Bearer ${accessToken}` };
}

/** Test-only: drop singletons so suite cases can re-construct clients. */
export function __resetBoardClientsForTests(): void {
  registry.reset();
}
