import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  retrieve: vi.fn(),
  list: vi.fn(),
  search: vi.fn(),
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
vi.mock('./board-access', () => ({
  gatedRead: <TResult>(
    _context: Record<string, never>,
    read: (headers: Record<string, string>) => TResult,
  ) => read({}),
}));
vi.mock('../lib/board', () => ({
  getBoard: () => ({
    companies: { retrieve: mocks.retrieve },
    jobs: { list: mocks.list, search: mocks.search },
  }),
}));

import { COMPANY_JOBS_PREVIEW_COUNT } from '../board/company-jobs-preview';
import { getCompanyJobsPage } from './companies-pages';

import { localizePath } from '@/lib/localized-path';

function companyWith(publishedJobCount: number) {
  return {
    id: 'co_1',
    slug: 'acme',
    name: 'Acme',
    publishedJobCount,
    salarySampleCount: 0,
    links: { public: 'https://fixture.example/companies/acme' },
  };
}

function listWith(count: number) {
  return {
    object: 'list',
    url: '/v1/jobs',
    data: [],
    hasMore: false,
    nextCursor: null,
    count,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ name: 'Fixture', language: 'en' });
  mocks.list.mockResolvedValue(listWith(0));
  mocks.search.mockResolvedValue({ ...listWith(0), object: 'search_result' });
});

describe('getCompanyJobsPage — small-company deferral to company overview', () => {
  it('redirects unfiltered hits to the company overview for 0..COMPANY_JOBS_PREVIEW_COUNT jobs', async () => {
    for (const count of [0, 3, COMPANY_JOBS_PREVIEW_COUNT]) {
      mocks.retrieve.mockResolvedValue(companyWith(count));
      mocks.list.mockResolvedValue(listWith(count));

      const result = await getCompanyJobsPage({
        data: { companySlug: 'acme', offset: 0, limit: 20 },
      });

      expect(result).toEqual({ kind: 'redirect', companySlug: 'acme' });
    }
  });

  it('renders an indexable self-canonical page above COMPANY_JOBS_PREVIEW_COUNT jobs', async () => {
    const count = COMPANY_JOBS_PREVIEW_COUNT + 1;
    mocks.retrieve.mockResolvedValue(companyWith(count));
    mocks.list.mockResolvedValue(listWith(count));

    const result = await getCompanyJobsPage({
      data: { companySlug: 'acme', offset: 0, limit: 20 },
    });

    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') throw new Error('expected ok');
    expect(result.head.links).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/companies/acme/jobs')}`,
      },
    ]);
    expect(
      result.head.meta.find((m) => 'name' in m && m.name === 'robots'),
    ).toBeUndefined();
  });

  it('keeps filtered hits renderable for small companies, noindexed and canonical to the overview', async () => {
    mocks.retrieve.mockResolvedValue(companyWith(3));
    mocks.search.mockResolvedValue({ ...listWith(1), object: 'search_result' });

    const result = await getCompanyJobsPage({
      data: { companySlug: 'acme', q: 'engineer', offset: 0, limit: 20 },
    });

    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') throw new Error('expected ok');
    expect(result.head.links).toEqual([
      {
        rel: 'canonical',
        href: `https://fixture.example${localizePath('/companies/acme')}`,
      },
    ]);
    expect(
      result.head.meta.find((m) => 'name' in m && m.name === 'robots'),
    ).toEqual({ name: 'robots', content: 'noindex, follow' });
  });
});
