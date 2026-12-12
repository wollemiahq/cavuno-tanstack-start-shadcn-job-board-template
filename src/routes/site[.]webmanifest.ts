/**
 * site.webmanifest — board-specific PWA manifest.
 *
 * Name + icon URLs come from `board.context()` (brand identity). Theme color
 * stays app-owned (theme tokens). Do not read icons from `board.seo()`.
 */
import { createFileRoute } from '@tanstack/react-router';

import { readPrimaryBoardContext } from '../lib/board-context-cache';
import { boardManifestIcons } from '../lib/board-icons';
import {
  carriesDocVaryCookie,
  DOC_VARY_COOKIE_PREFIXES,
} from '../lib/public-html-cache';
import { themeTokens } from '../theme/resolved';

const MANIFEST_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=86400';

export const Route = createFileRoute('/site.webmanifest')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const board = await readPrimaryBoardContext();
        const name = board.name?.trim() || 'Board';

        const doc = {
          name,
          short_name: name,
          start_url: '/',
          display: 'standalone',
          background_color: themeTokens.light['--background'],
          theme_color: themeTokens.light['--background'],
          icons: boardManifestIcons(board),
        };

        const headers = new Headers({
          'content-type': 'application/manifest+json; charset=utf-8',
          'cache-control': MANIFEST_CACHE_CONTROL,
        });
        if (
          !request.headers.has('authorization') &&
          !carriesDocVaryCookie(request.headers.get('cookie'))
        ) {
          headers.set('cloudflare-cdn-cache-control', MANIFEST_CACHE_CONTROL);
          headers.set('x-cavuno-doc-vary', DOC_VARY_COOKIE_PREFIXES.join(', '));
        }

        return new Response(JSON.stringify(doc), { headers });
      },
    },
  },
});
