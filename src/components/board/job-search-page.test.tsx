// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobSearchPage } from './job-search-page';

import { toJobCardVM } from '@/board/job-view-model';
import { m } from '@/paraglide/messages';
import type { PublicJobCard } from '@cavuno/board';

const job: PublicJobCard = {
  id: 'job-1',
  object: 'job_card',
  customFieldValues: {},
  slug: 'product-designer',
  title: 'Product designer',
  description: '<p>Own product discovery.</p>',
  publishedAt: null,
  employmentType: 'full_time',
  customEmploymentType: null,
  remoteOption: 'hybrid',
  remoteLocationLabel: null,
  remoteWorldwide: null,
  remoteWorkPermitCountryCodes: [],
  locationLabel: 'Sydney',
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryTimeframe: null,
  isFeatured: false,
  isSponsored: false,
  isConfidential: false,
  confidentialDisplayMode: 'anonymous',
  confidentialAgencyName: null,
  detailCompanySlug: 'acme',
  summary: null,
  company: { slug: 'acme', name: 'Acme', logoUrl: null, customFieldValues: {} },
  categories: [],
  skills: [],
  links: {
    public: 'https://jobs.example/companies/acme/jobs/product-designer',
  },
  remotePermits: [],
  distanceKm: null,
};

// The mapping seam now lives in the loader/pane, so the page takes resolved
// `JobCardVM[]`; the test maps the wire fixture the same way a route would.
const jobVm = toJobCardVM(job, 'en');

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
});

afterEach(cleanup);

