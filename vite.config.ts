import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { chunkImportMapPlugin } from './scripts/chunk-import-map-plugin.mjs';
import { paraglideBoundedFs } from './scripts/paraglide-bounded-fs.mjs';
import {
  PARAGLIDE_VITE_IS_SERVER,
  paraglideInputsDigest,
  readParaglideStamp,
} from './scripts/paraglide-dev-stamp.mjs';
import { shellEntryAfterStylesPlugin } from './scripts/shell-entry-after-styles-plugin.mjs';
import { tailwindUnusedKitPlugin } from './scripts/tailwind-unused-kit-plugin.mjs';
import { urlWordsPlugin } from './scripts/url-words-plugin.mjs';

import type { paraglideVitePlugin as ParaglideVitePlugin } from '@inlang/paraglide-js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OxlintConfig } from 'oxlint';
import type { ConfigEnv, Plugin, ResolvedConfig } from 'vite';

/**
 * Tool state kept inside the project root that is not part of the app.
 *
 * Tailwind scans every file under the root that git does not ignore and
 * registers each one with Vite. When such a file changes and no module
 * imports it, Tailwind's dev plugin sends a full reload to the browser and
 * to the SSR runner (`[vite] program reload`). The builder writes its own
 * state under `.builder/` while it works (job state and logs, caches), so
 * each write reloaded the preview: 40 writes and 10 reloads for one copy
 * edit (2026-09-30), and a background job that rewrites its state every
 * second kept a preview reloading for as long as it ran.
 *
 * `.builder/` is also in `.gitignore`, which stops the scan; ignoring it
 * here stops the change events reaching any plugin at all. `.wrangler/state`
 * is the local Worker's cache and storage, rewritten on every request.
 */
const devWatch = { ignored: ['**/.builder/**', '**/.wrangler/state/**'] };

const devServer =
  process.env.CAVUNO_PREVIEW_PROXIED === '1'
    ? {
        // The sandbox preserves the public Host on WebSocket upgrades.
        // Vite validates that host before accepting the HMR connection.
        allowedHosts: ['.preview.cavuno.com', '.preview-dev.cavuno.com'],
        hmr: { protocol: 'wss' as const, clientPort: 443 },
        watch: devWatch,
      }
    : { watch: devWatch };

/**
 * Pre-bundle every npm dependency of the UI kit at dev startup.
 *
 * Vite's dependency scan starts from the app's entries, so a kit wrapper that
 * no route imports yet (say `ui/accordion.tsx`, the first time a new page
 * uses it) is unknown at startup. The first request that reaches it makes
 * Vite optimize `@base-ui/react/accordion` on the spot, and that request runs
 * against two copies of React: the server render and the page both fail with
 * "Cannot read properties of null (reading 'useEffect')" until Vite's
 * reload. A browser recovers; a headless check or a slow client sees the
 * error screen. Production builds do not pre-bundle and are unaffected.
 *
 * These entries are added to the ones TanStack Start registers for each
 * environment (Vite concatenates them), so the scan still starts from the
 * app. Test files are left out so test-only packages are not bundled.
 */
const uiKitEntries = [
  'src/components/ui/**/*.tsx',
  '!src/components/ui/**/*.test.tsx',
];

/**
 * Emit the client shell as one chunk and inline tiny shared route chunks.
 *
 * Every module the client entry imports statically runs on every page, so
 * splitting it buys no caching and no laziness. Rolldown (Vite+ 1.0) still
 * splits it by which lazy route chunks also use each module, and its
 * `mergeCommonChunks` pass does not fold those pieces back into the entry the
 * way Rollup did: the entry statically imported 87 chunks, and a blog post
 * sent 100 `modulepreload` links (2026-10-15). Each is a request a slow
 * client or a crawler's renderer can drop, and gzip compresses one file
 * better than 87.
 *
 * `$initial` is Rolldown's tag for a module in the entry's static graph, so
 * the group holds exactly the shell; `inlineChunks` (Rolldown 1.5 / Vite 8.4.4)
 * folds small shared non-initial chunks (<=20 KB pre-render, capped at default
 * 50 KiB duplicated size) into the lazy route chunks that use them, cutting
 * public route JS requests by 68–79% (e.g. /jobs 82 → 22, / 47 → 10) while
 * keeping or reducing route gzip size.
 *
 * React, ReactDOM and the scheduler get their own chunk ahead of the shell.
 * Any edit to code in the shell gives the shell chunk a new hash; on its own,
 * React keeps its URL until React itself changes. Measured before the chunk
 * import map below: after a one-line app edit a returning visitor downloaded
 * 66 KiB gzip less JS on every route, for one more request on a cold load
 * (2026-12-24).
 */
