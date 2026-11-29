import { BoardApiError } from '@cavuno/board';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createJobDetailLoader,
  type JobDetailLoaderDependencies,
} from './-job-detail-loader';
import { applicationFixture, publicJobFixture } from './-route-test-fixtures';

import type { PublicJobCard } from '@cavuno/board';

const getJobDetailPage =
  vi.fn<JobDetailLoaderDependencies['getJobDetailPage']>();
const getSessionUser = vi.fn<JobDetailLoaderDependencies['getSessionUser']>();
const getSimilarJobs = vi.fn<JobDetailLoaderDependencies['getSimilarJobs']>();
const myApplicationForJob =
  vi.fn<JobDetailLoaderDependencies['myApplicationForJob']>();
const resolveRedirect = vi.fn<JobDetailLoaderDependencies['resolveRedirect']>();
const dependencies: JobDetailLoaderDependencies = {
  getJobDetailPage,
  getSessionUser,
  getSimilarJobs,
  myApplicationForJob,
  resolveRedirect,
};
const loadJobDetail = createJobDetailLoader(dependencies);

function jobDetailLoaderInput() {
  return {
    params: { companySlug: 'acme', jobSlug: 'platform-engineer' },
    location: { publicHref: '/companies/acme/jobs/platform-engineer' },
  };
}

function jobDetailPageFixture(
  overrides: Partial<
    Awaited<ReturnType<JobDetailLoaderDependencies['getJobDetailPage']>>
  > = {},
) {
  return {
    job: publicJobFixture('platform-engineer'),
    companySummary: null,
    companyMembershipPlanName: null,
    companySalariesIndexable: false,
    seo: {
      origin: 'https://board.example',
      boardName: 'Board',
      language: 'en',
    },
    head: { meta: [], links: [] },
    jsonLd: [],
    breadcrumbTrail: [
      { name: 'Home', href: '/' },
      { name: 'Jobs', href: '/jobs' },
      { name: 'Acme', href: '/companies/acme' },
      { name: 'Platform Engineer' },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  const similarJobs: PublicJobCard[] = [];
  getJobDetailPage.mockReset();
  getSessionUser.mockReset();
  getSimilarJobs.mockReset();
  myApplicationForJob.mockReset();
  resolveRedirect.mockReset();
  getJobDetailPage.mockResolvedValue(jobDetailPageFixture());
  getSessionUser.mockResolvedValue({
    id: 'user-1',
    object: 'board_user',
    role: 'candidate',
    email: 'candidate@example.com',
    displayName: null,
    emailVerified: true,
    hasPassword: true,
  });
  getSimilarJobs.mockResolvedValue({
    object: 'list',
    url: '/v1/jobs/similar',
    data: similarJobs,
    hasMore: false,
    nextCursor: null,
  });
  myApplicationForJob.mockResolvedValue(applicationFixture());
});

describe('full job application state', () => {
  it('forwards the page breadcrumbTrail so the shell can override the URL trail', async () => {
    const data = await loadJobDetail(jobDetailLoaderInput());

    expect(data.breadcrumbTrail).toEqual([
      { name: 'Home', href: '/' },
      { name: 'Jobs', href: '/jobs' },
      { name: 'Acme', href: '/companies/acme' },
      { name: 'Platform Engineer' },
    ]);
  });

  it('loads prior application state for a verified returning candidate', async () => {
    const data = await loadJobDetail(jobDetailLoaderInput());

    expect(myApplicationForJob).toHaveBeenCalledWith({
      data: { jobSlug: 'platform-engineer' },
    });
    expect(data).toMatchObject({ applicationState: 'applied' });
  });

  it('does not request private application state for an unverified viewer', async () => {
    getSessionUser.mockResolvedValue({
      id: 'user-1',
      object: 'board_user',
      role: 'candidate',
      email: 'candidate@example.com',
      displayName: null,
      emailVerified: false,
      hasPassword: true,
    });

    const data = await loadJobDetail(jobDetailLoaderInput());

    expect(myApplicationForJob).not.toHaveBeenCalled();
    expect(data).toMatchObject({ applicationState: 'not-requested' });
  });

  it('keeps a valid public job available when private application state fails', async () => {
    myApplicationForJob.mockRejectedValue(
      new Error('Private state unavailable'),
    );

    const data = await loadJobDetail(jobDetailLoaderInput());

    expect(data).toMatchObject({
      job: { slug: 'platform-engineer' },
      applicationState: 'unknown',
    });
  });
});

describe('company salaries link verdict', () => {
  it('links company salaries only when the company has a salary sample', async () => {
    expect(await loadJobDetail(jobDetailLoaderInput())).toMatchObject({
      companySalariesIndexable: false,
    });
    expect(getJobDetailPage).toHaveBeenCalledWith({
      data: { jobSlug: 'platform-engineer', companySlug: 'acme' },
    });

    getJobDetailPage.mockResolvedValue(
      jobDetailPageFixture({ companySalariesIndexable: true }),
    );
    expect(await loadJobDetail(jobDetailLoaderInput())).toMatchObject({
      companySalariesIndexable: true,
    });
  });
});

describe('a missing job', () => {
  it('308s to the managed redirect for the localized URL', async () => {
    getJobDetailPage.mockRejectedValue(
      new BoardApiError({
        status: 404,
        code: 'not_found',
        message: 'Not found',
        raw: undefined,
      }),
    );
    resolveRedirect.mockResolvedValue({
      object: 'redirect_resolution',
      path: '/bedrijven/acme/vacatures/oud',
      target: '/vacatures',
    });

    const result = loadJobDetail({
      ...jobDetailLoaderInput(),
      location: { publicHref: '/bedrijven/acme/vacatures/oud' },
    });

    await expect(result).rejects.toMatchObject({
      options: { href: '/vacatures', statusCode: 308 },
    });
    expect(resolveRedirect).toHaveBeenCalledWith({
      data: { path: '/bedrijven/acme/vacatures/oud' },
    });
  });

  it('does not look up a managed redirect for a job that renders', async () => {
    await loadJobDetail(jobDetailLoaderInput());

    expect(resolveRedirect).not.toHaveBeenCalled();
  });
});