describe('JobSearchPage — search results pattern', () => {
  it('leaves keyword and location search to the header and puts filters before the page heading', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={12}
          page={1}
          pageSize={20}
          filters={{ q: 'product designer' }}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          selectedJob="product-designer"
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={<p>Selected job details</p>}
        />
      ),
    });
    const jobRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/companies/$companySlug/jobs/$jobSlug',
      component: () => <p>Full job</p>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, jobRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    const { container } = render(<RouterProvider router={router} />);

    await screen.findByRole('main');
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: /location/i }),
    ).not.toBeInTheDocument();

    const filterBar = container.querySelector("[data-slot='jobs-filter-bar']");
    const heading = screen.getByRole('heading', {
      level: 1,
      name: m.jobSearch_resultsCount({ count: 12, countLabel: '12' }),
    });
    expect(filterBar).toBeInTheDocument();
    if (!filterBar) throw new Error('Expected the Jobs filter bar');
    expect(
      filterBar.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    const results = screen.getByRole('region', {
      name: m.jobSearch_resultsRegionLabel(),
    });
    const detail = screen.getByRole('region', {
      name: m.jobSearch_selectedJobRegionLabel(),
    });
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(
      within(results).getByRole('link', { name: /Product designer/i }),
    ).toHaveAttribute('href', '/companies/acme/jobs/product-designer');
    expect(detail).toHaveTextContent('Selected job details');
  });

  it('reports the page the loader actually served when ?page= is past the API window', async () => {
    // The loader clamps the offset to the last API-reachable page (500 at 20
    // a page), so the range label, the active page and Next must describe
    // page 500 — not the 600 in the URL.
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={12_000}
          page={600}
          pageSize={20}
          filters={{}}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          selectedJob={undefined}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/?page=600'] }),
    });
    render(<RouterProvider router={router} />);

    await screen.findByRole('main');
    expect(
      screen.getByText(
        m.jobSearch_resultsShowingRange({
          from: '9,981',
          to: '10,000',
          count: 12000,
          countLabel: '12,000',
        }),
      ),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', {
      name: m.pagination_ariaLabel(),
    });
    expect(within(nav).getByText('500').closest('a')).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      within(nav).getByRole('link', { name: m.pagination_nextPageLabel() }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('uses the full results canvas for a search with no matching jobs', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[]}
          count={0}
          page={1}
          pageSize={20}
          filters={{ q: 'no-such-role' }}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={<p>Unused detail pane</p>}
          startAd={{ label: 'Sponsored start', content: <p>Start creative</p> }}
          endAd={{ label: 'Sponsored end', content: <p>End creative</p> }}
        />
      ),
    });
    const jobsRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/jobs',
      component: () => null,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, jobsRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    const { container } = render(<RouterProvider router={router} />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: m.jobSearch_resultsCount({ count: 0, countLabel: '0' }),
      }),
    ).toBeVisible();
    expect(
      screen.getByText(m.jobSearch_noMatchingResultsHeading()),
    ).toBeVisible();
    expect(
      screen.getByRole('link', {
        name: m.jobSearch_resetFiltersAction(),
      }),
    ).toHaveAttribute('href', '/jobs');
    expect(
      container.querySelector("[data-slot='search-results-layout']"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('complementary', { name: 'Sponsored start' }),
    ).toHaveTextContent('Start creative');
    expect(
      screen.getByRole('complementary', { name: 'Sponsored end' }),
    ).toHaveTextContent('End creative');
    expect(
      screen.queryByRole('region', {
        name: m.jobSearch_selectedJobRegionLabel(),
      }),
    ).toBeNull();
    expect(screen.queryByText('Unused detail pane')).toBeNull();
  });

  it('treats an empty programmatic route as a no-match search with reset', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[]}
          count={0}
          page={1}
          pageSize={20}
          filters={{}}
          heading="0 React jobs"
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const jobsRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/jobs',
      component: () => null,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, jobsRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    render(<RouterProvider router={router} />);

    expect(
      await screen.findByText(m.jobSearch_noMatchingResultsHeading()),
    ).toBeVisible();
    expect(
      screen.getByRole('link', {
        name: m.jobSearch_resetFiltersAction(),
      }),
    ).toHaveAttribute('href', '/jobs');
  });

  it('surfaces withheld results in an owned alert without changing the access action', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={1}
          gatedCount={24}
          page={1}
          pageSize={20}
          filters={{}}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          selectedJob="product-designer"
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={<p>Selected job details</p>}
        />
      ),
    });
    const jobRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/companies/$companySlug/jobs/$jobSlug',
      component: () => <p>Full job</p>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, jobRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    render(<RouterProvider router={router} />);

    const alert = await screen.findByRole('alert', {
      name: m.jobSearch_unlockMoreLabel(),
    });
    expect(alert).toHaveAttribute('data-slot', 'alert');
    expect(alert).toHaveTextContent(
      m.jobSearch_gatedCountText({ count: '24' }),
    );
    // The unlock action links to the paywall and carries the originating path
    // as `returnTo`, so the buyer is returned here once the grant is confirmed.
    expect(
      within(alert).getByRole('link', {
        name: m.jobSearch_unlockMoreLabel(),
      }),
    ).toHaveAttribute('href', '/account/access?returnTo=%2F');
  });

  it('counts withheld jobs in the total and pages only the visible slice', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={30}
          gatedCount={357}
          page={1}
          pageSize={20}
          filters={{}}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    render(<RouterProvider router={router} />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: m.jobSearch_resultsCount({ count: 387, countLabel: '387' }),
      }),
    ).toBeVisible();
    expect(
      screen.getByText(
        m.jobSearch_resultsShowingRange({
          from: '1',
          to: '20',
          count: 387,
          countLabel: '387',
        }),
      ),
    ).toBeVisible();
    expect(
      screen.queryByText(m.jobSearch_gatedCountText({ count: '357' })),
    ).toBeNull();
    const nav = screen.getByRole('navigation', {
      name: m.pagination_ariaLabel(),
    });
    expect(within(nav).getByText('2')).toBeVisible();
    expect(within(nav).queryByText('3')).toBeNull();
  });

  it('shows the unlock prompt on the last preview page', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={30}
          gatedCount={357}
          page={2}
          pageSize={20}
          filters={{}}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    render(<RouterProvider router={router} />);

    expect(
      await screen.findByText(m.jobSearch_gatedCountText({ count: '357' })),
    ).toBeVisible();
    expect(
      screen.getByText(
        m.jobSearch_resultsShowingRange({
          from: '21',
          to: '30',
          count: 387,
          countLabel: '387',
        }),
      ),
    ).toBeVisible();
  });

  it('hides the unlock prompt on a page past the preview', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={30}
          gatedCount={357}
          page={3}
          pageSize={20}
          filters={{}}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    render(<RouterProvider router={router} />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: m.jobSearch_resultsCount({ count: 387, countLabel: '387' }),
      }),
    ).toBeVisible();
    expect(
      screen.queryByText(m.jobSearch_gatedCountText({ count: '357' })),
    ).toBeNull();
  });

  it('keeps the unlock prompt off an empty preview', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[]}
          count={0}
          gatedCount={5}
          page={1}
          pageSize={20}
          filters={{}}
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    render(<RouterProvider router={router} />);

    expect(
      await screen.findByText(m.jobSearch_initialEmptyText()),
    ).toBeVisible();
    expect(
      screen.queryByText(m.jobSearch_gatedCountText({ count: '5' })),
    ).toBeNull();
    expect(
      screen.queryByRole('link', { name: m.jobSearch_unlockMoreLabel() }),
    ).toBeNull();
  });

  it('renders the landing intro under the heading, above the results', async () => {
    const rootRoute = createRootRoute();
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <JobSearchPage
          jobs={[jobVm]}
          count={1}
          page={1}
          pageSize={20}
          filters={{}}
          heading="Fixture jobs"
          introHtml="<p>Fixture <strong>intro</strong>.</p>"
          language="en"
          viewer={null}
          onSaveJob={vi.fn(async () => {})}
          onFiltersChange={vi.fn()}
          onPageChange={vi.fn()}
          onSelectedJobReplace={vi.fn()}
          onSelectedJobPush={vi.fn()}
          detail={null}
        />
      ),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    const { container } = render(<RouterProvider router={router} />);

    const heading = await screen.findByRole('heading', { level: 1 });
    const intro = container.querySelector("[data-slot='listing-intro']");
    if (!intro) throw new Error('Expected the landing intro');
    expect(intro.querySelector('strong')).toHaveTextContent('intro');
    expect(
      heading.compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const result = screen.getByText(job.title);
    expect(
      intro.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
