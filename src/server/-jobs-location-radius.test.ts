import { MIN_JOBS_PER_INDEXED_PAGE } from '@cavuno/board/sitemap';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { localizePath } from '@/lib/localized-path';

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  list: vi.fn(),
  search: vi.fn(),
  tree: vi.fn(),
  context: vi.fn(),
}));
vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<typeof import('@tanstack/react-start')>()),
  createServerFn: () => {
    const chain = {
      validator: () => chain,
      middleware: () => chain,
      handler:
        <TData, TResult>(
          handler: (input: {
            data: TData;
            context: Record<string, never>;
          }) => TResult,
        ) =>
        (input: { data: TData }) =>
          handler({ ...input, context: {} }),
    };
    return chain;
  },
}));
vi.mock('../lib/board-access-middleware', () => ({
  boardAccessMiddleware: {},
}));
vi.mock('../lib/board-context-cache', () => ({
  readBoardContext: mocks.context,
}));
vi.mock('../lib/public-origin', () => ({
  readPublicOrigin: async () => 'https://fixture.example',
}));
vi.mock('../lib/data-source.server', () => ({
  getDataSource: () => 'board',
}));
vi.mock('./salary-link-verdicts', () => ({
  indexableSalaryTitleSlug: async () => null,
}));
vi.mock('./board-access', () => ({
  gatedRead: <TResult>(
    _context: Record<string, never>,
    read: (headers: Record<string, string>) => TResult,
  ) => read({}),
}));
vi.mock('../lib/board', () => ({
  getBoard: () => ({
    taxonomy: {
      categories: { resolve: mocks.resolve },
      skills: { resolve: mocks.resolve },
      places: { resolve: mocks.resolve, list: mocks.tree },
    },
    jobs: { list: mocks.list, search: mocks.search },
  }),
}));

import { placesTreeCache } from '../lib/places-tree-cache';
import {
  getJobsCategoryPage,
  getJobsLocationCategoryPage,
  getJobsLocationPage,
  getJobsLocationsIndexPage,
  getJobsLocationSkillPage,
  getJobsSkillPage,
} from './jobs-listing-pages';
import {
  combinationInPlaceCountCache,
  placeRadiusGeoCache,
} from './listing-place-cache';

function resolution(placeType: string, countryCode: string) {
  return {
    object: 'taxonomy_resolution',
    type: 'place',
    sourceSlug: 'fixture-place',
    canonicalSlug: 'fixture-place',
    displayName: 'Fixture Place',
    redirectTo: null,
    geo: {
      lat: 1,
      lng: 2,
      countryCode,
      regionCode: null,
      region: null,
      city: null,
      locality: null,
      placeType,
    },
  };
}

type Place = ReturnType<typeof resolution>;

function suggestedResolution(slug: string) {
  return {
    ...resolution('locality', 'AU'),
    sourceSlug: slug,
    canonicalSlug: slug,
    displayName: 'Marrickville',
    suggested: true,
    ancestors: [],
  };
}

const emptyList = {
  object: 'list',
  url: '/v1/jobs',
  data: [],
  hasMore: false,
  nextCursor: null,
  count: 0,
};

const page = { locationSlug: 'fixture-place', offset: 0, limit: 24 };

type HeadMeta = { name?: string; content?: string; title?: string };

function robots(head: { meta: HeadMeta[] }) {
  return head.meta.find((entry) => entry.name === 'robots');
}

function documentTitle(head: { meta: HeadMeta[] }) {
  return head.meta.find((entry) => entry.title !== undefined)?.title;
}

beforeEach(() => {
  mocks.context.mockResolvedValue({ name: 'Fixture', language: 'en' });
  vi.clearAllMocks();
  placeRadiusGeoCache.clear();
  combinationInPlaceCountCache.clear();
  placesTreeCache.clear();
  // The place directory: the fixture place meets the indexing floor.
  mocks.tree.mockResolvedValue({
    data: [{ slug: 'fixture-place', jobCount: MIN_JOBS_PER_INDEXED_PAGE }],
  });
  mocks.list.mockResolvedValue(emptyList);
  mocks.search.mockResolvedValue({ ...emptyList, object: 'search_result' });
});

