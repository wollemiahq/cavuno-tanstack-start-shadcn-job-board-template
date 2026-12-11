import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  companyRetrieve: vi.fn(),
  talentRetrieve: vi.fn(),
  helpArticleRetrieve: vi.fn(),
  titleSalaryRetrieve: vi.fn(),
  readBoardContext: vi.fn(),
  readPublicOrigin: vi.fn(),
  ogImageSrc: vi.fn(),
  loadOgFont: vi.fn(),
  renderOgPng: vi.fn(),
}));

vi.mock('../lib/board', () => ({
  getBoard: () => ({
    companies: { retrieve: mocks.companyRetrieve },
    talent: { retrieve: mocks.talentRetrieve },
    help: { articles: { retrieve: mocks.helpArticleRetrieve } },
    salaries: { titles: { retrieve: mocks.titleSalaryRetrieve } },
  }),
}));
vi.mock('../lib/board-context-cache', () => ({
  readBoardContext: mocks.readBoardContext,
}));
vi.mock('../lib/public-origin', () => ({
  readPublicOrigin: mocks.readPublicOrigin,
}));
vi.mock('../lib/og-image', () => ({
  ogImageSrc: mocks.ogImageSrc,
}));
vi.mock('../lib/og-font', () => ({
  loadOgFont: mocks.loadOgFont,
  ogFontStack: (font: { name: string }) => `'${font.name}'`,
}));
vi.mock('../lib/og-render', () => ({
  renderOgPng: mocks.renderOgPng,
}));

import {
  SHED_RETRY_AFTER_SECONDS,
  serveShedAware,
} from '../lib/board-api-shed.server';
import { baseLocale } from '../paraglide/runtime';
import { Route as CompanyOgRoute } from './companies.$companySlug.og';
import { Route as HelpArticleOgRoute } from './help.articles.$helpArticleSlug.og';
import { Route as ProfileOgRoute } from './p.$handle.og';
import { Route as TitleSalaryOgRoute } from './salaries.titles.$slug.og';

function callGet<
  TParams extends Record<string, string>,
  TPathname extends string,
>(
  route: {
    options: {
      server?: {
        handlers?: unknown;
      };
    };
  },
  url: string,
  params: TParams,
  pathname: TPathname,
): Promise<Response> {
  // SAFETY: every OG route module defines a GET handler matching TanStack Start's
  // server route handler contract.
  const handlers = route.options.server?.handlers as
    | {
        GET?: (input: {
          context: undefined;
          request: Request;
          params: TParams;
          pathname: TPathname;
          next: () => never;
        }) => Promise<Response> | Response;
      }
    | undefined;
  const get = handlers?.GET;
  if (!get) throw new Error(`missing GET handler for ${url}`);
  return Promise.resolve(
    get({
      context: undefined,
      request: new Request(url),
      params,
      pathname,
      next: () => {
        throw new Error('OG handler must not defer');
      },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readBoardContext.mockResolvedValue({
    name: 'Fixture Board',
    language: baseLocale,
    logoUrl: 'https://assets.example.com/board.png',
  });
  mocks.readPublicOrigin.mockResolvedValue('https://jobs.fixture.example');
  mocks.ogImageSrc.mockImplementation(
    async (url: string | null | undefined) => url ?? null,
  );
  mocks.loadOgFont.mockResolvedValue({
    name: 'Inter',
    data: new ArrayBuffer(8),
    language: baseLocale,
  });
  mocks.renderOgPng.mockResolvedValue(
    new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    }),
  );
});

