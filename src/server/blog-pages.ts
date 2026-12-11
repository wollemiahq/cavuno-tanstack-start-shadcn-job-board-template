/**
 * Route-family-owned server boundary for blog archive + post + tag + author.
 * Head meta + JSON-LD live here so route modules drop `@cavuno/board/seo`.
 */
import { isBoardApiError, isNotFound } from '@cavuno/board';
import {
  BOARD_PATHS,
  blogAuthorPath,
  blogPostPath,
  blogTagPath,
} from '@cavuno/board/paths';
import {
  createAuthorProfileJsonLd,
  createBlogArticleJsonLd,
  createBreadcrumbJsonLd,
} from '@cavuno/board/seo';
import { notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { BLOG_PAGE_SIZE } from '../lib/blog';
import { getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import { readBoardContext } from '../lib/board-context-cache';
import { lcpImagePreloadLinks } from '../lib/image-preload-links';
import { headTitle } from '../lib/page-title';
import { readPublicOrigin } from '../lib/public-origin';
import { selectRelatedPosts } from '../lib/related-posts';
import { m } from '../paraglide/messages';
import { gatedRead } from './board-access';
import { EMPTY_ADJACENT } from './queries';

import { breadcrumbsCopy } from '@/copy-groups/breadcrumbs';
import { selfUrl } from '@/lib/self-url';
import type { PublicBlogAdjacentPosts } from '@cavuno/board';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = { [key: string]: JsonValue };

function asJsonObjects<T>(value: T): JsonObject[] {
  // SAFETY: Structured data is composed from literal schema.org objects and
  // SDK SEO builders, then JSON round-tripped to erase readonly helper types.
  return JSON.parse(JSON.stringify(value)) as JsonObject[];
}

async function seoBase() {
  const [boardContext, origin] = await Promise.all([
    readBoardContext(),
    readPublicOrigin(),
  ]);
  return {
    boardName: boardContext.name,
    language: boardContext.language,
    origin,
    blogEnabled: boardContext.features.blog === true,
  };
}

function publicSeo(seo: Awaited<ReturnType<typeof seoBase>>) {
  return {
    boardName: seo.boardName,
    language: seo.language,
    origin: seo.origin,
  };
}

const blogRead = async <T>(read: () => Promise<T>): Promise<T> => {
  try {
    return await read();
  } catch (error) {
    if (
      isNotFound(error) ||
      (isBoardApiError(error) && error.code === 'blog_disabled')
    ) {
      throw notFound();
    }
    throw error;
  }
};

/**
 * One archive page: the whole blog, or one tag's or author's posts, with the
 * board's featured posts first (newest first), then the rest newest first, as
 * one paginated list. A cursor only continues the list that minted it, so a
 * cursor the API can no longer continue (an older Next link minted before
 * this order, a tampered one, or one whose position is gone) gets the first
 * page instead of an error. Any other error is left to the caller.
 */
async function readArchivePage(
  filter: { tagSlug?: string; authorSlug?: string },
  cursor: string | undefined,
  headers: Record<string, string>,
) {
  const board = getBoard();
  const read = (from: string | undefined) =>
    blogRead(() =>
      board.blog.posts.list(
        { ...filter, cursor: from, limit: BLOG_PAGE_SIZE, sort: 'featured' },
        { headers },
      ),
    );
  try {
    return { ...(await read(cursor)), restarted: false };
  } catch (error) {
    if (
      cursor &&
      isBoardApiError(error) &&
      error.code === 'pagination_invalid_cursor'
    ) {
      // Page one, so the route must not offer Previous.
      return { ...(await read(undefined)), restarted: true };
    }
    throw error;
  }
}

export const getBlogIndexPage = createServerFn({ method: 'GET' })
  .validator((input: { cursor?: string; q?: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      const [pageResult, tagsResult, seoResult] = await Promise.allSettled([
        data.q
          ? blogRead(() =>
              board.blog.search(
                { query: data.q!, cursor: data.cursor },
                undefined,
                { headers },
              ),
            ).then((results) => ({ ...results, restarted: false }))
          : readArchivePage({}, data.cursor, headers),
        blogRead(() => board.blog.tags.list(undefined, { headers })).catch(
          () => null,
        ),
        seoBase(),
      ]);
      if (seoResult.status === 'rejected') throw seoResult.reason;
      if (!seoResult.value.blogEnabled) throw notFound();
      if (pageResult.status === 'rejected') throw pageResult.reason;
      const page = pageResult.value;
      const tags = tagsResult.status === 'fulfilled' ? tagsResult.value : null;
      const seo = publicSeo(seoResult.value);
      const head = {
        meta: [
          { title: headTitle(seo.boardName, m.blogIndex_title()) },
          {
            name: 'description',
            content: m.blogIndex_metaDescription({ boardName: seo.boardName }),
          },
        ],
        links: [
          { rel: 'canonical', href: selfUrl(seo.origin, BOARD_PATHS.blog) },
          ...lcpImagePreloadLinks(page.data[0]?.coverUrl, seo.origin),
        ],
      };
      const c = breadcrumbsCopy();
      const jsonLd = asJsonObjects(
        [
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            { label: c.blog },
          ]),
        ].filter((e) => e !== null),
      );
      return {
        page,
        tags: tags?.data ?? [],
        seo,
        q: data.q ?? null,
        head,
        jsonLd,
      };
    }),
  );

