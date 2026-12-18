import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Compile two non-base locales whose tags the old shape regex missed, plus
// the two with localized URL segments.
vi.mock('../paraglide/runtime', async (importOriginal) => {
  const runtime = await importOriginal<typeof import('../paraglide/runtime')>();
  const compiled = new Set<string>([
    ...runtime.locales,
    'zh-cn',
    'pt-BR',
    'de',
    'fr',
  ]);
  return {
    ...runtime,
    isLocale: (locale: string): boolean => compiled.has(locale),
  };
});

// Their URL words, which the build keeps for compiled locales only.
vi.mock('virtual:url-words', async () => {
  const words = (await import('../url-words.json')).default;
  return { default: { de: words.de, fr: words.fr } };
});

import {
  DOC_VARY_COOKIE_PREFIXES,
  EDGE_CACHE_CONTROL,
  isAnonymousPublicDocumentRequest,
  isPublicDocumentPath,
  publicHtmlCacheKey,
  readPublicHtmlCache,
  resetEdgeCacheRefusalForTest,
  withPublicHtmlCacheHeaders,
  writePublicHtmlCache,
} from './public-html-cache';

const originalCaches = globalThis.caches;

// Vitest runs in dev mode, where the cache is off; these cases test the
// built Worker.
beforeEach(() => {
  vi.stubEnv('DEV', false);
});

afterEach(() => {
  vi.unstubAllEnvs();
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: originalCaches,
  });
});

