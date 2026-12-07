import {
  type ClientRequestPreview,
  isBoardApiError,
  isNotFound,
  type AcceptCompanyMemberInviteBody,
  type AgencyClientAccess,
  type AgencyClientsListQuery,
  type AgencyClientsSearchQuery,
  type ConfirmWorkEmailBody,
  type CreateCompanyBody,
  type CreateCompanyMemberInviteBody,
  type CreateEmployerJobBody,
  type CreateTalentListBody,
  type CompanyMemberInvitePreview,
  type EmployerCheckoutBody,
  type EmployerCompanySearchQuery,
  type RequestAgencyClientsBody,
  type SendWorkEmailBody,
  type TalentListMember,
  type UpdateCompanyMemberRoleBody,
  type UpdateEmployerCompanyBody,
  type UpdateEmployerJobBody,
  type UpdateTalentListBody,
} from '@cavuno/board';
/**
 * Authenticated server functions — the `/employers/dashboard` employer surface
 * (the `board.me.companies.*` SDK, new in @cavuno/board 1.21.0). Auth is
 * enforced per function via the session middleware; each wraps a
 * `board.me.companies.*` call with the bearer headers the session middleware
 * resolved plus the board-access grant the board-access middleware resolved (so
 * a password-protected board answers).
 *
 * Reads used by route loaders are `gatedRead`-wrapped: a password wall
 * (`board_password_required`) redirects to `/password`; anything else bubbles
 * to the loader. Interactive mutations return a discriminated `{ ok }` result so
 * the API's message (slug taken, payment required, stage limit, …) reaches the
 * form — the grant simply rides along (established by the page load).
 */
import { createMiddleware, createServerFn } from '@tanstack/react-start';

import { getBoard } from '../lib/board';
import {
  boardAccessMiddleware,
  type BoardAccessContext,
} from '../lib/board-access-middleware';
import {
  requireSessionMiddleware,
  type SessionContext,
} from '../lib/session-middleware';
import { gatedRead } from './board-access';
import { listingRadiusKm, placeListingSort } from './listing-place-cache';
import { withNamedFeatures } from './post-plans';

import {
  parseJobFormViolations,
  type JobFormViolation,
} from '@/board/job-form';
import {
  parseProfileFieldViolations,
  type ProfileFieldViolation,
} from '@/board/profile-field-violations';
import { searchString } from '@/lib/pagination';
import type {
  SavedPeopleFilters,
  TalentListFilters,
} from '@/lib/talent-search';

export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: string;
      message: string;
      /** The broken Job form rules of a `jobs_constraint_violation`. */
      violations?: JobFormViolation[];
      /** The fields a profile custom field or collection write refused. */
      fieldViolations?: ProfileFieldViolation[];
      /** The body fields a `validation_bad_request` refused, by name. */
      fields?: string[];
    };

export async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    // `message` is wire English — clients resolve display copy from `code`
    // (and, for a Job form rule, from `violations`) via boardErrorMessage.
    if (!isBoardApiError(error)) {
      return { ok: false, code: 'unknown', message: 'Something went wrong.' };
    }
    const failure: ActionResult<T> = {
      ok: false,
      code: error.code,
      message: error.message,
    };
    const violations = parseJobFormViolations(error.details);
    if (violations.length > 0) failure.violations = violations;
    const fieldViolations = parseProfileFieldViolations(error.details);
    if (fieldViolations.length > 0) failure.fieldViolations = fieldViolations;
    const fields = refusedFields(error.details);
    if (error.code === 'validation_bad_request' && fields.length > 0) {
      failure.fields = fields;
    }
    return failure;
  }
}

/**
 * A `validation_bad_request` from a domain rule (e.g. a work email off the
 * company's domain) details its refusals as `{ [field]: string[] }`. Only the
 * field names cross the server-fn boundary — the messages are wire English.
 */
function refusedFields<T>(details: T): string[] {
  if (details === null || details === undefined || Object(details) !== details)
    return [];
  // SAFETY: Board API error details are object records; a field refusal is a
  // non-empty message array, re-checked below before its key is reported.
  const refusals = details as FieldRefusals;
  return Object.keys(refusals).filter((field) => {
    const messages = refusals[field];
    return (
      Array.isArray(messages) &&
      messages.length > 0 &&
      messages.every((message) => searchString(message) !== undefined)
    );
  });
}

