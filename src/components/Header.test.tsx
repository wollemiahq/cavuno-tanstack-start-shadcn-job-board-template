// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';

/**
 * Public-header behavior.
 *
 * These tests exercise the user-visible seam under a real TanStack memory
 * router: optional collections follow board feature flags, account entry
 * points follow the enabled roles, the mobile menu exposes disclosure state,
 * and the search form derives its destination/parameter from the current
 * public collection without navigating for each keystroke.
 */
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LAST_EMPLOYER_COMPANY_KEY } from '../hooks/use-last-employer-company';
import {
  resolveHeaderSearchState,
  type HeaderSearchScope,
  type HeaderSearchSubmission,
} from '../lib/header-search';
import { resolveSubscriptionEntryVisible } from '../lib/subscription-entry';
import { m } from '../paraglide/messages';
import Header from './Header';

// Feature tests own their navigation inputs instead of inheriting a customer's
// labels, hidden links, or footer configuration from chrome.json.
const navigation = vi.hoisted(() => ({
  home: 'Explore openings',
  companies: 'Organisations',
  blog: 'Career stories',
  talent: 'People directory',
  post: 'Share a vacancy',
}));
vi.mock('@/chrome.json', () => ({ default: { nav: navigation } }));

const signOutMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  cleanup();
  signOutMock.mockReset();
  vi.unstubAllGlobals();
});

type HeaderFeatures = Omit<
  React.ComponentProps<typeof Header>['features'],
  'talentDirectory'
> & {
  blog: boolean;
  talentDirectory: boolean;
};

const allFeatures: HeaderFeatures = {
  candidates: true,
  employers: true,
  publicJobSubmission: true,
  blog: true,
  talentDirectory: true,
  nativeApplications: true,
};

function findAccountButton() {
  return screen.findByRole(
    'button',
    { name: m.siteHeader_accountLabel() },
    { timeout: 10_000 },
  );
}

type TalentDirectoryVisibility = 'off' | 'public' | 'employers_only' | null;

function renderHeader({
  initialEntry = '/',
  features = allFeatures,
  talentDirectoryVisibility = features.talentDirectory ? 'public' : 'off',
  user = null,
  employerCompanies = null,
  avatarUrl = null,
  hasAccessGrant = false,
  hasMembershipPage = false,
  hasProductsPage = false,
  logoUrl = null,
  locationSuggestions = [],
  keywordSuggestions = [],
  companyMarketSuggestions = [],
  resolvedKeywordLabel,
  jobRecommendationsEnabled = true,
  routePlaceNames,
  routeSearchScope,
  routeActionsRef,
  routeActionsFilled,
}: {
  initialEntry?: string;
  features?: HeaderFeatures;
  talentDirectoryVisibility?: TalentDirectoryVisibility;
  user?: React.ComponentProps<typeof Header>['user'];
  employerCompanies?: React.ComponentProps<typeof Header>['employerCompanies'];
  avatarUrl?: string | null;
  hasAccessGrant?: boolean;
  hasMembershipPage?: boolean;
  hasProductsPage?: boolean;
  logoUrl?: string | null;
  locationSuggestions?: Array<{
    id: string;
    slug: string;
    name: string;
    contextLabel: string | null;
    countryCode?: string | null;
    regionCode?: string | null;
  }>;
  keywordSuggestions?: Array<{
    id: string;
    type: 'category' | 'skill';
    slug: string;
    name: string;
  }>;
  companyMarketSuggestions?: Array<{ slug: string; name: string }>;
  resolvedKeywordLabel?: string;
  jobRecommendationsEnabled?: boolean;
  /**
   * Follow the router as __root.tsx does, naming places the way their
   * loaders would (a slug missing here is a place the route cannot name).
   */
  routePlaceNames?: Record<string, string>;
  /** The scope the route declares, as a route's `headerSearchScope` does. */
  routeSearchScope?: HeaderSearchScope;
  /** Set as __root.tsx does for a route with `ownsHeaderActions`. */
  routeActionsRef?: (element: HTMLDivElement | null) => void;
  /** The page has filled that slot. */
  routeActionsFilled?: boolean;
} = {}) {
  const initialUrl = new URL(initialEntry, 'https://board.example');
  const initialSearch = resolveHeaderSearchState(
    initialUrl.pathname,
    Object.fromEntries(initialUrl.searchParams),
    initialUrl.pathname.startsWith('/jobs/locations/') ? 'Sydney' : undefined,
    resolvedKeywordLabel,
    'jobs',
    routeSearchScope,
  );
  // Mounted once in the root route, as __root.tsx does, so navigation keeps
  // the same Header instance instead of remounting it with each page.
  function HarnessHeader() {
    const navigate = useNavigate();
    const [viewer, setViewer] = useState(user);
    const committed = useRouterState({
      select: (state) => state.resolvedLocation ?? state.location,
    });
    const routeSearch = routePlaceNames
      ? (() => {
          const search = Object.fromEntries(
            new URLSearchParams(committed.searchStr),
          );
          const slug =
            committed.pathname.match(/^\/jobs\/locations\/([^/]+)/)?.[1] ??
            search.place;
          return resolveHeaderSearchState(
            committed.pathname,
            search,
            slug ? routePlaceNames[slug] : undefined,
          );
        })()
      : initialSearch;

    function submitSearch({
      scope,
      query,
      location,
      term,
      market,
    }: HeaderSearchSubmission) {
      if (scope === 'companies') {
        if (market) {
          void navigate({
            to: '/companies/markets/$market',
            params: { market: market.slug },
          });
        } else {
          void navigate({ to: '/companies', search: { query } });
        }
      } else if (scope === 'talent') {
        void navigate({
          to: '/talent',
          search: { q: query, place: location?.slug },
        });
      } else if (scope === 'blog') {
        void navigate({ to: '/blog', search: { q: query } });
      } else if (scope === 'products') {
        void navigate({ to: '/products', search: { q: query } });
      } else if (scope === 'help') {
        void navigate({ to: '/help', search: { q: query } });
      } else if (location && term?.type === 'skill') {
        void navigate({
          to: '/jobs/locations/$location/skills/$skill',
          params: { location: location.slug, skill: term.slug },
        });
      } else if (location && term?.type === 'category') {
        void navigate({
          to: '/jobs/locations/$location/$keyword',
          params: { location: location.slug, keyword: term.slug },
        });
      } else if (term?.type === 'skill') {
        void navigate({
          to: '/jobs/skills/$skill',
          params: { skill: term.slug },
        });
      } else if (term?.type === 'category') {
        void navigate({
          to: '/jobs/$keyword',
          params: { keyword: term.slug },
        });
      } else if (location) {
        void navigate({
          to: '/jobs/locations/$location',
          params: { location: location.slug },
          search: { q: query },
        });
      } else {
        void navigate({ to: '/jobs', search: { q: query } });
      }
    }

    return (
      <Header
        boardName="Robotics Jobs"
        logoUrl={logoUrl}
        user={viewer}
        language="en"
        features={{ ...features, jobRecommendationsEnabled }}
        employerCompanies={employerCompanies}
        avatarUrl={avatarUrl}
        hasAccessGrant={hasAccessGrant}
        onSignOut={() => setViewer(null)}
        signOutAction={signOutMock}
        talentDirectoryVisibility={talentDirectoryVisibility}
        hasMembershipPage={hasMembershipPage}
        hasProductsPage={hasProductsPage}
        routeActionsRef={routeActionsRef}
        routeActionsFilled={routeActionsFilled}
        search={{
          ...routeSearch,
          onSubmit: submitSearch,
          locationSuggestions: {
            suggestions: locationSuggestions.map((place) => ({
              countryCode: null,
              regionCode: null,
              ...place,
            })),
            loading: false,
            onQueryChange: vi.fn(),
            // Board places whose name starts with the typed text.
            resolve: async (text: string) => {
              const place = locationSuggestions.find((candidate) =>
                candidate.name
                  .toLowerCase()
                  .startsWith(text.trim().toLowerCase()),
              );
              return place
                ? { countryCode: null, regionCode: null, ...place }
                : null;
            },
          },
          keywordSuggestions: {
            suggestions: keywordSuggestions,
            loading: false,
            onQueryChange: vi.fn(),
          },
          blogSuggestions: {
            suggestions: [],
            loading: false,
            onQueryChange: vi.fn(),
          },
          companyMarketSuggestions: {
            suggestions: companyMarketSuggestions,
            loading: false,
            onQueryChange: vi.fn(),
          },
        }}
      />
    );
  }
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <HarnessHeader />
        <Outlet />
      </>
    ),
  });
  const route = (path: string) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => null,
    });

  const router = createRouter({
    routeTree: rootRoute.addChildren([
      route('/'),
      route('/jobs'),
      route('/jobs/locations/$location'),
      route('/jobs/$keyword'),
      route('/jobs/skills/$skill'),
      route('/jobs/locations/$location/$keyword'),
      route('/jobs/locations/$location/skills/$skill'),
      route('/companies'),
      route('/companies/markets/$market'),
      route('/talent'),
      route('/p/$handle'),
      route('/blog'),
      route('/products'),
      route('/help'),
      route('/help/articles/$helpArticleSlug'),
      route('/memberships'),
      route('/employers/companies/$slug'),
      route('/employers/companies/$slug/profile'),
      route('/employers/companies/$slug/members'),
      route('/employers/companies/$slug/jobs/new'),
      route('/post'),
      route('/auth/sign-in'),
      route('/auth/join'),
      route('/auth/sign-up'),
      route('/auth/employer/sign-up'),
    ]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

function submitContainingForm(control: HTMLElement) {
  const form = control.closest('form');
  if (!form) throw new Error('Expected the search control to belong to a form');
  fireEvent.submit(form);
}

/**
 * Press Enter in a field the way a browser does: unless a handler cancels the
 * key (a combobox committing a highlighted suggestion), Enter submits the
 * field's form. jsdom has no implicit submission, so it is emulated here.
 */
function pressEnter(control: HTMLElement) {
  const event = createEvent.keyDown(control, { key: 'Enter' });
  fireEvent(control, event);
  if (!event.defaultPrevented) submitContainingForm(control);
}

describe('Header — feature-gated public collections', () => {
  it('omits Blog and Talent when those board features are disabled', async () => {
    renderHeader({
      features: {
        ...allFeatures,
        blog: false,
        talentDirectory: false,
      },
    });

    expect(
      await screen.findByRole('link', { name: navigation.home }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: navigation.companies }),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: navigation.blog })).toBeNull();
    expect(screen.queryByRole('link', { name: navigation.talent })).toBeNull();
  });

  it('omits Talent when the directory visibility is off even if the legacy boolean is on', async () => {
    renderHeader({
      features: { ...allFeatures, talentDirectory: true },
      talentDirectoryVisibility: 'off',
    });

    await screen.findByRole('link', { name: navigation.home });
    expect(screen.queryByRole('link', { name: navigation.talent })).toBeNull();
  });

  it('links Blog and Talent to their collection pages when enabled', async () => {
    renderHeader();

    expect(
      (await screen.findByRole('link', { name: navigation.blog })).getAttribute(
        'href',
      ),
    ).toBe('/blog');
    expect(
      screen
        .getByRole('link', { name: navigation.talent })
        .getAttribute('href'),
    ).toBe('/talent');
  });

  it('keeps Talent navigation and contextual search available for an employer-only directory', async () => {
    renderHeader({
      initialEntry: '/talent',
      features: { ...allFeatures, talentDirectory: false },
      talentDirectoryVisibility: 'employers_only',
    });

    expect(
      (
        await screen.findByRole('link', { name: navigation.talent })
      ).getAttribute('href'),
    ).toBe('/talent');
    expect(
      screen.getByLabelText(m.searchBar_keywordAriaLabel()),
    ).toHaveAttribute('placeholder', m.talentDirectory_searchPlaceholder());
  });
});

