/**
 * Attach `Link: </assets/…>; rel=preload; as=style` headers on 200 HTML
 * responses so Cloudflare 103 Early Hints can start fetching the fingerprinted
 * stylesheet before the first HTML byte arrives.
 */

const SAFE_STYLESHEET_HREF = /^\/assets\/[A-Za-z0-9._-]+\.css$/;

interface EarlyHintGlobal {
  __cavunoEarlyHintCss?: readonly string[];
}

export function readEarlyHintCssHrefs(): readonly string[] {
  // SAFETY: Written once by the production Start manifest transform
  // (`scripts/shell-entry-after-styles-plugin.mjs`); absent in dev/tests.
  const value = (globalThis as EarlyHintGlobal).__cavunoEarlyHintCss;
  return Array.isArray(value) ? value : [];
}

export function withEarlyHintsLinkHeader(
  response: Response,
  cssHrefs: readonly string[] = readEarlyHintCssHrefs(),
): Response {
  if (
    response.status !== 200 ||
    cssHrefs.length === 0 ||
    !response.headers.get('content-type')?.includes('text/html')
  ) {
    return response;
  }

  const valid = cssHrefs.filter((href) => SAFE_STYLESHEET_HREF.test(href));
  if (valid.length === 0) return response;

  const existing = response.headers.get('link') ?? '';
  const additions = valid
    .filter((href) => !existing.includes(`<${href}>`))
    .map((href) => `<${href}>; rel=preload; as=style`);
  if (additions.length === 0) return response;

  const headers = new Headers(response.headers);
  for (const link of additions) {
    headers.append('Link', link);
  }
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}
