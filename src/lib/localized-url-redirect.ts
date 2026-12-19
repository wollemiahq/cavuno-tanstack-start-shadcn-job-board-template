/**
 * One URL per page: a document request for a path whose localized form
 * differs (/jobs on a Dutch board, /fr/jobs for French) gets a permanent
 * 308 to the localized URL, query preserved. Runs in the server entry
 * before rendering, so crawlers and old links consolidate on the localized
 * URL in one hop. A retired word (src/url-words-previous.json) reads as its
 * segment, so an old URL lands on the current word in that same one hop.
 *
 * Never for non-GET/HEAD requests (a 308 would replay a POST body
 * elsewhere) or machine paths (feeds, sitemaps, APIs, OG images). A
 * localized path maps to itself, so it never redirects — no loops.
 */
import {
  delocalizeSegments,
  isMachinePath,
  localizeSegments,
} from './localized-path';

import type { LocaleRouting } from './localized-path';

/** The localized path + query to redirect to, or null to serve as is. */
export function localizedRedirectLocation(
  request: Pick<Request, 'method' | 'url'>,
  routing?: LocaleRouting,
  parsedUrl?: URL,
): string | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = parsedUrl ?? new URL(request.url);
  // "//host/..." would read as another origin in a Location header.
  if (url.pathname.startsWith('//')) return null;
  // Locales without a URL word list (e.g. English-only boards) short-circuit
  // inside `delocalizeSegments`/`localizeSegments` in O(1) without scanning
  // route or machine templates.
  const localized = localizeSegments(
    delocalizeSegments(url.pathname, routing),
    routing,
  );
  if (localized === url.pathname || localized.startsWith('//')) return null;
  if (isMachinePath(url.pathname, routing)) return null;
  return `${localized}${url.search}`;
}

export function localizedUrlRedirect(
  request: Request,
  routing?: LocaleRouting,
  parsedUrl?: URL,
): Response | null {
  const url = parsedUrl ?? new URL(request.url);
  const location = localizedRedirectLocation(request, routing, url);
  if (location === null) return null;
  // Bounded: an uncached 308 is kept forever, so a later board-language
  // change would strand returning visitors on the old word. An email link's
  // `?token` is a credential, so its redirect is never stored, like /go's.
  const hasToken = url.searchParams.has('token');
  return new Response(null, {
    status: 308,
    headers: {
      Location: location,
      'Cache-Control': hasToken ? 'private, no-store' : 'max-age=86400',
    },
  });
}
