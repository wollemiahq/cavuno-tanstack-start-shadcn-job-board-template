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

/** Mutate an existing `Headers` in place so callers avoid extra Response wrappers. */
export function applyEarlyHintsLinkHeader(
  headers: Headers,
  status: number,
  cssHrefs: readonly string[] = readEarlyHintCssHrefs(),
  fontHrefs: readonly string[] = readEarlyHintFontHrefs(),
): boolean {
  if (
    status !== 200 ||
    (cssHrefs.length === 0 && fontHrefs.length === 0) ||
    !headers.get('content-type')?.includes('text/html')
  ) {
    return false;
  }

  const existing = headers.get('link') ?? '';
  let appended = false;
  for (const href of cssHrefs) {
    if (SAFE_STYLESHEET_HREF.test(href) && !existing.includes(`<${href}>`)) {
      headers.append('Link', `<${href}>; rel=preload; as=style`);
      appended = true;
    }
  }
  for (const href of fontHrefs) {
    if (SAFE_FONT_HREF.test(href) && !existing.includes(`<${href}>`)) {
      headers.append(
        'Link',
        `<${href}>; rel=preload; as=font; type="font/woff2"; crossorigin`,
      );
      appended = true;
    }
  }
  return appended;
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

  const headers = new Headers(response.headers);
  if (
    !applyEarlyHintsLinkHeader(headers, response.status, cssHrefs, fontHrefs)
  ) {
    return response;
  }
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}
