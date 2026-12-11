import { isNotFound } from '@cavuno/board';
/** Blog OG JSON payload — hosted-parity data route for /blog/og/:slug.json. */
import { createFileRoute, notFound } from '@tanstack/react-router';

import { blogDisabledResponse, isBlogEnabled } from '../lib/blog-enabled';
import { getBoard } from '../lib/board';
import { readBoardSeo } from '../lib/board-seo-cache';
import {
  carriesDocVaryCookie,
  DOC_VARY_COOKIE_PREFIXES,
  EDGE_CACHE_CONTROL,
} from '../lib/public-html-cache';
import { themeTokens } from '../theme/resolved';

const CACHE_CONTROL = 'public, max-age=600, stale-while-revalidate=3600';

export const Route = createFileRoute('/blog/og/{$postSlug}.json')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        // A blog-off board has no post pages, so it has no OG payloads.
        if (!(await isBlogEnabled())) return blogDisabledResponse();

        const seoRead = readBoardSeo();
        seoRead.catch(() => undefined);

        let post;
        try {
          post = await getBoard().blog.posts.retrieve(params.postSlug);
        } catch (error) {
          if (isNotFound(error)) throw notFound();
          throw error;
        }

        const seo = await seoRead;

        const anonymous =
          !request.headers.has('authorization') &&
          !carriesDocVaryCookie(request.headers.get('cookie'));
        const headers: Record<string, string> = anonymous
          ? {
              'Cache-Control': CACHE_CONTROL,
              'Cloudflare-CDN-Cache-Control': EDGE_CACHE_CONTROL,
              Vary: 'Cookie',
              'X-Cavuno-Doc-Vary': DOC_VARY_COOKIE_PREFIXES.join(', '),
            }
          : {
              'Cache-Control': 'private, no-store',
              Vary: 'Cookie',
            };

        return Response.json(
          {
            boardName: seo.manifest.name,
            primaryColor: themeTokens.light['--primary'],
            post: {
              title: post.title,
              slug: post.slug,
              featureImageUrl: post.coverUrl,
              authors: post.authors.map((author) => author.name),
            },
            slugRedirect:
              post.slug !== params.postSlug.toLowerCase() ? post.slug : null,
          },
          { headers },
        );
      },
    },
  },
});