describe('entity OG routes', () => {
  it('renders a company share card on /companies/$companySlug/og', async () => {
    mocks.companyRetrieve.mockResolvedValue({
      name: 'Acme Robotics',
      logoUrl: 'https://assets.example.com/acme.png',
      summary: 'Robots for everyone.',
      publishedJobCount: 5,
      markets: [
        {
          name: 'Robotics',
          slug: 'robotics',
          canonicalSlug: 'robotics',
          displayName: 'Robotics',
        },
      ],
    });

    const response = await callGet(
      CompanyOgRoute,
      'https://jobs.fixture.example/companies/acme/og',
      { companySlug: 'acme' },
      '/companies/$companySlug/og',
    );

    expect(response.status).toBe(200);
    const html = String(mocks.renderOgPng.mock.calls[0]?.[0] ?? '');
    expect(html).toContain('Acme Robotics');
    expect(html).toContain('https://assets.example.com/acme.png');
    expect(html).toContain('Robotics');
  });

  it('renders a salary share card on /salaries/titles/$slug/og', async () => {
    mocks.titleSalaryRetrieve.mockResolvedValue({
      categoryName: 'Robotics Engineer',
      currency: 'USD',
      overallSalary: { avgMin: 140000, avgMax: 185000, jobCount: 12 },
    });

    const response = await callGet(
      TitleSalaryOgRoute,
      'https://jobs.fixture.example/salaries/titles/robotics-engineer/og',
      { slug: 'robotics-engineer' },
      '/salaries/titles/$slug/og',
    );

    expect(response.status).toBe(200);
    const html = String(mocks.renderOgPng.mock.calls[0]?.[0] ?? '');
    expect(html).toContain('Robotics Engineer');
    expect(html).toContain('140');
    expect(html).toContain('185');
  });

  it('renders a public candidate profile card on /p/$handle/og', async () => {
    mocks.talentRetrieve.mockResolvedValue({
      id: 'cand_1',
      handle: 'jane-doe',
      displayName: 'Jane Doe',
      avatarUrl: 'https://assets.example.com/jane.png',
      headline: 'Staff Engineer',
      bio: 'Builds reliable systems.',
      location: 'Melbourne',
      skills: [{ name: 'TypeScript' }],
      education: [],
    });

    const response = await callGet(
      ProfileOgRoute,
      'https://jobs.fixture.example/p/jane-doe/og',
      { handle: 'jane-doe' },
      '/p/$handle/og',
    );

    expect(response.status).toBe(200);
    const html = String(mocks.renderOgPng.mock.calls[0]?.[0] ?? '');
    expect(html).toContain('Jane Doe');
    expect(html).toContain('Staff Engineer');
    expect(html).toContain('TypeScript');
  });

  it('returns 404 on /p/$handle/og for redacted or locked profiles', async () => {
    mocks.talentRetrieve.mockResolvedValue({
      id: 'cand_locked',
      handle: null,
      displayName: 'Jane D',
      avatarUrl: null,
      headline: null,
      bio: null,
      location: null,
      skills: [],
      education: [],
    });

    const response = await callGet(
      ProfileOgRoute,
      'https://jobs.fixture.example/p/cand_locked/og',
      { handle: 'cand_locked' },
      '/p/$handle/og',
    );

    expect(response.status).toBe(404);
    expect(mocks.renderOgPng).not.toHaveBeenCalled();
  });

  it('renders a help article card on /help/articles/$helpArticleSlug/og', async () => {
    mocks.helpArticleRetrieve.mockResolvedValue({
      title: 'How to post a job',
      summary: 'Step-by-step employer guide.',
      category: { title: 'Employers', slug: 'employers' },
      publishedAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-10T00:00:00Z',
    });

    const response = await callGet(
      HelpArticleOgRoute,
      'https://jobs.fixture.example/help/articles/how-to-post/og',
      { helpArticleSlug: 'how-to-post' },
      '/help/articles/$helpArticleSlug/og',
    );

    expect(response.status).toBe(200);
    const html = String(mocks.renderOgPng.mock.calls[0]?.[0] ?? '');
    expect(html).toContain('How to post a job');
    expect(html).toContain('Employers');
  });

  it('rethrows Board API shedding on entity OG routes as 503 with Retry-After', async () => {
    mocks.companyRetrieve.mockRejectedValue(
      Object.assign(new Error('rate_limited'), {
        name: 'BoardApiError',
        status: 429,
        code: 'rate_limited',
        requestId: 'req_test',
        raw: {},
      }),
    );

    const result = await serveShedAware(
      async () => ({
        response: await callGet(
          CompanyOgRoute,
          'https://jobs.fixture.example/companies/acme/og',
          { companySlug: 'acme' },
          '/companies/$companySlug/og',
        ),
      }),
      new Request('https://jobs.fixture.example/companies/acme/og'),
    );
    const response = result instanceof Response ? result : result.response;

    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe(
      String(SHED_RETRY_AFTER_SECONDS),
    );
  });
});
