import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<typeof import('@tanstack/react-start')>()),
  createServerFn: () => {
    const builder = {
      validator: () => builder,
      middleware: () => builder,
      handler:
        <TData, TResult>(
          handler: (input: { data: TData; context: object }) => TResult,
        ) =>
        (input: { data: TData }) =>
          handler({ ...input, context: {} }),
    };
    return builder;
  },
}));
vi.mock('../lib/board-access-middleware', () => ({
  boardAccessMiddleware: {},
}));
vi.mock('./board-access', () => ({
  gatedRead: <TResult>(
    _context: Record<string, never>,
    read: (headers: Record<string, string>) => TResult,
  ) => read({}),
}));
vi.mock('../lib/board-context-cache', () => ({
  readBoardContext: async () => ({ name: 'Fixture board', language: 'en' }),
}));
vi.mock('../lib/public-origin', () => ({
  readPublicOrigin: async () => 'https://fixture.example',
}));

const api = vi.hoisted(() => ({
  titleRetrieve: vi.fn(),
  skillRetrieve: vi.fn(),
  titlesList: vi.fn(),
  skillsList: vi.fn(),
  locationsList: vi.fn(),
  locationRetrieve: vi.fn(),
  companiesList: vi.fn(),
}));
vi.mock('../lib/board', () => ({
  getBoard: () => ({
    salaries: {
      titles: { retrieve: api.titleRetrieve, list: api.titlesList },
      skills: { retrieve: api.skillRetrieve, list: api.skillsList },
      locations: {
        list: api.locationsList,
        retrieve: api.locationRetrieve,
      },
      companies: { list: api.companiesList },
    },
    // The title page's role jobs link: no category for these fixtures.
    taxonomy: {
      categories: {
        resolve: async () => {
          const { BoardApiError } = await import('@cavuno/board');
          throw new BoardApiError({
            status: 404,
            code: 'not_found',
            message: 'Not found',
            raw: undefined,
          });
        },
      },
    },
  }),
}));
vi.mock('../lib/data-source.server', () => ({
  getDataSource: () => 'board',
}));

import { salaryTitleInLocationPath } from '../board/salary-view-model';
import { selfUrl } from '../lib/self-url';
import {
  getLocationSalaryPage,
  getSalaryHubPage,
  getSalaryTitlesIndexPage,
  getSkillSalaryPage,
  getTitleSalaryPage,
} from './salary-pages';

const noindexMeta = { name: 'robots', content: 'noindex, follow' };

function overall(jobCount: number) {
  return {
    avgMin: 90_000,
    avgMax: 120_000,
    medianMin: 95_000,
    medianMax: 115_000,
    p25Min: 80_000,
    p75Max: 130_000,
    jobCount,
  };
}

function titleSalary(jobCount: number, extra: { indexable?: boolean } = {}) {
  return {
    object: 'title_salary_detail',
    sourceSlug: 'fixture-title',
    canonicalSlug: 'fixture-title',
    categoryName: 'Fixture title',
    overallSalary: overall(jobCount),
    bySeniority: [],
    topCompanies: [],
    topLocations: [],
    topSkills: [],
    relatedTitles: [],
    currency: 'USD',
    ...extra,
  };
}

function skillSalary(extra: { indexable?: boolean } = {}) {
  return {
    object: 'skill_salary_detail',
    sourceSlug: 'fixture-skill',
    canonicalSlug: 'fixture-skill',
    skillName: 'Fixture skill',
    overallSalary: overall(2),
    bySeniority: [],
    topCompanies: [],
    topLocations: [],
    topTitles: [],
    relatedSkills: [],
    currency: 'USD',
    ...extra,
  };
}

function titleItem(slug: string, extra: { indexable?: boolean } = {}) {
  return {
    object: 'salary_title',
    slug,
    name: slug,
    avgSalaryMin: 1,
    avgSalaryMax: 2,
    p25SalaryMin: 1,
    p75SalaryMax: 2,
    jobCount: 1,
    currency: 'USD',
    ...extra,
  };
}

const list = <T>(data: T[]) => ({ object: 'list', data });

beforeEach(() => {
  api.titleRetrieve.mockReset();
  api.skillRetrieve.mockReset();
  api.titlesList.mockReset().mockResolvedValue(list([]));
  api.skillsList.mockReset().mockResolvedValue(list([]));
  api.locationsList.mockReset().mockResolvedValue(list([]));
  api.companiesList.mockReset().mockResolvedValue(list([]));
});

