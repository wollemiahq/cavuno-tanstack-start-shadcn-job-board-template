import { BoardApiError } from '@cavuno/board';
import {
  SITEMAP_CHUNK_SIZE,
  buildBucketEntries,
  listedBucketEntries,
  type SitemapBucket,
} from '@cavuno/board/sitemap';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { boardGlobalReadCache } from './read-cache';
import {
  buildSitemapContext,
  findSitemapChunk,
  loadSitemapBucketChunk,
  loadSitemapContext,
  loadSitemapIndexEntries,
  resetSitemapContextCacheForTest,
  sitemapIndexEntries,
} from './sitemap-context';

import type { BoardSdk } from '@cavuno/board';

const impressum = vi.hoisted(() => ({ hasContent: vi.fn(() => false) }));
vi.mock('../content/legal/impressum-availability', () => ({
  impressumHasContent: impressum.hasContent,
}));

const customPages = vi.hoisted(() => ({ list: vi.fn((): string[] => []) }));
vi.mock('../content/custom-pages', () => ({
  get CUSTOM_SITEMAP_PAGES() {
    return customPages.list();
  },
}));

const ORIGIN = 'https://jobs.example';

function plansBoard(plans: { purpose: string; kind: string }[]) {
  const list = vi.fn(async (params: { purpose?: string } = {}) => ({
    object: 'list' as const,
    data: params.purpose
      ? plans.filter((plan) => plan.purpose === params.purpose)
      : plans,
    hasMore: false,
  }));
  // SAFETY: Plan-sitemap fake — only `plans.list()` is assigned onto the
  // empty-board stub, and only `purpose` and `kind` are read from each plan;
  // the source fakes own the buckets.
  const fake: BoardSdk = Object.assign({} as BoardSdk, { plans: { list } });
  return { fake, list };
}

/**
 * `board.sitemap` fake for an API that predates the published-sitemap routes:
 * both calls 404 like the real client would, so the walker falls back to
 * catalog enumeration.
 */
function publishedSitemapUnavailable(): BoardSdk['sitemap'] {
  const notFound = () =>
    Promise.reject(
      new BoardApiError({
        status: 404,
        code: 'unknown_error',
        message: 'Not Found',
        raw: undefined,
      }),
    );
  // SAFETY: the walker only ever calls `board.sitemap()` and
  // `board.sitemap.entries()`; both reject with a 404 here, which is the
  // full behaviour of the real client against an API without these routes.
  return Object.assign(notFound, { entries: notFound }) as BoardSdk['sitemap'];
}

// SAFETY: Source fakes own every BoardSdk interaction in these unit tests;
// the board value is used only as an opaque WeakMap identity.
const board = {} as BoardSdk;
const originalCaches = globalThis.caches;

beforeEach(() => {
  resetSitemapContextCacheForTest();
});

afterEach(() => {
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: originalCaches,
  });
});

function source(options: {
  buckets?: SitemapBucket[];
  build?: (bucket: SitemapBucket) => Promise<string[]>;
}) {
  const buckets: SitemapBucket[] = options.buckets ?? ['marketing'];
  return {
    listedBucketEntries: vi.fn(async () =>
      buckets.map((bucket) => ({ bucket })),
    ),
    buildBucketEntries: vi.fn(
      async (_board: BoardSdk, _origin: string, bucket: SitemapBucket) =>
        ((await options.build?.(bucket)) ?? [`${ORIGIN}/${bucket}`]).map(
          (url) => ({ url }),
        ),
    ),
  };
}