/** The documented `details` of a domain-rule `validation_bad_request`. */
type FieldRefusals = Record<string, ReadonlyArray<string> | undefined>;

type ErrorDetails = { email?: string };
function invitedEmailFromDetails<T>(details: T): string | undefined {
  if (details === null || details === undefined || Object(details) !== details)
    return undefined;
  // SAFETY: Board API error details are object records; only the optional
  // email field is read and decoded before being returned.
  const row = details as ErrorDetails;
  return searchString(row.email);
}

/** Bearer + board-access grant for one gated `/me/companies/*` call. */
function authedHeaders(context: SessionContext & BoardAccessContext) {
  return { ...context.authHeaders, ...context.boardAccessHeaders };
}

/** Primary-email gate for every authenticated employer workspace operation. */
export const verifiedBoardUserMiddleware = createMiddleware({
  type: 'function',
})
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .server(async ({ next, context }) => {
    const me = await getBoard().me.retrieve(undefined, {
      headers: authedHeaders(context),
    });
    if (!me.emailVerified) throw new Error('EMAIL_UNVERIFIED');
    return next({ context });
  });

// ── Companies & claims ──────────────────────────────────────────────────────

/** Every company the signed-in board user manages or has claimed. */
export const listCompanies = createServerFn({ method: 'GET' })
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.list({ headers: authedHeaders(context) }),
    ),
  );

export const searchCompanies = createServerFn({ method: 'GET' })
  .validator((input: EmployerCompanySearchQuery) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.search(data, { headers: authedHeaders(context) }),
    ),
  );

export const createCompany = createServerFn({ method: 'POST' })
  .validator((input: CreateCompanyBody) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.create(data, { headers: authedHeaders(context) }),
    ),
  );