describe('Header — role and public-posting gates', () => {
  it('hides every account entry point when neither account role is enabled', async () => {
    renderHeader({
      features: {
        ...allFeatures,
        candidates: false,
        employers: false,
        publicJobSubmission: false,
      },
    });

    await screen.findByRole('link', { name: navigation.home });
    expect(
      screen.queryByRole('link', { name: m.siteHeader_signInLabel() }),
    ).toBeNull();
    expect(
      screen.queryByRole('link', { name: m.siteHeader_signUpLabel() }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: navigation.post })).toBeNull();
  });

  it.each([
    {
      name: 'candidate-only boards',
      candidates: true,
      employers: false,
      href: '/auth/sign-up',
    },
    {
      name: 'employer-only boards',
      candidates: false,
      employers: true,
      href: '/auth/employer/sign-up',
    },
    {
      name: 'boards serving both roles',
      candidates: true,
      employers: true,
      href: '/auth/join',
    },
  ])(
    'routes Sign up correctly for $name',
    async ({ candidates, employers, href }) => {
      renderHeader({
        features: {
          ...allFeatures,
          candidates,
          employers,
          publicJobSubmission: false,
        },
      });

      expect(
        (
          await screen.findByRole('link', { name: m.siteHeader_signUpLabel() })
        ).getAttribute('href'),
      ).toBe(href);
      expect(
        screen
          .getByRole('link', { name: m.siteHeader_signInLabel() })
          .getAttribute('href'),
      ).toBe('/auth/sign-in?returnTo=%2Faccount');
    },
  );

  it('uses the single Companies search for free text and market suggestions', async () => {
    const router = renderHeader({
      initialEntry: '/companies',
      companyMarketSuggestions: [
        { slug: 'industrial-automation', name: 'Industrial Automation' },
      ],
    });
    const searchbox = await screen.findByLabelText(
      m.searchBar_keywordAriaLabel(),
    );

    fireEvent.input(searchbox, {
      target: { value: 'industrial' },
      inputType: 'insertText',
    });
    fireEvent.click(
      screen.getByRole('option', { name: /Industrial Automation/ }),
    );

    await waitFor(() =>
      expect(router.state.location.href).toBe(
        '/companies/markets/industrial-automation',
      ),
    );
  });

  it('shows Post a job independently of account registration', async () => {
    renderHeader({
      features: {
        ...allFeatures,
        candidates: false,
        employers: false,
        publicJobSubmission: true,
      },
    });

    expect(
      (await screen.findByRole('link', { name: navigation.post })).getAttribute(
        'href',
      ),
    ).toBe('/post');
    expect(
      screen.queryByRole('link', { name: m.siteHeader_signInLabel() }),
    ).toBeNull();
    expect(
      screen.queryByRole('link', { name: m.siteHeader_signUpLabel() }),
    ).toBeNull();
  });
});