describe('hosted-shaped sitemap context', () => {
  it('publishes every hosted-sized chunk from the shared snapshot', async () => {
    const deps = source({
      buckets: ['marketing', 'jobs-details'],
      build: async (bucket) =>
        bucket === 'jobs-details'
          ? Array.from(
              { length: SITEMAP_CHUNK_SIZE * 2 + 1 },
              (_, index) => `${ORIGIN}/jobs/${index}`,
            )
          : [`${ORIGIN}/${bucket}`],
    });

    const context = await buildSitemapContext(board, ORIGIN, deps);

    expect(
      sitemapIndexEntries(ORIGIN, context).map((entry) => entry.url),
    ).toEqual([
      `${ORIGIN}/sitemap/marketing.xml`,
      `${ORIGIN}/sitemap/jobs-details.xml`,
      `${ORIGIN}/sitemap/jobs-details-2.xml`,
      `${ORIGIN}/sitemap/jobs-details-3.xml`,
    ]);
    expect(findSitemapChunk(context, 'jobs-details', 2)).toHaveLength(1);
    expect(findSitemapChunk(context, 'marketing', 0)).toEqual([
      { url: `${ORIGIN}/marketing` },
    ]);
  });

  it('does not duplicate local marketing pages already supplied by the SDK', async () => {
    const context = await buildSitemapContext(
      plansBoard([{ purpose: 'job_seeker', kind: 'subscription' }]).fake,
      ORIGIN,
      source({
        build: async () => [`${ORIGIN}/pricing`, `${ORIGIN}/job-seekers`],
      }),
    );

    expect(findSitemapChunk(context, 'marketing', 0)).toEqual([
      { url: `${ORIGIN}/pricing` },
      { url: `${ORIGIN}/job-seekers` },
    ]);
  });

  it('lists company jobs pages for companies with more jobs than the profile previews', async () => {
    const list = vi.fn(async () => ({
      object: 'list' as const,
      // Ranked by job count, but a stale ranking can put a quiet company
      // above a busy one.
      data: [
        { slug: 'busy', publishedJobCount: 7 },
        { slug: 'quiet', publishedJobCount: 6 },
        { slug: 'busy-after-stale-rank', publishedJobCount: 9 },
      ],
      hasMore: false,
    }));
    // SAFETY: only `companies.list()` is read, and only `slug` and
    // `publishedJobCount` from each company.
    const fake: BoardSdk = Object.assign({} as BoardSdk, {
      companies: { list },
    });
    const context = await buildSitemapContext(
      fake,
      ORIGIN,
      source({ buckets: ['marketing', 'companies'] }),
    );

    expect(findSitemapChunk(context, 'companies', 0)).toEqual([
      { url: `${ORIGIN}/companies` },
      { url: `${ORIGIN}/companies/busy/jobs` },
      { url: `${ORIGIN}/companies/busy-after-stale-rank/jobs` },
    ]);
    expect(findSitemapChunk(context, 'marketing', 0)).toEqual([
      { url: `${ORIGIN}/marketing` },
    ]);
    expect(list).toHaveBeenCalledTimes(1);
  });

  describe('plan pages', () => {
    const marketingUrls = async (
      fake: BoardSdk,
      build?: () => Promise<string[]>,
    ) =>
      (
        findSitemapChunk(
          await buildSitemapContext(fake, ORIGIN, source({ build })),
          'marketing',
          0,
        ) ?? []
      ).map((entry) => entry.url);

    it('lists /job-seekers and /pricing when the board sells a paid candidate plan', async () => {
      const { fake, list } = plansBoard([
        { purpose: 'job_seeker', kind: 'subscription' },
      ]);
      expect(await marketingUrls(fake)).toEqual([
        `${ORIGIN}/marketing`,
        `${ORIGIN}/job-seekers`,
        `${ORIGIN}/pricing`,
      ]);
      // The same board-global, edge-cached read the nav gate makes.
      expect(list).toHaveBeenCalledWith({}, boardGlobalReadCache());
    });

    it('leaves /job-seekers and /pricing out without paid candidate plans, even if the SDK lists them', async () => {
      for (const plans of [
        [],
        [{ purpose: 'job_seeker', kind: 'free' }],
        [{ purpose: 'job_posting', kind: 'one_time' }],
      ]) {
        const urls = await marketingUrls(plansBoard(plans).fake, async () => [
          `${ORIGIN}/`,
          `${ORIGIN}/job-seekers`,
          `${ORIGIN}/pricing`,
        ]);
        expect(urls).not.toContain(`${ORIGIN}/job-seekers`);
        // Without candidate plans /pricing repeats /employers.
        expect(urls).not.toContain(`${ORIGIN}/pricing`);
      }
    });

    it('lists /employers exactly when it has an employer offer, as the footer links it', async () => {
      for (const plans of [
        [{ purpose: 'job_posting', kind: 'one_time' }],
        [{ purpose: 'employer_service', kind: 'quote' }],
      ]) {
        expect(await marketingUrls(plansBoard(plans).fake)).toContain(
          `${ORIGIN}/employers`,
        );
      }
      const urls = await marketingUrls(
        plansBoard([{ purpose: 'job_seeker', kind: 'subscription' }]).fake,
        async () => [`${ORIGIN}/employers`],
      );
      expect(urls).not.toContain(`${ORIGIN}/employers`);
    });

    it('keeps the other entries when the plan read fails', async () => {
      const { fake, list } = plansBoard([]);
      list.mockRejectedValue(new Error('upstream 503'));
      expect(await marketingUrls(fake)).toEqual([`${ORIGIN}/marketing`]);
    });
  });

  describe('talent location pages', () => {
    const place = (
      slug: string,
      canonicalSlug: string | null,
      count: number,
    ) => ({
      object: 'talent_place' as const,
      id: slug,
      parentId: null,
      slug,
      canonicalSlug,
      name: slug,
      displayName: slug,
      placeType: 'city',
      countryCode: null,
      regionCode: null,
      candidateCount: count,
    });

    function talentBoard(talentDirectory: 'public' | 'employers_only' | 'off') {
      const list = vi.fn(async () => ({
        object: 'list' as const,
        data: [
          place('zurich', 'zuerich', 5),
          place('bern', null, 12),
          place('basel', 'basel', 4),
        ],
        hasMore: false,
      }));
      // SAFETY: Talent-sitemap fake — only `context().features` and
      // `talent.places.list()` are assigned onto the empty-board stub; the
      // source fakes own the buckets.
      const fake: BoardSdk = Object.assign({} as BoardSdk, {
        context: async () => ({ features: { talentDirectory } }),
        talent: { places: { list } },
      });
      return { fake, list };
    }

    it('lists the directory and places with at least five candidates on a public directory', async () => {
      const { fake, list } = talentBoard('public');
      const context = await buildSitemapContext(
        fake,
        ORIGIN,
        source({ buckets: ['marketing', 'jobs-details'] }),
      );

      expect(findSitemapChunk(context, 'marketing', 0)).toEqual([
        { url: `${ORIGIN}/marketing` },
        { url: `${ORIGIN}/talent/locations` },
        { url: `${ORIGIN}/talent/locations/zuerich` },
        { url: `${ORIGIN}/talent/locations/bern` },
      ]);
      expect(findSitemapChunk(context, 'jobs-details', 0)).toEqual([
        { url: `${ORIGIN}/jobs-details` },
      ]);
      // Anonymous counts: no viewer headers.
      expect(list).toHaveBeenCalledWith({ limit: 500 });
    });

    it('keeps the other entries when the talent places read fails', async () => {
      const { fake, list } = talentBoard('public');
      list.mockRejectedValue(new Error('upstream 503'));
      const context = await buildSitemapContext(
        fake,
        ORIGIN,
        source({ buckets: ['marketing', 'jobs-details'] }),
      );
      expect(
        findSitemapChunk(context, 'marketing', 0)?.map((entry) => entry.url),
      ).not.toContain(`${ORIGIN}/talent/locations`);
      expect(findSitemapChunk(context, 'jobs-details', 0)).toEqual([
        { url: `${ORIGIN}/jobs-details` },
      ]);
    });

    it('lists none unless the directory is public', async () => {
      for (const mode of ['employers_only', 'off'] as const) {
        const { fake, list } = talentBoard(mode);
        const context = await buildSitemapContext(fake, ORIGIN, source({}));
        expect(
          findSitemapChunk(context, 'marketing', 0)?.map((entry) => entry.url),
        ).not.toContain(`${ORIGIN}/talent/locations`);
        expect(list).not.toHaveBeenCalled();
      }
    });
  });

  it('drops a stamp that is not a real date instead of persisting it', async () => {
    // A bad value would sit in the shared edge snapshot for an hour and
    // either crash the renderer or make crawlers reject the whole file.
    const context = await buildSitemapContext(board, ORIGIN, {
      listedBucketEntries: vi.fn(async () => [
        { bucket: 'marketing' as const, lastModified: 'unknown' },
      ]),
      buildBucketEntries: vi.fn(async () => [
        { url: `${ORIGIN}/`, lastModified: 'not a date' },
        {
          url: `${ORIGIN}/about`,
          lastModified: new Date('2026-09-01T00:00:00Z'),
        },
      ]),
    });

    const [bucket] = context.buckets;
    expect(bucket?.lastModified).toBeUndefined();
    expect(bucket?.chunks.flat()).toEqual([
      { url: `${ORIGIN}/` },
      { url: `${ORIGIN}/about`, lastModified: '2026-09-01T00:00:00.000Z' },
    ]);
  });

  it('retains an indexed chunk-zero urlset for an enabled empty bucket', async () => {
    const context = await buildSitemapContext(
      board,
      ORIGIN,
      source({ buckets: ['blog'], build: async () => [] }),
    );

    expect(
      sitemapIndexEntries(ORIGIN, context).map((entry) => entry.url),
    ).toEqual([`${ORIGIN}/sitemap/blog.xml`]);
    expect(findSitemapChunk(context, 'blog', 0)).toEqual([]);
  });

  it('reuses one complete build across index and bucket requests', async () => {
    const deps = source({ buckets: ['marketing', 'jobs-details'] });

    const first = await loadSitemapContext(board, ORIGIN, deps);
    const second = await loadSitemapContext(board, ORIGIN, deps);

    expect(second).toBe(first);
    expect(deps.listedBucketEntries).toHaveBeenCalledOnce();
    expect(deps.buildBucketEntries).toHaveBeenCalledTimes(2);
  });

  it('never makes a later request wait on a build that never settles', async () => {
    const deps = source({});
    // The first crawler request was cancelled mid-build.
    deps.listedBucketEntries.mockImplementationOnce(
      () => new Promise(() => {}),
    );
    void loadSitemapContext(board, ORIGIN, deps);

    await expect(
      loadSitemapContext(board, ORIGIN, deps),
    ).resolves.toBeDefined();
    expect(deps.listedBucketEntries).toHaveBeenCalledTimes(2);
  });

  it('reuses the persistent Worker snapshot across isolated board clients', async () => {
    const stored = new Map<string, Response>();
    const edgeCache = {
      add: vi.fn(async () => {}),
      addAll: vi.fn(async () => {}),
      delete: vi.fn(async () => false),
      keys: vi.fn(async () => []),
      match: vi.fn(async (request: RequestInfo | URL) =>
        stored.get(new Request(request).url)?.clone(),
      ),
      matchAll: vi.fn(async () => []),
      put: vi.fn(async (request: RequestInfo | URL, response: Response) => {
        stored.set(new Request(request).url, response.clone());
      }),
    } satisfies Cache;
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: { default: edgeCache },
    });

    const firstSource = source({ buckets: ['jobs-details'] });
    const first = await loadSitemapContext(board, ORIGIN, firstSource);

    // Simulate a new isolate/module cache while retaining Cloudflare's shared
    // Cache API entry, then use a distinct SDK client object.
    resetSitemapContextCacheForTest();
    const secondSource = source({ buckets: ['blog'] });
    // SAFETY: As above, the source fake owns all SDK calls and this distinct
    // value exists only to model a second isolate's client identity.
    const secondBoard = {} as BoardSdk;
    const second = await loadSitemapContext(secondBoard, ORIGIN, secondSource);

    expect(second).toEqual(first);
    expect(secondSource.listedBucketEntries).not.toHaveBeenCalled();
    expect(edgeCache.put).toHaveBeenCalledOnce();
    expect(edgeCache.match).toHaveBeenCalledTimes(2);
  });

  it('evicts a rejected build so the next request can retry', async () => {
    const deps = source({});
    deps.listedBucketEntries.mockRejectedValueOnce(new Error('temporary'));

    await expect(loadSitemapContext(board, ORIGIN, deps)).rejects.toThrow(
      'temporary',
    );
    await expect(
      loadSitemapContext(board, ORIGIN, deps),
    ).resolves.toBeDefined();
    expect(deps.listedBucketEntries).toHaveBeenCalledTimes(2);
  });

  it('enumerates each jobs.list offset once across the three catalog buckets', async () => {
    const PAGE = 100;
    const TOTAL = 250;
    const jobs = Array.from({ length: TOTAL }, (_, index) => ({
      slug: `job-${index}`,
      company: { slug: 'acme' },
      categories: [{ slug: 'engineering' }],
      skills: [{ slug: 'typescript' }],
    }));
    const jobsList = vi.fn(
      async (query?: { limit?: number; offset?: number }) => {
        const offset = query?.offset ?? 0;
        const limit = query?.limit ?? PAGE;
        return {
          data: jobs.slice(offset, offset + limit),
          count: TOTAL,
        };
      },
    );
    const emptyPage = { data: [], count: 0 };
    // SAFETY: Catalog-walker fake — only the members `buildBucketUrls` reads
    // are assigned onto the same empty-board stub the other cases use.
    const catalogBoard: BoardSdk = Object.assign({} as BoardSdk, {
      context: async () => ({
        language: 'en',
        features: {
          blog: false,
          impressum: false,
          talentDirectory: 'off',
          employers: false,
        },
      }),
      jobs: { list: jobsList },
      companies: {
        list: async () => emptyPage,
        markets: async () => emptyPage,
      },
      salaries: {
        companies: { list: async () => emptyPage },
        titles: { list: async () => emptyPage },
        skills: { list: async () => emptyPage },
        locations: { list: async () => emptyPage },
      },
      // An API without the published-sitemap routes answers 404, which is
      // what sends the walker down this legacy catalog enumeration.
      sitemap: publishedSitemapUnavailable(),
    });

    const context = await buildSitemapContext(catalogBoard, ORIGIN, {
      listedBucketEntries,
      buildBucketEntries,
    });

    const offsets = jobsList.mock.calls.map(([query]) => query?.offset ?? 0);
    expect(jobsList).toHaveBeenCalledTimes(3);
    expect([...offsets].sort((a, b) => a - b)).toEqual([0, PAGE, PAGE * 2]);

    const details = context.buckets.find(
      (entry) => entry.bucket === 'jobs-details',
    );
    const categories = context.buckets.find(
      (entry) => entry.bucket === 'jobs-categories',
    );
    const skills = context.buckets.find(
      (entry) => entry.bucket === 'jobs-skills',
    );
    expect(details?.chunks.flat().map((entry) => entry.url)).toHaveLength(
      TOTAL,
    );
    expect(details?.chunks.flat().map((entry) => entry.url)).toContain(
      `${ORIGIN}/companies/acme/jobs/job-0`,
    );
    expect(details?.chunks.flat().map((entry) => entry.url)).toContain(
      `${ORIGIN}/companies/acme/jobs/job-${TOTAL - 1}`,
    );
    expect(categories?.chunks.flat().map((entry) => entry.url)).toEqual([
      `${ORIGIN}/jobs/engineering`,
    ]);
    expect(skills?.chunks.flat().map((entry) => entry.url)).toEqual([
      `${ORIGIN}/jobs/skills/typescript`,
    ]);
  });
  it('mirrors the published sitemap when the API serves it, without enumerating the catalog', async () => {
    const jobsList = vi.fn(async () => ({ data: [], count: 0 }));
    const entries = vi.fn(
      async (bucket: string, query?: { cursor?: string | null }) => {
        if (bucket !== 'jobs-details')
          return { data: [], hasMore: false, nextCursor: null };
        return query?.cursor
          ? {
              data: [
                {
                  path: '/companies/acme/jobs/job-2',
                  lastModified: '2026-08-29T03:15:23.828Z',
                },
              ],
              hasMore: false,
              nextCursor: null,
            }
          : {
              data: [
                { path: '/companies/acme/jobs/job-1' },
                { path: '/jobs/locations/adelaide-sa-australia/skills/a320' },
              ],
              hasMore: true,
              nextCursor: 'offset:2',
            };
      },
    );
    // SAFETY: mirror-path fake — `sitemap` is the only member the walker
    // reads when the API publishes its sitemap; `jobs.list` proves it is
    // never consulted.
    const mirrorBoard: BoardSdk = Object.assign({} as BoardSdk, {
      jobs: { list: jobsList },
      sitemap: Object.assign(
        async () => ({
          object: 'board_sitemap',
          buckets: [
            {
              bucket: 'jobs-details',
              count: 3,
              lastModified: '2026-09-05T18:00:37.956Z',
            },
            { bucket: 'marketing', count: 0 },
          ],
        }),
        { entries },
      ),
    });

    const context = await buildSitemapContext(mirrorBoard, ORIGIN, {
      listedBucketEntries,
      buildBucketEntries,
    });

    expect(jobsList).not.toHaveBeenCalled();
    expect(context.buckets.map((entry) => entry.bucket)).toEqual([
      'marketing',
      'jobs-details',
    ]);
    const details = context.buckets.find(
      (entry) => entry.bucket === 'jobs-details',
    );
    expect(details?.chunks.flat().map((entry) => entry.url)).toEqual([
      `${ORIGIN}/companies/acme/jobs/job-1`,
      `${ORIGIN}/jobs/locations/adelaide-sa-australia/skills/a320`,
      `${ORIGIN}/companies/acme/jobs/job-2`,
    ]);
    // The wire stamp survives to the entry that `renderUrlset` reads.
    expect(details?.chunks.flat().at(-1)?.lastModified).toBe(
      '2026-08-29T03:15:23.828Z',
    );
    expect(details?.chunks.flat()[0]?.lastModified).toBeUndefined();
    // The bucket-level stamp reaches the index entry for its chunk file.
    expect(details?.lastModified).toBe('2026-09-05T18:00:37.956Z');
    expect(
      sitemapIndexEntries(ORIGIN, context).find((entry) =>
        entry.url.endsWith('/jobs-details.xml'),
      )?.lastModified,
    ).toBe('2026-09-05T18:00:37.956Z');
  });

  it('serves /sitemap.xml lazily from board.sitemap() without walking any bucket entries', async () => {
    const entries = vi.fn(async () => ({
      data: [],
      hasMore: false,
      nextCursor: null,
    }));
    const sitemapIndex = vi.fn(async () => ({
      object: 'board_sitemap',
      buckets: [
        {
          bucket: 'jobs-details',
          count: SITEMAP_CHUNK_SIZE + 5,
          lastModified: '2026-09-05T18:00:37.956Z',
        },
        { bucket: 'marketing', count: 0 },
      ],
    }));
    // SAFETY: mirror-path fake — only `sitemap` is consulted by the lazy index loader.
    const mirrorBoard: BoardSdk = Object.assign({} as BoardSdk, {
      sitemap: Object.assign(sitemapIndex, { entries }),
    });

    const index = await loadSitemapIndexEntries(mirrorBoard, ORIGIN);

    expect(sitemapIndex).toHaveBeenCalledOnce();
    expect(entries).not.toHaveBeenCalled();
    expect(index).toEqual([
      { url: `${ORIGIN}/sitemap/marketing.xml` },
      {
        url: `${ORIGIN}/sitemap/jobs-details.xml`,
        lastModified: '2026-09-05T18:00:37.956Z',
      },
      {
        url: `${ORIGIN}/sitemap/jobs-details-2.xml`,
        lastModified: '2026-09-05T18:00:37.956Z',
      },
    ]);
  });

  it('serves a single /sitemap/$file bucket lazily without walking sibling buckets', async () => {
    const entries = vi.fn(async (bucket: string) => ({
      data:
        bucket === 'jobs-details'
          ? [{ path: '/companies/acme/jobs/job-1' }]
          : [],
      hasMore: false,
      nextCursor: null,
    }));
    // SAFETY: mirror-path fake — only `sitemap` is consulted when loading a single bucket.
    const mirrorBoard: BoardSdk = Object.assign({} as BoardSdk, {
      sitemap: Object.assign(
        async () => ({
          object: 'board_sitemap',
          buckets: [
            { bucket: 'marketing', count: 2 },
            { bucket: 'jobs-details', count: 1 },
          ],
        }),
        { entries },
      ),
    });

    const chunkEntries = await loadSitemapBucketChunk(
      mirrorBoard,
      ORIGIN,
      'jobs-details',
      0,
    );

    expect(chunkEntries).toEqual([
      { url: `${ORIGIN}/companies/acme/jobs/job-1` },
    ]);
    expect(entries).toHaveBeenCalledTimes(1);
    expect(entries.mock.calls[0]?.[0]).toBe('jobs-details');
    await expect(
      loadSitemapBucketChunk(mirrorBoard, ORIGIN, 'blog', 0),
    ).resolves.toBeUndefined();
  });
});