export const getBlogPostPage = createServerFn({ method: 'GET' })
  .validator((input: { postSlug: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      // Everything that needs only the URL slug starts with the retrieve, so
      // a cold render waits one Board API round trip, not two. Only the
      // by-tag list needs the post (its first tag). The early reads get a
      // no-op catch so a failed retrieve cannot leave them unhandled.
      const adjacentRead: Promise<PublicBlogAdjacentPosts> = blogRead(() =>
        board.blog.posts.adjacent(data.postSlug, { headers }).catch((error) => {
          if (isNotFound(error)) return EMPTY_ADJACENT;
          throw error;
        }),
      );
      const latestRead = blogRead(() =>
        board.blog.posts.list({ limit: 4 }, { headers }),
      ).catch(() => null);
      const seoRead = seoBase();
      adjacentRead.catch(() => undefined);
      seoRead.catch(() => undefined);
      const [seoResult, postResult] = await Promise.allSettled([
        seoRead,
        blogRead(() =>
          board.blog.posts.retrieve(data.postSlug, undefined, { headers }),
        ),
      ]);
      if (seoResult.status === 'rejected') throw seoResult.reason;
      if (!seoResult.value.blogEnabled) throw notFound();
      if (postResult.status === 'rejected') throw postResult.reason;
      const post = postResult.value;
      const seo = publicSeo(seoResult.value);
      const firstTagSlug = post.tags[0]?.slug ?? null;
      const [adjacent, byTag, latest]: [
        PublicBlogAdjacentPosts,
        Awaited<ReturnType<typeof board.blog.posts.list>> | null,
        Awaited<ReturnType<typeof board.blog.posts.list>> | null,
      ] = await Promise.all([
        // A retired or aliased slug resolves to a post with another slug, and
        // the loader answers 308 to it, so this render's neighbours are never
        // shown; they must not fail it either.
        post.slug === data.postSlug
          ? adjacentRead
          : Promise.resolve(EMPTY_ADJACENT),
        firstTagSlug
          ? blogRead(() =>
              board.blog.posts.list(
                { tagSlug: firstTagSlug, limit: 4 },
                { headers },
              ),
            ).catch(() => null)
          : Promise.resolve(null),
        latestRead,
      ]);
      const related = selectRelatedPosts({
        currentId: post.id,
        byTag: byTag?.data ?? [],
        latest: latest?.data ?? [],
        limit: 3,
      });
      // Share image precedence (hosted parity): the post's explicit OG image,
      // then its header image, then the starter's generated /og card.
      const ogImage =
        post.ogImageUrl ??
        post.coverUrl ??
        `${seo.origin}${blogPostPath(post.slug)}/og`;
      const shareTitle = post.seoTitle ?? post.title;
      // The feature-image alt only describes the header image.
      const ogImageAlt =
        ogImage === post.coverUrl
          ? (post.featureImageAlt ?? post.title)
          : post.title;
      const shareDescription = post.seoDescription ?? post.customExcerpt;
      const canonical =
        post.canonicalUrl ?? selfUrl(seo.origin, blogPostPath(post.slug));
      const head = {
        meta: [
          { title: headTitle(seo.boardName, shareTitle) },
          ...(shareDescription
            ? [
                { name: 'description', content: shareDescription },
                { property: 'og:description', content: shareDescription },
                { name: 'twitter:description', content: shareDescription },
              ]
            : []),
          { property: 'og:title', content: shareTitle },
          { property: 'og:type', content: 'article' },
          { property: 'og:url', content: canonical },
          { property: 'og:site_name', content: seo.boardName },
          { property: 'og:image', content: ogImage },
          { property: 'og:image:alt', content: ogImageAlt },
          ...(post.publishedAt
            ? [
                {
                  property: 'article:published_time',
                  content: post.publishedAt,
                },
              ]
            : []),
          { name: 'twitter:card', content: 'summary_large_image' },
          { name: 'twitter:title', content: shareTitle },
          { name: 'twitter:image', content: ogImage },
        ],
        links: [
          { rel: 'canonical', href: canonical },
          ...lcpImagePreloadLinks(post.coverUrl, seo.origin),
        ],
      };
      const permalink =
        post.canonicalUrl ?? selfUrl(seo.origin, blogPostPath(post.slug));
      const c = breadcrumbsCopy();
      const jsonLd = asJsonObjects(
        [
          createBlogArticleJsonLd({
            post,
            boardName: seo.boardName,
            permalink,
            ogImageUrl: ogImage,
            // The author page's canonical, so the post's author is the
            // Person that page's ProfilePage declares.
            authorProfileUrl: post.authors[0]
              ? selfUrl(seo.origin, blogAuthorPath(post.authors[0].slug))
              : null,
          }),
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            { label: c.blog, href: selfUrl(seo.origin, '/blog') },
            { label: post.title },
          ]),
        ].filter((e) => e !== null),
      );
      return { post, adjacent, related, seo, head, jsonLd };
    }),
  );