describe('Header — Memberships link', () => {
  const viewer = {
    id: 'user-1',
    object: 'board_user',
    role: 'candidate',
    email: 'ada@example.com',
    displayName: 'Ada Lovelace',
    emailVerified: true,
    hasPassword: true,
  } as const;

  it.each([
    ['a signed-out visitor', null],
    ['an employer', { ...viewer, role: 'employer' as const }],
  ])('links %s to memberships', async (_viewer, user) => {
    renderHeader({ hasMembershipPage: true, user });

    expect(
      await screen.findByRole('link', { name: m.nav_memberships() }),
    ).toHaveAttribute('href', '/memberships');
  });

  it('hides memberships from a signed-in job seeker, including the mobile menu', async () => {
    renderHeader({ hasMembershipPage: true, user: viewer });

    fireEvent.click(
      await screen.findByRole('button', {
        name: m.siteHeader_openNavMenuAriaLabel(),
      }),
    );
    const mobileMenu = await screen.findByRole('dialog', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });

    expect(
      within(mobileMenu).getByRole('link', { name: navigation.home }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: m.nav_memberships() }),
    ).toBeNull();
  });
});

describe('Header — employer navigation', () => {
  const employer = {
    id: 'user-2',
    object: 'board_user',
    role: 'employer',
    email: 'len@northgate.example',
    displayName: 'Len Kay',
    emailVerified: true,
    hasPassword: true,
  } as const;
  const membership = (
    slug: string,
    name: string,
    status: 'approved' | 'awaiting_admin' = 'approved',
  ) =>
    ({
      id: `membership-${slug}`,
      object: 'company_membership',
      status,
      role: 'owner',
      workEmail: null,
      workEmailVerifiedAt: null,
      company: {
        id: `company-${slug}`,
        name,
        slug,
        website: null,
        logoUrl: null,
        accountType: 'employer',
        agencyApprovalStatus: null,
        agencyClientPolicy: null,
      },
    }) as const;
  const primaryNav = () =>
    screen.findByRole('navigation', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });

  // The header remembers the last company opened in this browser.
  beforeEach(() => localStorage.clear());

  it("gives an employer with one company that company's links instead of the public ones", async () => {
    renderHeader({
      user: employer,
      employerCompanies: [
        membership('northgate', 'Northgate Data Centres'),
        membership('pending-co', 'Pending Co', 'awaiting_admin'),
      ],
      hasMembershipPage: true,
    });

    const nav = await primaryNav();
    expect(
      await within(nav).findByRole('link', { name: m.accountShell_jobsNav() }),
    ).toHaveAttribute('href', '/employers/companies/northgate');
    expect(
      within(nav).getByRole('link', { name: navigation.talent }),
    ).toHaveAttribute('href', '/talent');
    expect(
      within(nav).getByRole('link', { name: m.employerNav_companyLabel() }),
    ).toHaveAttribute('href', '/employers/companies/northgate/profile');
    expect(
      within(nav).getByRole('link', { name: m.employerNav_teamLabel() }),
    ).toHaveAttribute('href', '/employers/companies/northgate/members');
    expect(
      within(nav).getByRole('link', { name: m.nav_memberships() }),
    ).toHaveAttribute('href', '/memberships');
    expect(
      within(nav).queryByRole('link', { name: navigation.companies }),
    ).toBeNull();
    expect(
      within(nav).queryByRole('link', { name: navigation.blog }),
    ).toBeNull();

    fireEvent.click(await findAccountButton());
    expect(
      await screen.findByRole('menuitem', {
        name: m.employerNav_viewBoardLabel(),
      }),
    ).toHaveAttribute('href', '/');
  });

  it('lists the companies in the account menu as a switcher, marking the current one', async () => {
    renderHeader({
      initialEntry: '/employers/companies/second-co/profile',
      user: employer,
      employerCompanies: [
        membership('northgate', 'Northgate Data Centres'),
        membership('second-co', 'Second Co'),
      ],
    });

    fireEvent.click(await findAccountButton());
    const current = await screen.findByRole('menuitem', { name: 'Second Co' });
    const other = screen.getByRole('menuitem', {
      name: 'Northgate Data Centres',
    });
    expect(current).toHaveAttribute('href', '/employers/companies/second-co');
    expect(current).toHaveAttribute('aria-current', 'true');
    expect(other).toHaveAttribute('href', '/employers/companies/northgate');
    expect(other).not.toHaveAttribute('aria-current');
    // The company's pages live in the header now, not in a submenu.
    expect(
      screen.queryByRole('menuitem', {
        name: m.accountShell_companyProfileNav(),
      }),
    ).toBeNull();
  });

  it('marks only the section the employer is on as the current page', async () => {
    const router = renderHeader({
      initialEntry: '/employers/companies/northgate/jobs/new',
      user: employer,
      employerCompanies: [membership('northgate', 'Northgate Data Centres')],
    });

    const jobs = await within(await primaryNav()).findByRole('link', {
      name: m.accountShell_jobsNav(),
    });
    const company = within(await primaryNav()).getByRole('link', {
      name: m.employerNav_companyLabel(),
    });
    expect(jobs).toHaveAttribute('aria-current', 'page');
    expect(company).not.toHaveAttribute('aria-current');

    await act(() =>
      router.navigate({
        to: '/employers/companies/$slug/profile',
        params: { slug: 'northgate' },
      }),
    );
    await waitFor(() =>
      expect(company).toHaveAttribute('aria-current', 'page'),
    );
    expect(jobs).not.toHaveAttribute('aria-current');
  });

  it('follows the company in the URL for an employer with several companies', async () => {
    renderHeader({
      initialEntry: '/employers/companies/second-co/members',
      user: employer,
      employerCompanies: [
        membership('northgate', 'Northgate Data Centres'),
        membership('second-co', 'Second Co'),
      ],
    });

    expect(
      await within(await primaryNav()).findByRole('link', {
        name: m.employerNav_teamLabel(),
      }),
    ).toHaveAttribute('href', '/employers/companies/second-co/members');
  });

  it('keeps the company the employer last opened on pages without one in the URL', async () => {
    const router = renderHeader({
      initialEntry: '/employers/companies/second-co/members',
      user: employer,
      employerCompanies: [
        membership('northgate', 'Northgate Data Centres'),
        membership('second-co', 'Second Co'),
      ],
    });
    await within(await primaryNav()).findByRole('link', {
      name: m.employerNav_teamLabel(),
    });

    await act(() => router.navigate({ to: '/' }));

    await waitFor(async () =>
      expect(
        within(await primaryNav()).getByRole('link', {
          name: m.employerNav_teamLabel(),
        }),
      ).toHaveAttribute('href', '/employers/companies/second-co/members'),
    );
  });

  it("shows the viewer's photo, not the company logo, on the account button", async () => {
    // Base UI reveals an avatar <img> only once it reports loaded, which
    // jsdom never does on its own.
    vi.spyOn(window, 'Image').mockImplementation(function MockImage() {
      const image = document.createElement('img');
      Object.defineProperties(image, {
        complete: { value: true },
        naturalWidth: { value: 100 },
      });
      return image;
    });
    renderHeader({
      user: employer,
      avatarUrl: 'https://cdn.example/len.jpg',
      employerCompanies: [
        {
          ...membership('northgate', 'Northgate Data Centres'),
          company: {
            ...membership('northgate', 'Northgate Data Centres').company,
            logoUrl: 'https://cdn.example/northgate.png',
          },
        },
      ],
    });

    const button = await findAccountButton();
    await waitFor(() =>
      expect(button.querySelector('img')).toHaveAttribute(
        'src',
        'https://cdn.example/len.jpg',
      ),
    );
    expect(button).toHaveTextContent('Northgate Data Centres');
    vi.mocked(window.Image).mockRestore();
  });

  it('keeps the public links for an employer with several companies and none in the URL', async () => {
    // A remembered company the employer no longer belongs to is ignored.
    localStorage.setItem(LAST_EMPLOYER_COMPANY_KEY, 'former-co');
    renderHeader({
      user: employer,
      employerCompanies: [
        membership('northgate', 'Northgate Data Centres'),
        membership('second-co', 'Second Co'),
      ],
    });

    expect(
      await within(await primaryNav()).findByRole('link', {
        name: navigation.companies,
      }),
    ).toBeTruthy();
    expect(
      within(await primaryNav()).queryByRole('link', {
        name: m.employerNav_teamLabel(),
      }),
    ).toBeNull();
  });

  it('leaves out the candidate link when the board has no candidate database', async () => {
    renderHeader({
      user: employer,
      employerCompanies: [membership('northgate', 'Northgate Data Centres')],
      talentDirectoryVisibility: 'off',
    });

    await within(await primaryNav()).findByRole('link', {
      name: m.employerNav_teamLabel(),
    });
    expect(
      within(await primaryNav()).queryByRole('link', {
        name: navigation.talent,
      }),
    ).toBeNull();
  });

  it("puts the company's links in the mobile menu, marking only the current one", async () => {
    renderHeader({
      initialEntry: '/employers/companies/northgate/profile',
      user: employer,
      employerCompanies: [membership('northgate', 'Northgate Data Centres')],
    });

    fireEvent.click(
      await screen.findByRole('button', {
        name: m.siteHeader_openNavMenuAriaLabel(),
      }),
    );
    const mobileMenu = await screen.findByRole('dialog', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });
    const company = within(mobileMenu).getByRole('link', {
      name: m.employerNav_companyLabel(),
    });
    expect(company).toHaveAttribute(
      'href',
      '/employers/companies/northgate/profile',
    );
    expect(company).toHaveAttribute('aria-current', 'page');
    // Jobs' path is a prefix of the profile page's; it must not be current.
    expect(
      within(mobileMenu).getByRole('link', { name: m.accountShell_jobsNav() }),
    ).not.toHaveAttribute('aria-current');
  });
});