describe('scoped job locations', () => {
  beforeEach(() => {
    mocks.context.mockResolvedValue({
      name: 'Fixture',
      language: 'en',
      jobLocationScope: { countries: ['NL'], subdivisions: [] },
      jobLandingConsolidation: {
        places: { 'fixture-place': 'foreign', foreign: null },
      },
    });
    mocks.tree.mockResolvedValue({
      count: 3,
      data: [
        { slug: 'fixture-place', countryCode: 'NL', jobCount: 12 },
        { slug: 'foreign', countryCode: 'DE', jobCount: 22 },
        {
          id: 'remote-country:GB',
          slug: 'britain',
          countryCode: 'GB',
          jobCount: 40,
        },
      ],
    });
    mocks.list.mockResolvedValue({
      ...emptyList,
      count: 12,
      canonicalPath: '/jobs/locations/foreign/design',
    });
  });

  it('counts only Dutch places and Remote without changing the shared places tree', async () => {
    const directory = await getJobsLocationsIndexPage();
    expect(directory.places.data.map((row) => row.slug)).toEqual([
      'fixture-place',
      'remote',
    ]);
    expect(directory.places.count).toBe(2);
    expect(directory.consolidation?.places).toEqual({});
    expect(placesTreeCache.get('board')?.data).toHaveLength(3);
  });

  it('never uses a geographic slug as evidence of arrangement inventory', async () => {
    mocks.tree.mockResolvedValue({
      count: 3,
      data: [
        {
          slug: 'foreign',
          canonicalSlug: 'remote',
          countryCode: 'DE',
          jobCount: 12,
        },
        { slug: 'hybrid', countryCode: 'NL', jobCount: 9 },
        { slug: 'on-site', countryCode: 'NL', jobCount: 8 },
      ],
    });
    mocks.list.mockResolvedValue(emptyList);
    expect((await getJobsLocationsIndexPage()).places.data).toEqual([]);
    mocks.list.mockResolvedValue({ ...emptyList, count: 2, gatedCount: 3 });
    expect((await getJobsLocationsIndexPage()).places.data).toEqual([
      expect.objectContaining({ slug: 'remote', jobCount: 5 }),
    ]);
  });

  it('keeps an in-scope combination indexable and refuses both foreign canonical sources', async () => {
    mocks.resolve.mockResolvedValue(resolution('country', 'NL'));
    const result = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'design' },
    });
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)).toBeUndefined();
    expect(result.relatedSearchesPlace).toBe('fixture-place');
    expect(result.head.links[0]?.href).toBe(
      `https://fixture.example${localizePath('/jobs/locations/fixture-place/design')}`,
    );
  });

  it('serves foreign listings and combinations without indexing, alternate or foreign facet links', async () => {
    mocks.resolve.mockResolvedValue({
      ...resolution('country', 'DE'),
      sourceSlug: 'foreign',
      canonicalSlug: 'foreign',
    });
    mocks.list.mockResolvedValue({
      ...emptyList,
      count: 22,
      canonicalPath: '/jobs/design',
    });
    const data = { ...page, locationSlug: 'foreign' };
    const results = await Promise.all([
      getJobsLocationPage({ data }),
      getJobsLocationCategoryPage({
        data: { ...data, categorySlug: 'design' },
      }),
      getJobsLocationSkillPage({ data: { ...data, skillSlug: 'python' } }),
      getJobsLocationPage({ data: { ...data, q: 'design' } }),
    ]);
    for (const [index, result] of results.entries()) {
      if (result.kind !== 'ok') throw new Error('expected a listing');
      expect(robots(result.head)?.content).toBe('noindex, follow');
      expect(result.suppressAlternates).toBe(true);
      expect(result.relatedSearchesPlace).toBeNull();
      expect(
        result.breadcrumbTrail.some(
          (item) => 'href' in item && item.href?.includes('/locations/'),
        ),
      ).toBe(false);
      const suffix = ['', '/design', '/skills/python', ''][index];
      expect(result.head.links[0]?.href).toBe(
        `https://fixture.example${localizePath(`/jobs/locations/foreign${suffix}`)}`,
      );
    }
    expect(mocks.search).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: expect.objectContaining({ location: 'foreign' }),
      }),
      undefined,
      expect.anything(),
    );
  });
});

