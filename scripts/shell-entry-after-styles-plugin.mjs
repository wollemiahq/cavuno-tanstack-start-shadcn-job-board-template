/**
 * Start the client shell and route modulepreloads once the stylesheet has loaded.
 *
 * TanStack Start puts the client entry in the page twice (a `<link rel="modulepreload">`
 * in `<head>` and `<script type="module" async src>` in `<body>`) plus up to ~70
 * per-route `<link rel="modulepreload">` chunks in `<head>`. The browser's preload
 * scanner discovers all of them as soon as HTML arrives, so 200+ KiB of shell JS
 * and ~100 KiB of route chunks download alongside the render-blocking CSS (~29.5 KiB)
 * and hero/cover LCP images. On Slow-4G (1.6 Mbps) they share the pipe and delay
 * first paint significantly.
 *
 * The browser waits for stylesheets before running parser-inserted inline classic
 * scripts. So:
 *   1. The root entry becomes `<script>import("…")</script>` and drops its preload.
 *   2. Non-root route `preloads` move into a tiny inline classic `<script>` that
 *      injects `<link rel="modulepreload">` tags as soon as the stylesheet finishes,
 *      keeping parallel route-chunk fetching without stealing Slow-4G bandwidth
 *      from CSS or LCP images before first paint.
 *   3. Root CSS hrefs are recorded on `globalThis.__cavunoEarlyHintCss` so the
 *      server entry can emit `Link: <…>; rel=preload; as=style` (HTTP 103 Early Hints).
 *
 * The change is made to Start's server manifest, not to the HTML, because the
 * client re-renders the body scripts from the dehydrated copy of that manifest
 * during hydration; both sides then render the same script.
 *
 * Production builds only. The dev server's entry is not in this manifest.
 */

const MANIFEST_MODULE_ID = '\0tanstack-start-manifest:v';
const MANIFEST_EXPORT = 'export const tsrStartManifest = () =>';

/**
 * Turn the root route's module entry scripts into inline loaders, defer
 * non-root route modulepreloads until after stylesheets load, and record
 * root CSS hrefs for Early Hints. Any other shape is returned unchanged.
 *
 * Serialized into the server bundle with `Function.prototype.toString`, so
 * it must not use anything outside its own body.
 *
 * @template {{ routes: Record<string, { preloads?: unknown[]; css?: unknown[]; scripts?: { attrs?: Record<string, unknown>; children?: string }[] }> }} M
 * @param {M} manifest
 * @returns {M}
 */
