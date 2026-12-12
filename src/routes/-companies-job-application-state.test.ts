import { BoardApiError } from '@cavuno/board';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createJobDetailLoader,
  type JobDetailLoaderDependencies,
} from './-job-detail-loader';
import { applicationFixture, publicJobFixture } from './-route-test-fixtures';

import { readJobDetailViewerState } from '@/server/job-detail-page';
import type { BoardUser, PublicJobCard } from '@cavuno/board';

const getJobDetailPage =
  vi.fn<JobDetailLoaderDependencies['getJobDetailPage']>();
const getSimilarJobs = vi.fn<JobDetailLoaderDependencies['getSimilarJobs']>();
const resolveRedirect = vi.fn<JobDetailLoaderDependencies['resolveRedirect']>();
const dependencies: JobDetailLoaderDependencies = {
  getJobDetailPage,
  getSimilarJobs,
  resolveRedirect,
};
const loadJobDetail = createJobDetailLoader(dependencies);

const verifiedUser: BoardUser = {
  id: 'user-1',
  object: 'board_user',
  role: 'candidate',
  email: 'candidate@example.com',
  displayName: null,
  emailVerified: true,
  hasPassword: true,
};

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
    user: verifiedUser,
    applicationState: 'applied' as const,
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
  getSimilarJobs.mockReset();
  resolveRedirect.mockReset();
  getJobDetailPage.mockResolvedValue(jobDetailPageFixture());
  getSimilarJobs.mockResolvedValue({
    object: 'list',
    url: '/v1/jobs/similar',
    data: similarJobs,
    hasMore: false,
    nextCursor: null,
  });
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

  it('forwards viewer and prior application state from the single page RPC', async () => {
    const data = await loadJobDetail(jobDetailLoaderInput());

    expect(data).toMatchObject({
      user: verifiedUser,
      applicationState: 'applied',
    });
  });

  it('loads prior application state for a verified returning candidate', async () => {
    const retrieveMe = vi.fn(async () => verifiedUser);
    const retrieveMyApplication = vi.fn(async () => applicationFixture());

    const result = await readJobDetailViewerState({
      hasSession: true,
      jobSlug: 'platform-engineer',
      readNativeApplicationsEnabled: async () => true,
      retrieveMe,
      retrieveMyApplication,
    });

    expect(retrieveMe).toHaveBeenCalledTimes(1);
    expect(retrieveMyApplication).toHaveBeenCalledWith('platform-engineer');
    expect(result).toEqual({ user: verifiedUser, applicationState: 'applied' });
  });

  it('does not request private application state for an anonymous or unverified viewer', async () => {
    const retrieveMe = vi.fn(async () => ({
      ...verifiedUser,
      emailVerified: false,
    }));
    const retrieveMyApplication = vi.fn(async () => applicationFixture());
    const readNativeApplicationsEnabled = async () => true;

    const anon = await readJobDetailViewerState({
      hasSession: false,
      jobSlug: 'platform-engineer',
      readNativeApplicationsEnabled,
      retrieveMe,
      retrieveMyApplication,
    });
    expect(retrieveMe).not.toHaveBeenCalled();
    expect(anon).toEqual({ user: null, applicationState: 'not-requested' });

    const unverified = await readJobDetailViewerState({
      hasSession: true,
      jobSlug: 'platform-engineer',
      readNativeApplicationsEnabled,
      retrieveMe,
      retrieveMyApplication,
    });
    expect(retrieveMyApplication).not.toHaveBeenCalled();
    expect(unverified).toMatchObject({ applicationState: 'not-requested' });
  });

  it('skips myApplication lookup when native applications are disabled', async () => {
    const retrieveMe = vi.fn(async () => verifiedUser);
    const retrieveMyApplication = vi.fn(async () => applicationFixture());

    const result = await readJobDetailViewerState({
      hasSession: true,
      jobSlug: 'platform-engineer',
      readNativeApplicationsEnabled: async () => false,
      retrieveMe,
      retrieveMyApplication,
    });

    expect(retrieveMyApplication).not.toHaveBeenCalled();
    expect(result).toEqual({
      user: verifiedUser,
      applicationState: 'not-applied',
    });
  });

  it('keeps a valid public job available when private application state fails', async () => {
    const result = await readJobDetailViewerState({
      hasSession: true,
      jobSlug: 'platform-engineer',
      readNativeApplicationsEnabled: async () => true,
      retrieveMe: async () => verifiedUser,
      retrieveMyApplication: async () => {
        throw new Error('Private state unavailable');
      },
    });

    expect(result).toEqual({
      user: verifiedUser,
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
