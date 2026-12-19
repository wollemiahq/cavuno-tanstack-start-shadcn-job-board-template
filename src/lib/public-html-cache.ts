import { canonicalPathname } from './localized-path';
import { talentProfileParam } from './talent-profile-path';

/**
 * Anonymous public-document caching policy.
 *
 * Requests that carry a doc-vary cookie never touch this cache. That
 * invariant lets the public HTML stay fast without making the authenticated
 * shell client-only or risking one viewer's server-rendered state being
 * served to another.
 */

const PUBLIC_DOCUMENT_PREFIXES = [
  '/blog',
  '/companies',
  '/help',
  '/jobs',
  '/products',
  '/salaries',
  '/talent',
] as const;

const PUBLIC_DOCUMENT_PATHS = new Set([
  '/',
  '/about',
  '/contact',
  '/cookie-policy',
  '/embed/jobs',
  '/employers',
  '/job-seekers',
  '/mcp/docs',
  '/memberships',
  '/pricing',
  '/impressum',
  '/privacy-policy',
  '/terms-of-service',
  '/tip',
]);

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'msclkid',
  'li_fat_id',
  'ref',
]);

function isTrackingQueryParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower);
}

/**
 * Canonical headerless cache key for `caches.default`. Strips only attribution
 * tracking parameters (`utm_*`, `fbclid`, `gclid`, `msclkid`, `li_fat_id`,
 * `ref`) and omits request headers (such as analytics/consent cookies) so
 * anonymous visitors share one cached HTML entry.
 */
export function publicHtmlCacheKey(request: Request, parsedUrl?: URL): Request {
  const sourceUrl = parsedUrl ?? new URL(request.url);
  if (!sourceUrl.search) {
    return new Request(sourceUrl.href, { method: 'GET' });
  }
  let toDelete: string[] | undefined;
  for (const key of sourceUrl.searchParams.keys()) {
    if (isTrackingQueryParam(key)) {
      (toDelete ??= []).push(key);
    }
  }
  if (!toDelete) {
    return new Request(sourceUrl.href, { method: 'GET' });
  }
  const url = new URL(sourceUrl.href);
  for (const key of toDelete) {
    url.searchParams.delete(key);
  }
  return new Request(url.href, { method: 'GET' });
}

/**
 * Cookie prefixes that still influence public-document SSR.
 *
 * Consumed by the platform dispatch worker (builder-live-gateway
 * html-cache.ts): a cached copy may be served to a cookie-bearing request
 * only when none of its cookie names start with these prefixes. Templates
 * that SSR new viewer state MUST add its cookie prefix here or stop
 * stamping `X-Cavuno-Doc-Vary`.
 *
 * Consent (`cavuno_cookie_consent`) is deliberately absent — the banner is
 * a client island, so consented and undecided visitors share one document.
 * The worker-side cache in this repo and the `Cloudflare-CDN-Cache-Control`
 * opt-in therefore also apply to consented visitors.
 *
 * Audited: account.ts:78 and applications.ts:110 cookie reads are POST/non-public-document only.
 */
export const DOC_VARY_COOKIE_PREFIXES = [
  '__Host-cavuno_board_access',
  '__Host-cavuno_board_session',
  'cavuno_data_source',
] as const;

const BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
/**
 * The platform gateway's edge-cache opt-in value. Exported because it is the
 * starter's one edge-freshness contract: any public response that wants the
 * gateway to serve it from cache (HTML here, the OG cards in og-render.ts)
 * sends THIS on `Cloudflare-CDN-Cache-Control`. The gateway caps the fresh
 * window at 300s and keys on the board content version, so a board edit
 * still invalidates.
 */
export const EDGE_CACHE_CONTROL =
  'public, max-age=60, stale-while-revalidate=300';

type EdgeCacheStorage = { default?: Cache };

function pathnameWithoutLocale(pathname: string): string {
  // Localized segments (/vacatures, /fr/emplois) must normalize to their
  // canonical route BEFORE the locale prefix is stripped, or the whole
  // translated surface silently loses the edge cache.
  // The prefix is matched against the compiled locales, not a tag shape:
  // Paraglide keeps the tag as written, so `zh-cn` is as valid as `pt-BR`.
  return canonicalPathname(pathname) || '/';
}

const DOC_VARY_HEADER_VALUE = DOC_VARY_COOKIE_PREFIXES.join(', ');

function isPublicNormalizedPath(normalized: string): boolean {
  if (PUBLIC_DOCUMENT_PATHS.has(normalized)) return true;
  if (talentProfileParam(normalized) !== null) return true;
  return PUBLIC_DOCUMENT_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

export function isPublicDocumentPath(pathname: string): boolean {
  return isPublicNormalizedPath(pathnameWithoutLocale(pathname));
}

export function carriesDocVaryCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    for (const prefix of DOC_VARY_COOKIE_PREFIXES) {
      if (name.startsWith(prefix)) return true;
    }
  }
  return false;
}

/** True only for GET documents whose SSR output is anonymous and public. */
export function isAnonymousPublicDocumentRequest(
  request: Request,
  parsedUrl?: URL,
): boolean {
  if (request.method !== 'GET') return false;
  if (request.headers.has('authorization')) return false;
  if (carriesDocVaryCookie(request.headers.get('cookie'))) return false;
  const url = parsedUrl ?? new URL(request.url);
  const normalized = pathnameWithoutLocale(url.pathname);
  if (!isPublicNormalizedPath(normalized)) return false;
  if (
    url.search &&
    url.searchParams.has('session_id') &&
    (normalized === '/memberships' ||
      normalized === '/tip' ||
      normalized === '/employers' ||
      normalized.startsWith('/products/'))
  ) {
    return false;
  }
  return true;
}

