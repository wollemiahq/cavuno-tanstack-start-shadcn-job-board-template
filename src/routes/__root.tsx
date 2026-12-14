import {
  lazy,
  startTransition,
  Suspense,
  useEffect,
  useMemo,
  useState,
} from 'react';

/**
 * Root: loads the PUBLIC board shell once (identity, features, SEO)
 * and renders shared chrome. Session-dependent fields (user, employer
 * memberships, paywall grant, preview toolbar) load client-side after paint
 * via RootSessionProvider — hard-refresh may briefly show Sign-in chrome for
 * signed-in users; soft navigations keep session in the root tree.
 * Cookie consent is a client island (CookieConsentProvider); the public
 * document does not vary on it. Presentation tokens and light/dark mode
 * are repo-owned (`src/theme.css`).
 */
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
  useNavigate,
  useRouter,
  useRouterState,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { createIsomorphicFn } from '@tanstack/react-start';

import Footer from '../components/Footer';
import Header from '../components/Header';
import { isCredentialRoute } from '../lib/credential-routes';
import { localeDirection } from '../lib/locale-direction';
import { toPreviewBoardConfig } from '../lib/preview-board-config';
import { requestOrigin } from '../lib/request-origin';
import { emitRoutesReport } from '../lib/routes-report';
import { documentSample } from '../lib/view-as-browser';
import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { getRootShellData } from '../server/root-shell';
import { themeMeta, themeTokens } from '../theme/resolved';
import { useBlogSuggestions } from './-use-blog-suggestions';
import { useCompanyMarketSuggestions } from './-use-company-market-suggestions';
import '../styles.css';
import { useKeywordSuggestions } from './-use-keyword-suggestions';
import { useLocationSuggestions } from './-use-location-suggestions';

import { AlternateLinks } from '@/components/alternate-links';
import { AnalyticsScripts } from '@/components/analytics-scripts';
import { AppRouteErrorPage } from '@/components/app-route-error';
import { BoardAnalyticsBoot } from '@/components/board-analytics-boot';
import { BoardAuthConversionTracker } from '@/components/board-auth-conversion-tracker';
import { BoardConversionAnalyticsProvider } from '@/components/board-conversion-analytics';
import { toAdNavigationKey } from '@/components/board/board-ad-navigation';
import { isBoardAdPage } from '@/components/board/board-ad-pages';
import { BoardAdPreviewProvider } from '@/components/board/board-ad-preview';
import { BoardAdsBoot } from '@/components/board/board-ads-boot';
import {
  BoardAdNavigationProvider,
  BoardAdsProvider,
} from '@/components/board/board-ads-provider';
import { ShellBreadcrumb } from '@/components/board/breadcrumb';
import { themeModeScript } from '@/components/cavuno/board-theme';
import { ClientErrorReportingBoot } from '@/components/client-error-reporting-boot';
import {
  CookieConsentBanner,
  CookieConsentProvider,
  CookiePreferencesFooterAction,
} from '@/components/cookie-consent';
import { DeferredToaster } from '@/components/deferred-toaster';
import { FloatingStackProvider } from '@/components/floating-stack';
import {
  HeaderRouteActionsProvider,
  routeOwnsHeaderActions,
} from '@/components/header-route-actions';
import { Box } from '@/components/layout/box';
import { Container } from '@/components/layout/container';
import { NavigationProgress } from '@/components/navigation-progress';
import { RootSessionProvider, useRootSession } from '@/components/root-session';
import {
  MainContentTarget,
  SkipToContentLink,
} from '@/components/shell-accessibility';
import { DirectionProvider } from '@/components/ui/direction';
import { breadcrumbsCopy } from '@/copy-groups/breadcrumbs';
import { boardHeadIconLinks } from '@/lib/board-icons';
import { resolveBoardConversionAnalytics } from '@/lib/board-pixel-conversions';
import { resolveJobDetailBreadcrumbAriaLabel } from '@/lib/breadcrumb-aria-label';
import { companiesSearchFromHeader } from '@/lib/companies-search';
import { cookieConsentDecidedScript } from '@/lib/cookie-consent';
import {
  resolveHeaderRouteLabels,
  resolveHeaderSearchState,
  type HeaderSearchScope,
  type HeaderSearchSubmission,
} from '@/lib/header-search';
import {
  jobsFiltersFromHeader,
  resolveJobsSearchTarget,
} from '@/lib/jobs-search-target';
import { searchString, type UrlSearchInput } from '@/lib/pagination';
import { googleSiteVerificationMeta } from '@/lib/seo-handlers';
import {
  resolveShellBreadcrumb,
  resolveShellBreadcrumbEntities,
  resolveShellBreadcrumbTrail,
  type ShellBreadcrumbLabels,
  type ShellBreadcrumbPrivateLabels,
} from '@/lib/shell-breadcrumb';
import { staleChunkReloadScript } from '@/lib/stale-chunk-reload';
import { talentSearchFromHeader } from '@/lib/talent-search';
import { publishTalentSearchEdit } from '@/lib/talent-search-edits';
import { useViewerUnreadCount } from '@/lib/use-viewer-unread-count';

