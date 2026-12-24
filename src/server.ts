/**
 * Custom server entry: every request runs inside `paraglideMiddleware`,
 * which resolves the locale from the URL (strategy: ['url','baseLocale'])
 * and scopes it in AsyncLocalStorage so `getLocale()` works in loaders,
 * server functions, and the copy seam during SSR.
 *
 * Server-fn RPCs (/_serverFn/*) carry no locale prefix, and Paraglide's
 * default URL pattern always resolves SOMETHING for an unprefixed path
 * (baseLocale). The client attaches the tab's own locale as a request
 * header (src/lib/locale-middleware.ts) — per-tab and per-request, unlike
 * a cookie, so two tabs in different locales never bleed into each other.
 * For RPC requests we hand the middleware a locale-prefixed URL for
 * DETECTION ONLY; the app handler still receives the original request.
 *
 * Footgun (TanStack + Paraglide docs): pass the ORIGINAL request to the
 * handler, not the delocalized one the middleware offers — the router's
 * `rewrite.input` owns delocalization; feeding it an already-delocalized
 * URL loops the redirect.
 *
 * A page request whose Accept names neither text/html nor *\/* (an agent
 * asking for text/markdown, say) would get Start's 406; it gets the HTML
 * page instead (htmlPageRequest).
 *
 * A page URL ending in `.md` 308s to the page (src/lib/md-url-redirect.ts).
 *
 * The MCP consent page's OAuth query is first folded into one value the
 * router keeps (src/lib/mcp-authorize-query.ts).
 *
 * An uncaught server error, or a 500 that Start rendered itself, logs one
 * `starter_server_error` line (src/lib/server-error-log.server.ts).
 *
 * Error handling: the raw `createStartHandler` rethrows the original error
 * (Start 1.0), so `serveWithServerErrorLog` sees and logs it. The whole
 * entry runs inside `createServerEntry`, which turns the rethrown error into
 * Start's generic 500 response (`handleStartError`) within the same request
 * scope, so cookies and headers set through Start's helpers still apply. The
 * built-in `@tanstack/react-start/server-entry` is not used because it
 * converts the error itself, before this entry could log it.
 */
import { matchAnalyticsWellKnown } from '@cavuno/board/analytics';
import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from '@tanstack/react-start/server';

import { captureAuthFlow } from './lib/auth-flow';
import { withChunkImportMap } from './lib/chunk-import-map';
import { matchClientErrorIngest } from './lib/client-error-ingest';
import { CLIENT_ERROR_PATH } from './lib/client-error-report';
import { applyEarlyHintsLinkHeader } from './lib/early-hints';
import { getServerEnv } from './lib/env';
import { LOCALE_HEADER } from './lib/locale-middleware';
import { isMachinePath, stripLocalePrefix } from './lib/localized-path';
import { localizedUrlRedirect } from './lib/localized-url-redirect';
import { mcpAuthorizeRedirect } from './lib/mcp-authorize-query';
import { mdUrlRedirect } from './lib/md-url-redirect';
import {
  applyPublicHtmlCacheHeaders,
  isAnonymousPublicDocumentRequest,
  readPublicHtmlCache,
  writePublicHtmlCache,
} from './lib/public-html-cache';
import {
  applyBaselineSecurityHeaders,
  withBaselineSecurityHeaders,
} from './lib/security-headers';
import { serveWithServerErrorLog } from './lib/server-error-log.server';
import { requestedSample } from './lib/view-as-request.server';
import { isLocale } from './paraglide/runtime';
import { paraglideMiddleware } from './paraglide/server';

/** For /_serverFn requests: a clone whose URL carries the client-sent
 * locale header as a path prefix, so the 'url' strategy resolves the
 * VIEWER's locale. The header is client-controlled but only ever selects
 * among known locales (isLocale guard) — it picks a language, nothing
 * else. */
function localeDetectionRequest(request: Request, parsedUrl?: URL): Request {
  const sourceUrl = parsedUrl ?? new URL(request.url);
  if (!sourceUrl.pathname.startsWith('/_serverFn')) return request;
  const locale = request.headers.get(LOCALE_HEADER);
  if (!locale || !isLocale(locale)) return request;
  const url = new URL(sourceUrl.href);
  url.pathname = `/${locale}${url.pathname}`;
  // Detection-only clone: never construct from the original request — that
  // can disturb a POST RPC's body stream, which the real handler still
  // needs. The middleware only reads the URL (and headers) here.
  return new Request(url, { method: 'GET', headers: request.headers });
}

/** Start's own test: a page render answers 406 unless Accept matches. */
const ACCEPTS_HTML = /(^|,)\s*(\*\/\*|text\/html)/;
const HTML_ACCEPT = 'text/html,*/*;q=0.8';

/** Pages on machine paths: their URLs are never localized, but Start
 * renders them like any other page. */
const MACHINE_PATH_PAGE =
  /^\/(embed\/jobs|p\/[^/]+|mcp\/docs|coming-soon-gate)\/?$/;

/** For a GET/HEAD page request whose Accept rules out HTML: a copy that
 * accepts HTML, so the page renders instead of a 406. Other machine paths
 * (server functions, the MCP server, feeds, sitemaps, robots.txt, OG
 * images) keep the request as sent. */
