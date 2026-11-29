/**
 * indexnow-key.txt — hosted-parity handler at /indexnow-key.txt. Serves the
 * board's IndexNow key (or 404 when unconfigured) from board.seo().
 */
import { createFileRoute } from '@tanstack/react-router';

import { getPrimaryBoard } from '../lib/board';
import { indexNowResponse } from '../lib/seo-handlers';

const INDEXNOW_EDGE_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=86400';

export const Route = createFileRoute('/indexnow-key.txt')({
  server: {
    handlers: {
      GET: async () => {
        const res = indexNowResponse(await getPrimaryBoard().seo());
        if (res.status === 200) {
          res.headers.set(
            'Cloudflare-CDN-Cache-Control',
            INDEXNOW_EDGE_CACHE_CONTROL,
          );
        }
        return res;
      },
    },
  },
});