describe('location listing search distance', () => {
  it('lists a city within the market default, indexable, when the URL has no `within`', async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'AU'));

    const result = await getJobsLocationPage({ data: page });

    // The API applies the market default; the starter sends no kilometres.
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({
        location: 'fixture-place',
        defaultRadius: true,
      }),
      expect.anything(),
    );
    expect(mocks.list.mock.calls[0]?.[0].radius).toBeUndefined();
    expect(result).toMatchObject({
      kind: 'ok',
      searchRadius: {
        unit: 'km',
        selected: { value: 50 },
        explicit: false,
      },
    });
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)).toBeUndefined();
  });

  it('lists the exact place for `within=0`, noindexed', async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));

    const result = await getJobsLocationPage({ data: { ...page, within: 0 } });

    expect(mocks.list).toHaveBeenCalledWith(
      expect.not.objectContaining({ radius: expect.anything() }),
      expect.anything(),
    );
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(result.searchRadius).toMatchObject({
      selected: null,
      explicit: true,
    });
    expect(robots(result.head)?.content).toBe('noindex, follow');
  });

  it('widens a US city by `within` miles, sent as kilometres, and noindexes it', async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));

    const result = await getJobsLocationPage({ data: { ...page, within: 25 } });

    const [query] = mocks.list.mock.calls[0] ?? [];
    expect(query.location).toBe('fixture-place');
    expect(query.radius).toBeCloseTo(40.23, 2);
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)).toEqual({
      name: 'robots',
      content: 'noindex, follow',
    });
    // The canonical stays the plain location URL.
    expect(result.head.links).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/jobs/locations/fixture-place')}`,
      },
    ]);
  });

  it('carries the distance into a keyword search on the location page', async () => {
    mocks.resolve.mockResolvedValue(resolution('locality', 'DE'));

    await getJobsLocationPage({ data: { ...page, q: 'nurse', within: 10 } });

    expect(mocks.search).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'nurse',
        filters: expect.objectContaining({
          location: 'fixture-place',
          radius: 10,
        }),
      }),
      undefined,
      expect.anything(),
    );
  });

  it('ignores `within` and the default on a region page', async () => {
    mocks.resolve.mockResolvedValue(resolution('region', 'US'));

    await getJobsLocationPage({ data: page });
    const result = await getJobsLocationPage({ data: { ...page, within: 25 } });

    for (const [query] of mocks.list.mock.calls) {
      expect(query.radius).toBeUndefined();
    }
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(result.searchRadius).toBeNull();
    expect(robots(result.head)).toBeUndefined();
  });

  it('widens the location + category listing too', async () => {
    mocks.resolve.mockImplementation(async (slug: string) =>
      slug === 'nursing'
        ? {
            ...resolution('city', 'GB'),
            type: 'category',
            displayName: 'Nursing',
          }
        : resolution('city', 'GB'),
    );

    const result = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing', within: 5 },
    });

    const [query] = mocks.list.mock.calls[0] ?? [];
    expect(query).toMatchObject({
      location: 'fixture-place',
      category: 'nursing',
    });
    expect(query.radius).toBeCloseTo(8.05, 2);
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)?.content).toBe('noindex, follow');
  });

  it('widens the location + skill listing too', async () => {
    mocks.resolve.mockImplementation(async (slug: string) =>
      slug === 'react'
        ? { ...resolution('city', 'US'), type: 'skill', displayName: 'React' }
        : resolution('city', 'US'),
    );

    const result = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'react', within: 10 },
    });

    const [query] = mocks.list.mock.calls[0] ?? [];
    expect(query).toMatchObject({
      location: 'fixture-place',
      skill: 'react',
    });
    expect(query.radius).toBeCloseTo(16.09, 2);
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(result.searchRadius).toMatchObject({
      unit: 'mi',
      selected: { value: 10 },
    });
    expect(robots(result.head)?.content).toBe('noindex, follow');
  });

  it('noindexes the default distance on a city with no jobs of its own', async () => {
    // Pasadena, TX: viewable through nearby Houston jobs, not indexable.
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));
    mocks.tree.mockResolvedValue({
      data: [{ slug: 'houston-tx-united-states', jobCount: 12 }],
    });

    const result = await getJobsLocationPage({ data: page });

    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(result.searchRadius).toMatchObject({ explicit: false });
    expect(robots(result.head)?.content).toBe('noindex, follow');
    expect(result.head.links).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/jobs/locations/fixture-place')}`,
      },
    ]);
  });

  it('noindexes a combination with no jobs of its own in a place that has jobs', async () => {
    // Houston has jobs, but its nursing jobs are all nearby (Pasadena).
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));
    // The in-place count is the `limit: 1` read; the listing is widened.
    mocks.list.mockImplementation(async (query: { limit?: number }) => ({
      ...emptyList,
      count: query.limit === 1 ? 0 : 8,
    }));

    const category = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing' },
    });
    const skill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'react' },
    });

    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({
        location: 'fixture-place',
        category: 'nursing',
        limit: 1,
      }),
      expect.anything(),
    );
    if (category.kind !== 'ok' || skill.kind !== 'ok') {
      throw new Error('expected listings');
    }
    expect(robots(category.head)?.content).toBe('noindex, follow');
    expect(robots(skill.head)?.content).toBe('noindex, follow');
  });

  it('noindexes a combination below the indexing floor and indexes it at the floor', async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));
    mocks.list.mockImplementation(async (query: { limit?: number }) => ({
      ...emptyList,
      count: query.limit === 1 ? MIN_JOBS_PER_INDEXED_PAGE - 1 : 8,
    }));

    const thinCategory = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing' },
    });
    const thinSkill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'react' },
    });

    if (thinCategory.kind !== 'ok' || thinSkill.kind !== 'ok') {
      throw new Error('expected listings');
    }
    expect(robots(thinCategory.head)?.content).toBe('noindex, follow');
    expect(robots(thinSkill.head)?.content).toBe('noindex, follow');

    combinationInPlaceCountCache.clear();
    mocks.list.mockImplementation(async (query: { limit?: number }) => ({
      ...emptyList,
      count: query.limit === 1 ? MIN_JOBS_PER_INDEXED_PAGE : 8,
    }));

    const category = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing' },
    });
    const skill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'react' },
    });

    if (category.kind !== 'ok' || skill.kind !== 'ok') {
      throw new Error('expected listings');
    }
    expect(robots(category.head)).toBeUndefined();
    expect(robots(skill.head)).toBeUndefined();
  });

  it('noindexes thin region combinations below the indexing floor', async () => {
    mocks.resolve.mockResolvedValue(resolution('region', 'NL'));
    mocks.list.mockResolvedValue({
      ...emptyList,
      count: MIN_JOBS_PER_INDEXED_PAGE - 1,
    });

    const thinSkill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'nist-csf-2-dot-0' },
    });
    if (thinSkill.kind !== 'ok') throw new Error('expected listing');
    expect(robots(thinSkill.head)?.content).toBe('noindex, follow');

    mocks.list.mockResolvedValue({
      ...emptyList,
      count: MIN_JOBS_PER_INDEXED_PAGE,
    });
    const fullSkill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'llm-evaluation' },
    });
    if (fullSkill.kind !== 'ok') throw new Error('expected listing');
    expect(robots(fullSkill.head)).toBeUndefined();
  });

  it('noindexes category and skill pages below the indexing floor on plain views only', async () => {
    mocks.resolve.mockResolvedValue({
      ...resolution('city', 'NL'),
      type: 'skill',
      displayName: 'NIST CSF 2.0',
    });
    mocks.list.mockResolvedValue({
      ...emptyList,
      count: MIN_JOBS_PER_INDEXED_PAGE - 1,
    });

    const thinSkill = await getJobsSkillPage({
      data: { skillSlug: 'nist-csf-2-dot-0', offset: 0, limit: 24 },
    });
    if (thinSkill.kind !== 'ok') throw new Error('expected skill listing');
    expect(robots(thinSkill.head)?.content).toBe('noindex, follow');

    // Filtered views canonicalize to the plain URL and do not emit noindex.
    const filteredSkill = await getJobsSkillPage({
      data: {
        skillSlug: 'nist-csf-2-dot-0',
        employmentType: 'full_time',
        offset: 0,
        limit: 24,
      },
    });
    if (filteredSkill.kind !== 'ok') throw new Error('expected skill listing');
    expect(robots(filteredSkill.head)).toBeUndefined();

    const thinCategory = await getJobsCategoryPage({
      data: { categorySlug: 'ai-policy', offset: 0, limit: 24 },
    });
    if (thinCategory.kind !== 'ok')
      throw new Error('expected category listing');
    expect(robots(thinCategory.head)?.content).toBe('noindex, follow');

    mocks.list.mockResolvedValue({
      ...emptyList,
      count: MIN_JOBS_PER_INDEXED_PAGE,
    });
    const fullSkill = await getJobsSkillPage({
      data: { skillSlug: 'python', offset: 0, limit: 24 },
    });
    if (fullSkill.kind !== 'ok') throw new Error('expected skill listing');
    expect(robots(fullSkill.head)).toBeUndefined();

    const fullCategory = await getJobsCategoryPage({
      data: { categorySlug: 'ai-engineer', offset: 0, limit: 24 },
    });
    if (fullCategory.kind !== 'ok')
      throw new Error('expected category listing');
    expect(robots(fullCategory.head)).toBeUndefined();
  });

  it('lists a suggested place within its own default distance, noindexed below 5 on-site or hybrid jobs', async () => {
    // A place from `places.suggest`: the resolution says so (`suggested`).
    const slug = 'marrickville-nsw-australia';
    mocks.resolve.mockResolvedValue(suggestedResolution(slug));
    mocks.list.mockImplementation(async (query: { limit?: number }) => ({
      ...emptyList,
      count: query.limit === 1 ? 4 : 30,
    }));

    const result = await getJobsLocationPage({
      data: { ...page, locationSlug: slug },
    });

    // The API applies the place's own default distance.
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ location: slug, defaultRadius: true }),
      expect.anything(),
    );
    // Only on-site and hybrid jobs count toward indexing.
    expect(mocks.list).toHaveBeenCalledWith(
      {
        location: slug,
        remoteOption: ['on_site', 'hybrid'],
        offset: 0,
        limit: 1,
      },
      expect.anything(),
    );
    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)?.content).toBe('noindex, follow');
  });

  it('trails a suggested place under its ancestors, leaving an unlinked one out of the JSON-LD', async () => {
    const slug = 'marrickville-nsw-australia';
    mocks.resolve.mockResolvedValue({
      ...suggestedResolution(slug),
      ancestors: [
        {
          displayName: 'Australia',
          placeType: 'country',
          canonicalSlug: 'australia',
        },
        {
          displayName: 'New South Wales',
          placeType: 'region',
          canonicalSlug: null,
        },
        { displayName: 'Sydney', placeType: 'city', canonicalSlug: 'sydney' },
      ],
    });

    const result = await getJobsLocationPage({
      data: { ...page, locationSlug: slug },
    });

    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(result.breadcrumbTrail.slice(2)).toEqual([
      { name: 'Australia', href: '/jobs/locations/australia' },
      { name: 'New South Wales' },
      { name: 'Sydney', href: '/jobs/locations/sydney' },
      { name: 'Marrickville' },
    ]);
    const breadcrumbList = result.jsonLd.find(
      (entry) => entry['@type'] === 'BreadcrumbList',
    );
    expect(breadcrumbList?.itemListElement).toEqual([
      expect.objectContaining({ position: 1 }),
      expect.objectContaining({ position: 2 }),
      {
        '@type': 'ListItem',
        position: 3,
        name: 'Australia',
        item: `https://fixture.example${localizePath('/jobs/locations/australia')}`,
      },
      {
        '@type': 'ListItem',
        position: 4,
        name: 'Sydney',
        item: `https://fixture.example${localizePath('/jobs/locations/sydney')}`,
      },
      { '@type': 'ListItem', position: 5, name: 'Marrickville' },
    ]);
  });

  it('indexes a suggested place with 5 on-site or hybrid jobs', async () => {
    const slug = 'marrickville-nsw-australia';
    mocks.resolve.mockResolvedValue(suggestedResolution(slug));
    mocks.tree.mockRejectedValue(new Error('places unavailable'));
    mocks.list.mockImplementation(async (query: { limit?: number }) => ({
      ...emptyList,
      count: query.limit === 1 ? 5 : 30,
    }));

    const result = await getJobsLocationPage({
      data: { ...page, locationSlug: slug },
    });
    const chosen = await getJobsLocationPage({
      data: { ...page, locationSlug: slug, within: 25 },
    });

    if (result.kind !== 'ok' || chosen.kind !== 'ok') {
      throw new Error('expected listings');
    }
    expect(robots(result.head)).toBeUndefined();
    // A chosen distance stays noindexed and skips the count.
    expect(robots(chosen.head)?.content).toBe('noindex, follow');
    expect(
      mocks.list.mock.calls.filter(([query]) => query.limit === 1),
    ).toHaveLength(1);
  });

  it('noindexes a suggested place when its count read fails', async () => {
    const slug = 'marrickville-nsw-australia';
    mocks.resolve.mockResolvedValue(suggestedResolution(slug));
    mocks.list.mockImplementation(async (query: { limit?: number }) => {
      if (query.limit === 1) throw new Error('count unavailable');
      return { ...emptyList, count: 30 };
    });

    const result = await getJobsLocationPage({
      data: { ...page, locationSlug: slug },
    });

    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)?.content).toBe('noindex, follow');
  });

  it('reads no suggested-place count for a board place', async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'AU'));

    await getJobsLocationPage({ data: page });

    expect(
      mocks.list.mock.calls.filter(([query]) => query.limit === 1),
    ).toHaveLength(0);
  });

  it('noindexes a combination in a suggested place, whose exact read is widened', async () => {
    // The API widens a suggested place without `radius` to its default
    // distance, so the combination's in-place read finds nearby jobs.
    mocks.resolve.mockResolvedValue(
      suggestedResolution('marrickville-nsw-australia'),
    );
    mocks.list.mockResolvedValue({ ...emptyList, count: 8 });

    const category = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing' },
    });
    const skill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'react' },
    });

    if (category.kind !== 'ok' || skill.kind !== 'ok') {
      throw new Error('expected listings');
    }
    expect(robots(category.head)?.content).toBe('noindex, follow');
    expect(robots(skill.head)?.content).toBe('noindex, follow');
  });

  it('keeps the default distance indexable when the place directory is unreadable', async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));
    mocks.tree.mockRejectedValue(new Error('directory down'));

    const result = await getJobsLocationPage({ data: page });

    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(robots(result.head)).toBeUndefined();
  });
  it('starts the exact-place list without waiting for the place', async () => {
    let settle: (place: Place) => void = () => {};
    mocks.resolve.mockReturnValue(
      new Promise<Place>((resolve) => {
        settle = resolve;
      }),
    );

    const pending = getJobsLocationPage({ data: { ...page, within: 0 } });
    await vi.waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
    settle(resolution('city', 'US'));

    expect((await pending).kind).toBe('ok');
  });

  it("starts a cold place's default-distance list without waiting for the place", async () => {
    let settle: (place: Place) => void = () => {};
    mocks.resolve.mockReturnValue(
      new Promise<Place>((resolve) => {
        settle = resolve;
      }),
    );
    const pending = getJobsLocationPage({ data: page });
    await vi.waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
    expect(mocks.list.mock.calls[0]?.[0]).toMatchObject({
      defaultRadius: true,
    });
    settle(resolution('city', 'US'));

    expect((await pending).kind).toBe('ok');
  });

  it("reads a combination's own count only for its plain first page, once", async () => {
    mocks.resolve.mockResolvedValue(resolution('city', 'US'));
    const countReads = () =>
      mocks.list.mock.calls.filter(([query]) => query.limit === 1).length;

    await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing' },
    });
    await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing' },
    });
    await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing', offset: 24 },
    });
    await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'nursing', remoteOption: 'remote' },
    });

    expect(countReads()).toBe(1);
  });
});