function htmlPageRequest(request: Request, parsedUrl?: URL): Request {
  if (request.method !== 'GET' && request.method !== 'HEAD') return request;
  const accept = request.headers.get('Accept');
  if (!accept || ACCEPTS_HTML.test(accept)) return request;
  const { pathname } = parsedUrl ?? new URL(request.url);
  if (
    isMachinePath(pathname) &&
    !MACHINE_PATH_PAGE.test(stripLocalePrefix(pathname))
  ) {
    return request;
  }
  const headers = new Headers(request.headers);
  headers.set('Accept', HTML_ACCEPT);
  return new Request(request, { headers });
}

const startHandler = createStartHandler(defaultStreamHandler);

interface WorkerEnvironment {}

type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

async function serve(
  request: Request,
  executionContext?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  // Never read/write the public HTML cache, consume email credentials or
  // let a sample document/RPC read, rotate or clear a real cookie.
  if (requestedSample(request, url) && getServerEnv().viewAsBoard) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 403 });
    }
    const headers = new Headers(request.headers);
    headers.delete('cookie');
    const clean = new Request(request, { headers });
    const result =
      localizedUrlRedirect(clean, undefined, url) ??
      (await paraglideMiddleware(localeDetectionRequest(clean, url), () =>
        startHandler(htmlPageRequest(clean, url)),
      ));
    const responseHeaders = new Headers(result.headers);
    responseHeaders.delete('set-cookie');
    responseHeaders.set('Cache-Control', 'private, no-store');
    applyBaselineSecurityHeaders(responseHeaders, url.pathname);
    return new Response(withChunkImportMap(result.body, responseHeaders), {
      status: result.status,
      statusText: result.statusText,
      headers: responseHeaders,
    });
  }
  const authFlow = captureAuthFlow(request, url);
  if (authFlow) return withBaselineSecurityHeaders(authFlow, request, url);
  const { pathname } = url;
  if (pathname.startsWith('/.well-known/cavuno/')) {
    if (
      pathname === CLIENT_ERROR_PATH ||
      pathname === `${CLIENT_ERROR_PATH}/`
    ) {
      const clientError = await matchClientErrorIngest(
        request,
        getServerEnv(),
        executionContext?.waitUntil.bind(executionContext),
      );
      if (clientError) {
        return withBaselineSecurityHeaders(clientError, request, url);
      }
    }
    // Standalone / preview fallback for first-party analytics script & collect;
    // hosted boards behind builder-live-gateway intercept these at the edge first.
    const analyticsWellKnown = await matchAnalyticsWellKnown(request);
    if (analyticsWellKnown) {
      return withBaselineSecurityHeaders(analyticsWellKnown, request, url);
    }
  }

  // Before the router can re-serialize the assistant's OAuth query, and
  // before the URL-word redirect, which keeps the folded query as it is.
  const authorizeRedirect = mcpAuthorizeRedirect(request, url);
  if (authorizeRedirect) {
    return withBaselineSecurityHeaders(authorizeRedirect, request, url);
  }

  const mdRedirect = mdUrlRedirect(request, undefined, url);
  if (mdRedirect) return withBaselineSecurityHeaders(mdRedirect, request, url);

  // Canonical (English) segments 308 to the board's localized URL before
  // anything renders or reads the cache; the router rewrite stays the
  // client-side safety net.
  const localizedRedirect = localizedUrlRedirect(request, undefined, url);
  if (localizedRedirect) {
    return withBaselineSecurityHeaders(localizedRedirect, request, url);
  }

  const cacheablePublic = isAnonymousPublicDocumentRequest(request, url);
  if (cacheablePublic) {
    const cached = await readPublicHtmlCache(request, url, true);
    if (cached) return cached;
  }

  const rendered = await paraglideMiddleware(
    localeDetectionRequest(request, url),
    () => startHandler(htmlPageRequest(request, url)),
  );
  const headers = new Headers(rendered.headers);
  applyBaselineSecurityHeaders(headers, pathname);
  applyEarlyHintsLinkHeader(headers, rendered.status);
  const cachedHeadersApplied = applyPublicHtmlCacheHeaders(
    headers,
    rendered.status,
    cacheablePublic,
  );
  const response = new Response(withChunkImportMap(rendered.body, headers), {
    status: rendered.status,
    statusText: rendered.statusText,
    headers,
  });
  if (cachedHeadersApplied) {
    // Always a promise now, and one that never rejects — a cache the
    // runtime refuses must not turn a rendered page into an error.
    const cacheWrite = writePublicHtmlCache(request, response, url, true);
    if (executionContext) executionContext.waitUntil(cacheWrite);
    else void cacheWrite;
  }
  return response;
}

export default {
  fetch(
    request: Request,
    _env?: WorkerEnvironment,
    executionContext?: ExecutionContext,
  ): Promise<Response> {
    const entry = createServerEntry({
      fetch: (incoming: Request) =>
        serveWithServerErrorLog(
          incoming,
          () => serve(incoming, executionContext),
          () => getServerEnv().board,
        ),
    });
    return Promise.resolve(entry.fetch(request));
  },
};
