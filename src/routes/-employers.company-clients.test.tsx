// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CompanyClientsPageView,
  type CompanyClientsActions,
  type CompanyClientsPageData,
} from './-employers.company-clients';

import { m } from '@/paraglide/messages';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function makeData(
  overrides: Partial<CompanyClientsPageData> = {},
): CompanyClientsPageData {
  return {
    slug: 'jobelephant',
    company: {
      id: 'agency-1',
      name: 'JobElephant',
      slug: 'jobelephant',
      website: 'https://jobelephant.com',
      logoUrl: null,
      accountType: 'recruitment_agency',
      agencyApprovalStatus: 'approved',
      agencyClientPolicy: 'approved_clients_only',
    },
    clients: [
      {
        id: 'access-1',
        object: 'agency_client_access',
        status: 'approved',
        note: null,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
        client: {
          id: 'client-1',
          name: 'Ford Foundation',
          slug: 'ford-foundation',
          website: 'https://fordfoundation.org',
          logoUrl: null,
          isClaimed: false,
        },
      },
      {
        id: 'access-2',
        object: 'agency_client_access',
        status: 'pending',
        note: null,
        createdAt: '2026-07-02T00:00:00.000Z',
        updatedAt: '2026-07-02T00:00:00.000Z',
        client: {
          id: 'client-2',
          name: 'Gates Foundation',
          slug: 'gates-foundation',
          website: null,
          logoUrl: null,
          isClaimed: false,
        },
      },
    ],
    seo: {
      boardName: 'Philanthropy Jobs',
      language: 'en',
      origin: 'https://jobs.example',
    },
    ...overrides,
  };
}

function makeActions(): CompanyClientsActions {
  return {
    searchAgencyClients: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        object: 'list',
        url: '/v1/me/companies/jobelephant/clients/search',
        data: [],
        hasMore: false,
        nextCursor: null,
      },
    }),
    uploadAgencyClientLogo: vi.fn(),
    requestAgencyClients: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        object: 'list',
        url: '/v1/me/companies/jobelephant/clients/requests',
        data: [],
        hasMore: false,
        nextCursor: null,
      },
    }),
    cancelAgencyClientRequest: vi
      .fn()
      .mockResolvedValue({ ok: true, data: null }),
    invalidate: vi.fn().mockResolvedValue(undefined),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
  };
}

async function renderClients(
  data: CompanyClientsPageData = makeData(),
  actions: CompanyClientsActions = makeActions(),
) {
  const rootRoute = createRootRoute();
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <CompanyClientsPageView data={data} actions={actions} />,
  });
  const newJobRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/employers/companies/$slug/jobs/new',
    component: () => <div />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, newJobRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole('heading', { name: m.employerClients_title() });
  return { actions };
}

describe('CompanyClientsPageView', () => {
  it('renders approved and pending clients and cancels a pending request', async () => {
    const { actions } = await renderClients();

    expect(screen.getByText('Ford Foundation')).toBeInTheDocument();
    expect(screen.getByText('Gates Foundation')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: m.employerClients_cancelRequestAction(),
      }),
    );

    await waitFor(() => {
      expect(actions.cancelAgencyClientRequest).toHaveBeenCalledWith({
        data: { slug: 'jobelephant', accessId: 'access-2' },
      });
    });
    expect(actions.toastSuccess).toHaveBeenCalledWith(
      m.employerClients_cancelSuccess(),
    );
    expect(actions.invalidate).toHaveBeenCalledOnce();
  });

  it('shows the trusted agency banner when agencyClientPolicy is any_client', async () => {
    await renderClients(
      makeData({
        company: {
          ...makeData().company,
          agencyClientPolicy: 'any_client',
        },
      }),
    );

    expect(
      screen.getByText(m.employerClients_anyClientBannerTitle()),
    ).toBeInTheDocument();
  });

  it('submits a proposed new client via requestAgencyClients', async () => {
    const { actions } = await renderClients();

    fireEvent.click(
      screen.getByRole('button', { name: m.employerClients_requestButton() }),
    );
    fireEvent.change(
      await screen.findByLabelText(m.employerClients_proposeNameLabel()),
      { target: { value: 'Hewlett Foundation' } },
    );
    fireEvent.change(
      screen.getByLabelText(m.employerClients_proposeWebsiteLabel()),
      { target: { value: 'hewlett.org' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: m.employerClients_submitAction() }),
    );

    await waitFor(() => {
      expect(actions.requestAgencyClients).toHaveBeenCalledWith({
        data: {
          slug: 'jobelephant',
          body: {
            newClients: [
              { name: 'Hewlett Foundation', website: 'https://hewlett.org' },
            ],
          },
        },
      });
    });
    expect(actions.toastSuccess).toHaveBeenCalledWith(
      m.employerClients_requestSubmitted(),
    );
  });
});