describe('location listing read order on a cold slug', () => {
  it('starts the job list, breadcrumb tree and keyword resolve before the place resolves', async () => {
    let settlePlace: (place: Place) => void = () => undefined;
    const pendingPlace = new Promise<Place>((resolve) => {
      settlePlace = resolve;
    });
    const category = { ...resolution('city', 'AU'), type: 'category' };
    mocks.resolve.mockImplementation((slug: string) =>
      slug === 'fixture-place' ? pendingPlace : Promise.resolve(category),
    );

    const rendering = getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'fixture-category' },
    });
    await Promise.resolve();

    // Only the in-place count needs the place (whether it widens).
    expect(mocks.tree).toHaveBeenCalledTimes(1);
    expect(mocks.resolve).toHaveBeenCalledWith(
      'fixture-category',
      expect.anything(),
    );
    await vi.waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ defaultRadius: true }),
      expect.anything(),
    );

    settlePlace(resolution('city', 'AU'));
    await rendering;
    // Then the in-place count for the widened city.
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 1 }),
      expect.anything(),
    );
  });
});

describe('combination canonical from the API', () => {
  function canonicalHref(
    result: Awaited<ReturnType<typeof getJobsLocationCategoryPage>>,
  ) {
    if (result.kind !== 'ok') throw new Error('expected a listing');
    return result.head.links;
  }

  it('canonicalises a country + category page to the plain category page the API names', async () => {
    mocks.resolve.mockResolvedValue(resolution('country', 'NL'));
    mocks.list.mockResolvedValue({
      ...emptyList,
      count: MIN_JOBS_PER_INDEXED_PAGE,
      canonicalPath: '/jobs/ai-engineer',
    });

    const result = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'ai-engineer' },
    });

    expect(canonicalHref(result)).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/jobs/ai-engineer')}`,
      },
    ]);
    if (result.kind !== 'ok') throw new Error('expected a listing');
    // The page stays live and indexable: only the canonical moves.
    expect(robots(result.head)).toBeUndefined();
  });

  it('canonicalises a country + skill page to the plain skill page the API names', async () => {
    mocks.resolve.mockResolvedValue(resolution('country', 'NL'));
    mocks.list.mockResolvedValue({
      ...emptyList,
      canonicalPath: '/jobs/skills/python',
    });

    const result = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'python' },
    });

    if (result.kind !== 'ok') throw new Error('expected a listing');
    expect(result.head.links).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/jobs/skills/python')}`,
      },
    ]);
  });

  it('stays self-canonical when the API names no canonical', async () => {
    mocks.resolve.mockResolvedValue(resolution('country', 'NL'));

    const result = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'ai-engineer' },
    });

    expect(canonicalHref(result)).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/jobs/locations/fixture-place/ai-engineer')}`,
      },
    ]);
  });
});