// Server: static components. Client: lazy chunks. SSR renders the footer and
// analytics on every page; see header-search-enhanced.tsx for why a
// server-side React.lazy there can hang the isolate. The lazies below stay
// plain: SSR has no session (no user, empty preview), so it never renders
// them.
const LazyFooter = createIsomorphicFn()
  .server(() => Footer)
  .client(() =>
    lazy(() =>
      import('../components/Footer').then((mod) => ({ default: mod.default })),
    ),
  )();

const LazyAnalyticsScripts = createIsomorphicFn()
  .server(() => AnalyticsScripts)
  .client(() =>
    lazy(() =>
      import('@/components/analytics-scripts').then(({ AnalyticsScripts }) => ({
        default: AnalyticsScripts,
      })),
    ),
  )();

const LazyMessagesDockController = lazy(() =>
  import('./-messages-dock-controller').then(({ MessagesDockController }) => ({
    default: MessagesDockController,
  })),
);

const LazyMessagesNavController = lazy(() =>
  import('./-messages-nav-controller').then(({ MessagesNavController }) => ({
    default: MessagesNavController,
  })),
);

const PSEUDO_LOCALES = new Set(['en-XA', 'ar-XB']);

const PRIVATE_BREADCRUMB_PREFIXES = [
  '/auth',
  '/me',
  '/account',
  '/matches',
  '/saved-jobs',
  '/authorize',
  '/settings',
  '/messages',
  '/alerts',
] as const;

function isPrivateBreadcrumbPath(pathname: string): boolean {
  if (pathname.startsWith('/employers/')) return true;
  return PRIVATE_BREADCRUMB_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function resolveCrossOriginAssetPreconnect(
  logoUrl: string | null | undefined,
  documentOrigin: string | undefined,
): string | null {
  if (!logoUrl) return null;
  try {
    const assetOrigin = new URL(logoUrl).origin;
    if (
      assetOrigin === 'null' ||
      (documentOrigin && assetOrigin === documentOrigin)
    ) {
      return null;
    }
    return assetOrigin;
  } catch {
    return null;
  }
}

const LazyPreviewToolbar = lazy(() =>
  import('@/components/preview/preview-toolbar').then(({ PreviewToolbar }) => ({
    default: PreviewToolbar,
  })),
);

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /**
     * Listing routes opt out of the root wrapper so the Page family can own
     * the canonical 80rem content width and any intentional full-bleed bands.
     */
    fullBleed?: boolean;
    /** Migrated PageContent renders the route's single main landmark. */
    ownsMain?: boolean;
    /** Search workspaces fill the desktop viewport below their natural header. */
    fillsViewport?: boolean;
    /**
     * What the header search searches on this route, when its path does not
     * say (the product routes: `products`, whatever words their URLs use).
     */
    headerSearchScope?: HeaderSearchScope;
    /**
     * The page fills the desktop header's actions (`<HeaderRouteActions>`)
     * in place of the sign-in links; see src/components/header-route-actions.tsx.
     */
    ownsHeaderActions?: boolean;
  }
}