export const getBlogTagPage = createServerFn({ method: 'GET' })
  .validator((input: { tagSlug: string; cursor?: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      const [tagResult, postsResult, tagsResult, seoResult] =
        await Promise.allSettled([
          blogRead(() =>
            board.blog.tags.retrieve(data.tagSlug, undefined, { headers }),
          ),
          readArchivePage({ tagSlug: data.tagSlug }, data.cursor, headers),
          blogRead(() => board.blog.tags.list(undefined, { headers })).catch(
            () => null,
          ),
          seoBase(),
        ]);
      if (seoResult.status === 'rejected') throw seoResult.reason;
      if (!seoResult.value.blogEnabled) throw notFound();
      if (tagResult.status === 'rejected') throw tagResult.reason;
      if (postsResult.status === 'rejected') throw postsResult.reason;
      const tag = tagResult.value;
      const posts = postsResult.value;
      const tags = tagsResult.status === 'fulfilled' ? tagsResult.value : null;
      const seo = publicSeo(seoResult.value);
      const head = {
        meta: [
          {
            title: headTitle(seo.boardName, tag.name, m.blogIndex_title()),
          },
          {
            name: 'description',
            content:
              tag.description ??
              m.blogTag_metaDescription({
                tag: tag.name,
                boardName: seo.boardName,
              }),
          },
        ],
        links: [
          {
            rel: 'canonical',
            href: selfUrl(seo.origin, blogTagPath(tag.slug)),
          },
        ],
      };
      const c = breadcrumbsCopy();
      const jsonLd = asJsonObjects(
        [
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            { label: c.blog, href: selfUrl(seo.origin, BOARD_PATHS.blog) },
            { label: tag.name },
          ]),
        ].filter((e) => e !== null),
      );
      return {
        tag,
        posts,
        tags: tags?.data ?? [],
        seo,
        head,
        jsonLd,
      };
    }),
  );

export const getBlogAuthorPage = createServerFn({ method: 'GET' })
  .validator((input: { authorSlug: string; cursor?: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      const [authorResult, postsResult, seoResult] = await Promise.allSettled([
        blogRead(() =>
          board.blog.authors.retrieve(data.authorSlug, undefined, {
            headers,
          }),
        ),
        readArchivePage({ authorSlug: data.authorSlug }, data.cursor, headers),
        seoBase(),
      ]);
      if (seoResult.status === 'rejected') throw seoResult.reason;
      if (!seoResult.value.blogEnabled) throw notFound();
      if (authorResult.status === 'rejected') throw authorResult.reason;
      if (postsResult.status === 'rejected') throw postsResult.reason;
      const author = authorResult.value;
      const posts = postsResult.value;
      const seo = publicSeo(seoResult.value);
      const description =
        author.bio ??
        m.blogAuthor_metaDescription({
          author: author.name,
          boardName: seo.boardName,
        });
      const head = {
        meta: [
          {
            title: headTitle(seo.boardName, author.name, m.blogIndex_title()),
          },
          {
            name: 'description',
            content: description,
          },
        ],
        links: [
          {
            rel: 'canonical',
            href: selfUrl(seo.origin, blogAuthorPath(author.slug)),
          },
        ],
      };
      const c = breadcrumbsCopy();
      const permalink = selfUrl(seo.origin, blogAuthorPath(author.slug));
      const jsonLd = asJsonObjects(
        [
          createAuthorProfileJsonLd({
            author,
            canonical: permalink,
            description,
            origin: seo.origin,
            posts: posts.data,
            totalPosts: posts.count ?? posts.data.length,
          }),
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            { label: c.blog, href: selfUrl(seo.origin, BOARD_PATHS.blog) },
            { label: author.name },
          ]),
        ].filter((e) => e !== null),
      );
      return { author, posts, seo, head, jsonLd };
    }),
  );