describe('canonical from the consolidation map', () => {
  const href = (path: string) => [
    {
      rel: 'canonical',
      href: `https://fixture.example${localizePath(path)}`,
    },
  ];

  it('names the page a place duplicates on its bare and combination pages', async () => {
    mocks.context.mockResolvedValue({
      name: 'Fixture',
      language: 'en',
      jobLandingConsolidation: { places: { 'fixture-place': 'fixture-city' } },
    });
    mocks.resolve.mockResolvedValue(resolution('region', 'NL'));

    const bare = await getJobsLocationPage({ data: page });
    const category = await getJobsLocationCategoryPage({
      data: { ...page, categorySlug: 'ai-engineer' },
    });
    const skill = await getJobsLocationSkillPage({
      data: { ...page, skillSlug: 'python' },
    });
    if (bare.kind !== 'ok' || category.kind !== 'ok' || skill.kind !== 'ok') {
      throw new Error('expected listings');
    }
    expect(bare.head.links).toEqual(href('/jobs/locations/fixture-city'));
    expect(category.head.links).toEqual(
      href('/jobs/locations/fixture-city/ai-engineer'),
    );
    expect(skill.head.links).toEqual(
      href('/jobs/locations/fixture-city/skills/python'),
    );
  });

  it('names a wider area that folds into the page after the place', async () => {
    mocks.context.mockResolvedValue({
      name: 'Fixture',
      language: 'en',
      jobLandingConsolidation: {
        places: { 'fixture-region': 'fixture-place' },
      },
    });
    mocks.tree.mockResolvedValue({
      data: [
        {
          id: 'region',
          parentId: null,
          slug: 'fixture-region',
          canonicalSlug: 'fixture-region',
          displayName: 'Fixture Region',
          jobCount: 3,
        },
        {
          id: 'place',
          parentId: 'region',
          slug: 'fixture-place',
          canonicalSlug: 'fixture-place',
          displayName: 'Fixture Place',
          jobCount: 3,
        },
      ],
    });
    mocks.resolve.mockResolvedValue(resolution('city', 'NL'));

    const bare = await getJobsLocationPage({ data: page });
    if (bare.kind !== 'ok') throw new Error('expected a listing');
    expect(bare.headingPlace.displayName).toBe('Fixture Place, Fixture Region');
    expect(documentTitle(bare.head)).toContain('Fixture Place, Fixture Region');
  });
});
