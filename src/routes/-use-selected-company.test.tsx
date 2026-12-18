// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearSelectedCompanyCache,
  prefetchSelectedCompany,
  useSelectedCompany,
  type SelectedCompanyDependencies,
} from './-use-selected-company';

import type { PublicCompanyDetail, PublicJobCard } from '@cavuno/board';

const getCompany = vi.fn<SelectedCompanyDependencies['getCompany']>();
const getCompanySalarySummary =
  vi.fn<SelectedCompanyDependencies['getCompanySalarySummary']>();
const listCompanyJobs = vi.fn<SelectedCompanyDependencies['listCompanyJobs']>();
const dependencies: SelectedCompanyDependencies = {
  getCompany,
  getCompanySalarySummary,
  listCompanyJobs,
};

type SelectedCompanyProps = { slug: string | undefined };

function company(slug: string): PublicCompanyDetail {
  return {
    id: `id-${slug}`,
    object: 'public_company',
    slug,
    name: slug,
    logoUrl: null,
    website: null,
    description: null,
    summary: null,
    jobCount: 1,
    publishedJobCount: 1,
    salarySampleCount: 1,
    membership: null,
    markets: [],
    customFieldValues: {},
    customFieldMedia: {},
    objectReferences: [],
    links: { public: `https://jobs.example/companies/${slug}` },
  };
}

function jobs(slug: string) {
  const job: PublicJobCard = {
    id: `job-${slug}`,
    object: 'job_card',
    customFieldValues: {},
    slug: `job-${slug}`,
    title: `${slug} job`,
    description: null,
    publishedAt: null,
    employmentType: null,
    customEmploymentType: null,
    remoteOption: null,
    remoteLocationLabel: null,
    remoteWorldwide: false,
    remoteWorkPermitCountryCodes: [],
    locationLabel: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryTimeframe: null,
    isFeatured: false,
    isSponsored: false,
    isConfidential: false,
    confidentialDisplayMode: 'anonymous',
    confidentialAgencyName: null,
    detailCompanySlug: slug,
    summary: null,
    company: { slug, name: slug, logoUrl: null, customFieldValues: {} },
    categories: [],
    skills: [],
    links: {
      public: `https://jobs.example/companies/${slug}/jobs/job-${slug}`,
    },
    remotePermits: [],
    distanceKm: null,
  };
  return {
    object: 'list' as const,
    url: `/v1/companies/${slug}/jobs`,
    data: [job],
    hasMore: false,
    nextCursor: null,
    count: 1,
  };
}

function salarySummary(slug: string) {
  return {
    overallSalary: {
      avgMin: 120_000,
      avgMax: 160_000,
      jobCount: slug === 'first-company' ? 4 : 8,
    },
    byCategory: [],
    currency: 'USD',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject: (reason?: Error) => void = () => {
    throw new Error('Deferred rejection was not initialized');
  };
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  clearSelectedCompanyCache(dependencies);
  getCompany.mockReset();
  listCompanyJobs.mockReset();
  getCompanySalarySummary.mockReset();
});
afterEach(cleanup);

