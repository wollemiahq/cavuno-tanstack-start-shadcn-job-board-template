import { createRequestMemo } from './request-memo';
import { createSettledCache } from './settled-cache';

import type { DataSource } from './data-source';

export interface BoardSeoDependencies<T> {
  getBoardSeo: () => Promise<T>;
  getDataSource: () => DataSource;
  now: () => number;
  /** Optional incoming `Request` scope for same-request in-flight coalescing. */
  getRequestScope?: () => Request | undefined;
}

/**
 * One settled `board.seo()` value per data source per TTL window. Concurrent
 * reads within the SAME incoming request coalesce via `createRequestMemo`,
 * while separate requests never wait on each other's in-flight read.
 */
export function createBoardSeoReader<T>(
  dependencies: BoardSeoDependencies<T>,
  ttlMs: number,
) {
  const cache = createSettledCache<DataSource, T>({
    ttlMs,
    now: dependencies.now,
  });
  const requestMemo = createRequestMemo<Promise<T>>();

  function readBoardSeo(): Promise<T> {
    const source = dependencies.getDataSource();
    const hit = cache.get(source);
    if (hit !== undefined) return Promise.resolve(hit);

    const fetchAndStore = async (): Promise<T> => {
      const readAt = dependencies.now();
      const seo = await dependencies.getBoardSeo();
      cache.set(source, seo, readAt);
      return seo;
    };

    const scope = dependencies.getRequestScope?.();
    if (!scope) return fetchAndStore();
    return requestMemo.getOrCreate(scope, source, fetchAndStore);
  }

  return { readBoardSeo, reset: () => cache.clear() };
}