const shellChunk = {
  groups: [
    {
      name: 'react',
      test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
    },
    { name: 'shell', tags: ['$initial' as const] },
  ],
  inlineChunks: { maxSize: 20_000 },
};

const antiSlopLint = {
  ignorePatterns: [
    '.deepsec/**',
    '.worktrees/**',
    '.agent/**',
    '.agents/**',
    '.claude/**',
    '.codex/**',
    '.continue/**',
    '.cursor/**',
    '.gemini/**',
    '.opencode/**',
    '.pi/**',
    '.roo/**',
    '.windsurf/**',
    'tools/oxlint/anti-slop/**',
  ],
  jsPlugins: [
    {
      name: 'anti-slop',
      specifier: './tools/oxlint/anti-slop/index.ts',
    },
  ],
  rules: {
    'anti-slop/no-chained-type-assertions': 'error',
    'anti-slop/no-conditional-empty-object-spread': 'error',
    'anti-slop/no-known-value-widening': 'error',
    'anti-slop/no-object-parameters': 'error',
    'anti-slop/no-reflect-apply': 'error',
    'anti-slop/no-reflect-get': 'error',
    'anti-slop/no-runtime-typeof': 'error',
    'anti-slop/no-shape-in-symbol-names': 'error',
    'anti-slop/no-unknown-parameters': 'error',
    'anti-slop/no-unknown-returns': 'error',
    'anti-slop/no-unknown-type-aliases': 'error',
    'anti-slop/no-unsafe-dictionary-type': 'error',
    'anti-slop/no-widen-then-assert': 'error',
    'anti-slop/require-safety-comment-for-type-assertion': 'error',
    // The root mounts the Toaster lazily; src/lib/action-toast.ts asks for it
    // before each toast, so a toast fired as a page loads is not left unseen.
    'no-restricted-imports': [
      'error',
      {
        paths: [
          {
            name: 'sonner',
            message:
              'Show toasts through src/lib/action-toast.ts so the lazily mounted Toaster is requested.',
          },
        ],
      },
    ],
  },
  overrides: [
    {
      files: [
        'src/lib/action-toast.ts',
        'src/components/ui/sonner.tsx',
        '**/*.test.ts',
        '**/*.test.tsx',
      ],
      rules: { 'no-restricted-imports': 'off' },
    },
  ],
} satisfies OxlintConfig;

const INLANG_PROJECT = './project.inlang';
const PARAGLIDE_OUTDIR = './src/paraglide';

/**
 * Restrict the paraglide plugin's dev watch to catalogs it actually
 * compiles.
 *
 * `messages/` holds the human-authored real catalogs and ignored QA
 * pseudo-locales. `project.inlang/settings.json` enables only `locales`
 * (today: `en`), while `pnpm locale:add` opts a real catalog in.
 *
 * The plugin derives its watch set from the files the inlang SDK read
 * during the last compile, then widens it to those files' *directories*
 * (unplugin.js → getWatchTargets, so a newly added catalog invalidates
 * too). Every write under `messages/` therefore takes the `watchChange`
 * path and recompiles all ~1570 message modules — including for locales
 * the compiler ignores, where the output is byte-identical. That write
 * storm into `src/paraglide` is what turns one edit into a cascade of
 * overlapping reloads, which kills the workerd runner with "Cannot read
 * properties of undefined (reading 'update') in runInRunnerObject" and the
 * dev server never comes back. (A single `[vite] program reload` per saved
 * file is normal here and unrelated — any file in the project produces
 * one.)
 *
 * The plugin exposes no option to narrow this (getWatchTargets takes an
 * `ignorePath`, but unplugin.js never passes one), so wrap `watchChange`
 * and drop events for catalogs of disabled locales. Anything that is not a
 * recognisable `pathPattern` catalog — settings.json itself, en.json, a
 * brand-new locale file — still falls through to the real hook.
 */