describe('useSelectedCompany', () => {
  it('loads the URL-selected company and preserves the previous pane during transition', async () => {
    getCompany.mockResolvedValueOnce(company('first-company'));
    listCompanyJobs.mockResolvedValueOnce(jobs('first-company'));
    getCompanySalarySummary.mockResolvedValueOnce(
      salarySummary('first-company'),
    );
    const nextCompany = deferred<ReturnType<typeof company>>();
    getCompany.mockReturnValueOnce(nextCompany.promise);
    listCompanyJobs.mockResolvedValueOnce(jobs('second-company'));
    getCompanySalarySummary.mockResolvedValueOnce(
      salarySummary('second-company'),
    );

    const initialProps: SelectedCompanyProps = { slug: 'first-company' };
    const { result, rerender } = renderHook(
      ({ slug }: { slug: string | undefined }) =>
        useSelectedCompany(slug, dependencies),
      {
        initialProps,
      },
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.company?.slug).toBe('first-company');
    expect(result.current.jobs?.data[0]?.id).toBe('job-first-company');
    expect(result.current.salarySummary?.overallSalary?.jobCount).toBe(4);

    rerender({ slug: 'second-company' });
    await waitFor(() => expect(result.current.status).toBe('loading'));
    expect(result.current.company?.slug).toBe('first-company');
    expect(result.current.jobs?.data[0]?.id).toBe('job-first-company');
    expect(result.current.salarySummary?.overallSalary?.jobCount).toBe(4);

    await act(async () => nextCompany.resolve(company('second-company')));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.company?.slug).toBe('second-company');
    expect(result.current.jobs?.data[0]?.id).toBe('job-second-company');
    expect(result.current.salarySummary?.overallSalary?.jobCount).toBe(8);
    expect(listCompanyJobs).toHaveBeenNthCalledWith(2, {
      data: { companySlug: 'second-company', limit: 4 },
    });
    expect(getCompanySalarySummary).toHaveBeenNthCalledWith(2, {
      data: { companySlug: 'second-company' },
    });
  });

  it('exposes a recoverable error and retries the same selection', async () => {
    getCompany
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce(company('first-company'));
    listCompanyJobs.mockResolvedValue(jobs('first-company'));
    getCompanySalarySummary.mockResolvedValue(salarySummary('first-company'));

    const { result } = renderHook(() =>
      useSelectedCompany('first-company', dependencies),
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('Temporary outage');
    act(() => result.current.retry());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getCompany).toHaveBeenCalledTimes(2);
    expect(listCompanyJobs).toHaveBeenCalledTimes(2);
    // Attempt 1 failed inside getCompany, so gated salary lookup only ran on retry.
    expect(getCompanySalarySummary).toHaveBeenCalledTimes(1);
  });

  it('skips the salary summary RPC when the card reports zero salary samples', async () => {
    const zeroSalaryCompany = { ...company('no-salary'), salarySampleCount: 0 };
    getCompany.mockResolvedValueOnce(zeroSalaryCompany);
    listCompanyJobs.mockResolvedValueOnce(jobs('no-salary'));

    const { result } = renderHook(() =>
      useSelectedCompany('no-salary', dependencies, { hasSalaries: false }),
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.company?.slug).toBe('no-salary');
    expect(result.current.salarySummary).toEqual({
      overallSalary: null,
      byCategory: [],
      currency: null,
    });
    expect(getCompanySalarySummary).not.toHaveBeenCalled();
  });

  it('returns to idle without fetching when the detail pane has no selection', async () => {
    getCompany.mockResolvedValueOnce(company('first-company'));
    listCompanyJobs.mockResolvedValueOnce(jobs('first-company'));
    getCompanySalarySummary.mockResolvedValueOnce(
      salarySummary('first-company'),
    );

    const initialProps: SelectedCompanyProps = { slug: 'first-company' };

    const { result, rerender } = renderHook(
      ({ slug }: { slug: string | undefined }) =>
        useSelectedCompany(slug, dependencies),
      {
        initialProps,
      },
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ slug: undefined });

    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.company).toBeUndefined();
    expect(result.current.jobs).toBeUndefined();
    expect(result.current.salarySummary).toBeUndefined();
    expect(getCompany).toHaveBeenCalledTimes(1);
    expect(listCompanyJobs).toHaveBeenCalledTimes(1);
    expect(getCompanySalarySummary).toHaveBeenCalledTimes(1);
  });

  it('warms the cache via prefetchSelectedCompany and skips salary RPC when hasSalaries is false', async () => {
    const zeroSalaryCompany = { ...company('acme'), salarySampleCount: 0 };
    getCompany.mockResolvedValueOnce(zeroSalaryCompany);
    listCompanyJobs.mockResolvedValueOnce(jobs('acme'));

    prefetchSelectedCompany({
      companySlug: 'acme',
      hasSalaries: false,
      dependencies,
    });
    await waitFor(() => expect(getCompany).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    const { result } = renderHook(() =>
      useSelectedCompany('acme', dependencies, { hasSalaries: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.company?.slug).toBe('acme');
    expect(getCompany).toHaveBeenCalledTimes(1);
    expect(getCompanySalarySummary).not.toHaveBeenCalled();
  });

  it('discards an in-flight company prefetch if the cache is cleared before it resolves', async () => {
    const pendingCompany = deferred<ReturnType<typeof company>>();
    getCompany
      .mockReturnValueOnce(pendingCompany.promise)
      .mockResolvedValueOnce(company('acme'));
    listCompanyJobs.mockResolvedValue(jobs('acme'));
    getCompanySalarySummary.mockResolvedValue(salarySummary('acme'));

    prefetchSelectedCompany({
      companySlug: 'acme',
      hasSalaries: false,
      dependencies,
    });
    clearSelectedCompanyCache(dependencies);
    pendingCompany.resolve(company('acme'));
    await Promise.resolve();
    await Promise.resolve();

    const { result } = renderHook(() =>
      useSelectedCompany('acme', dependencies, { hasSalaries: false }),
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getCompany).toHaveBeenCalledTimes(2);
  });

  it('does not serve a hasSalaries:false cached entry when a caller requests salaries', async () => {
    getCompany.mockResolvedValue(company('acme'));
    listCompanyJobs.mockResolvedValue(jobs('acme'));
    getCompanySalarySummary.mockResolvedValue(salarySummary('acme'));

    prefetchSelectedCompany({
      companySlug: 'acme',
      hasSalaries: false,
      dependencies,
    });
    await waitFor(() => expect(getCompany).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    const { result } = renderHook(() =>
      useSelectedCompany('acme', dependencies, { hasSalaries: true }),
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getCompany).toHaveBeenCalledTimes(2);
    expect(getCompanySalarySummary).toHaveBeenCalledTimes(1);
    expect(result.current.salarySummary?.overallSalary?.jobCount).toBe(8);
  });
});