describe('Header — Products link', () => {
  const buyer = {
    id: 'user-1',
    object: 'board_user',
    role: 'candidate',
    email: 'ada@example.com',
    displayName: 'Ada Lovelace',
    emailVerified: true,
    hasPassword: true,
  } as const;

  it('links to products only when the board lists one', async () => {
    renderHeader({ hasProductsPage: true });
    expect(
      await screen.findByRole('link', { name: m.nav_products() }),
    ).toHaveAttribute('href', '/products');
    cleanup();

    renderHeader({ hasProductsPage: false });
    await screen.findByRole('link', { name: navigation.home });
    expect(screen.queryByRole('link', { name: m.nav_products() })).toBeNull();
  });

  it('adds Purchases to the account menu on a board with products', async () => {
    renderHeader({ hasProductsPage: true, user: buyer });
    fireEvent.click(await findAccountButton());
    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_purchasesNav(),
      }),
    ).toHaveAttribute('href', '/me/purchases');
  });
});

describe('Header — native-applications account gating', () => {
  const signedInUser = {
    id: 'user-1',
    object: 'board_user',
    role: 'candidate',
    email: 'ada@example.com',
    displayName: 'Ada Lovelace',
    emailVerified: true,
    hasPassword: true,
  } as const;

  it('updates the header and clears cached routes after sign-out succeeds', async () => {
    let resolveSignOut: (() => void) | undefined;
    signOutMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveSignOut = resolve;
      }),
    );
    const router = renderHeader({ user: signedInUser });
    const navigateSpy = vi.spyOn(router, 'navigate');
    const invalidateSpy = vi.spyOn(router, 'invalidate');

    fireEvent.click(await findAccountButton());
    fireEvent.click(
      await screen.findByRole('menuitem', {
        name: m.accountHome_signOutLabel(),
      }),
    );

    expect(signOutMock).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole('link', { name: m.siteHeader_signInLabel() }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: m.siteHeader_accountLabel() }),
    ).toBeNull();
    expect(
      screen.getByRole('status', { name: m.ui_loadingLabel() }),
    ).toBeTruthy();

    resolveSignOut?.();

    expect(
      await screen.findByRole('link', {
        name: m.siteHeader_signInLabel(),
      }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: m.siteHeader_accountLabel() }),
      ).toBeNull(),
    );
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith({ to: '/' }));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledOnce());
  });

  it('restores the account action when sign-out fails', async () => {
    let rejectSignOut: ((reason: Error) => void) | undefined;
    signOutMock.mockReturnValue(
      new Promise<void>((_, reject) => {
        rejectSignOut = reject;
      }),
    );
    renderHeader({ user: signedInUser });

    fireEvent.click(await findAccountButton());
    fireEvent.click(
      await screen.findByRole('menuitem', {
        name: m.accountHome_signOutLabel(),
      }),
    );

    expect(
      screen.getByRole('status', { name: m.ui_loadingLabel() }),
    ).toBeTruthy();
    rejectSignOut?.(new Error('offline'));

    expect(
      await screen.findByRole('button', {
        name: m.siteHeader_accountLabel(),
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('link', { name: m.siteHeader_signInLabel() }),
    ).toBeNull();
  });

  it('shows the Applications account entry when native applications are on', async () => {
    renderHeader({ user: signedInUser });

    fireEvent.click(await findAccountButton());

    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_applicationsNav(),
      }),
    ).toBeTruthy();
  });

  it('lists recommended jobs above saved jobs', async () => {
    renderHeader({ user: signedInUser });

    fireEvent.click(await findAccountButton());

    const recommended = await screen.findByRole('menuitem', {
      name: m.accountShell_recommendedJobsNav(),
    });
    expect(recommended).toHaveAttribute('href', '/matches');
    const saved = await screen.findByRole('menuitem', {
      name: m.accountShell_savedJobsNav(),
    });
    expect(saved).toHaveAttribute('href', '/saved-jobs');
  });

  it('hides recommended jobs when the board turns recommendations off', async () => {
    renderHeader({
      user: signedInUser,
      jobRecommendationsEnabled: false,
    });

    fireEvent.click(await findAccountButton());

    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_savedJobsNav(),
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('menuitem', {
        name: m.accountShell_recommendedJobsNav(),
      }),
    ).toBeNull();
  });

  it('links an employer to their profile page', async () => {
    renderHeader({ user: { ...signedInUser, role: 'employer' } });

    fireEvent.click(await findAccountButton());

    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_profileNav(),
      }),
    ).toHaveAttribute('href', '/account');
  });

  it('shows an employer only the account entries that work without a candidate profile', async () => {
    renderHeader({ user: { ...signedInUser, role: 'employer' } });

    fireEvent.click(await findAccountButton());

    for (const name of [
      m.accountShell_profileNav(),
      m.accountShell_jobAlertsNav(),
      m.accountShell_settingsNav(),
    ]) {
      expect(await screen.findByRole('menuitem', { name })).toBeTruthy();
    }
    for (const name of [
      m.accountShell_recommendedJobsNav(),
      m.accountShell_savedJobsNav(),
      m.accountShell_applicationsNav(),
    ]) {
      expect(screen.queryByRole('menuitem', { name })).toBeNull();
    }
  });

  it('links a candidate to the profile editor', async () => {
    renderHeader({ user: signedInUser });

    fireEvent.click(await findAccountButton());

    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_profileNav(),
      }),
    ).toHaveAttribute('href', '/account');
  });

  it('hides the Applications account entry when native applications are off', async () => {
    renderHeader({
      user: signedInUser,
      features: { ...allFeatures, nativeApplications: false },
    });

    fireEvent.click(await findAccountButton());

    // The menu is open (a sibling item resolves) but Applications is absent.
    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_savedJobsNav(),
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('menuitem', {
        name: m.accountShell_applicationsNav(),
      }),
    ).toBeNull();
  });
});

