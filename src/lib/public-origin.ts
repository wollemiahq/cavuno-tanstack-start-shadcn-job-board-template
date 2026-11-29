import { readBoardSeo, readPrimaryBoardSeo } from './board-seo-cache';
import { getDataSource } from './data-source.server';
import { createPublicOriginReader } from './public-origin-core';
import { requestOrigin } from './request-origin';

import type { DataSource } from './data-source';

/** Matches CONTEXT_TTL_MS — the two reads travel together on every page. */
const PUBLIC_ORIGIN_TTL_MS = 30_000;

const reader = createPublicOriginReader(
  {
    getBoardSeo: readBoardSeo,
    getRequestOrigin: () => requestOrigin(),
    getDataSource,
    now: Date.now,
  },
  PUBLIC_ORIGIN_TTL_MS,
);

export const readPublicOrigin = reader.readPublicOrigin;

const primaryReader = createPublicOriginReader(
  {
    getBoardSeo: readPrimaryBoardSeo,
    getRequestOrigin: () => requestOrigin(),
    getDataSource: () => 'board',
    now: Date.now,
  },
  PUBLIC_ORIGIN_TTL_MS,
);

/** Discovery files are deployment-wide and never follow a demo cookie. */
export const readPrimaryPublicOrigin = primaryReader.readPublicOrigin;

/** Test seam: drop the memo for one data source, or all of them. */
export function resetPublicOriginCache(source?: DataSource): void {
  reader.resetPublicOriginCache(source);
}
