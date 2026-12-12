/** Blog RSS — hosted-parity feed at /blog/rss.xml. */
import { blogPostPath } from '@cavuno/board/paths';
import { createFileRoute } from '@tanstack/react-router';
import { getRequest } from '@tanstack/react-start/server';

import { blogDisabledResponse } from '../lib/blog-enabled';
import { getPrimaryBoard } from '../lib/board';
import { readPrimaryBoardContext } from '../lib/board-context-cache';
import { localizePath } from '../lib/localized-path';
import { readPrimaryPublicOrigin } from '../lib/public-origin';
import { m } from '../paraglide/messages';
import { baseLocale, getLocale, isLocale } from '../paraglide/runtime';

import type { PublicBlogPostSummary } from '@cavuno/board';

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/** Neutralize a premature CDATA terminator so the section can't be broken out of. */
function sanitizeCdata(value: string): string {
  return value.replaceAll(']]>', ']]&gt;');
}

function rssDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toUTCString() : '';
}

/** A page path in the board language's URL words. The feed address
 * itself (/blog/rss.xml) is a fixed machine URL and stays as is. */
function boardPath(path: string): string {
  return localizePath(path, { locale: baseLocale });
}

/** Canonical-aware post URL (mirrors the hosted feed's `resolvePostUrl`). */
function postUrl(post: PublicBlogPostSummary, origin: string): string {
  const canonical = post.canonicalUrl?.trim();
  if (canonical) {
    if (canonical.startsWith('http://') || canonical.startsWith('https://')) {
      return canonical;
    }
    if (canonical.startsWith('/')) return `${origin}${boardPath(canonical)}`;
  }
  return `${origin}${boardPath(blogPostPath(post.slug))}`;
}

/** Description with the hosted fallback chain: excerpt → "title - authors" → title. */
function description(post: PublicBlogPostSummary): string {
  if (post.customExcerpt) return sanitizeCdata(post.customExcerpt);
  const authors = post.authors.map((a) => a.name).join(', ');
  return sanitizeCdata(authors ? `${post.title} - ${authors}` : post.title);
}

export const Route = createFileRoute('/blog/rss.xml')({
  server: {
    handlers: {
      GET: async () => {
        // The feed exists at ONE address. A locale prefix on the URL
        // (/de/blog/rss.xml) would serve a byte-identical duplicate whose
        // self link lies about its own address — redirect to canonical.
        // The redirect targets the REQUEST host (it is a same-host bounce,
        // not a canonical); the feed's own links use the published origin.
        if (getLocale() !== baseLocale) {
          const requestOrigin = new URL(getRequest().url).origin;
          return Response.redirect(`${requestOrigin}/blog/rss.xml`, 308);
        }
        // A blog-off board has no archive, so it has no feed either.
        // A cacheable discovery file belongs to the primary deployment even
        // while this browser previews a demo board with different features.
        const board = getPrimaryBoard();
        const context = await readPrimaryBoardContext();
        if (context.features.blog !== true) return blogDisabledResponse();
        const [origin, posts] = await Promise.all([
          readPrimaryPublicOrigin(),
          board.blog.posts.list({ limit: 50 }),
        ]);
        const locale = isLocale(context.language)
          ? { locale: context.language }
          : undefined;

        const latest = posts.data
          .map((p) => p.publishedAt)
          .filter((d): d is string => Boolean(d))
          .sort()
          .at(-1);
        const lastBuildDate =
          rssDate(latest ?? null) || new Date(0).toUTCString();

        const items = posts.data
          .map((post) => {
            const url = postUrl(post, origin);
            const pubDate = rssDate(post.publishedAt);
            const categories = post.tags
              .map((tag) => `<category>${xmlEscape(tag.name)}</category>`)
              .join('');
            return (
              `<item>` +
              `<title>${xmlEscape(post.title)}</title>` +
              `<link>${xmlEscape(url)}</link>` +
              `<guid isPermaLink="true">${xmlEscape(url)}</guid>` +
              (pubDate ? `<pubDate>${pubDate}</pubDate>` : '') +
              `<description><![CDATA[${description(post)}]]></description>` +
              categories +
              `</item>`
            );
          })
          .join('');

        const xml =
          `<?xml version="1.0" encoding="UTF-8"?>` +
          `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">` +
          `<channel>` +
          `<title>${xmlEscape(m.rssBlog_channelTitle({ name: context.name }, locale))}</title>` +
          `<link>${xmlEscape(`${origin}${boardPath('/blog')}`)}</link>` +
          `<description>${xmlEscape(m.rssBlog_channelDescription({ name: context.name }, locale))}</description>` +
          `<lastBuildDate>${lastBuildDate}</lastBuildDate>` +
          `<atom:link href="${xmlEscape(`${origin}/blog/rss.xml`)}" rel="self" type="application/rss+xml" />` +
          items +
          `</channel>` +
          `</rss>`;

        return new Response(xml, {
          headers: {
            'Content-Type': 'application/rss+xml; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Cloudflare-CDN-Cache-Control':
              'public, max-age=300, stale-while-revalidate=3600',
          },
        });
      },
    },
  },
});