export const Route = createRootRoute({
  // Origin lives in CONTEXT, not loader data: the shell renders before
  // loaders resolve, and it must not wait on getRootShellData just to build
  // hreflang hrefs. Zero I/O — request URL on the server, window.location
  // on the client.
  beforeLoad: () => ({ origin: requestOrigin() }),
  // Public shell only (board + SEO + offer gate). Session chrome is
  // RootSessionProvider after paint — see getRootSessionShellData.
  // Consent is resolved client-side; this loader stays viewer-anonymous.
  loader: () => getRootShellData(),
  // Match the 30s server-side board-context isolate memo so soft navigations
  // do not fire a redundant root /_serverFn on every click while keeping
  // feature-flag propagation bounded to 30s.
  staleTime: 30_000,
  head: ({ loaderData }) => {
    const board = loaderData?.board;
    const seo = loaderData?.seo;
    const gsc = googleSiteVerificationMeta(seo?.googleSiteVerification);
    // Brand icons from board.context() (`logoUrl` + `icons`), not board.seo().
    // Empty / not-yet-generated packs fall back to starter public/ assets.
    const iconLinks = boardHeadIconLinks(board);
    const assetOrigin = resolveCrossOriginAssetPreconnect(
      board?.logoUrl,
      loaderData?.origin,
    );
    const defaultOgImage = loaderData?.publicOrigin
      ? `${loaderData.publicOrigin}/og`
      : null;
    return {
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { title: board?.name ?? m.rootFallback_title() },
        { name: 'theme-color', content: themeTokens.light['--background'] },
        ...(defaultOgImage
          ? [
              { property: 'og:image', content: defaultOgImage },
              { name: 'twitter:card', content: 'summary_large_image' },
              { name: 'twitter:image', content: defaultOgImage },
            ]
          : []),
        ...(gsc ? [gsc] : []),
      ],
      links: [
        ...(assetOrigin ? [{ rel: 'preconnect', href: assetOrigin }] : []),
        ...(themeMeta.fontsImport
          ? [{ rel: 'stylesheet', href: themeMeta.fontsImport }]
          : []),
        ...iconLinks,
        {
          rel: 'manifest',
          href: '/site.webmanifest',
          crossOrigin: 'use-credentials',
        },
      ],
    };
  },
  shellComponent: RootDocument,
  component: RootLayout,
  // The backstop for the ROOT loader failing (board context, offer gate):
  // nothing else is mounted, so this supplies the page's `<main>`. A rejecting
  // loader in a child route is rendered at that match by the router's
  // `defaultErrorComponent` (see src/router.tsx) inside the chrome — it does
  // not bubble here on the server.
  errorComponent: RootErrorPage,
});

function RootErrorPage(props: ErrorComponentProps) {
  return (
    <main>
      <AppRouteErrorPage {...props} />
    </main>
  );
}

function RootLayout() {
  const {
    board,
    offerGate,
    publishableKey,
    contactEnabled,
    impressumAvailable,
    mcpServerAvailable,
    previewAvailable,
    viewAs,
  } = Route.useLoaderData();

  useEffect(() => {
    if (!viewAs) return;
    const controller = new AbortController();
    void import('../lib/view-as-listener').then(({ listenForViewAs }) => {
      if (controller.signal.aborted) return;
      controller.signal.addEventListener('abort', listenForViewAs(viewAs));
    });
    return () => controller.abort();
  }, [viewAs]);

  // Embed widget: no site chrome, no session island, no BoardAnalyticsBoot
  // (first-party analytics). Third-party iframe.
  const isEmbed = useRouterState({
    select: (s) => s.location.pathname.startsWith('/embed'),
  });
  // The coming-soon gate is captured as a standalone static page at publish
  // (see src/routes/coming-soon-gate.tsx): no site chrome or session island.
  const isComingSoonGate = useRouterState({
    select: (s) => s.location.pathname === '/coming-soon-gate',
  });
  if (isEmbed) {
    return (
      <MainContentTarget>
        <main className="p-4">
          <Outlet />
        </main>
      </MainContentTarget>
    );
  }

  if (isComingSoonGate) return <Outlet />;

  return (
    <RootSessionProvider
      candidatePaywall={board.features.candidatePaywall}
      previewAvailable={previewAvailable}
    >
      <RootChrome
        board={board}
        offerGate={offerGate}
        publishableKey={publishableKey}
        contactEnabled={contactEnabled}
        impressumAvailable={impressumAvailable}
        mcpServerAvailable={mcpServerAvailable}
      />
    </RootSessionProvider>
  );
}

