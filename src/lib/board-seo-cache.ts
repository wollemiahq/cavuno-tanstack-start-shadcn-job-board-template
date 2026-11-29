/**
 * Per-isolate memo for `board.seo()`.
 *
 * One SSR reads it twice: the root shell needs the full payload (ads.txt,
 * IndexNow, GSC) and every page fn needs `canonicalBase` via
 * `readPublicOrigin`, and every later document in the isolate reads it again
 * (2026-09-11: `/seo` reached the API twice per page). The settled value is
 * reused for the TTL window. Concurrent cold reads each fetch: an in-flight
 * read is never shared across requests (see `settled-cache.ts`). Keyed by
 * data source like the board context memo.
 */
import { getBoard, getPrimaryBoard } from './board';
import { createBoardSeoReader } from './board-seo-cache-core';
import { tryGetRequest } from './current-request.server';
import { getDataSource } from './data-source.server';

/**
 * How long an isolate reuses `board.seo()`. Kept at the board context's 30s
 * because `canonicalBase` feeds canonical URLs, sitemaps and feeds: after a
 * domain change a longer window would publish (and let caches keep) the old
 * origin for minutes.
 */
export const SEO_TTL_MS = 30_000;

const reader = createBoardSeoReader(
  {
    getBoardSeo: () => getBoard().seo(),
    getDataSource,
    now: Date.now,
    getRequestScope: tryGetRequest,
  },
  SEO_TTL_MS,
);

export const readBoardSeo = reader.readBoardSeo;

const primaryReader = createBoardSeoReader(
  {
    getBoardSeo: () => getPrimaryBoard().seo(),
    getDataSource: () => 'board',
    now: Date.now,
    getRequestScope: tryGetRequest,
  },
  SEO_TTL_MS,
);

/** Deployment-wide primary board SEO (never follows a demo preference cookie). */
export const readPrimaryBoardSeo = primaryReader.readBoardSeo;