export function loadShellEntryAfterStyles(manifest, fontHrefs = []) {
  const rootRoute = manifest.routes.__root__;
  const scripts = rootRoute?.scripts ?? [];
  /** @type {string[]} */
  const entries = [];
  const nextScripts = scripts.map((script) => {
    const src = script.attrs?.src;
    // Start's generated manifest is this function's input: this decodes it.
    // oxlint-disable-next-line anti-slop/no-runtime-typeof
    if (script.attrs?.type !== 'module' || typeof src !== 'string') {
      return script;
    }
    entries.push(src);
    return { children: `import(${JSON.stringify(src)})` };
  });
  if (rootRoute === undefined || entries.length === 0) return manifest;

  /** @param {unknown} item */
  const hrefOf = (item) =>
    // oxlint-disable-next-line anti-slop/no-runtime-typeof
    typeof item === 'string'
      ? item
      : (/** @type {{ href?: string } | null} */ (item)?.href ?? '');

  /** @type {string[]} */
  const cssHrefs = [];
  for (const cssItem of rootRoute.css ?? []) {
    const href = hrefOf(cssItem);
    if (href.startsWith('/assets/') && href.endsWith('.css')) {
      cssHrefs.push(href);
    }
  }
  if (cssHrefs.length > 0) {
    /** @type {{ __cavunoEarlyHintCss?: readonly string[] }} */ (
      globalThis
    ).__cavunoEarlyHintCss = cssHrefs;
  }
  if (Array.isArray(fontHrefs) && fontHrefs.length > 0) {
    /** @type {{ __cavunoEarlyHintFonts?: readonly string[] }} */ (
      globalThis
    ).__cavunoEarlyHintFonts = fontHrefs;
  }

  const rootPreloads = rootRoute.preloads ?? [];
  /** @type {unknown[]} */
  const keptRootPreloads = [];
  /** @type {string[]} */
  const deferredRootHrefs = [];
  for (const preload of rootPreloads) {
    const href = hrefOf(preload);
    if (entries.includes(href)) continue;
    if (href.endsWith('.js')) {
      deferredRootHrefs.push(href);
    } else {
      keptRootPreloads.push(preload);
    }
  }
  const rootScripts =
    deferredRootHrefs.length > 0
      ? [
          {
            children: `setTimeout(function(){var h=document.head;if(!h)return;var p=${JSON.stringify(deferredRootHrefs)};for(var i=0;i<p.length;i++){var l=document.createElement("link");l.rel="modulepreload";l.href=p[i];h.appendChild(l)}},0)`,
          },
          ...nextScripts,
        ]
      : nextScripts;

  /** @type {Record<string, typeof rootRoute>} */
  const nextRoutes = {
    __root__: {
      ...rootRoute,
      preloads: keptRootPreloads,
      scripts: rootScripts,
    },
  };

  for (const [routeId, route] of Object.entries(manifest.routes)) {
    if (routeId === '__root__') continue;
    const preloads = route?.preloads;
    if (!preloads || preloads.length === 0) {
      nextRoutes[routeId] = route;
      continue;
    }
    const hrefs = preloads
      .map(hrefOf)
      .filter((href) => href.length > 0 && !entries.includes(href));
    if (hrefs.length === 0) {
      nextRoutes[routeId] = { ...route, preloads: [] };
      continue;
    }
    const preloadScript = {
      children: `setTimeout(function(){var h=document.head;if(!h)return;var p=${JSON.stringify(hrefs)};for(var i=0;i<p.length;i++){var l=document.createElement("link");l.rel="modulepreload";l.href=p[i];h.appendChild(l)}},0)`,
    };
    nextRoutes[routeId] = {
      ...route,
      preloads: [],
      scripts: [...(route.scripts ?? []), preloadScript],
    };
  }

  return {
    ...manifest,
    routes: nextRoutes,
  };
}

/**
 * Rewrite the generated manifest module so its export goes through
 * `loadShellEntryAfterStyles`, while keeping `baseStartManifest` exported
 * for build-time bundle budget accounting. Throws when the module no longer
 * has the shape this expects, so a TanStack Start upgrade that changes it
 * fails the build instead of silently restoring the old loading order.
 *
 * @param {string} code
 * @returns {string}
 */
export function wrapStartManifestModule(code, fontHrefs = []) {
  if (!code.includes(MANIFEST_EXPORT)) {
    throw new Error(
      `shell-entry-after-styles: the start manifest module no longer starts with "${MANIFEST_EXPORT}". Update scripts/shell-entry-after-styles-plugin.mjs for this TanStack Start version.`,
    );
  }
  return [
    code.replace(MANIFEST_EXPORT, 'const baseStartManifest = () =>'),
    `const loadShellEntryAfterStyles = ${loadShellEntryAfterStyles.toString()};`,
    `const earlyHintFonts = ${JSON.stringify(fontHrefs)};`,
    'let cachedStartManifest;',
    'export const tsrStartManifest = () => (cachedStartManifest ??= loadShellEntryAfterStyles(baseStartManifest(), earlyHintFonts));',
  ].join('\n');
}

const PRIMARY_FONT_ASSET_RE =
  /^assets\/geist-latin-wght-normal-[A-Za-z0-9._-]+\.woff2$/;

/** @returns {import('vite').Plugin} */
export function shellEntryAfterStylesPlugin() {
  /** @type {string[]} */
  let fontHrefs = [];
  return {
    name: 'cavuno:shell-entry-after-styles',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (this.environment?.name !== 'client') return;
      const found = [];
      for (const fileName of Object.keys(bundle)) {
        if (PRIMARY_FONT_ASSET_RE.test(fileName)) {
          found.push(`/${fileName}`);
        }
      }
      if (found.length > 0) {
        fontHrefs = found.sort();
      }
    },
    transform: {
      filter: { id: /^\0tanstack-start-manifest:v$/ },
      handler(code, id) {
        if (id !== MANIFEST_MODULE_ID) return;
        return { code: wrapStartManifestModule(code, fontHrefs), map: null };
      },
    },
  };
}