describe('public HTML cache policy', () => {
  it('recognizes public route families, including locale-prefixed paths', () => {
    expect(isPublicDocumentPath('/')).toBe(true);
    expect(isPublicDocumentPath('/de/jobs/engineering')).toBe(true);
    expect(isPublicDocumentPath('/companies/acme')).toBe(true);
    expect(isPublicDocumentPath('/employers')).toBe(true);
    expect(isPublicDocumentPath('/job-seekers')).toBe(true);
    expect(isPublicDocumentPath('/memberships')).toBe(true);
    expect(isPublicDocumentPath('/de/memberships')).toBe(true);
    expect(isPublicDocumentPath('/pricing')).toBe(true);
    expect(isPublicDocumentPath('/help')).toBe(true);
    expect(isPublicDocumentPath('/help/articles/getting-started')).toBe(true);
    expect(isPublicDocumentPath('/contact')).toBe(true);
    expect(isPublicDocumentPath('/tip')).toBe(true);
    expect(isPublicDocumentPath('/mcp/docs')).toBe(true);
    expect(isPublicDocumentPath('/embed/jobs')).toBe(true);
    expect(isPublicDocumentPath('/employers/dashboard')).toBe(false);
    expect(isPublicDocumentPath('/account')).toBe(false);
  });

  it('caches /memberships and /tip anonymously but bypasses post-checkout ?session_id= returns', () => {
    expect(
      isAnonymousPublicDocumentRequest(
        new Request('https://board.test/memberships'),
      ),
    ).toBe(true);
    expect(
      isAnonymousPublicDocumentRequest(
        new Request('https://board.test/memberships?session_id=cs_test_123'),
      ),
    ).toBe(false);
    expect(
      isAnonymousPublicDocumentRequest(new Request('https://board.test/tip')),
    ).toBe(true);
    expect(
      isAnonymousPublicDocumentRequest(
        new Request('https://board.test/tip?session_id=cs_test_123'),
      ),
    ).toBe(false);
  });

  it('normalizes cache keys by stripping tracking params and request cookies, and stores EDGE_CACHE_CONTROL without Vary: Cookie', async () => {
    const stored = new Map<string, Response>();
    const match = vi.fn(async (req: Request) => stored.get(req.url)?.clone());
    const put = vi.fn(async (req: Request, res: Response) => {
      stored.set(req.url, res.clone());
    });
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: { default: { match, put } },
    });

    const reqWithTracking = new Request(
      'https://board.test/jobs?q=engineer&utm_source=x&utm_medium=social&fbclid=1&gclid=2&msclkid=3&li_fat_id=4&ref=hn',
      { headers: { cookie: 'cavuno_cookie_consent=accepted; _ga=123' } },
    );
    const key = publicHtmlCacheKey(reqWithTracking);
    expect(key.url).toBe('https://board.test/jobs?q=engineer');
    expect(key.headers.get('cookie')).toBeNull();

    const fresh = withPublicHtmlCacheHeaders(
      reqWithTracking,
      new Response('<h1>Jobs</h1>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    );
    await writePublicHtmlCache(reqWithTracking, fresh);

    const storedResponse = stored.get('https://board.test/jobs?q=engineer');
    expect(storedResponse?.headers.get('cache-control')).toBe(
      EDGE_CACHE_CONTROL,
    );
    expect(storedResponse?.headers.get('vary')).toBeNull();

    const hit = await readPublicHtmlCache(
      new Request('https://board.test/jobs?q=engineer', {
        headers: { cookie: '_ga=999' },
      }),
    );
    expect(await hit?.text()).toBe('<h1>Jobs</h1>');
    expect(hit?.headers.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate',
    );
    expect(hit?.headers.get('cloudflare-cdn-cache-control')).toBe(
      EDGE_CACHE_CONTROL,
    );
    expect(hit?.headers.get('vary')).toBe('Cookie');
    expect(hit?.headers.get('x-cavuno-doc-vary')).toBe(
      DOC_VARY_COOKIE_PREFIXES.join(', '),
    );
  });

  it('bypasses every request that carries a doc-vary cookie', () => {
    const publicUrl = 'https://board.test/jobs';
    expect(isAnonymousPublicDocumentRequest(new Request(publicUrl))).toBe(true);
    expect(
      isAnonymousPublicDocumentRequest(
        new Request(publicUrl, {
          headers: { cookie: 'cookie_consent=accepted' },
        }),
      ),
    ).toBe(true);

    for (const cookie of [
      'cavuno_cookie_consent=accepted',
      'cavuno_cookie_consent=denied',
    ]) {
      expect(
        isAnonymousPublicDocumentRequest(
          new Request(publicUrl, { headers: { cookie } }),
        ),
      ).toBe(true);
    }

    for (const cookie of [
      '__Host-cavuno_board_session=secret',
      '__Host-cavuno_board_session_pk_demo-123=secret',
      '__Host-cavuno_board_access=grant',
      'cavuno_data_source=demo',
    ]) {
      expect(
        isAnonymousPublicDocumentRequest(
          new Request(publicUrl, { headers: { cookie } }),
        ),
      ).toBe(false);
    }
  });

  it('adds edge-only freshness headers only to anonymous HTML', () => {
    const request = new Request('https://board.test/blog');
    const cached = withPublicHtmlCacheHeaders(
      request,
      new Response('<h1>Blog</h1>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    );
    expect(cached.headers.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate',
    );
    expect(cached.headers.get('cloudflare-cdn-cache-control')).toBe(
      'public, max-age=60, stale-while-revalidate=300',
    );
    expect(cached.headers.get('vary')).toContain('Cookie');
    expect(DOC_VARY_COOKIE_PREFIXES.join(', ')).toBe(
      '__Host-cavuno_board_access, __Host-cavuno_board_session, cavuno_data_source',
    );
    expect(cached.headers.get('X-Cavuno-Doc-Vary')).toBe(
      DOC_VARY_COOKIE_PREFIXES.join(', '),
    );

    const personalized = withPublicHtmlCacheHeaders(
      new Request(request, {
        headers: { cookie: '__Host-cavuno_board_session=secret' },
      }),
      new Response('<h1>Blog</h1>', {
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    expect(personalized.headers.get('cache-control')).toBeNull();
    expect(personalized.headers.get('X-Cavuno-Doc-Vary')).toBeNull();
  });

  it('caches a request that only carries the consent cookie', async () => {
    const match = vi.fn(async () => new Response('cached'));
    const put = vi.fn(async () => undefined);
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: { default: { match, put } },
    });

    const request = new Request('https://board.test/jobs', {
      headers: { cookie: 'cavuno_cookie_consent=accepted' },
    });
    expect(isAnonymousPublicDocumentRequest(request)).toBe(true);
    expect(await (await readPublicHtmlCache(request))?.text()).toBe('cached');

    const response = withPublicHtmlCacheHeaders(
      request,
      new Response('fresh', { headers: { 'Content-Type': 'text/html' } }),
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe(
      'public, max-age=60, stale-while-revalidate=300',
    );
    expect(response.headers.get('X-Cavuno-Doc-Vary')).toBe(
      DOC_VARY_COOKIE_PREFIXES.join(', '),
    );
    await writePublicHtmlCache(request, response);
    expect(match).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledOnce();
  });

  it('reads and writes the edge cache only for eligible responses', async () => {
    const match = vi.fn(async () => new Response('cached'));
    const put = vi.fn(async () => undefined);
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: { default: { match, put } },
    });

    const request = new Request('https://board.test/jobs');
    expect(await (await readPublicHtmlCache(request))?.text()).toBe('cached');

    const response = withPublicHtmlCacheHeaders(
      request,
      new Response('fresh', { headers: { 'Content-Type': 'text/html' } }),
    );
    await writePublicHtmlCache(request, response);
    expect(match).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledOnce();
  });
});

describe('localized section slugs stay cacheable', () => {
  it('normalizes translated slugs to canonical sections', () => {
    expect(isPublicDocumentPath('/fr/emplois')).toBe(true);
    expect(isPublicDocumentPath('/fr/emplois/skills/react')).toBe(true);
    expect(isPublicDocumentPath('/de/gehalt')).toBe(true);
    expect(isPublicDocumentPath('/de/unternehmen')).toBe(true);
    expect(isPublicDocumentPath('/fr/entreprises')).toBe(true);
    expect(isPublicDocumentPath('/de/talente')).toBe(true);
  });
});

describe('every compiled locale prefix stays cacheable', () => {
  it('strips lowercase-region and uppercase-region tags alike', () => {
    expect(isPublicDocumentPath('/zh-cn')).toBe(true);
    expect(isPublicDocumentPath('/zh-cn/companies')).toBe(true);
    expect(isPublicDocumentPath('/zh-cn/jobs/engineering')).toBe(true);
    expect(isPublicDocumentPath('/pt-BR/salaries')).toBe(true);
    expect(isPublicDocumentPath('/zh-cn/employers/dashboard')).toBe(false);
  });

  it('does not strip a segment that is not a compiled locale', () => {
    expect(isPublicDocumentPath('/xx/companies')).toBe(false);
  });
});

/**
 * Workers for Platforms is the runtime that actually serves published
 * boards, and it REFUSES the default cache rather than omitting it:
 * a dispatched Worker still has `caches`, but touching `.default` throws
 * "This Worker is not permitted to access the default cache."
 *
 * An `?.` guard only covers an ABSENT `caches`, so this threw straight
 * out of the fetch handler and every cacheable public route answered a
 * bare Cloudflare 1101 — while /post, /password and /embed/* rendered
 * fine, because they never reach this code. Local `vite preview`, CI and
 * ordinary Workers all permit the cache, so nothing except a real WFP
 * deploy can observe it. Hence these tests.
 */
describe('a runtime that REFUSES the default cache', () => {
  function installRefusingCaches() {
    resetEdgeCacheRefusalForTest();
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        get default(): never {
          throw new Error(
            'This Worker is not permitted to access the default cache.',
          );
        },
      },
    });
  }

  it('reads as a miss instead of throwing', async () => {
    installRefusingCaches();
    const request = new Request('https://board.example.com/');
    await expect(readPublicHtmlCache(request)).resolves.toBeUndefined();
  });

  it('writes as a no-op instead of throwing and never tees response.clone()', async () => {
    installRefusingCaches();
    const request = new Request('https://board.example.com/');
    const response = new Response('<html></html>', {
      headers: { 'cache-control': 'public, max-age=0, must-revalidate' },
    });
    const cloneSpy = vi.spyOn(response, 'clone');
    await expect(
      writePublicHtmlCache(request, response),
    ).resolves.toBeUndefined();
    expect(cloneSpy).not.toHaveBeenCalled();
  });

  it('stops re-asking once refused', async () => {
    // The answer cannot change inside an isolate, and re-throwing per
    // request costs latency on exactly the pages this cache speeds up.
    installRefusingCaches();
    let reads = 0;
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      get() {
        reads += 1;
        return {
          get default(): never {
            throw new Error(
              'This Worker is not permitted to access the default cache.',
            );
          },
        };
      },
    });

    const request = new Request('https://board.example.com/');
    await readPublicHtmlCache(request);
    const afterFirst = reads;
    await readPublicHtmlCache(request);

    expect(afterFirst).toBeGreaterThan(0);
    expect(reads).toBe(afterFirst);
  });
});

describe('dev mode (local dev and the AI builder preview)', () => {
  it('never reads or writes the cache, so an edit shows on the next load', async () => {
    vi.stubEnv('DEV', true);
    resetEdgeCacheRefusalForTest();
    const match = vi.fn();
    const put = vi.fn();
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: { default: { match, put } },
    });
    const request = new Request('https://board.test/');
    const response = withPublicHtmlCacheHeaders(
      request,
      new Response('<html></html>', {
        headers: { 'content-type': 'text/html' },
      }),
    );

    expect(await readPublicHtmlCache(request)).toBeUndefined();
    await writePublicHtmlCache(request, response);
    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
});
