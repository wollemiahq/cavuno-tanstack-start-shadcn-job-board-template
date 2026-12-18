/**
 * Attach `Link` preload headers on 200 HTML responses so Cloudflare 103 Early
 * Hints can start fetching the fingerprinted root stylesheet and primary latin
 * webfont before the first HTML byte arrives (preventing `font-display: optional`
 * cold-load misses).
 */

const SAFE_STYLESHEET_HREF = /^\/assets\/[A-Za-z0-9._-]+\.css$/;
const SAFE_FONT_HREF = /^\/assets\/[A-Za-z0-9._-]+\.woff2$/;

interface EarlyHintGlobal {
  __cavunoEarlyHintCss?: readonly string[];
  __cavunoEarlyHintFonts?: readonly string[];
}

export function readEarlyHintCssHrefs(): readonly string[] {
  // SAFETY: Written once by the production Start manifest transform
  // (`scripts/shell-entry-after-styles-plugin.mjs`); absent in dev/tests.
  const value = (globalThis as EarlyHintGlobal).__cavunoEarlyHintCss;
  return Array.isArray(value) ? value : [];
}

export function readEarlyHintFontHrefs(): readonly string[] {
  // SAFETY: Written once by the production Start manifest transform
  // (`scripts/shell-entry-after-styles-plugin.mjs`); absent in dev/tests.
  const value = (globalThis as EarlyHintGlobal).__cavunoEarlyHintFonts;
  return Array.isArray(value) ? value : [];
}

export function withEarlyHintsLinkHeader(
  response: Response,
  cssHrefs: readonly string[] = readEarlyHintCssHrefs(),
  fontHrefs: readonly string[] = readEarlyHintFontHrefs(),
): Response {
  if (
    response.status !== 200 ||
    (cssHrefs.length === 0 && fontHrefs.length === 0) ||
    !response.headers.get('content-type')?.includes('text/html')
  ) {
    return response;
  }

  const validCss = cssHrefs.filter((href) => SAFE_STYLESHEET_HREF.test(href));
  const validFonts = fontHrefs.filter((href) => SAFE_FONT_HREF.test(href));
  if (validCss.length === 0 && validFonts.length === 0) return response;

  const existing = response.headers.get('link') ?? '';
  const additions = [
    ...validCss
      .filter((href) => !existing.includes(`<${href}>`))
      .map((href) => `<${href}>; rel=preload; as=style`),
    ...validFonts
      .filter((href) => !existing.includes(`<${href}>`))
      .map(
        (href) =>
          `<${href}>; rel=preload; as=font; type="font/woff2"; crossorigin`,
      ),
  ];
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