function RootChrome({
  board,
  offerGate,
  publishableKey,
  contactEnabled,
  impressumAvailable,
  mcpServerAvailable,
}: {
  board: Awaited<ReturnType<typeof getRootShellData>>['board'];
  offerGate: Awaited<ReturnType<typeof getRootShellData>>['offerGate'];
  publishableKey: string;
  contactEnabled: boolean;
  impressumAvailable: boolean;
  mcpServerAvailable: boolean;
}) {
  const {
    user,
    avatarUrl,
    employerCompanies,
    hasAccessGrant,
    preview,
    clearSession,
  } = useRootSession();
  const [messagingUnreadCount, publishMessagingUnreadCount] =
    useViewerUnreadCount(user?.id ?? null);
  const isFullBleed = useRouterState({
    select: (s) => s.matches.some((match) => match.staticData?.fullBleed),
  });
  // Only while its component renders; the router-default error page supplies
  // the landmark itself when it stands in for one of these routes.
  const ownsMain = useRouterState({
    select: (s) => s.matches.some((match) => match.staticData?.ownsMain),
  });
  const fillsViewport = useRouterState({
    select: (s) => s.matches.some((match) => match.staticData?.fillsViewport),
  });
  // A route that fills the header's actions slot itself (the product page).
  const ownsHeaderActions = useRouterState({
    select: (s) => routeOwnsHeaderActions(s.matches),
  });
  const [headerActionsSlot, setHeaderActionsSlot] =
    useState<HTMLElement | null>(null);
  const [headerActionsFilled, setHeaderActionsFilled] = useState(false);
  const headerActions = useMemo(
    () => ({
      target: ownsHeaderActions ? headerActionsSlot : null,
      onFilledChange: setHeaderActionsFilled,
    }),
    [ownsHeaderActions, headerActionsSlot],
  );
  // The deepest rendered route's declared header search scope, if any.
  const routeSearchScope = useRouterState({
    select: (s) =>
      s.matches
        .map((match) => match.staticData?.headerSearchScope)
        .filter((scope) => scope !== undefined)
        .at(-1),
  });
  // Subscribe only to pathname and the three search keys the header search
  // bar actually displays — query-only selections like `?selectedJob=...` or
  // filter/page updates must not re-render the entire root chrome.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Sign-in, password and token pages load no analytics or ad scripts (see
  // src/lib/credential-routes.ts). A script loaded on an earlier page stays
  // active after a soft navigation here; token links open with a full load.
  const credentialPage = useRouterState({
    select: (s) => isCredentialRoute(s.matches),
  });
  const skipTracking = credentialPage || Boolean(documentSample());
  // The location whose matches are rendered. `location` moves to the next URL
  // as soon as a navigation starts, while `matches` (and so the header's
  // loader labels) stay on the previous page until its loaders finish; the
  // header search reads this one so a place's slug and its name always come
  // from the same page.
  const committedPathname = useRouterState({
    select: (s) => (s.resolvedLocation ?? s.location).pathname,
  });
  const committedSearchInput = useRouterState({
    select: (s) => {
      // SAFETY: TanStack route search values are URL-serializable scalars;
      // searchString safely decodes only the 3 keys the header reads.
      const raw = (s.resolvedLocation ?? s.location).search as UrlSearchInput;
      return {
        q: searchString(raw.q),
        query: searchString(raw.query),
        place: searchString(raw.place),
      };
    },
    structuralSharing: true,
  });
  const resolvedHeaderLabels = useRouterState({
    select: (state) => resolveHeaderRouteLabels(state.matches),
    structuralSharing: true,
  });
  const breadcrumbEntities = useRouterState({
    select: (state) => resolveShellBreadcrumbEntities(state.matches),
    structuralSharing: true,
  });
  const breadcrumbOverride = useRouterState({
    select: (state) => resolveShellBreadcrumbTrail(state.matches),
  });
  const navigate = useNavigate();
  const router = useRouter();
  // Lazy-load the 25 private/auth breadcrumb messages only when visiting a
  // private or auth pathname so public pages never bundle them in the shell.
  const needsPrivateBreadcrumbLabels = isPrivateBreadcrumbPath(pathname);
  const [privateBreadcrumbLabels, setPrivateBreadcrumbLabels] = useState<
    Partial<ShellBreadcrumbPrivateLabels> | undefined
  >(undefined);
  useEffect(() => {
    if (!needsPrivateBreadcrumbLabels || privateBreadcrumbLabels) return;
    let cancelled = false;
    void import('@/lib/shell-breadcrumb-private-labels').then(
      ({ resolvePrivateBreadcrumbLabels }) => {
        if (cancelled) return;
        startTransition(() => {
          setPrivateBreadcrumbLabels(resolvePrivateBreadcrumbLabels());
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [needsPrivateBreadcrumbLabels, privateBreadcrumbLabels]);
  // What an accept switches on, for the recorded banner version: the same
  // conditions BoardAnalyticsBoot, AnalyticsScripts and BoardAdsBoot load on.
  const consentTrackers = useMemo(
    () => ({
      cavunoAnalytics: publishableKey.startsWith('pk_'),
      ga4: Boolean(board.analytics.ga4MeasurementId),
      gtm: Boolean(board.analytics.gtmId),
      metaPixel: Boolean(board.analytics.metaPixelId),
      linkedInInsight: Boolean(board.analytics.linkedInPartnerId),
      adsense: board.ads.enabled && Boolean(board.ads.clientId),
    }),
    [publishableKey, board.analytics, board.ads],
  );
  const conversionAnalytics = useMemo(
    () => resolveBoardConversionAnalytics(board.analytics),
    [board.analytics],
  );

  // Once after hydration, report path templates to the builder parent when
  // this board is embedded in the preview iframe. The tree comes off the
  // live router instance — importing routeTree.gen here would cycle (it
  // imports every route including this one), and a dynamic import of it is
  // ineffective anyway since router.tsx holds it in the client entry.
  useEffect(() => {
    // A normal public tab has no builder parent, so do not walk the route
    // tree merely to let emitRoutesReport no-op.
    if (window.parent === window) return;
    // SAFETY: emitRoutesReport reads the router tree structurally
    // (id/path/fullPath/children), all of which TanStack routeTree provides.
    emitRoutesReport(router.routeTree as never);
  }, [router]);
  // Identity-aware default search scope: an approved employer hunts talent
  // (when the board's directory is visible to them); everyone else hunts
  // jobs. Section routes (companies/talent/blog) still override.
  const isApprovedEmployer = (employerCompanies ?? []).some(
    (membership) => membership.status === 'approved',
  );
  const headerSearch = resolveHeaderSearchState(
    committedPathname,
    committedSearchInput,
    resolvedHeaderLabels.location,
    resolvedHeaderLabels.query,
    isApprovedEmployer && board.talentDirectoryVisibility !== 'off'
      ? 'talent'
      : 'jobs',
    routeSearchScope,
  );
  // On /talent the location field filters candidates, so it suggests the
  // places candidates live in rather than places with jobs. The jobs field
  // also suggests any town or city where the board turns that on.
  const locationSuggestions = useLocationSuggestions(
    board.language,
    headerSearch.scope === 'talent' ? 'talent' : 'jobs',
    { placeSuggestions: board.features.placeSuggestions },
  );
  const keywordSuggestions = useKeywordSuggestions(
    headerSearch.scope === 'jobs',
  );
  const companyMarketSuggestions = useCompanyMarketSuggestions(
    headerSearch.scope === 'companies',
  );
  const blogSuggestions = useBlogSuggestions(headerSearch.scope === 'blog');
  // Breadcrumb nav aria-label only — do not import the full jobDetail copy
  // family (21 messages × locales) into the unsplittable root for one string.
  // Operator overrides ride the same jobCardLabels.breadcrumbAriaLabel key
  // that jobDetailCopy resolves via resolveCopyGroup.
  const breadcrumbAriaLabel = resolveJobDetailBreadcrumbAriaLabel();
  const breadcrumbLabels: ShellBreadcrumbLabels = {
    ...breadcrumbsCopy(),
    // Static pages the SDK's breadcrumb copy does not cover: their own page
    // titles, matching the trails their loaders inject once data arrives.
    contact: m.contact_title(),
    pricing: m.pricing_title(),
    employers: m.employerLanding_title(),
    jobSeekers: m.candidateLanding_title(),
    memberships: m.memberships_title(),
    tip: m.footer_tipLabel(),
    help: m.help_title(),
    mcp: m.footer_mcpLabel(),
  };
  const shellBreadcrumb = resolveShellBreadcrumb({
    pathname,
    labels: breadcrumbLabels,
    privateLabels: needsPrivateBreadcrumbLabels
      ? privateBreadcrumbLabels
      : undefined,
    entities: {
      ...breadcrumbEntities,
      location: breadcrumbEntities.location ?? resolvedHeaderLabels.location,
      query: breadcrumbEntities.query ?? resolvedHeaderLabels.query,
    },
    override: breadcrumbOverride,
  });

  function submitHeaderSearch({
    scope,
    query,
    location: selectedLocation,
    term,
    market,
  }: HeaderSearchSubmission) {
    const currentLocation = router.state.location;
    if (scope === 'companies') {
      if (market) {
        void navigate({
          to: '/companies/markets/$market',
          params: { market: market.slug },
        });
        return;
      }

      void navigate({
        to: '/companies',
        search: companiesSearchFromHeader(
          currentLocation.pathname,
          // SAFETY: the current route's search is URL-serializable input.
          currentLocation.search as UrlSearchInput,
          query,
        ),
      });
      return;
    }

    if (scope === 'products') {
      void navigate({ to: '/products', search: { q: query } });
      return;
    }

    if (scope === 'help') {
      void navigate({ to: '/help', search: { q: query } });
      return;
    }

    if (scope === 'talent') {
      // SAFETY: the current route's search is URL-serializable input.
      const next = talentSearchFromHeader(
        currentLocation.search as UrlSearchInput,
        {
          query,
          place: selectedLocation?.slug,
        },
      );
      publishTalentSearchEdit(next);
      void navigate({
        to: '/talent',
        search: next,
      });
      return;
    }

    if (scope === 'blog') {
      if (term?.type === 'post') {
        void navigate({
          to: '/blog/$postSlug',
          params: { postSlug: term.slug },
        });
        return;
      }
      if (term?.type === 'tag') {
        void navigate({
          to: '/blog/tag/$tagSlug',
          params: { tagSlug: term.slug },
        });
        return;
      }
      void navigate({ to: '/blog', search: { q: query } });
      return;
    }

    void navigate(
      resolveJobsSearchTarget({
        query,
        location: selectedLocation,
        term,
        filters: jobsFiltersFromHeader(
          currentLocation.pathname,
          // SAFETY: the current route's search is URL-serializable input.
          currentLocation.search as UrlSearchInput,
        ),
      }),
    );
  }

  const header = (
    <Header
      boardName={board.name}
      logoUrl={board.logoUrl}
      user={user}
      language={board.language}
      features={board.features}
      hasAccessGrant={hasAccessGrant}
      employerCompanies={employerCompanies}
      avatarUrl={avatarUrl}
      onSignOut={clearSession}
      talentDirectoryVisibility={board.talentDirectoryVisibility}
      hasMembershipPage={offerGate.hasMembershipPage}
      hasProductsPage={offerGate.hasProductsPage}
      routeActionsRef={ownsHeaderActions ? setHeaderActionsSlot : undefined}
      routeActionsFilled={ownsHeaderActions && headerActionsFilled}
      messagesNav={
        user && board.features.messaging ? (
          <Suspense fallback={null}>
            <LazyMessagesNavController
              key={user.id}
              enabled={user.emailVerified}
              onUnreadCount={publishMessagingUnreadCount}
            />
          </Suspense>
        ) : undefined
      }
      search={{
        ...headerSearch,
        onSubmit: submitHeaderSearch,
        keywordSuggestions,
        blogSuggestions,
        companyMarketSuggestions,
        locationSuggestions,
      }}
    />
  );
  const routeContentInner = ownsMain ? (
    <MainContentTarget
      className={fillsViewport ? 'flex-1 md:h-full md:min-h-0' : 'flex-1'}
    >
      <Outlet />
    </MainContentTarget>
  ) : isFullBleed ? (
    <MainContentTarget className="flex flex-1 flex-col">
      <main className="flex-1">
        <Outlet />
      </main>
    </MainContentTarget>
  ) : (
    <MainContentTarget className="flex flex-1 flex-col">
      <main className="flex-1">
        <Container width="wide">
          <Box paddingY={{ base: '8', md: '10' }}>
            <Outlet />
          </Box>
        </Container>
      </main>
    </MainContentTarget>
  );
  const routeContent = (
    <HeaderRouteActionsProvider value={headerActions}>
      {routeContentInner}
    </HeaderRouteActionsProvider>
  );

  const onBoardAdPage = isBoardAdPage(pathname);

  return (
    // Outside the consent provider: it reads `ads.googleConsentMessage`.
    <BoardAdsProvider ads={board.ads}>
      <BoardAdNavigationBridge>
        <CookieConsentProvider
          required={board.analytics.cookieConsentRequired}
          publishableKey={publishableKey}
          trackers={consentTrackers}
        >
          <BoardAdPreviewProvider
            enabled={Boolean(
              preview.devToolsEnabled ||
              preview.capability.canPreview ||
              preview.demoConfigured,
            )}
          >
            <BoardConversionAnalyticsProvider
              boardSlug={board.slug}
              analytics={conversionAnalytics}
            >
              {/* Consent state wraps the whole chrome: the banner (floating stack),
          the footer's "Cookie preferences" reopener, the job-alert prompt's
          yield, and the analytics gate all read the same choice. The embed
          iframe path above deliberately gets neither trackers nor banner. */}
              {/* Analytics + footer are below-the-fold / post-consent — keep them out
          of the initial public JS budget (PageSpeed unused-JS on index). */}

              {skipTracking ? null : (
                <>
                  <Suspense fallback={null}>
                    <LazyAnalyticsScripts analytics={board.analytics} />
                  </Suspense>
                  <BoardAnalyticsBoot publishableKey={publishableKey} />
                </>
              )}
              <BoardAuthConversionTracker />
              <FloatingStackProvider
                adsEnabled={Boolean(
                  !skipTracking &&
                  board.ads.enabled &&
                  board.ads.clientId &&
                  onBoardAdPage,
                )}
              >
                <NavigationProgress />
                {fillsViewport ? (
                  <div className="md:grid md:h-dvh md:grid-rows-[auto_minmax(0,1fr)]">
                    {header}
                    {routeContent}
                  </div>
                ) : (
                  <>
                    {header}
                    {routeContent}
                  </>
                )}
                <Suspense fallback={null}>
                  <LazyFooter
                    breadcrumb={
                      shellBreadcrumb ? (
                        <ShellBreadcrumb
                          items={shellBreadcrumb.items}
                          ariaLabel={breadcrumbAriaLabel}
                        />
                      ) : undefined
                    }
                    connected={shellBreadcrumb !== null}
                    flush={fillsViewport}
                    boardName={board.name}
                    logoUrl={board.logoUrl}
                    language={board.language}
                    showCavunoBranding={board.showCavunoBranding}
                    primaryDomain={board.primaryDomain}
                    slug={board.slug}
                    features={board.features}
                    footer={board.footer}
                    contactEnabled={contactEnabled}
                    impressumAvailable={impressumAvailable}
                    mcpServerAvailable={mcpServerAvailable}
                    talentDirectoryVisibility={board.talentDirectoryVisibility}
                    hasEmployerOfferPage={offerGate.hasEmployerOfferPage}
                    hasMembershipPage={offerGate.hasMembershipPage}
                    viewerRole={user?.role ?? null}
                    hasCandidatePricingPage={offerGate.hasCandidatePricingPage}
                    hasTipPage={offerGate.hasTipPage}
                    cookiePreferencesAction={<CookiePreferencesFooterAction />}
                  />
                </Suspense>
                <CookieConsentBanner />
                {skipTracking ? null : (
                  <BoardAdsBoot
                    key={pathname}
                    adPage={onBoardAdPage}
                    hasMobileBottomBar={/\/companies\/[^/]+\/jobs\/[^/]+\/?$|\/products\/[^/]+\/?$/.test(
                      pathname,
                    )}
                  />
                )}
                {user &&
                user.emailVerified &&
                board.features.messaging &&
                !pathname.startsWith('/messages') ? (
                  // Keyed by viewer: the dock holds polled inbox + open-thread state
                  // that must unmount wholesale when the signed-in identity changes
                  // (sign-out/in, persona switch) — never survive across viewers. The
                  // whole messaging surface is hidden when the board flag is off.
                  <Suspense fallback={null}>
                    <LazyMessagesDockController
                      key={user.id}
                      unreadCount={messagingUnreadCount}
                    />
                  </Suspense>
                ) : null}
                {!import.meta.env.CAVUNO_HOSTED_PREVIEW &&
                (preview.devToolsEnabled ||
                  preview.capability.canPreview ||
                  preview.demoConfigured) ? (
                  <Suspense fallback={null}>
                    <LazyPreviewToolbar
                      capability={preview.capability}
                      personas={preview.personas}
                      activePersonaId={preview.activePersonaId}
                      viewer={
                        user
                          ? {
                              displayName: user.displayName,
                              email: user.email,
                              role: user.role,
                            }
                          : null
                      }
                      config={toPreviewBoardConfig(board)}
                      demoConfigured={preview.demoConfigured}
                      demoBoardPrivate={preview.demoBoardPrivate}
                      dataSource={preview.dataSource}
                    />
                  </Suspense>
                ) : null}
              </FloatingStackProvider>
            </BoardConversionAnalyticsProvider>
          </BoardAdPreviewProvider>
        </CookieConsentProvider>
      </BoardAdNavigationBridge>
    </BoardAdsProvider>
  );
}

/**
 * Isolated router-state subscriber for SPA ad remounting so pagination and
 * filter changes update `BoardAdSlot` keys without re-rendering `RootChrome`.
 */
function BoardAdNavigationBridge({ children }: { children: React.ReactNode }) {
  const navigationKey = useRouterState({
    select: (state) => {
      const loc = state.resolvedLocation ?? state.location;
      return toAdNavigationKey(loc.pathname, loc.searchStr ?? '');
    },
  });
  return (
    <BoardAdNavigationProvider navigationKey={navigationKey}>
      {children}
    </BoardAdNavigationProvider>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const { origin } = Route.useRouteContext();
  // Theme mode is repo-canonical (theme.css → resolved module).
  const mode =
    themeMeta.mode === 'dark' || themeMeta.mode === 'light'
      ? themeMeta.mode
      : ('system' as const);
  const locale = getLocale();
  const direction = localeDirection(locale);
  return (
    // The SAME resolved direction the document declares, published as React
    // context so components whose direction lives in JS rather than CSS can
    // read it (recharts axes, embla's scroll axis) and Base UI reads it for
    // popup placement. Computed in this server render, so the value is
    // already correct on the first byte and hydration cannot flip it.
    <DirectionProvider direction={direction}>
      <html
        data-cavuno-view-as={documentSample()}
        // The document declares the runtime locale: the base
        // locale (=== board language, generation-time invariant) on
        // unprefixed routes, the chrome locale under /de/-style prefixes.
        lang={locale}
        // …and its writing direction, server-side on the first byte, so
        // logical properties and `rtl:` variants resolve before paint
        // rather than mirroring the page after hydration. en/de/fr → ltr;
        // the ar-XB pseudo-bidi CI locale → rtl.
        dir={direction}
        className={mode === 'dark' ? 'dark' : undefined}
        data-theme-mode={mode}
        suppressHydrationWarning
      >
        <head>
          {/* en-XA / ar-XB are the CI coverage pseudo-locales (never for
            humans or crawlers): noindex them. Compare as string[] so the
            branch typechecks under the prod 3-locale Locale union and the
            QA 5-locale build. */}
          {PSEUDO_LOCALES.has(locale) && (
            <meta name="robots" content="noindex, nofollow" />
          )}
          {/* Chrome now translates end to end, so the locale variants are
            first-class: hreflang alternates here + localized
            self-canonicals per page (selfUrl) make /de/ and /fr/
            indexable instead of consolidating into the base locale. */}
          <AlternateLinks origin={origin} />
          <HeadContent />
        </head>
        <body className="bg-background text-foreground flex min-h-screen flex-col font-sans antialiased">
          {/* System-mode resolution before first paint (no theme flash). */}
          <script dangerouslySetInnerHTML={{ __html: themeModeScript(mode) }} />
          {/* Before the cookie banner is parsed: a visitor who already chose
            never sees it (see cookieConsentDecidedScript). */}
          <script
            dangerouslySetInnerHTML={{ __html: cookieConsentDecidedScript() }}
          />
          {/* Before any lazy import: a chunk the current deploy no longer
            ships reloads the document once instead of crashing the page. */}
          <script
            dangerouslySetInnerHTML={{ __html: staleChunkReloadScript() }}
          />
          <SkipToContentLink label={m.siteHeader_skipToContentLabel()} />
          <ClientErrorReportingBoot />
          {children}
          <DeferredToaster />
          <Scripts />
        </body>
      </html>
    </DirectionProvider>
  );
}