type ParaglidePlugin = ReturnType<typeof ParaglideVitePlugin>;
// Paraglide 2.25 made `outdir` optional; this config always passes one.
type ParaglideOptions = Parameters<typeof ParaglideVitePlugin>[0] & {
  outdir: string;
};
type ParaglideCompileOptions = Required<
  Pick<ParaglideOptions, 'outputStructure' | 'strategy' | 'isServer'>
>;

function createDisabledLocaleFilter(): (id: string) => boolean {
  const settingsPath = resolve(
    import.meta.dirname,
    INLANG_PROJECT,
    'settings.json',
  );
  const settings: {
    locales?: string[];
    'plugin.inlang.messageFormat'?: { pathPattern?: string };
  } = JSON.parse(readFileSync(settingsPath, 'utf8'));
  const enabled = new Set(settings.locales ?? []);
  const pathPattern = settings['plugin.inlang.messageFormat']?.pathPattern;

  // Turn "./messages/{locale}.json" into a matcher over absolute paths.
  // Bail out (filter nothing) on a pattern shape we cannot reason about
  // rather than silently dropping events.
  const segments = pathPattern?.split('{locale}');
  if (segments === undefined || segments.length !== 2) {
    return () => false;
  }
  const prefix = segments[0];
  const suffix = segments[1];
  if (prefix === undefined || suffix === undefined) {
    return () => false;
  }
  // `resolve` drops a trailing separator, so resolve a dummy leaf and cut it.
  const absolutePrefix = resolve(import.meta.dirname, `${prefix}x`).slice(
    0,
    -1,
  );

  return (id: string) => {
    const path = id.replaceAll('\\', '/');
    if (!path.startsWith(absolutePrefix) || !path.endsWith(suffix)) {
      return false;
    }
    const locale = path.slice(
      absolutePrefix.length,
      path.length - suffix.length,
    );
    return locale.length > 0 && !locale.includes('/') && !enabled.has(locale);
  };
}

/**
 * Lazily load `@inlang/paraglide-js` and skip its startup compile in `serve`
 * when `gen:paraglide` already compiled these exact inputs with these exact
 * options (scripts/paraglide-dev-stamp.mjs).
 *
 * The builder runs `gen:paraglide` (or restores its cache) before every
 * `vp dev`, so skipping both the startup compile and the eager
 * `@inlang/paraglide-js` module load trims cold boot without changing dev
 * watching: the first edit to an enabled catalog under `project.inlang/` or
 * `messages/` dynamically imports the plugin, runs its startup compile, and
 * hands subsequent `watchChange` events to it. Disabled-locale catalogs are
 * still ignored before the plugin is ever loaded.
 */