describe('custom pages in the sitemap', () => {
  afterEach(() => {
    customPages.list.mockReturnValue([]);
  });

  it('lists each custom page once in the marketing bucket only', async () => {
    customPages.list.mockReturnValue([
      '/contact',
      '/services/consulting',
      '/about',
    ]);
    const context = await buildSitemapContext(
      board,
      ORIGIN,
      source({
        buckets: ['marketing', 'companies'],
        build: async (bucket) =>
          bucket === 'marketing'
            ? [`${ORIGIN}/about`]
            : [`${ORIGIN}/companies/acme`],
      }),
    );
    expect(
      findSitemapChunk(context, 'marketing', 0)!.map((e) => e.url),
    ).toEqual([
      `${ORIGIN}/about`,
      `${ORIGIN}/contact`,
      `${ORIGIN}/services/consulting`,
    ]);
    expect(
      findSitemapChunk(context, 'companies', 0)!.map((e) => e.url),
    ).toEqual([`${ORIGIN}/companies/acme`]);
  });
});

describe('impressum in the sitemap', () => {
  const build = async () => [`${ORIGIN}/about`, `${ORIGIN}/impressum`];

  it('omits /impressum while the operator has written none', async () => {
    impressum.hasContent.mockReturnValue(false);
    const context = await buildSitemapContext(board, ORIGIN, source({ build }));
    const urls = findSitemapChunk(context, 'marketing', 0)!.map((e) => e.url);
    expect(urls).toContain(`${ORIGIN}/about`);
    expect(urls).not.toContain(`${ORIGIN}/impressum`);
  });

  it('lists /impressum once it has content', async () => {
    impressum.hasContent.mockReturnValue(true);
    const context = await buildSitemapContext(board, ORIGIN, source({ build }));
    const urls = findSitemapChunk(context, 'marketing', 0)!.map((e) => e.url);
    expect(urls.filter((url) => url === `${ORIGIN}/impressum`)).toHaveLength(1);
  });

  it('lists a written /impressum the board context flag left out', async () => {
    impressum.hasContent.mockReturnValue(true);
    const context = await buildSitemapContext(
      board,
      ORIGIN,
      source({ build: async () => [`${ORIGIN}/about`] }),
    );
    const urls = findSitemapChunk(context, 'marketing', 0)!.map((e) => e.url);
    expect(urls).toContain(`${ORIGIN}/impressum`);
  });
});