export const claimCompany = createServerFn({ method: 'POST' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.claim(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const cancelClaim = createServerFn({ method: 'POST' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.cancelClaim(data.slug, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

/**
 * The signed-in manager's editable company record (`board.me.companies.retrieve`,
 * an `EmployerCompany`). Unlike the public `companies.retrieve`, this returns the
 * write-side fields the profile form edits — `summary` (tagline), the social
 * URLs, and `logoUrl` — so the form prefills from the same shape it submits. A
 * gated read like the workspace.
 */
export const getEmployerCompany = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.retrieve(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const updateCompany = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; body: UpdateEmployerCompanyBody }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.update(data.slug, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

/**
 * The company's owner-editable custom fields and collection selections
 * (`retrieveCustomFields` / `retrieveObjectReferences`) and their item
 * verification statuses (`listVerifications`), including private
 * fields the public form layout never lists. Each read degrades to `null`
 * on its own, so an API without them still renders the built-in form.
 */
export const getCompanyProfileFields = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async () => {
      const headers = authedHeaders(context);
      const companies = getBoard().me.companies;
      const [customFields, objectReferences, verifications] = await Promise.all(
        [
          companies
            .retrieveCustomFields(data.slug, { headers })
            .catch(() => null),
          companies
            .retrieveObjectReferences(data.slug, { headers })
            .catch(() => null),
          // Item verification statuses; empty when the board verifies none.
          companies.listVerifications(data.slug, { headers }).catch(() => null),
        ],
      );
      return { customFields, objectReferences, verifications };
    }),
  );

export const deleteCompany = createServerFn({ method: 'POST' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.delete(data.slug, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

export const listCompanyMembers = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.listMembers(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const updateCompanyMemberRole = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      slug: string;
      memberId: string;
      body: UpdateCompanyMemberRoleBody;
    }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.updateMemberRole(data.slug, data.memberId, data.body, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

export const removeCompanyMember = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; memberId: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.removeMember(data.slug, data.memberId, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

export const leaveCompany = createServerFn({ method: 'POST' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.leave(data.slug, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

export const listCompanyInvites = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.listInvites(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const createCompanyInvite = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; body: CreateCompanyMemberInviteBody }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.createInvite(data.slug, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const revokeCompanyInvite = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; inviteId: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.revokeInvite(data.slug, data.inviteId, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

/**
 * Accept a company member invite as the signed-in user. Session-gated but NOT
 * behind the verified-email gate: the API accepts for an unverified session
 * (the invite link proves the inbox, so accepting marks the email verified),
 * which is what lets an invitee who just registered from the join page land
 * in the company without a verification round trip.
 */
export const acceptCompanyInvite = createServerFn({ method: 'POST' })
  .validator((input: AcceptCompanyMemberInviteBody) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    try {
      return {
        ok: true as const,
        data: await getBoard().me.acceptInvite(data, {
          headers: authedHeaders(context),
        }),
      };
    } catch (error) {
      if (isBoardApiError(error)) {
        const email = invitedEmailFromDetails(error.details);
        const body = {
          ok: false as const,
          code: error.code,
          message: error.message,
        };
        if (email) return { ...body, email };
        return {
          ...body,
        };
      }
      return {
        ok: false as const,
        code: 'unknown',
        message: 'Something went wrong.',
      };
    }
  });

/**
 * The invite behind a `/employers/invites/accept?token=…` link, read before
 * sign-in so the page can show who is inviting whom (`board.invites.preview`).
 * No session needed. `null` when the token matches no invite; any other
 * failure propagates to the route's error boundary. The token rides in the
 * POST body and is never logged.
 */
export const previewCompanyInvite = createServerFn({ method: 'POST' })
  .validator((input: { token: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(
    async ({ data, context }): Promise<CompanyMemberInvitePreview | null> => {
      try {
        return await getBoard().invites.preview(
          { token: data.token },
          { headers: context.boardAccessHeaders },
        );
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
  );

/**
 * The agency request behind a `/employers/client-requests/confirm?token=…`
 * link, for the client contact who was emailed it
 * (`board.clientRequests.preview`). No session needed: holding the link is
 * the proof. `null` when the token matches no request.
 */
export const previewClientRequest = createServerFn({ method: 'POST' })
  .validator((input: { token: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(async ({ data, context }): Promise<ClientRequestPreview | null> => {
    try {
      return await getBoard().clientRequests.preview(
        { token: data.token },
        { headers: context.boardAccessHeaders },
      );
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  });

/** The client contact confirms or declines (`board.clientRequests.answer`). */
export const answerClientRequest = createServerFn({ method: 'POST' })
  .validator((input: { token: string; answer: 'confirm' | 'decline' }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().clientRequests.answer(data, {
        headers: context.boardAccessHeaders,
      }),
    ),
  );

/**
 * Company logo upload — the client posts FormData with a `slug` and a `logo`
 * file, mirroring the candidate avatar flow (`uploadAvatar`). Wraps
 * `board.me.companies.uploadLogo(slug, file)`, which returns the updated
 * `EmployerCompany` (its new `logoUrl`); the caller invalidates to repaint.
 */
export const uploadCompanyLogo = createServerFn({ method: 'POST' })
  .validator((data) => {
    if (!(data instanceof FormData)) {
      throw new Error('Expected FormData');
    }
    const slug = searchString(data.get('slug'));
    if (!slug) {
      throw new Error('Expected a company slug');
    }
    const file = data.get('logo');
    if (!(file instanceof File)) {
      throw new Error('Expected a logo file');
    }
    return { slug, file };
  })
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    getBoard().me.companies.uploadLogo(data.slug, data.file, {
      headers: authedHeaders(context),
    }),
  );

export const sendWorkEmail = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; body: SendWorkEmailBody }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.workEmail.verify(data.slug, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

/**
 * Confirm a work-email verification from the emailed link — the token IS the
 * authorization (the endpoint is `auth: ['none']` + open-allowlisted), so
 * there is NO session or board-access grant to carry, unlike every other
 * `/me/companies/*` call. Returns the membership in its new state (`approved`
 * on a domain match, else `awaiting_admin`). Powers `/auth/verify-work-email`.
 *
 * Hits the FLAT `POST /auth/verify-work-email`, not the slug-scoped
 * `/me/companies/:slug/work-email/confirm` this used to call. The emailed link
 * carries only a token, so there was never a slug to pass — we sent an empty
 * one and the route bailed to `verified=invalid`, which read to the employer
 * as "the link expired" on a perfectly good first click. The server ignored
 * the slug anyway: the token alone identifies the membership.
 */
export const confirmWorkEmail = createServerFn({ method: 'POST' })
  .validator((input: { body: ConfirmWorkEmailBody }) => input)
  .handler(({ data }) => run(() => getBoard().auth.verifyWorkEmail(data.body)));

// ── Agency clients ──────────────────────────────────────────────────────────

export const listAgencyClients = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; query?: AgencyClientsListQuery }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.clients.list(data.slug, data.query, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const searchAgencyClients = createServerFn({ method: 'GET' })
  .validator(
    (input: { slug: string; query: AgencyClientsSearchQuery }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.clients.search(data.slug, data.query, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const requestAgencyClients = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; body: RequestAgencyClientsBody }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.clients.request(data.slug, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const cancelAgencyClientRequest = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; accessId: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.clients.cancelRequest(data.slug, data.accessId, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

// ── Jobs ────────────────────────────────────────────────────────────────────

/** The company-management page payload: the membership (company header +
 * edit-form prefill), the company's jobs (all statuses), its reusable
 * billing options, and (for approved recruitment agencies) authorized clients. */
export const getCompanyWorkspace = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; clientCompanyId?: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async () => {
      const headers = authedHeaders(context);
      const board = getBoard();
      const jobsQuery = data.clientCompanyId
        ? { clientCompanyId: data.clientCompanyId }
        : undefined;
      const [memberships, jobs, billingOptions, plans] = await Promise.all([
        board.me.companies.list({ headers }),
        board.me.companies.jobs.list(data.slug, jobsQuery, { headers }),
        board.me.companies.billingOptions.list(data.slug, { headers }),
        // The public job-posting plans (the `billing.type: 'new'` checkout
        // options). Resilient: null if the catalog read fails, so the page
        // still loads and the picker still offers any reusable credits.
        withNamedFeatures(
          board.jobPosting
            .plans(undefined, { headers })
            .then((result) => result.data),
        ).catch(() => null),
      ]);
      const membership =
        memberships.data.find((m) => m.company.slug === data.slug) ?? null;
      const isAgency = membership?.company.accountType === 'recruitment_agency';
      const agencyClients: AgencyClientAccess[] = isAgency
        ? await board.me.companies.clients
            .list(data.slug, undefined, { headers })
            .then((result) => result.data)
            .catch(() => [])
        : [];
      return {
        slug: data.slug,
        membership,
        jobs,
        billingOptions,
        plans: plans ?? [],
        // A failed read is not a board without plans: only this one is
        // worth retrying.
        plansUnavailable: plans === null,
        agencyClients,
      };
    }),
  );

/** One job's full detail (edit-form prefill). Gated read like the workspace. */
export const getJob = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; id: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.jobs.retrieve(data.slug, data.id, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const createJob = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; body: CreateEmployerJobBody }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.jobs.create(data.slug, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const updateJob = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; id: string; body: UpdateEmployerJobBody }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.jobs.update(data.slug, data.id, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const deleteJob = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; id: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.jobs.delete(data.slug, data.id, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

export const publishJob = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; id: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.jobs.publish(data.slug, data.id, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const unpublishJob = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; id: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.jobs.unpublish(data.slug, data.id, {
        headers: authedHeaders(context),
      }),
    ),
  );

/** Pay for / publish a held draft. Returns the checkout result — when
 * `status === 'checkout'` the caller sends the buyer to `checkoutUrl`. */
export const checkoutJob = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; id: string; body: EmployerCheckoutBody }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.jobs.checkout(data.slug, data.id, data.body, {
        headers: authedHeaders(context),
      }),
    ),
  );

// ── Reporting — per-job stats + the company timeseries ──────────────────────

/**
 * Per-job reporting funnel for every job the company owns (views, apply
 * clicks, native applications), keyed by `jobId`. A gated read like the
 * workspace; carries no cache tags, so it stays no-store under the authed
 * read-cache policy. The endpoint zero-fills on an analytics outage and never
 * fails on stats, so a `0` means "no activity" OR "analytics briefly down".
 */
export const getEmployerJobStats = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.jobStats.retrieve(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

/**
 * Daily views + apply-clicks aggregated across the company's jobs, ascending
 * by date. Defaults to the API's last-30-days window when `since`/`until` are
 * omitted. Gated read, no cache tags — no-store like the per-job stats.
 */
export const getEmployerJobStatsTimeseries = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; since?: string; until?: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.jobStats.timeseries(
        data.slug,
        { since: data.since, until: data.until },
        { headers: authedHeaders(context) },
      ),
    ),
  );

// ── Reporting — company profile-page views ──────────────────────────────────

/**
 * The company's profile-page view total over the API's last-30-days window
 * (`/companies/{slug}` itself, tabs + bots excluded). A gated read like the
 * workspace; carries no cache tags, so it stays no-store under the authed
 * read-cache policy. The endpoint zero-fills on an analytics outage, so a `0`
 * means "no views" OR "analytics briefly down" — the surface renders an honest
 * empty state either way.
 */
export const getEmployerProfileStats = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.profileStats.retrieve(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

/**
 * Daily profile-page views, ascending by date. Defaults to the API's
 * last-30-days window when `since`/`until` are omitted. Gated read, no cache
 * tags — no-store like the summary retrieve.
 */
export const getEmployerProfileStatsTimeseries = createServerFn({
  method: 'GET',
})
  .validator((input: { slug: string; since?: string; until?: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.profileStats.timeseries(
        data.slug,
        { since: data.since, until: data.until },
        { headers: authedHeaders(context) },
      ),
    ),
  );

// ── ATS — applicants + pipeline stages ──────────────────────────────────────

/** One job's pipeline (job header + stage rail + applicants with timelines). */
export const getPipeline = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; job: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.applicants.list(
        data.slug,
        { job: data.job },
        { headers: authedHeaders(context) },
      ),
    ),
  );

export const listEmployerJobs = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.jobs.list(data.slug, undefined, {
        headers: authedHeaders(context),
      }),
    ),
  );

export const saveSourcedCandidate = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; job: string; candidateBoardUserId: string }) =>
      input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.sourcedCandidates.add(
        data.slug,
        {
          job: data.job,
          candidateBoardUserId: data.candidateBoardUserId,
        },
        { headers: authedHeaders(context) },
      ),
    ),
  );

export type TalentListRecord = {
  id: string;
  object: 'talent_list';
  name: string;
  filters: TalentListFilters;
  jobId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  /** People saved to this list (at most 500). */
  memberCount: number;
};

export const listTalentLists = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.talentLists.list(data.slug, {
        headers: authedHeaders(context),
      }),
    ),
  );

/** Jobs + saved searches in one verified `/me` — talent directory chrome. */
export const getEmployerTalentWorkspace = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    const [jobs, lists] = await Promise.all([
      gatedRead(context, () =>
        getBoard().me.companies.jobs.list(data.slug, undefined, { headers }),
      ),
      gatedRead(context, () =>
        getBoard().me.companies.talentLists.list(data.slug, { headers }),
      ),
    ]);
    return { jobs, lists };
  });

export const createTalentList = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      slug: string;
      name: string;
      filters?: TalentListFilters;
      job?: string;
    }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() => {
      const body: CreateTalentListBody = { name: data.name };
      if (data.filters) body.filters = data.filters;
      if (data.job) body.job = data.job;
      return getBoard().me.companies.talentLists.create(data.slug, body, {
        headers: authedHeaders(context),
      });
    }),
  );

export const updateTalentList = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      slug: string;
      listId: string;
      name?: string;
      filters?: TalentListFilters;
      job?: string | null;
    }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() => {
      const body: UpdateTalentListBody = {};
      if (data.name !== undefined) body.name = data.name;
      if (data.filters !== undefined) body.filters = data.filters;
      if (data.job !== undefined) body.job = data.job;
      return getBoard().me.companies.talentLists.update(
        data.slug,
        data.listId,
        body,
        {
          headers: authedHeaders(context),
        },
      );
    }),
  );

export const deleteTalentList = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; listId: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.talentLists.remove(data.slug, data.listId, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );

// ── Saved people on a talent list (ADR-0142) ────────────────────────────────

export type SavedPeoplePage = {
  data: TalentListMember[];
  /** Saved people the filters (and stage) keep. */
  count: number;
  /** Every visible saved person, before filters. */
  total: number;
};

/**
 * One page of the people saved to a list, filtered like `/talent`. `stage`
 * (comma-separated application stages, on a list linked to a job) keeps
 * those whose application on that job sits at one of them.
 */
export type SavedPeopleRequest = {
  slug: string;
  listId: string;
  query: SavedPeopleFilters;
  offset: number;
  limit: number;
  stage?: string;
};

export const listSavedPeople = createServerFn({ method: 'GET' })
  .validator((input: SavedPeopleRequest) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (): Promise<SavedPeoplePage> => {
      const headers = authedHeaders(context);
      const { within, ...query } = data.query;
      const placeRead = query.place
        ? getBoard()
            .taxonomy.places.resolve(query.place, { headers })
            .catch(() => null)
        : Promise.resolve(null);
      // The search distance widens a city or locality place like `/talent`.
      const radius = query.place
        ? await listingRadiusKm(query.place, placeRead, within)
        : undefined;
      const sort = await placeListingSort(query.sort, query.place, placeRead);
      const page = await getBoard().me.companies.talentLists.members.list(
        data.slug,
        data.listId,
        {
          ...query,
          sort,
          radius,
          stage: data.stage,
          offset: data.offset,
          limit: data.limit,
        },
        { headers },
      );
      return {
        data: page.data,
        count: page.count ?? page.data.length,
        total: page.total,
      };
    }),
  );

/** The lists of the company one candidate is saved to. */
export const listTalentListMemberships = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; candidate: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, () =>
      getBoard().me.companies.talentLists.memberships(
        data.slug,
        { candidate: data.candidate },
        { headers: authedHeaders(context) },
      ),
    ),
  );

/**
 * Save a person to a list. Idempotent; a list linked to a job also
 * shortlists them onto that job server-side. A full list is
 * `talent_list_full` (409).
 */
export const addTalentListMember = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; listId: string; candidateBoardUserId: string }) =>
      input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.talentLists.members.add(
        data.slug,
        data.listId,
        { candidateBoardUserId: data.candidateBoardUserId },
        { headers: authedHeaders(context) },
      ),
    ),
  );