function paraglideLazyPlugin(
  options: ParaglideOptions,
  command: ConfigEnv['command'],
): Plugin {
  const { project: inlangProject, outdir: outdirPath, ...compile } = options;
  const outdir = resolve(import.meta.dirname, outdirPath);
  const project = resolve(import.meta.dirname, inlangProject).replaceAll(
    '\\',
    '/',
  );
  const messages = resolve(import.meta.dirname, 'messages').replaceAll(
    '\\',
    '/',
  );
  const isDisabledLocale = createDisabledLocaleFilter();

  let resolvedConfig: ResolvedConfig | undefined;
  let loadedPlugins: Plugin[] | undefined;
  let loadingPromise: Promise<Plugin[]> | undefined;

  async function ensureLoaded(): Promise<Plugin[]> {
    if (loadedPlugins !== undefined) {
      return loadedPlugins;
    }
    if (loadingPromise === undefined) {
      loadingPromise = (async () => {
        const { paraglideVitePlugin } = await import('@inlang/paraglide-js');
        const created: ParaglidePlugin = paraglideVitePlugin({
          ...options,
          fs: paraglideBoundedFs,
        });
        const list = Array.isArray(created) ? created : [created];
        for (const plugin of list) {
          if (resolvedConfig !== undefined && plugin.configResolved) {
            const hook =
              plugin.configResolved instanceof Function
                ? plugin.configResolved
                : plugin.configResolved.handler;
            await hook.call(
              // SAFETY: `configResolved` in unplugin-paraglide-js reads only
              // `config.root` and does not access Vite's minimal plugin context.
              undefined as never,
              resolvedConfig,
            );
          }
        }
        loadedPlugins = list;
        return list;
      })();
    }
    return loadingPromise;
  }

  type BuildStartHook = NonNullable<Plugin['buildStart']>;
  type BuildStartFn = Exclude<BuildStartHook, { handler: Function }>;

  let skippedStart:
    | {
        ctx: ThisParameterType<BuildStartFn>;
        args: Parameters<BuildStartFn>;
      }
    | undefined;

  async function runStart(
    ctx: ThisParameterType<BuildStartFn>,
    args: Parameters<BuildStartFn>,
  ) {
    const plugins = await ensureLoaded();
    for (const plugin of plugins) {
      const start = plugin.buildStart;
      if (start === undefined) continue;
      const handler = start instanceof Function ? start : start.handler;
      await handler.apply(ctx, args);
    }
  }

  return {
    name: 'unplugin-paraglide-js',
    enforce: 'pre',
    configResolved(config) {
      resolvedConfig = config;
    },
    async buildStart(...args) {
      if (command === 'serve') {
        const stamp = readParaglideStamp(outdir);
        if (
          stamp !== null &&
          stamp === paraglideInputsDigest(inlangProject, compile)
        ) {
          skippedStart = { ctx: this, args };
          return;
        }
      }
      await runStart(this, args);
    },
    async watchChange(...args) {
      if (isDisabledLocale(args[0])) {
        return;
      }
      const path = args[0].replaceAll('\\', '/');
      if (
        skippedStart !== undefined &&
        (path.startsWith(`${project}/`) || path.startsWith(`${messages}/`))
      ) {
        const pending = skippedStart;
        skippedStart = undefined;
        await runStart(pending.ctx, pending.args);
        return;
      }
      if (loadedPlugins === undefined) {
        return;
      }
      for (const plugin of loadedPlugins) {
        const changed = plugin.watchChange;
        if (changed === undefined) continue;
        const handler = changed instanceof Function ? changed : changed.handler;
        await handler.apply(this, args);
      }
    },
  };
}

/**
 * Sub-plugins of `@tanstack/devtools-vite` retained in hosted preview.
 *
 * `@tanstack/devtools:inject-source` adds `data-tsd-source` (`file:line:col`)
 * to rendered JSX elements, which Cavuno's preview bridge, visual element
 * picker, and L5 direct-transform lane depend on.
 * `@tanstack/devtools:remove-devtools-on-build` strips devtools in production
 * builds.
 *
 * Every other sub-plugin (`custom-server` event bus on :4206,
 * `event-client-setup` running `pnpm outdated`, `better-console-logs`,
 * `console-pipe-transform`, and the unfiltered `inject-plugin` /
 * `connection-injection` / `runtime-bridge` transform hooks) serves the
 * `TanStackDevtools` browser shell, which this app does not mount.
 * Local `pnpm dev` keeps the full plugin set untouched.
 */
const DEVTOOLS_HOSTED_PREVIEW_ALLOWLIST = new Set([
  '@tanstack/devtools:inject-source',
  '@tanstack/devtools:remove-devtools-on-build',
]);

/** Restrict `inject-source` to JSX/TSX modules in hosted preview so non-JSX
 * files (Paraglide message catalogs, `src/lib/*.ts`, `src/server/*.ts`,
 * `src/styles.css`, `routeTree.gen.ts`) skip the `oxc-parser` TSX AST pass. */
function narrowInjectSourceToJsx(plugin: Plugin): Plugin {
  if (
    plugin.name !== '@tanstack/devtools:inject-source' ||
    plugin.transform === undefined ||
    plugin.transform instanceof Function
  ) {
    return plugin;
  }
  const existingFilter = plugin.transform.filter;
  const existingId = existingFilter?.id;
  const exclude =
    existingId instanceof Object &&
    !(existingId instanceof RegExp) &&
    !Array.isArray(existingId) &&
    'exclude' in existingId
      ? existingId.exclude
      : undefined;
  const idFilter =
    exclude !== undefined
      ? { include: /\.[jt]sx(?:$|\?)/, exclude }
      : { include: /\.[jt]sx(?:$|\?)/ };
  return {
    ...plugin,
    transform: {
      ...plugin.transform,
      filter: {
        ...existingFilter,
        id: idFilter,
      },
    },
  };
}