describe('Header — subscription entry gating', () => {
  const signedInUser = {
    id: 'user-1',
    object: 'board_user',
    role: 'candidate',
    email: 'ada@example.com',
    displayName: 'Ada Lovelace',
    emailVerified: true,
    hasPassword: true,
  } as const;

  it('shows the Subscription account entry when the viewer holds an active grant', async () => {
    renderHeader({ user: signedInUser, hasAccessGrant: true });

    fireEvent.click(await findAccountButton());

    const subscription = await screen.findByRole('menuitem', {
      name: m.accountShell_subscriptionNav(),
    });
    expect(subscription).toHaveAttribute('href', '/account/access');
  });

  it('hides the Subscription account entry for a signed-in viewer without a grant', async () => {
    // A non-subscriber reaches the paywall via the gated-listing teaser, not
    // this menu — the account entry would advertise a page of no use to them.
    renderHeader({ user: signedInUser, hasAccessGrant: false });

    fireEvent.click(await findAccountButton());

    // The menu is open (a sibling item resolves) but Subscription is absent.
    expect(
      await screen.findByRole('menuitem', {
        name: m.accountShell_savedJobsNav(),
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('menuitem', {
        name: m.accountShell_subscriptionNav(),
      }),
    ).toBeNull();
  });

  it('gates the loader flag on the candidate-paywall feature so a paywall-off board never shows it', () => {
    // The Header receives a single resolved boolean; the "paywall off ⇒ hidden"
    // half of the contract lives in the root loader's derivation. Pin the
    // behavior of that pure gate (used by __root) rather than its source text:
    // a paywall-off board discards the grant, so even a grant-holder is hidden.
    expect(resolveSubscriptionEntryVisible(false, true)).toBe(false);
    expect(resolveSubscriptionEntryVisible(false, false)).toBe(false);
    expect(resolveSubscriptionEntryVisible(true, false)).toBe(false);
    // Only a paywall board with an actual grant surfaces the entry.
    expect(resolveSubscriptionEntryVisible(true, true)).toBe(true);
  });
});

describe('Header — mobile navigation disclosure', () => {
  it('closes the hidden mobile menu and releases scrolling at the desktop breakpoint', async () => {
    let onChange = () => {};
    const media = {
      matches: false,
      addEventListener: (_event: string, listener: () => void) => {
        onChange = listener;
      },
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', () => media);
    renderHeader();
    fireEvent.click(
      await screen.findByRole('button', {
        name: m.siteHeader_openNavMenuAriaLabel(),
      }),
    );
    await screen.findByRole('dialog', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });
    expect(document.body.style.overflow).toBe('hidden');
    act(() => {
      media.matches = true;
      onChange();
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', {
          name: m.siteHeader_primaryNavigationAriaLabel(),
        }),
      ).toBeNull(),
    );
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('opens a named non-modal panel and restores focus to the trigger on Escape', async () => {
    renderHeader();

    const toggle = await screen.findByRole('button', {
      name: m.siteHeader_openNavMenuAriaLabel(),
    });

    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.focus();
    fireEvent.click(toggle);

    const dialog = await screen.findByRole('dialog', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });
    // Non-modal by design: the panel opens BELOW the live header, so the
    // header (toggle included) must stay accessible — never aria-hidden.
    expect(toggle.closest('[aria-hidden="true"]')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', {
          name: m.siteHeader_primaryNavigationAriaLabel(),
        }),
      ).toBeNull(),
    );
    expect(toggle).toHaveFocus();
  });

  it('opens a nav-only panel below the real header — no duplicated chrome', async () => {
    renderHeader();

    const toggle = await screen.findByRole('button', {
      name: m.siteHeader_openNavMenuAriaLabel(),
    });
    fireEvent.click(toggle);

    const mobileMenu = await screen.findByRole('dialog', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });

    // The panel carries navigation only. The REAL header above it keeps the
    // single search input and the auth actions — the old design re-rendered
    // both inside the overlay, which swapped the user's typed query for an
    // empty twin input.
    expect(
      within(mobileMenu).getByRole('link', {
        name: navigation.post,
      }),
    ).toHaveAttribute('href', '/post');
    expect(mobileMenu.querySelector('form[role="search"]')).toBeNull();
    expect(mobileMenu.querySelector('[data-test="header-actions"]')).toBeNull();

    // Exactly one search form in the document while the menu is open.
    expect(document.querySelectorAll('form[role="search"]')).toHaveLength(1);
    const header = document.querySelector('header');
    if (!header) throw new Error('Expected header');
    const signIn = within(header).getByRole('link', {
      name: m.siteHeader_signInLabel(),
    });
    expect(signIn).toHaveAttribute('href', '/auth/sign-in?returnTo=%2Faccount');
  });
});

