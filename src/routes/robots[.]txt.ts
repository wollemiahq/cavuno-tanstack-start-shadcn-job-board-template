/**
 * robots.txt — hosted-parity handler at /robots.txt. `User-Agent: *` +
 * `Allow: /`, listing-pagination `Disallow`s (same as hosted), and a
 * `Sitemap:` on the board's canonical base (board.seo().canonicalBase), not the
 * request origin.
 */
import { createFileRoute } from '@tanstack/react-router';

import { readPrimaryBoardSeo } from '../lib/board-seo-cache';
import { robotsResponse } from '../lib/seo-handlers';

const ROBOTS_EDGE_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=86400';

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: async () => {
        const res = robotsResponse(await readPrimaryBoardSeo());
        if (res.status === 200) {
          res.headers.set(
            'Cloudflare-CDN-Cache-Control',
            ROBOTS_EDGE_CACHE_CONTROL,
          );
        }
        return res;
      },
    },
  },
});
