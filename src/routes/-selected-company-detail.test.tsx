// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SelectedCompanyDetail } from './-selected-company-detail';

import { toOverallSalaryVM } from '@/board/salary-view-model';
import { m } from '@/paraglide/messages';
import type { PublicCompanyDetail, PublicJobCard } from '@cavuno/board';

const company = {
  id: 'company-1',
  object: 'public_company',
  slug: 'acme',
  name: 'Acme',
  logoUrl: null,
  website: 'https://acme.example',
  description: '<p>Builds rockets.</p>',
  summary: 'Builds rockets.',
  jobCount: 3,
  publishedJobCount: 3,
  salarySampleCount: 12,
  membership: null,
  markets: [
    {
      slug: 'technology',
      name: 'Technology',
      canonicalSlug: 'technology',
      displayName: 'Technology',
      indexable: true,
    },
  ],
  customFieldValues: {},
  customFieldMedia: {},
  objectReferences: [],
  links: { public: 'https://jobs.example/companies/acme' },
} satisfies PublicCompanyDetail;

const jobs = {
  object: 'list' as const,
  url: '/companies/acme/jobs',
  data: Array.from({ length: 5 }, (_, index): PublicJobCard => ({
    id: `job-${index + 1}`,
    object: 'job_card',
    customFieldValues: {},
    slug: `role-${index + 1}`,
    title: `Role ${index + 1}`,
    description: '<p>Build useful tools.</p>',
    publishedAt: null,
    employmentType: 'full_time',
    customEmploymentType: null,
    remoteOption: 'hybrid',
    remoteLocationLabel: null,
    remoteWorldwide: false,
    remoteWorkPermitCountryCodes: [],
    locationLabel: 'Sydney',
    salaryMin: 180_000,
    salaryMax: 240_000,
    salaryCurrency: 'USD',
    salaryTimeframe: 'year',
    isFeatured: false,
    isSponsored: false,
    isConfidential: false,
    confidentialDisplayMode: 'anonymous',
    confidentialAgencyName: null,
    detailCompanySlug: 'acme',
    summary: 'Build useful tools.',
    company: {
      slug: 'acme',
      name: 'Acme',
      logoUrl: null,
      customFieldValues: {},
    },
    categories: [
      {
        slug: 'engineering',
        name: 'Engineering',
        canonicalSlug: 'engineering',
        displayName: 'Engineering',
      },
    ],
    skills: [],
    links: {
      public: `https://jobs.example/companies/acme/jobs/role-${index + 1}`,
    },
    remotePermits: [],
    distanceKm: null,
  })),
  hasMore: false,
  nextCursor: null,
};

const salarySummary = {
  overallSalary: { avgMin: 180_000, avgMax: 240_000, jobCount: 12 },
  byCategory: [],
  currency: 'USD',
};

afterEach(cleanup);

/** The salary card's job-count line, worded by the same view model the card uses. */
function basedOnJobsText(jobCount: number) {
  const sample = toOverallSalaryVM(
    { avgMin: 180_000, avgMax: 240_000, jobCount },
    'en',
    'USD',
  ).stats.at(-1);
  return `${sample?.label} ${sample?.value}`;
}

function renderSelectedCompany(
  state: Parameters<typeof SelectedCompanyDetail>[0]['state'],
) {
  const rootRoute = createRootRoute();
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <SelectedCompanyDetail state={state} language="en" fieldLayout={[]} />
    ),
  });
  const companyJobsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/companies/$companySlug/jobs',
    component: () => <p>Company jobs</p>,
  });
  const companySalariesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/companies/$companySlug/salaries',
    component: () => <p>Company salaries</p>,
  });
  const companyJobRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/companies/$companySlug/jobs/$jobSlug',
    component: () => <p>Job detail</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      indexRoute,
      companyJobsRoute,
      companySalariesRoute,
      companyJobRoute,
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  return render(<RouterProvider router={router} />);
}

describe('SelectedCompanyDetail', () => {
  it('renders decision-complete actions only when the selected company is ready', async () => {
    const loading = renderSelectedCompany({
      status: 'loading',
      company,
      jobs,
      salarySummary,
      retry: vi.fn(),
    });

    expect(await screen.findByRole('status')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.queryByText('Acme')).toBeNull();
    expect(screen.queryByText('Builds rockets.')).toBeNull();
    expect(
      screen.queryByRole('link', {
        name: m.companySearch_viewCompanyLabel(),
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', {
        name: m.companySearch_viewJobsLabel(),
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', {
        name: m.companyDetail_viewSalariesLink(),
      }),
    ).not.toBeInTheDocument();

    loading.unmount();
    renderSelectedCompany({
      status: 'ready',
      company,
      jobs,
      salarySummary,
      retry: vi.fn(),
    });

    expect(
      screen.queryByRole('link', {
        name: m.companySearch_viewCompanyLabel(),
      }),
    ).toBeNull();
    expect(
      await screen.findByRole('link', {
        name: m.companySearch_viewJobsLabel(),
      }),
    ).toHaveAttribute('href', '/companies/acme/jobs');
    expect(
      screen.getAllByRole('link', {
        name: m.companyDetail_viewSalariesLink(),
      }),
    ).toHaveLength(2);
    expect(
      screen.getByRole('link', {
        name: m.home_viewAllJobsLabel(),
      }),
    ).toHaveAttribute('href', '/companies/acme/jobs');
    expect(
      screen.queryByRole('link', {
        name: m.companySearch_visitWebsiteLabel(),
      }),
    ).toBeNull();
    expect(screen.getByRole('link', { name: 'acme.example' })).toHaveAttribute(
      'href',
      'https://acme.example',
    );
    expect(screen.getByRole('link', { name: 'Role 1' })).toHaveAttribute(
      'href',
      '/companies/acme/jobs/role-1',
    );
    expect(screen.getByRole('link', { name: 'Role 4' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Role 5' })).toBeNull();
    expect(screen.getByText(basedOnJobsText(12))).toBeVisible();
  });

  it('uses real category salary data when an overall salary is unavailable', async () => {
    renderSelectedCompany({
      status: 'ready',
      company,
      jobs: { ...jobs, data: [] },
      salarySummary: {
        overallSalary: null,
        byCategory: [
          {
            categorySlug: 'engineering',
            categoryName: 'Engineering',
            avgSalaryMin: 120_000,
            avgSalaryMax: 160_000,
            jobCount: 5,
            indexable: true,
          },
        ],
        currency: 'USD',
      },
      retry: vi.fn(),
    });

    expect(
      await screen.findAllByRole('link', {
        name: m.companyDetail_viewSalariesLink(),
      }),
    ).toHaveLength(2);
    expect(
      screen.queryByRole('link', {
        name: m.companySearch_viewJobsLabel(),
      }),
    ).toBeNull();
    expect(screen.getByText('Engineering')).toBeVisible();
    expect(screen.getByText(basedOnJobsText(5))).toBeVisible();
  });
});
