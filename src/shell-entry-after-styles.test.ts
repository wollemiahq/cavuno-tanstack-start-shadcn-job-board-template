import { describe, expect, it } from 'vitest';

import {
  loadShellEntryAfterStyles,
  wrapStartManifestModule,
} from '../scripts/shell-entry-after-styles-plugin.mjs';
import { readEarlyHintCssHrefs } from './lib/early-hints';

/**
 * The client shell must not be discoverable by the preload scanner, or it
 * downloads alongside the render-blocking CSS and delays the first paint
 * on slow connections. Its route chunk preloads must stay.
 */

interface TestManifestRoute {
  preloads?: (string | { href: string; crossOrigin?: string })[];
  scripts?: {
    attrs?: { type?: string; async?: boolean; src?: string };
    children?: string;
  }[];
  css?: string[];
}

interface TestManifest {
  routes: {
    __root__: TestManifestRoute;
    '/blog/$postSlug': TestManifestRoute;
  };
}

function builtManifest(): TestManifest {
  return {
    routes: {
      __root__: {
        preloads: ['/assets/index-abc.js', '/assets/shared-def.js'],
        scripts: [
          {
            attrs: { type: 'module', async: true, src: '/assets/index-abc.js' },
          },
        ],
        css: ['/assets/index-abc.css'],
      },
      '/blog/$postSlug': {
        preloads: ['/assets/blog._postSlug-ghi.js'],
      },
    },
  };
}

describe('loadShellEntryAfterStyles', () => {
  it('loads the entry from an inline script, defers extra shell JS chunks and route preloads behind CSS', () => {
    const manifest = loadShellEntryAfterStyles(builtManifest());

    expect(manifest.routes.__root__.preloads).toEqual([]);
    expect(manifest.routes.__root__.css).toEqual(['/assets/index-abc.css']);
    expect(manifest.routes.__root__.scripts).toHaveLength(2);
    expect(manifest.routes.__root__.scripts?.[0]?.children).toContain(
      '/assets/shared-def.js',
    );
    expect(manifest.routes.__root__.scripts?.[1]).toEqual({
      children: 'import("/assets/index-abc.js")',
    });
    expect(manifest.routes['/blog/$postSlug'].preloads).toEqual([]);
    expect(manifest.routes['/blog/$postSlug'].scripts).toHaveLength(1);
    expect(manifest.routes['/blog/$postSlug'].scripts?.[0]?.children).toContain(
      '/assets/blog._postSlug-ghi.js',
    );
    expect(readEarlyHintCssHrefs()).toEqual(['/assets/index-abc.css']);
  });

  it('drops a preload given as a link object', () => {
    const source = builtManifest();
    const manifest = loadShellEntryAfterStyles({
      ...source,
      routes: {
        ...source.routes,
        __root__: {
          ...source.routes.__root__,
          preloads: [
            { href: '/assets/index-abc.js', crossOrigin: 'anonymous' },
          ],
        },
      },
    });

    expect(manifest.routes.__root__.preloads).toEqual([]);
  });

  it('leaves a manifest without a module entry as it is', () => {
    const manifest = {
      routes: {
        __root__: { preloads: ['/assets/a.js'], css: ['/assets/a.css'] },
      },
    };

    expect(loadShellEntryAfterStyles(manifest)).toBe(manifest);
  });
});

describe('wrapStartManifestModule', () => {
  it('routes the generated export through the rewrite', async () => {
    const code = `export const tsrStartManifest = () => (${JSON.stringify(builtManifest())})`;
    const wrapped = wrapStartManifestModule(code);
    const module: {
      tsrStartManifest: () => ReturnType<typeof builtManifest>;
    } = await import(`data:text/javascript,${encodeURIComponent(wrapped)}`);

    const first = module.tsrStartManifest();
    expect(first.routes.__root__.scripts).toHaveLength(2);
    expect(first.routes.__root__.scripts?.[0]?.children).toContain(
      '/assets/shared-def.js',
    );
    expect(first.routes.__root__.scripts?.[1]).toEqual({
      children: 'import("/assets/index-abc.js")',
    });
    // Subsequent calls reuse the memoized manifest instead of re-transforming every route.
    expect(module.tsrStartManifest()).toBe(first);
  });

  it('fails the build when the module shape changes', () => {
    expect(() =>
      wrapStartManifestModule('export function tsrStartManifest() {}'),
    ).toThrow(/no longer starts with/);
  });
});