function devtoolsPlugins(): Plugin[] {
  const hostedPreview = process.env.CAVUNO_PREVIEW_PROXIED === '1';
  if (!hostedPreview) {
    return devtools({
      consolePiping: { enabled: true },
    });
  }
  const plugins = devtools({
    // Behind the hosted preview proxy nobody reads the terminal console pipe,
    // enhanced server logs, or the devtools event bus; keep only
    // `inject-source` (`data-tsd-source`) and production build stripping.
    consolePiping: { enabled: false },
    enhancedLogs: { enabled: false },
    eventBusConfig: { enabled: false },
  });
  return plugins
    .filter((plugin) => DEVTOOLS_HOSTED_PREVIEW_ALLOWLIST.has(plugin.name))
    .map(narrowInjectSourceToJsx);
}

function viteConfig(command: ConfigEnv['command']) {
  const paraglideCompile: ParaglideCompileOptions = {
    // Production matches TanStack's Start + Paraglide reference: one
    // module per message lets Rollup discard route-owned translations
    // instead of retaining a whole locale catalog in the universal
    // client entry.
    //
    // Dev is the opposite trade. Vite serves source unbundled, so
    // `message-modules` costs one HTTP request per message: a cold
    // five-locale page load measured 2,247 requests, 1,732 of them
    // paraglide modules (2026-09-08). Through the builder's sandbox
    // proxy that waterfall outlived the preview handshake and the pane
    // flickered between the dev preview and last-saved. One module
    // per locale makes that a handful of requests — the split
    // paraglide itself recommends (compiler-options: "locale-modules
    // for development and message-modules for production").
    outputStructure: command === 'serve' ? 'locale-modules' : 'message-modules',
    // URL only: documents carry the locale as a path prefix; server-fn
    // RPCs (unprefixed) get the viewer's locale from a per-request header
    // (src/lib/locale-middleware.ts) that the server entry turns into a
    // detection-only URL prefix. No cookie — a cookie is browser-global
    // while locale is per-tab.
    strategy: ['url', 'baseLocale'],
    // The plugin's default under Vite, pinned so `gen:paraglide` writes the
    // same runtime (scripts/paraglide-dev-stamp.mjs).
    isServer: PARAGLIDE_VITE_IS_SERVER,
  };
  const paraglideOptions: ParaglideOptions = {
    project: INLANG_PROJECT,
    outdir: PARAGLIDE_OUTDIR,
    ...paraglideCompile,
  };
  const paraglide = paraglideLazyPlugin(paraglideOptions, command);

  return defineConfig({
    define: {
      'import.meta.env.CAVUNO_HOSTED_PREVIEW': JSON.stringify(
        process.env.CAVUNO_PREVIEW_PROXIED === '1',
      ),
    },
    resolve: { tsconfigPaths: true },
    // Builder sandbox preview proxy: the page is served at
    // https://<port>-<session>-<token>.preview.cavuno.com (edge :443,
    // TLS) while vite listens on plain-http :5173 inside the container.
    // Vite's default HMR client would dial ws://<host>:5173 — mixed
    // content on an https page AND a port nothing terminates at the
    // edge — so the socket never connects and the preview goes
    // permanently stale (no live updates during a run, no refresh after
    // it). With clientPort 443 + wss the client dials the same
    // per-session preview hostname it was loaded from, and the sandbox
    // host passes WebSocket upgrades through to vite untouched.
    // Gated on the env var the builder's /serve command sets so local
    // `npm run dev` keeps vite's defaults. Both keep tool state out of the
    // file watcher (see `devWatch`).
    server: devServer,
    // Boot time. The builder's readiness probe and a preview's first view
    // SSR `/` in workerd, whose module runner pulls the graph one import at
    // a time; warming the SSR entry and landing route with
    // `preTransformRequests: true` overlaps transform work with module-runner
    // RPCs (the OG routes lazy-import `og-render.ts` / `@takumi-rs/wasm` so
    // pre-transform never hits compiled-wasm modules on `/`). `jobs.index.tsx`
    // is omitted so it does not compete for CPU during first `/` SSR. Client
    // files are not warmed: on the same CPUs they delay the SSR render.
    environments: {
      client: {
        optimizeDeps: { entries: uiKitEntries },
        build: {
          // Experimental. Chunks import each other through an import map
          // (scripts/chunk-import-map-plugin.mjs puts it in every document),
          // so an edit re-hashes only the chunks it changed: a one-line edit
          // to a shared utility changed 4 of 282 JS files instead of 275, and
          // a revisit to /jobs fetched 14 KiB gzip of JS instead of 292 KiB,
          // for 6.6 KiB more gzip HTML per document (2026-12-24). A page
          // without the map loads no chunk; scripts/check-import-map.mjs
          // fails CI when served pages lose it.
          chunkImportMap: true,
          rolldownOptions: { output: { codeSplitting: shellChunk } },
        },
      },
      ssr: {
        optimizeDeps: { entries: uiKitEntries },
        dev: {
          preTransformRequests: true,
          warmup: [
            './src/server.ts',
            './src/router.tsx',
            './src/routes/__root.tsx',
            './src/routes/index.tsx',
          ],
        },
      },
    },
    plugins: [
      // Compile-time i18n: messages/{locale}.json → tree-shakeable
      // functions in src/paraglide (generated; gitignored). Real catalogs
      // are authored in messages/; `gen:messages` only prepares ignored QA
      // pseudo-locales when the runtime gate needs them.
      //
      // This plugin generating `src/paraglide` is NOT enough on its own for
      // `dev`, which is why package.json carries a `predev`. `src/paraglide`
      // is gitignored, so a fresh checkout starts without it; Vite's
      // dependency SCAN then races this plugin's first compile and reports
      // `@/paraglide/messages` and `@/paraglide/runtime` unresolved. Vite
      // treats a failed scan as fatal for optimization — it skips dependency
      // pre-bundling for the whole session — which leaves two copies of React
      // in the SSR graph and every route 500s with "Invalid hook call" /
      // "Cannot read properties of null (reading 'useMemo')" out of
      // DirectionProvider. The symptom names React, not i18n, so it reads as
      // a dependency problem and sends you to the wrong place entirely.
      //
      // `build` is unaffected: the scanner is a dev-only optimization, and
      // the production build resolves through this plugin normally.
      paraglide,
      // Localized URL words for the compiled locales only.
      urlWordsPlugin(),
      // The client build's chunk import map, for the server entry's documents.
      chunkImportMapPlugin(),
      devtoolsPlugins(),
      cloudflare({ viteEnvironment: { name: 'ssr' } }),
      // Drops classes only unused UI kit files use; runs before Tailwind.
      tailwindUnusedKitPlugin(),
      tailwindcss(),
      tanstackStart({
        router: {
          codeSplittingOptions: {
            // Keep each route's loader beside its lazy component rather than in
            // the always-loaded shell chunk. Soft navigations fetch the route
            // chunk (loader + component) in parallel once; public cold loads
            // never pay for unrelated routes' server-function stubs.
            defaultBehavior: [
              ['loader', 'component'],
              ['pendingComponent'],
              ['errorComponent'],
              ['notFoundComponent'],
            ],
          },
        },
        server: {
          build: {
            // Keep font faces in a persistent, fingerprinted stylesheet.
            // Inline CSS is rewritten by HeadContent during navigation, even
            // when unchanged, which recreates FontFace objects and flashes
            // fallback text. External CSS costs one cold-load request, then
            // public/_headers lets browsers reuse it across page changes.
            inlineCss: false,
          },
        },
      }),
      // Requests the client shell once the stylesheet has loaded.
      shellEntryAfterStylesPlugin(),
      viteReact(),
    ],
  });
}

export default ({ command }: ConfigEnv) => ({
  ...viteConfig(command),
  lint: antiSlopLint,
});