/** Mutate an existing `Headers` in place when an anonymous public HTML document
 * qualifies for edge caching. */
export function applyPublicHtmlCacheHeaders(
  headers: Headers,
  status: number,
  isAnonymousPublic: boolean,
): boolean {
  if (
    !isAnonymousPublic ||
    status !== 200 ||
    headers.has('set-cookie') ||
    !headers.get('content-type')?.includes('text/html')
  ) {
    return false;
  }
  headers.set('Cache-Control', BROWSER_CACHE_CONTROL);
  headers.set('Cloudflare-CDN-Cache-Control', EDGE_CACHE_CONTROL);
  headers.append('Vary', 'Cookie');
  headers.set('X-Cavuno-Doc-Vary', DOC_VARY_HEADER_VALUE);
  return true;
}

/** Attach separate browser and shared-edge freshness policies. */
export function withPublicHtmlCacheHeaders(
  request: Request,
  response: Response,
  parsedUrl?: URL,
): Response {
  if (
    response.status !== 200 ||
    response.headers.has('set-cookie') ||
    !response.headers.get('content-type')?.includes('text/html') ||
    !isAnonymousPublicDocumentRequest(request, parsedUrl)
  ) {
    return response;
  }

  const headers = new Headers(response.headers);
  applyPublicHtmlCacheHeaders(headers, response.status, true);
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}

/**
 * Some runtimes REFUSE the default cache rather than omitting it.
 *
 * Workers for Platforms is the one that matters: a dispatched user Worker
 * still has a `caches` global, but touching the default cache throws
 *
 *     Error: This Worker is not permitted to access the default cache.
 *
 * An `?.` guard only covers runtimes where `caches` is ABSENT, so under
 * WFP that throw escaped the fetch handler and every cacheable public
 * route answered a bare Cloudflare 1101 — while uncacheable ones
 * (/post, /password, /embed/*) rendered perfectly, because they never
 * reach this code. Local `vite preview`, CI, and any ordinary Worker all
 * permit the cache, so nothing short of a real WFP deploy sees it.
 *
 * Latched: once refused, stop asking. The answer cannot change within an
 * isolate, and re-throwing per request costs latency on exactly the pages
 * this cache exists to make fast.
 */
let edgeCacheRefused = false;

function defaultEdgeCache(): Cache | undefined {
  // Dev (local and the AI builder preview) re-renders on every edit; a cached
  // document would pair old HTML with new client modules.
  if (import.meta.env.DEV || edgeCacheRefused) return undefined;
  try {
    // SAFETY: Cloudflare Workers expose `globalThis.caches.default`; optional
    // access preserves non-Worker environments where the binding is absent.
    return (globalThis as { caches?: EdgeCacheStorage }).caches?.default;
  } catch {
    edgeCacheRefused = true;
    return undefined;
  }
}

/**
 * Cloudflare Cache API fast path; a no-op on runtimes that lack the
 * default cache OR refuse it. Never throws: a cache miss and a cache
 * that is not allowed must look identical to the caller.
 */
export async function readPublicHtmlCache(
  request: Request,
  parsedUrl?: URL,
  knownAnonymousPublic?: boolean,
): Promise<Response | undefined> {
  if (!(
    knownAnonymousPublic ?? isAnonymousPublicDocumentRequest(request, parsedUrl)
  )) {
    return undefined;
  }
  try {
    const cached = await defaultEdgeCache()?.match(
      publicHtmlCacheKey(request, parsedUrl),
    );
    if (!cached) return undefined;
    const headers = new Headers(cached.headers);
    headers.set('Cache-Control', BROWSER_CACHE_CONTROL);
    headers.set('Cloudflare-CDN-Cache-Control', EDGE_CACHE_CONTROL);
    headers.append('Vary', 'Cookie');
    headers.set('X-Cavuno-Doc-Vary', DOC_VARY_HEADER_VALUE);
    return new Response(cached.body, {
      status: cached.status,
      statusText: cached.statusText,
      headers,
    });
  } catch {
    edgeCacheRefused = true;
    return undefined;
  }
}

export async function writePublicHtmlCache(
  request: Request,
  response: Response,
  parsedUrl?: URL,
  knownAnonymousPublic?: boolean,
): Promise<void> {
  if (
    response.headers.get('cache-control') !== BROWSER_CACHE_CONTROL ||
    !(
      knownAnonymousPublic ??
      isAnonymousPublicDocumentRequest(request, parsedUrl)
    )
  ) {
    return;
  }
  try {
    const cache = defaultEdgeCache();
    if (!cache) return;
    // Store in caches.default with EDGE_CACHE_CONTROL (so caches.default keeps
    // it for 60s instead of max-age=0) and without Vary: Cookie (which
    // prevents cookie-header mismatches against the headerless cache key).
    // Browser Cache-Control and Vary: Cookie are restored on read.
    const cacheHeaders = new Headers(response.headers);
    cacheHeaders.set('Cache-Control', EDGE_CACHE_CONTROL);
    cacheHeaders.delete('vary');
    const cacheResponse = new Response(response.clone().body, {
      status: response.status,
      statusText: response.statusText,
      headers: cacheHeaders,
    });
    await cache.put(publicHtmlCacheKey(request, parsedUrl), cacheResponse);
  } catch {
    // Same posture as the read: a refused or failing cache must never
    // turn a rendered page into an error.
    edgeCacheRefused = true;
  }
}

/** Test seam — the latch is module state and would leak across cases. */
export function resetEdgeCacheRefusalForTest(): void {
  edgeCacheRefused = false;
}