describe('salary detail page robots meta', () => {
  it('marks a skill page noindex when the API says it is not indexable', async () => {
    api.skillRetrieve.mockResolvedValue(skillSalary({ indexable: false }));
    const page = await getSkillSalaryPage({ data: { slug: 'fixture-skill' } });
    expect(page.head.meta).toContainEqual(noindexMeta);
  });

  it('marks a thin title page (3 jobs) noindex when the API says so', async () => {
    api.titleRetrieve.mockResolvedValue(titleSalary(3, { indexable: false }));
    const page = await getTitleSalaryPage({ data: { slug: 'fixture-title' } });
    expect(page.head.meta).toContainEqual(noindexMeta);
  });

  it('leaves an indexable title page (4 jobs) without a robots meta', async () => {
    api.titleRetrieve.mockResolvedValue(titleSalary(4, { indexable: true }));
    const page = await getTitleSalaryPage({ data: { slug: 'fixture-title' } });
    expect(page.head.meta).not.toContainEqual(
      expect.objectContaining({ name: 'robots' }),
    );
  });

  it('leaves a payload without the field indexable', async () => {
    api.titleRetrieve.mockResolvedValue(titleSalary(3));
    const page = await getTitleSalaryPage({ data: { slug: 'fixture-title' } });
    expect(page.head.meta).not.toContainEqual(
      expect.objectContaining({ name: 'robots' }),
    );
  });
});

describe('salary hub robots meta', () => {
  it('marks a hub noindex when none of its listed pages are indexable', async () => {
    api.titlesList.mockResolvedValue(
      list([
        titleItem('a', { indexable: false }),
        titleItem('b', { indexable: false }),
      ]),
    );
    const page = await getSalaryTitlesIndexPage();
    expect(page.head.meta).toContainEqual(noindexMeta);
  });

  it('keeps a hub indexable when one listed page is', async () => {
    api.titlesList.mockResolvedValue(
      list([titleItem('a', { indexable: false }), titleItem('b')]),
    );
    const page = await getSalaryTitlesIndexPage();
    expect(page.head.meta).not.toContainEqual(
      expect.objectContaining({ name: 'robots' }),
    );
  });

  it('lists only indexable titles in the titles index structured data', async () => {
    api.titlesList.mockResolvedValue(
      list([titleItem('thin', { indexable: false }), titleItem('ranked')]),
    );
    const page = await getSalaryTitlesIndexPage();
    // Slugs only: the salary path segment is localized per board language.
    const ld = JSON.stringify(page.jsonLd);
    expect(ld).toContain('/ranked"');
    expect(ld).not.toContain('/thin"');
  });

  it('keeps the root hub indexable when any list it loads has an indexable item', async () => {
    api.titlesList.mockResolvedValue(
      list([titleItem('a', { indexable: false })]),
    );
    api.skillsList.mockResolvedValue(
      list([{ object: 'salary_skill', slug: 's', indexable: true }]),
    );
    const page = await getSalaryHubPage();
    expect(page.head.meta).not.toContainEqual(
      expect.objectContaining({ name: 'robots' }),
    );
  });

  it('marks the root hub noindex when no list has an indexable item', async () => {
    api.titlesList.mockResolvedValue(
      list([titleItem('a', { indexable: false })]),
    );
    const page = await getSalaryHubPage();
    expect(page.head.meta).toContainEqual(noindexMeta);
  });
});

describe('location salary page structured data', () => {
  function titleRow(categorySlug: string, indexable: boolean) {
    return {
      categorySlug,
      categoryName: categorySlug,
      avgSalaryMin: 90_000,
      avgSalaryMax: 120_000,
      jobCount: 12,
      indexable,
    };
  }

  it('lists only indexable top titles, at the title-in-city page on a city', async () => {
    api.locationRetrieve.mockResolvedValue({
      object: 'location_salary_detail',
      sourceSlug: 'fixture-city',
      canonicalSlug: 'fixture-city',
      placeName: 'Fixture city',
      adminLevel: 'city',
      overallSalary: overall(20),
      childLocations: [],
      childLocationsByRegion: [],
      siblingLocations: [],
      topCategories: [titleRow('title-in', true), titleRow('title-out', false)],
      topSkills: [],
      currency: 'USD',
      indexable: true,
    });
    const page = await getLocationSalaryPage({
      data: { slug: 'fixture-city' },
    });
    const jsonLd = JSON.stringify(page.jsonLd);
    expect(jsonLd).toContain(
      selfUrl(
        'https://fixture.example',
        salaryTitleInLocationPath('title-in', 'fixture-city'),
      ),
    );
    expect(jsonLd).not.toContain('title-out');
  });
});
