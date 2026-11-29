/**
 * ads.txt — hosted-parity handler at /ads.txt. Serves the board's verbatim
 * ads.txt (or 404 when unconfigured) from board.seo().
 */
import { createFileRoute } from '@tanstack/react-router';

import { getBoard } from '../lib/board';
import { adsTxtResponse } from '../lib/seo-handlers';

const ADS_TXT_EDGE_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=86400';

export const Route = createFileRoute('/ads.txt')({
  server: {
    handlers: {
      GET: async () => {
        const res = adsTxtResponse(await getBoard().seo());
        if (res.status === 200) {
          res.headers.set(
            'Cloudflare-CDN-Cache-Control',
            ADS_TXT_EDGE_CACHE_CONTROL,
          );
        }
        return res;
      },
    },
  },
});