/** Remove a person from a list. Never touches a job pipeline. */
export const removeTalentListMember = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; listId: string; candidateBoardUserId: string }) =>
      input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.talentLists.members.remove(
          data.slug,
          data.listId,
          data.candidateBoardUserId,
          { headers: authedHeaders(context) },
        )
        .then(() => null),
    ),
  );

export const convertSourcedCandidate = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; sourcedId: string; stage: string }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard().me.companies.sourcedCandidates.convert(
        data.slug,
        data.sourcedId,
        { stage: data.stage },
        { headers: authedHeaders(context) },
      ),
    ),
  );

export const moveApplicant = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; applicationId: string; stageId: string }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.applicants.move(
          data.slug,
          data.applicationId,
          { stageId: data.stageId },
          { headers: authedHeaders(context) },
        )
        .then(() => null),
    ),
  );

export const bulkRejectApplicants = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; applicationIds: string[] }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.applicants.bulkReject(
          data.slug,
          { applicationIds: data.applicationIds },
          { headers: authedHeaders(context) },
        )
        .then(() => null),
    ),
  );

export const addApplicantNote = createServerFn({ method: 'POST' })
  .validator(
    (input: { slug: string; applicationId: string; body: string }) => input,
  )
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.applicants.addNote(
          data.slug,
          data.applicationId,
          { body: data.body },
          { headers: authedHeaders(context) },
        )
        .then(() => null),
    ),
  );

export const createStage = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; jobId: string; label: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.pipelineStages.create(
          data.slug,
          { jobId: data.jobId, label: data.label },
          { headers: authedHeaders(context) },
        )
        .then(() => null),
    ),
  );

export const renameStage = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; stageId: string; label: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.pipelineStages.update(
          data.slug,
          data.stageId,
          { label: data.label },
          { headers: authedHeaders(context) },
        )
        .then(() => null),
    ),
  );

export const removeStage = createServerFn({ method: 'POST' })
  .validator((input: { slug: string; stageId: string }) => input)
  .middleware([verifiedBoardUserMiddleware])
  .handler(({ data, context }) =>
    run(() =>
      getBoard()
        .me.companies.pipelineStages.remove(data.slug, data.stageId, {
          headers: authedHeaders(context),
        })
        .then(() => null),
    ),
  );