describe('Header — pathname-scoped submit-only search', () => {
  it('uses the route-resolved place name without reconstructing it from the slug', () => {
    expect(
      resolveHeaderSearchState(
        '/jobs/locations/sao-paulo-sp',
        {},
        'São Paulo, SP',
      ).location,
    ).toEqual({ slug: 'sao-paulo-sp', name: 'São Paulo, SP' });
  });

  it('keeps search, primary navigation, and actions in accessible DOM order', async () => {
    renderHeader();

    await screen.findByRole('search');
    const left = document.querySelector<HTMLElement>(
      "[data-test='header-left']",
    );
    const primaryNavigation = screen.getByRole('navigation', {
      name: m.siteHeader_primaryNavigationAriaLabel(),
    });
    const actions = document.querySelector<HTMLElement>(
      "[data-test='header-actions']",
    );

    expect(left).not.toBeNull();
    expect(actions).not.toBeNull();
    if (!left || !actions)
      throw new Error('Expected all three desktop header zones');
    const search = screen.getByRole('search');
    expect(left).toContainElement(search);
    expect(
      screen.queryByRole('combobox', {
        name: m.siteHeader_searchTypeAriaLabel(),
      }),
    ).toBeNull();
    expect(
      left.compareDocumentPosition(primaryNavigation) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      primaryNavigation.compareDocumentPosition(actions) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('home link keeps discernible text when the logo compresses the wordmark (logo + search)', async () => {
    // Lighthouse "Links must have discernible text": with a logo and the
    // search bar, the wordmark is clipped for layout — it must stay in the
    // accessibility tree (sr-only), not display:none.
    renderHeader({ logoUrl: 'https://cdn.example/logo.png' });

    await screen.findByRole('search');
    const home = screen.getByRole('link', { name: 'Robotics Jobs' });
    expect(home).toHaveAttribute('href', '/');
    // Logo is decorative; the board name is the accessible name.
    expect(home.querySelector('img')).toHaveAttribute('alt', '');
    expect(home.textContent).toContain('Robotics Jobs');
  });

  it('pairs keyword and location on Jobs and Talent, not Companies or Blog', async () => {
    renderHeader({ initialEntry: '/jobs' });

    const jobsSearch = await screen.findByRole('search');
    expect(
      within(jobsSearch).getByRole('combobox', {
        name: m.searchBar_keywordAriaLabel(),
      }),
    ).toBeTruthy();
    expect(
      within(jobsSearch).getByRole('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      }),
    ).toBeTruthy();
    expect(jobsSearch).toHaveAttribute('data-search-scope', 'jobs');

    cleanup();
    renderHeader({ initialEntry: '/companies' });
    expect(await screen.findByRole('search')).toHaveAttribute(
      'data-search-scope',
      'companies',
    );
    expect(
      screen.queryByRole('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      }),
    ).toBeNull();

    cleanup();
    renderHeader({ initialEntry: '/talent' });
    const talentSearch = await screen.findByRole('search');
    expect(talentSearch).toHaveAttribute('data-search-scope', 'talent');
    expect(
      await within(talentSearch).findByRole('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      }),
    ).toBeTruthy();
    expect(
      within(talentSearch).getByRole('searchbox', {
        name: m.searchBar_keywordAriaLabel(),
      }),
    ).toBeTruthy();

    cleanup();
    renderHeader({ initialEntry: '/blog?q=systems' });
    expect(await screen.findByRole('search')).toHaveAttribute(
      'data-search-scope',
      'blog',
    );
    expect(
      screen.queryByRole('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      }),
    ).toBeNull();
  });

  it('searches products by keyword alone on the product routes', async () => {
    const router = renderHeader({
      initialEntry: '/products?q=resume',
      routeSearchScope: 'products',
    });

    const productsSearch = await screen.findByRole('search');
    expect(productsSearch).toHaveAttribute('data-search-scope', 'products');
    const searchbox = within(productsSearch).getByRole('searchbox', {
      name: m.searchBar_keywordAriaLabel(),
    });
    expect(searchbox).toHaveAttribute(
      'placeholder',
      m.productSearchBar_placeholderText(),
    );
    expect(searchbox).toHaveValue('resume');
    expect(
      within(productsSearch).queryByRole('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      }),
    ).toBeNull();

    fireEvent.change(searchbox, { target: { value: 'cover letter' } });
    submitContainingForm(searchbox);

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/products'),
    );
    expect(router.state.location.search).toEqual({ q: 'cover letter' });
  });

  it('searches help articles from an article page and lands on the help home', async () => {
    const router = renderHeader({
      initialEntry: '/help/articles/refunds',
      routeSearchScope: 'help',
    });

    const helpSearch = await screen.findByRole('search');
    expect(helpSearch).toHaveAttribute('data-search-scope', 'help');
    const searchbox = within(helpSearch).getByRole('searchbox', {
      name: m.searchBar_keywordAriaLabel(),
    });
    expect(searchbox).toHaveAttribute(
      'placeholder',
      m.help_searchPlaceholder(),
    );
    expect(
      within(helpSearch).queryByRole('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      }),
    ).toBeNull();

    fireEvent.change(searchbox, { target: { value: 'refund' } });
    submitContainingForm(searchbox);

    await waitFor(() => expect(router.state.location.pathname).toBe('/help'));
    expect(router.state.location.search).toEqual({ q: 'refund' });
  });

  it('stages a canonical Jobs suggestion and navigates only when Search is submitted', async () => {
    const router = renderHeader({
      initialEntry: '/jobs',
      keywordSuggestions: [
        {
          id: 'skill:robotics',
          type: 'skill',
          slug: 'robotics',
          name: 'Robotics',
        },
      ],
    });

    const keyword = await screen.findByRole('combobox', {
      name: m.searchBar_keywordAriaLabel(),
    });
    fireEvent.input(keyword, {
      target: { value: 'rob' },
      inputType: 'insertText',
    });
    fireEvent.click(screen.getByRole('option', { name: /Robotics/ }));

    expect(router.state.location.href).toBe('/jobs');
    submitContainingForm(keyword);
    await waitFor(() =>
      expect(router.state.location.href).toBe('/jobs/skills/robotics'),
    );
  });

  it('gives the keyword field the same inline clear affordance as location', async () => {
    renderHeader({ initialEntry: '/jobs?q=robotics' });

    const keyword = await screen.findByLabelText<HTMLInputElement>(
      m.searchBar_keywordAriaLabel(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: m.searchBar_clearAriaLabel() }),
    );

    expect(keyword.value).toBe('');
    expect(keyword).toHaveFocus();
  });

  it('preserves an active place and submits keyword plus location together', async () => {
    const router = renderHeader({
      initialEntry: '/jobs/locations/sydney?q=engineer',
    });
    const keyword = await screen.findByLabelText<HTMLInputElement>(
      m.searchBar_keywordAriaLabel(),
    );
    const location = screen.getByRole<HTMLInputElement>('combobox', {
      name: m.locationCombobox_locationAriaLabel(),
    });

    expect(location.value).toBe('Sydney');
    fireEvent.change(keyword, { target: { value: 'robotics' } });
    submitContainingForm(keyword);

    await waitFor(() =>
      expect(router.state.location.href).toBe(
        '/jobs/locations/sydney?q=robotics',
      ),
    );
  });

  it.each([
    {
      name: 'category route',
      initialEntry: '/jobs/mechanical-engineering',
      resolvedKeywordLabel: 'Mechanical Engineering',
      expectedKeyword: 'Mechanical Engineering',
      expectedLocation: '',
    },
    {
      name: 'skill route',
      initialEntry: '/jobs/skills/robotics',
      resolvedKeywordLabel: 'Robotics',
      expectedKeyword: 'Robotics',
      expectedLocation: '',
    },
    {
      name: 'combined category and location route',
      initialEntry: '/jobs/locations/sydney/mechanical-engineering',
      resolvedKeywordLabel: 'Mechanical Engineering',
      expectedKeyword: 'Mechanical Engineering',
      expectedLocation: 'Sydney',
    },
    {
      name: 'hosted free-text query URL',
      initialEntry: '/jobs?query=robotics',
      resolvedKeywordLabel: undefined,
      expectedKeyword: 'robotics',
      expectedLocation: '',
    },
  ])(
    'prefills the search controls on a $name',
    async ({
      initialEntry,
      resolvedKeywordLabel,
      expectedKeyword,
      expectedLocation,
    }) => {
      renderHeader({ initialEntry, resolvedKeywordLabel });

      expect(
        (
          await screen.findByLabelText(m.searchBar_keywordAriaLabel())
        ).getAttribute('value'),
      ).toBe(expectedKeyword);
      expect(
        screen.getByRole<HTMLInputElement>('combobox', {
          name: m.locationCombobox_locationAriaLabel(),
        }).value,
      ).toBe(expectedLocation);
    },
  );

  it('submits a newly selected Jobs location with the keyword', async () => {
    const router = renderHeader({
      initialEntry: '/jobs?q=engineer',
      locationSuggestions: [
        {
          id: 'place-sydney',
          slug: 'sydney',
          name: 'Sydney',
          contextLabel: 'Australia',
        },
      ],
    });
    const keyword = await screen.findByLabelText<HTMLInputElement>(
      m.searchBar_keywordAriaLabel(),
    );
    const location = screen.getByRole('combobox', {
      name: m.locationCombobox_locationAriaLabel(),
    });

    fireEvent.change(keyword, { target: { value: 'robotics' } });
    fireEvent.input(location, {
      target: { value: 'Syd' },
      inputType: 'insertText',
    });
    fireEvent.click(screen.getByRole('option', { name: /Sydney/ }));
    submitContainingForm(keyword);

    await waitFor(() =>
      expect(router.state.location.href).toBe(
        '/jobs/locations/sydney?q=robotics',
      ),
    );
  });

  it.each([
    {
      scope: 'Jobs',
      initialEntry: '/jobs',
      typed: 'Lon',
      place: { id: 'place-london', slug: 'london', name: 'London' },
      expectedHref: '/jobs/locations/london',
    },
    {
      scope: 'Talent',
      initialEntry: '/talent',
      typed: 'San',
      place: { id: 'place-sf', slug: 'san-francisco', name: 'San Francisco' },
      expectedHref: '/talent?place=san-francisco',
    },
  ])(
    'keeps the picked $scope place name after its search runs',
    async ({ initialEntry, typed, place, expectedHref }) => {
      const router = renderHeader({
        initialEntry,
        routePlaceNames: {},
        locationSuggestions: [{ ...place, contextLabel: null }],
      });
      const location = await screen.findByRole<HTMLInputElement>('combobox', {
        name: m.locationCombobox_locationAriaLabel(),
      });

      fireEvent.input(location, {
        target: { value: typed },
        inputType: 'insertText',
      });
      fireEvent.click(screen.getByRole('option', { name: /^/ }));
      submitContainingForm(location);

      await waitFor(() =>
        expect(router.state.resolvedLocation?.href).toBe(expectedHref),
      );
      expect(location.value).toBe(place.name);
    },
  );

  it('names the place history moves to from its route', async () => {
    const router = renderHeader({
      initialEntry: '/jobs/locations/london',
      routePlaceNames: {
        london: 'London, England',
        paris: 'Paris, France',
      },
    });
    const location = await screen.findByRole<HTMLInputElement>('combobox', {
      name: m.locationCombobox_locationAriaLabel(),
    });
    expect(location.value).toBe('London, England');

    await router.navigate({
      to: '/jobs/locations/$location',
      params: { location: 'paris' },
    });
    await waitFor(() => expect(location.value).toBe('Paris, France'));

    router.history.back();
    await waitFor(() => expect(location.value).toBe('London, England'));
  });

  it('searches typed location text with its top place when Search is tapped without a pick', async () => {
    const router = renderHeader({
      initialEntry: '/jobs?q=engineer',
      locationSuggestions: [
        {
          id: 'place-sydney',
          slug: 'sydney',
          name: 'Sydney',
          contextLabel: 'Australia',
        },
      ],
    });
    const keyword = await screen.findByLabelText<HTMLInputElement>(
      m.searchBar_keywordAriaLabel(),
    );
    const location = screen.getByRole<HTMLInputElement>('combobox', {
      name: m.locationCombobox_locationAriaLabel(),
    });

    fireEvent.input(location, {
      target: { value: 'Syd' },
      inputType: 'insertText',
    });
    // The suggestions popup is still open: Search is tapped straight away.
    expect(screen.getByRole('option', { name: /Sydney/ })).toBeTruthy();
    submitContainingForm(keyword);

    await waitFor(() =>
      expect(router.state.location.href).toBe(
        '/jobs/locations/sydney?q=engineer',
      ),
    );
    expect(location.value).toBe('Sydney');
  });

  it('stays put and says so when typed location text matches no place', async () => {
    const router = renderHeader({ initialEntry: '/jobs?q=engineer' });
    const keyword = await screen.findByLabelText<HTMLInputElement>(
      m.searchBar_keywordAriaLabel(),
    );
    const location = screen.getByRole<HTMLInputElement>('combobox', {
      name: m.locationCombobox_locationAriaLabel(),
    });

    fireEvent.input(location, {
      target: { value: 'Atlantis' },
      inputType: 'insertText',
    });
    submitContainingForm(keyword);

    expect(
      await screen.findByText(
        m.locationCombobox_noMatchText({ location: 'Atlantis' }),
      ),
    ).toBeTruthy();
    expect(router.state.location.href).toBe('/jobs?q=engineer');
    expect(location.value).toBe('Atlantis');
  });

  it.each([
    {
      name: 'Jobs',
      initialEntry: '/jobs?q=platform',
      initialValue: 'platform',
      nextValue: 'robotics',
      expectedHref: '/jobs?q=robotics',
    },
    {
      name: 'Companies',
      initialEntry: '/companies?query=acme',
      initialValue: 'acme',
      nextValue: 'orbital',
      expectedHref: '/companies?query=orbital',
    },
    {
      name: 'Talent',
      initialEntry: '/talent?q=designer',
      initialValue: 'designer',
      nextValue: 'researcher',
      expectedHref: '/talent?q=researcher',
    },
    {
      name: 'Talent profile',
      initialEntry: '/p/ada-lovelace?q=designer',
      initialValue: 'designer',
      nextValue: 'researcher',
      expectedHref: '/talent?q=researcher',
    },
    {
      name: 'Blog',
      initialEntry: '/blog?q=design+systems',
      initialValue: 'design systems',
      nextValue: 'hiring',
      expectedHref: '/blog?q=hiring',
    },
  ])(
    'derives the $name search destination from the pathname and navigates only on submit',
    async ({ initialEntry, initialValue, nextValue, expectedHref }) => {
      const router = renderHeader({ initialEntry });
      const searchbox = await screen.findByLabelText<HTMLInputElement>(
        m.searchBar_keywordAriaLabel(),
      );

      expect(searchbox.value).toBe(initialValue);

      fireEvent.change(searchbox, { target: { value: nextValue } });
      expect(router.state.location.href).toBe(initialEntry);

      submitContainingForm(searchbox);
      await waitFor(() =>
        expect(router.state.location.href).toBe(expectedHref),
      );
    },
  );

  it('submits the typed keyword on Enter while suggestions are open', async () => {
    const router = renderHeader({
      initialEntry: '/',
      keywordSuggestions: [
        {
          id: 'category:nursing',
          type: 'category',
          slug: 'nursing',
          name: 'Nursing',
        },
      ],
    });
    const keyword = await screen.findByRole('combobox', {
      name: m.searchBar_keywordAriaLabel(),
    });
    fireEvent.input(keyword, {
      target: { value: 'nurse' },
      inputType: 'insertText',
    });
    expect(screen.getByRole('option', { name: /Nursing/ })).toBeTruthy();

    pressEnter(keyword);

    // The typed text, not the first suggestion, and the same destination the
    // Search button reaches.
    await waitFor(() =>
      expect(router.state.location.href).toBe('/jobs?q=nurse'),
    );
  });

  it('commits a highlighted suggestion on Enter instead of searching', async () => {
    const router = renderHeader({
      initialEntry: '/',
      keywordSuggestions: [
        {
          id: 'category:nursing',
          type: 'category',
          slug: 'nursing',
          name: 'Nursing',
        },
      ],
    });
    const keyword = await screen.findByRole<HTMLInputElement>('combobox', {
      name: m.searchBar_keywordAriaLabel(),
    });
    fireEvent.input(keyword, {
      target: { value: 'nurse' },
      inputType: 'insertText',
    });
    fireEvent.keyDown(keyword, { key: 'ArrowDown' });

    pressEnter(keyword);

    // Jobs staging: the pick fills the field and waits for Search.
    expect(keyword.value).toBe('Nursing');
    expect(router.state.location.href).toBe('/');
    submitContainingForm(keyword);
    await waitFor(() =>
      expect(router.state.location.href).toBe('/jobs/nursing'),
    );
  });

  it('submits the typed Companies query on Enter while market suggestions are open', async () => {
    const router = renderHeader({
      initialEntry: '/companies',
      companyMarketSuggestions: [
        { slug: 'industrial-automation', name: 'Industrial Automation' },
      ],
    });
    const searchbox = await screen.findByRole('combobox', {
      name: m.searchBar_keywordAriaLabel(),
    });
    fireEvent.input(searchbox, {
      target: { value: 'industrial' },
      inputType: 'insertText',
    });
    expect(
      screen.getByRole('option', { name: /Industrial Automation/ }),
    ).toBeTruthy();

    pressEnter(searchbox);

    await waitFor(() =>
      expect(router.state.location.href).toBe('/companies?query=industrial'),
    );
  });

  it('uses Jobs search from the landing page and hands the query to /jobs', async () => {
    const router = renderHeader({ initialEntry: '/' });
    const searchbox = await screen.findByLabelText<HTMLInputElement>(
      m.searchBar_keywordAriaLabel(),
    );

    fireEvent.change(searchbox, { target: { value: 'systems' } });
    expect(router.state.location.href).toBe('/');

    submitContainingForm(searchbox);
    await waitFor(() =>
      expect(router.state.location.href).toBe('/jobs?q=systems'),
    );
  });
});

describe('Header — route-owned actions (the product page)', () => {
  const buyer = {
    id: 'user-1',
    object: 'board_user',
    role: 'candidate',
    email: 'ada@example.com',
    displayName: 'Ada Lovelace',
    emailVerified: true,
    hasPassword: true,
  } as const;
  /** Hidden from `lg` up: phones still get the element. */
  const desktopHidden = (element: HTMLElement) =>
    element.closest('.lg\\:hidden') !== null;

  it('keeps the usual actions and no slot on other routes', async () => {
    renderHeader();

    const signIn = await screen.findByRole('link', {
      name: m.siteHeader_signInLabel(),
    });
    expect(desktopHidden(signIn)).toBe(false);
    expect(
      document.querySelector('[data-slot="header-route-actions"]'),
    ).toBeNull();
  });

  it('keeps the sign-in links while the route leaves its slot empty', async () => {
    renderHeader({ routeActionsRef: vi.fn(), routeActionsFilled: false });

    const signIn = await screen.findByRole('link', {
      name: m.siteHeader_signInLabel(),
    });
    expect(desktopHidden(signIn)).toBe(false);
    expect(
      document.querySelector('[data-slot="header-route-actions"]'),
    ).not.toBeNull();
  });

  it('hands the route a desktop slot in place of the sign-in links', async () => {
    const routeActionsRef = vi.fn();
    renderHeader({ routeActionsRef, routeActionsFilled: true });

    const signIn = await screen.findByRole('link', {
      name: m.siteHeader_signInLabel(),
    });
    const slot = document.querySelector<HTMLElement>(
      '[data-slot="header-route-actions"]',
    );
    expect(slot).not.toBeNull();
    expect(slot).toHaveClass('hidden', 'lg:flex');
    expect(routeActionsRef).toHaveBeenCalledWith(slot);
    // Phones keep Sign in / Sign up; desktops show the route's actions.
    expect(desktopHidden(signIn)).toBe(true);
    expect(
      desktopHidden(
        screen.getByRole('link', { name: m.siteHeader_signUpLabel() }),
      ),
    ).toBe(true);
  });

  it('keeps the signed-in account menu after the route actions', async () => {
    renderHeader({
      user: buyer,
      routeActionsRef: vi.fn(),
      routeActionsFilled: true,
    });

    const account = await findAccountButton();
    expect(desktopHidden(account)).toBe(false);
    const slot = document.querySelector('[data-slot="header-route-actions"]');
    expect(
      slot &&
        slot.compareDocumentPosition(account) &
          Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
