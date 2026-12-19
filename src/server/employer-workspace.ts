/**
 * Narrow employer workspace reads split out of `employers.ts` so routes that
 * only need company membership (profile, members, clients) or job-form billing
 * context (new/edit job) do not fetch the full jobs list — and so unrelated
 * routes importing `employers.ts` (such as `/talent`) do not carry extra
 * client RPC stubs.
 */
import { createMiddleware, createServerFn } from '@tanstack/react-start';

import { getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import { requireSessionMiddleware } from '../lib/session-middleware';
import { gatedRead } from './board-access';
import { requireVerifiedBoardUser } from './me-verification';
import { withNamedFeatures } from './post-plans';

import type { AgencyClientAccess } from '@cavuno/board';

const verifiedWorkspaceUserMiddleware = createMiddleware({
  type: 'function',
})
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .server(async ({ next, context }) => {
    await requireVerifiedBoardUser({
      ...context.authHeaders,
      ...context.boardAccessHeaders,
    });
    return next({ context });
  });

/**
 * Lightweight company membership lookup for employer routes that only need
 * the company's membership and role (profile, members, clients), without
 * fetching jobs, billing options, posting plans, or agency clients.
 */
export const getCompanyMembership = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedWorkspaceUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async () => {
      const headers = { ...context.authHeaders, ...context.boardAccessHeaders };
      const memberships = await getBoard().me.companies.list({ headers });
      const membership =
        memberships.data.find((m) => m.company.slug === data.slug) ?? null;
      return {
        slug: data.slug,
        membership,
      };
    }),
  );

/**
 * Job-form workspace lookup for `/jobs/new` and `/jobs/$jobId/edit`: loads
 * membership, billing options, posting plans, and agency clients without
 * fetching the company's full jobs list.
 */
export const getCompanyJobFormWorkspace = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .middleware([verifiedWorkspaceUserMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async () => {
      const headers = { ...context.authHeaders, ...context.boardAccessHeaders };
      const board = getBoard();
      const [memberships, billingOptions, plans] = await Promise.all([
        board.me.companies.list({ headers }),
        board.me.companies.billingOptions.list(data.slug, { headers }),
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
        billingOptions,
        plans: plans ?? [],
        plansUnavailable: plans === null,
        agencyClients,
      };
    }),
  );
