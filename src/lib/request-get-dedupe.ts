/**
 * Request-scoped in-flight GET coalescer for `BoardClient.fetch`.
 *
 * During a single SSR document render, `__root__` and child route loaders run
 * concurrently under the same incoming `Request`. If two loaders issue the
 * exact same Board API GET (same source, path, query, and headers) at the same
 * time, this wrapper shares the single in-flight promise so only one outbound
 * fetch runs.
 *
 * Safety invariants:
 * - Entries live in a `WeakMap<Request, Map<...>>`, never module-global across
 *   requests (on Cloudflare Workers, cancelling a request aborts its I/O and
 *   would strand later requests).
 * - Entries are removed on `.finally()`, so only concurrent in-flight reads
 *   coalesce — sequential reads after a mutation or retry always hit upstream.
 * - Non-GETs, `no-store`/`no-cache`/`reload`, `AbortSignal`-bearing calls, and
 *   conditional requests (`If-None-Match`/`If-Modified-Since`) bypass dedupe.
 * - The key includes every request header (sorted) so personalized reads
 *   (`Authorization`, `X-Board-Access`, capability/confirmation headers) can
 *   never coalesce with anonymous or differently authenticated calls.
 */
import type { DataSource } from './data-source';
import type { BoardFetch } from './session-recovery';
import type { FetchOptions } from '@cavuno/board';

const BYPASS_CACHE_MODES = new Set<RequestCache>([
  'no-store',
  'no-cache',
  'reload',
]);

type WorkersCfCacheOptions = {
  cacheTtl?: number;
  cacheEverything?: boolean;
  cacheTtlByStatus?: Record<string, number>;
};

type WorkersFetchOptions = FetchOptions & {
  cf?: WorkersCfCacheOptions;
};

function canonicalQuery(
  query: FetchOptions['query'],
): readonly (readonly [string, string])[] | null {
  if (!query) return null;
  const pairs: [string, string][] = [];
  for (const key of Object.keys(query).sort()) {
    const val = query[key];
    if (val === undefined) continue;
    const encoded = Number.isNaN(val)
      ? 'NaN'
      : val === Infinity
        ? 'Infinity'
        : val === -Infinity
          ? '-Infinity'
          : JSON.stringify(val);
    pairs.push([key, encoded]);
  }
  return pairs;
}

function canonicalCf(cf: WorkersCfCacheOptions | undefined): string | null {
  if (!cf) return null;
  const statusTtls = cf.cacheTtlByStatus
    ? Object.keys(cf.cacheTtlByStatus)
        .sort()
        .map((k) => [k, cf.cacheTtlByStatus![k]] as const)
    : null;
  return JSON.stringify([
    cf.cacheEverything ?? null,
    cf.cacheTtl ?? null,
    statusTtls,
  ]);
}

function buildKey(
  source: DataSource,
  path: string,
  init: WorkersFetchOptions | undefined,
): string | null {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET') return null;
  if (init?.body !== undefined && init?.body !== null) return null;
  if (init?.signal != null) return null;
  if (init?.cache && BYPASS_CACHE_MODES.has(init.cache)) return null;

  const headers: [string, string][] = [];
  if (init?.headers) {
    const parsed = new Headers(init.headers);
    if (parsed.has('if-none-match') || parsed.has('if-modified-since')) {
      return null;
    }
    parsed.forEach((value, name) => {
      headers.push([name, value]);
    });
    headers.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }

  return JSON.stringify([
    source,
    path,
    canonicalQuery(init?.query),
    headers,
    canonicalCf(init?.cf),
  ]);
}

export function createRequestGetDedupe(deps: {
  getRequestScope: () => Request | null;
}) {
  // Entries live strictly per incoming `Request` (never across requests) and
  // are deleted on `.finally()`, so a cancelled request can never strand any
  // other request.
  const inflightByRequest = new WeakMap<Request, Map<string, object>>();

  function wrapFetch(fetch: BoardFetch, source: DataSource): BoardFetch {
    return function dedupedFetch<T>(
      path: string,
      init?: FetchOptions,
    ): Promise<T> {
      const scope = deps.getRequestScope();
      if (!scope) return fetch<T>(path, init);

      // SAFETY: Cloudflare Workers callers may pass `cf` cache directives on
      // `FetchOptions` (see `src/lib/read-cache.ts`).
      const key = buildKey(source, path, init as WorkersFetchOptions);
      if (key === null) return fetch<T>(path, init);

      let inflight = inflightByRequest.get(scope);
      if (!inflight) {
        inflight = new Map();
        inflightByRequest.set(scope, inflight);
      }

      const existing = inflight.get(key);
      if (existing) {
        // SAFETY: `key` matches the exact same source, path, query, headers,
        // and `cf` directives as the caller that initiated this in-flight GET.
        return existing as Promise<T>;
      }

      const pending = fetch<T>(path, init).finally(() => {
        if (inflight.get(key) === pending) {
          inflight.delete(key);
        }
      });
      inflight.set(key, pending);
      return pending;
    };
  }

  return { wrapFetch };
}
