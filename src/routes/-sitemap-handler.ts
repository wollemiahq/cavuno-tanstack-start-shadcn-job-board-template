import {
  parseBucketFilename,
  renderSitemapIndex,
  renderUrlset,
  type SitemapBucket,
  type SitemapIndexEntry,
} from '@cavuno/board/sitemap';

import { getPrimaryBoard } from '../lib/board';
import { readPrimaryPublicOrigin } from '../lib/public-origin';
import {
  LOCALIZED_BUCKETS,
  localizeSitemapEntries,
  renderUrlsetWithAlternates,
} from '../lib/sitemap-alternates';
import {
  findSitemapChunk,
  loadSitemapBucketChunk,
  loadSitemapContext,
  loadSitemapIndexEntries,
  sitemapIndexEntries,
  sitemapXmlResponse,
  type SitemapContext,
  type SitemapEntry,
} from '../lib/sitemap-context';

import type { BoardSdk } from '@cavuno/board';

// `throw notFound()` inside a server handler serializes as a 200 JSON
// body — crawlers need a REAL 404 status for unknown sitemap files.
const notFoundResponse = () => new Response('Not found', { status: 404 });

export type SitemapHandlerDependencies = {
  getPrimaryBoard: () => BoardSdk;
  /**
   * The board's published canonical origin — sitemap `<loc>`s must name the
   * same origin the pages canonicalize to (ADR-0098), so a board served on
   * `slug.cavuno.app` while a custom domain is active lists the custom
   * domain, exactly as the hosted board's sitemap does.
   */
  readPublicOrigin: () => Promise<string>;
  loadSitemapContext: (
    board: BoardSdk,
    origin: string,
  ) => Promise<SitemapContext>;
  loadSitemapIndexEntries?: (
    board: BoardSdk,
    origin: string,
  ) => Promise<SitemapIndexEntry[]>;
  loadSitemapBucketChunk?: (
    board: BoardSdk,
    origin: string,
    bucket: SitemapBucket,
    chunkIndex: number,
  ) => Promise<readonly SitemapEntry[] | undefined>;
};

const defaultDependencies: SitemapHandlerDependencies = {
  getPrimaryBoard,
  readPublicOrigin: readPrimaryPublicOrigin,
  loadSitemapContext,
  loadSitemapIndexEntries,
  loadSitemapBucketChunk,
};

export function createSitemapIndexHandler(
  dependencies: SitemapHandlerDependencies = defaultDependencies,
) {
  return async () => {
    const origin = await dependencies.readPublicOrigin();
    // Public discovery is deployment truth, never the preview data-source
    // cookie a signed-in operator may carry.
    const board = dependencies.getPrimaryBoard();
    const entries = dependencies.loadSitemapIndexEntries
      ? await dependencies.loadSitemapIndexEntries(board, origin)
      : sitemapIndexEntries(
          origin,
          await dependencies.loadSitemapContext(board, origin),
        );
    return sitemapXmlResponse(renderSitemapIndex(entries));
  };
}

export function createSitemapFileHandler(
  dependencies: SitemapHandlerDependencies = defaultDependencies,
) {
  return async ({ params }: { params: { file: string } }) => {
    const parsed = parseBucketFilename(params.file);
    if (!parsed) return notFoundResponse();

    const origin = await dependencies.readPublicOrigin();
    const board = dependencies.getPrimaryBoard();
    const slice = dependencies.loadSitemapBucketChunk
      ? await dependencies.loadSitemapBucketChunk(
          board,
          origin,
          parsed.bucket,
          parsed.chunkIndex,
        )
      : findSitemapChunk(
          await dependencies.loadSitemapContext(board, origin),
          parsed.bucket,
          parsed.chunkIndex,
        );
    if (!slice) return notFoundResponse();

    // Self-canonical buckets carry xhtml:link locale alternates so
    // crawlers can DISCOVER /de/ and /fr/, not just infer them from
    // page-level hreflang. External-canonical buckets stay plain.
    const xml = LOCALIZED_BUCKETS.includes(parsed.bucket)
      ? renderUrlsetWithAlternates(slice, origin)
      : renderUrlset(localizeSitemapEntries(slice, origin));
    return sitemapXmlResponse(xml);
  };
}
