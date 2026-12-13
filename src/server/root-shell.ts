import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';

import {
  failClosedJobRecommendations,
  readContactPageFlag,
  readMcpServerFlag,
  readProductsFlag,
  readTipJarFlag,
} from '../board/board-feature-flags';
import { impressumHasContent } from '../content/legal/impressum-availability';
import { getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import {
  getDataSource,
  isDemoBoardConfigured,
  isDemoBoardPrivate,
} from '../lib/data-source.server';
import { getServerEnv } from '../lib/env';
import { normalizeOrigin } from '../lib/public-origin-core';
import { resolveSubscriptionEntryVisible } from '../lib/subscription-entry';
import { EMPTY_GRANT } from '../lib/talent-access-empty';
import { enabledScenarios, type ViewAs } from '../lib/view-as';
import { currentSample } from '../lib/view-as-request.server';
import { getContactForRoot } from './contact';
import { resolvePreviewStateForViewer } from './preview';
import {
  getBoardContext,
  getBoardSeo,
  getEmployerOfferGate,
  getProductsLinkFallback,
  getStaleBoardContext,
  getTipLinkFallback,
} from './queries';

/**
 * Public root shell only — board identity, SEO, footer gates.
 *
 * Fully viewer-anonymous: the document must render byte-identically for
 * consented and undecided visitors so the edge cache can reuse one copy.
 * Consent is resolved client-side after paint (CookieConsentProvider).
 *
 * Session / employer / paywall / preview used to fan out here on EVERY request
 * (including cold anonymous SEO hits). Those are not needed to paint public
 * chrome: they resolve client-side via `getRootSessionShellData` after first
 * paint (hard-refresh signed-in users may see a brief Sign-in → account swap;
 * soft navs keep session state in the root tree).
 */
export const getRootShellData = createServerFn({ method: 'GET' }).handler(
  async () => {
    // The root loader re-runs on every document AND every soft navigation,
    // so it reads the per-isolate memo (one upstream read per isolate per
    // window) rather than a fresh read each time. Chrome may lag an operator
    // flag flip by up to that window; routes that must enforce a flag at once
    // (e.g. /matches) still make their own fresh read, and the API enforces
    // it authoritatively. If the memo has expired and the re-read fails,
    // render from the last good context with recommendations failed closed.
    const boardContext = getBoardContext().catch(async () => {
      const cached = await getStaleBoardContext();
      return {
        ...cached,
        features: failClosedJobRecommendations(cached.features),
      };
    });
    const [board, seo, planGate, contactEnabled, hasProductsPage, hasTipPage] =
      await Promise.all([
        boardContext,
        // seo() 503s when the pk_ has no registered public origin (local
        // unpublished API). Ads.txt / IndexNow / GSC must not 500 the shell.
        getBoardSeo().catch(() => ({
          canonicalBase: null,
          googleSiteVerification: null,
        })),
        getEmployerOfferGate(),
        // The footer Contact link rides the board context. Only a context from
        // an API that predates `features.contactPage` costs a `/contact` read.
        boardContext.then(
          async ({ features }) =>
            readContactPageFlag(features) ??
            (await getContactForRoot())?.enabled === true,
        ),
        // The header Products link and footer Tip link ride the board context
        // the same way. Only an API that predates the flags costs a
        // `/products` or `/tip-jar` read; never probe those per render.
        boardContext.then(
          async ({ features }) =>
            readProductsFlag(features) ?? (await getProductsLinkFallback()),
        ),
        boardContext.then(
          async ({ features }) =>
            readTipJarFlag(features) ?? (await getTipLinkFallback()),
        ),
      ]);

    const env = getServerEnv();
    const sample = currentSample();
    const viewAs: ViewAs | undefined = env.viewAsBoard
      ? {
          scenario: sample?.scenario ?? 'guest',
          scenarios: sample?.scenarios ?? enabledScenarios(board.features),
        }
      : undefined;
    const requestOrigin = new URL(getRequest().url).origin;
    return {
      // This deployment's own origin — hreflang alternates and localized
      // self-canonicals reference THIS site, not the hosted board.
      origin: requestOrigin,
      // Canonical public origin for crawler-facing absolute URLs (default og:image).
      publicOrigin: normalizeOrigin(seo.canonicalBase) ?? requestOrigin,
      // Public publishable key (pk_…) — same credential Board API + analytics.
      publishableKey: env.board,
      board,
      seo: {
        googleSiteVerification: seo.googleSiteVerification ?? null,
      },
      offerGate: { ...planGate, hasProductsPage, hasTipPage },
      contactEnabled,
      mcpServerAvailable: readMcpServerFlag(board.features),
      // Decided here so no client chunk imports legal content: the rule reads
      // every translation file.
      impressumAvailable: impressumHasContent(),
      viewAs,
      previewAvailable:
        Boolean(sample) || env.devTools === true || isDemoBoardConfigured(),
    };
  },
);

function previewFallback() {
  return {
    capability: {
      canPreview: false as const,
      reason: 'not-sandbox' as const,
    },
    personas: [],
    activePersonaId: null,
    demoConfigured: isDemoBoardConfigured(),
    demoBoardPrivate: isDemoBoardPrivate(),
    dataSource: getDataSource(),
    devToolsEnabled: getServerEnv().devTools,
  };
}

/**
 * Viewer identity (user and profile photo) for signed-in chrome. Memberships and entitlements follow in
 * separate RPCs so Account is not blocked on companies / paywall / preview.
 */
export const getRootSessionShellData = createServerFn({
  method: 'GET',
})
  .middleware([boardAccessMiddleware])
  .handler(async ({ context }) => {
    const headers = context.boardAccessHeaders;
    if (!context.session) {
      return { user: null, avatarUrl: null };
    }
    const board = getBoard();
    try {
      const [user, avatarUrl] = await Promise.all([
        board.me.retrieve(undefined, { headers }),
        // The account button shows the viewer's photo. A failed read only
        // costs the photo: the button falls back to initials.
        board.me.profile
          .retrieve(undefined, { headers })
          .then((profile) => profile.avatarUrl ?? null)
          .catch(() => null),
      ]);
      return { user, avatarUrl };
    } catch {
      return { user: null, avatarUrl: null };
    }
  });

/** Preview toolbar, candidate paywall grant, and talent-access — after chrome. */
export const getRootSessionEntitlements = createServerFn({
  method: 'GET',
})
  .middleware([boardAccessMiddleware])
  .handler(async ({ context }) => {
    const headers = context.boardAccessHeaders;
    if (!context.session) {
      return {
        preview:
          await resolvePreviewStateForViewer(null).catch(previewFallback),
        hasGrant: false,
        talentAccess: EMPTY_GRANT,
      };
    }

    let email: string | null = null;
    let emailVerified = false;
    try {
      const user = await getBoard().me.retrieve(undefined, { headers });
      email = user.email ?? null;
      emailVerified = user.emailVerified;
    } catch {
      return {
        preview:
          await resolvePreviewStateForViewer(null).catch(previewFallback),
        hasGrant: false,
        talentAccess: EMPTY_GRANT,
      };
    }

    const [preview, hasGrant, talentAccess] = await Promise.all([
      resolvePreviewStateForViewer(email).catch(previewFallback),
      emailVerified
        ? getBoard()
            .me.access.grant({ headers })
            .then((grant) => grant.hasAccess)
            .catch(() => false)
        : Promise.resolve(false),
      getBoard()
        .me.talentAccess.retrieve({ headers })
        .catch(() => EMPTY_GRANT),
    ]);

    return { preview, hasGrant, talentAccess };
  });

/**
 * Combined post-hydration session bootstrap — collapses the 3-RPC chain
 * (`getRootSessionShellData` -> `listCompanies` + `getRootSessionEntitlements`)
 * into a single server function with a single `me.retrieve` call while
 * preserving `avatarUrl` for the account button.
 */
export const getRootSessionBootstrap = createServerFn({
  method: 'GET',
})
  .middleware([boardAccessMiddleware])
  .handler(async ({ context }) => {
    const headers = context.boardAccessHeaders;
    if (!context.session) {
      return {
        user: null,
        avatarUrl: null,
        employerCompanies: null,
        hasGrant: false,
        talentAccess: EMPTY_GRANT,
        preview:
          await resolvePreviewStateForViewer(null).catch(previewFallback),
      };
    }

    const board = getBoard();
    const avatarUrlP = board.me.profile
      .retrieve(undefined, { headers })
      .then((profile) => profile.avatarUrl ?? null)
      .catch(() => null);
    const talentAccessP = board.me.talentAccess
      .retrieve({ headers })
      .catch(() => EMPTY_GRANT);

    let user: Awaited<ReturnType<typeof board.me.retrieve>>;
    try {
      user = await board.me.retrieve(undefined, { headers });
    } catch {
      return {
        user: null,
        avatarUrl: null,
        employerCompanies: null,
        hasGrant: false,
        talentAccess: EMPTY_GRANT,
        preview:
          await resolvePreviewStateForViewer(null).catch(previewFallback),
      };
    }

    const [avatarUrl, employerCompanies, preview, hasGrant, talentAccess] =
      await Promise.all([
        avatarUrlP,
        user.emailVerified
          ? board.me.companies
              .list({ headers })
              .then((result) => result.data)
              .catch(() => null)
          : Promise.resolve(null),
        resolvePreviewStateForViewer(user.email ?? null).catch(previewFallback),
        user.emailVerified
          ? board.me.access
              .grant({ headers })
              .then((grant) => grant.hasAccess)
              .catch(() => false)
          : Promise.resolve(false),
        talentAccessP,
      ]);

    return {
      user,
      avatarUrl,
      employerCompanies,
      hasGrant,
      talentAccess,
      preview,
    };
  });

/** Combine public board flags with the session grant bit. */
export function resolveRootHasAccessGrant(
  candidatePaywall: boolean,
  hasGrant: boolean,
) {
  return resolveSubscriptionEntryVisible(candidatePaywall, hasGrant);
}
