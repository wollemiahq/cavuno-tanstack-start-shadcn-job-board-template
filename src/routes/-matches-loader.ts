import { isNotFound as isApiNotFound } from '@cavuno/board';
import { isRedirect, notFound, redirect } from '@tanstack/react-router';

import { candidateReturnTo } from '../lib/candidate-return-to';
import { getRecommendedJobs } from '../server/account';
import { getPaywallOffers } from '../server/paywall';
import { getFreshBoardContext, getSeoBase } from '../server/queries';
import { getNotificationPreferences } from '../server/settings';

import { candidateOffersForFeature } from '@/board/paywall-offer';
import {
  incomingAuthSearch,
  mergeAuthConversionSearch,
  type LocationAuthSearch,
} from '@/lib/board-datalayer-events';
import { candidateLoaderError } from '@/lib/candidate-loader-error';
import { recommendedJobsEmptyKind } from '@/lib/recommended-jobs';

export type MatchesLoaderDependencies = {
  getBoardContext: () => Promise<{
    features: { jobRecommendationsEnabled?: boolean };
  }>;
  getRecommendedJobs: () => ReturnType<typeof getRecommendedJobs>;
  getSeoBase: () => Promise<{ boardName: string }>;
  /** Offers for the lock UI — only read once the board has refused. */
  getPaywallOffers: () => ReturnType<typeof getPaywallOffers>;
  getNotificationPreferences: () => ReturnType<
    typeof getNotificationPreferences
  >;
};

const matchesLoaderDependencies: MatchesLoaderDependencies = {
  getBoardContext: getFreshBoardContext,
  getRecommendedJobs,
  getSeoBase,
  getPaywallOffers,
  getNotificationPreferences,
};

export function createMatchesLoader(
  dependencies: MatchesLoaderDependencies = matchesLoaderDependencies,
) {
  return async (context?: {
    location?: LocationAuthSearch & { href: string };
  }) => {
    const returnTo = candidateReturnTo(context?.location?.href ?? '/matches');
    // The context read gives the route a fast, clean 404 for a disabled
    // surface. If that freshness probe is transiently unavailable, continue
    // to the recommendation API: it enforces the same gate authoritatively
    // and preserves the existing auth redirects.
    const board = await dependencies.getBoardContext().catch(() => null);
    if (board?.features.jobRecommendationsEnabled === false) throw notFound();
    try {
      const [recommended, seo] = await Promise.all([
        dependencies.getRecommendedJobs(),
        dependencies.getSeoBase(),
      ]);
      if (recommended.employerOnly) {
        return { locked: false as const, ...recommended, seo };
      }
      // Finish the profile first; email delivery is a later choice. A failed
      // preference read must not hide matches or guess that emails are off.
      const preferences =
        recommendedJobsEmptyKind(recommended) === 'empty'
          ? await dependencies.getNotificationPreferences().catch(() => null)
          : null;
      return {
        locked: false as const,
        ...recommended,
        seo,
        emailPreference:
          preferences?.data.find(
            (pref) => pref.channel === 'recommendedJobEmails',
          ) ?? null,
      };
    } catch (error) {
      if (isRedirect(error)) throw error;
      if (isApiNotFound(error)) throw notFound();
      const authFailure = candidateLoaderError(error);
      if (authFailure === 'paywall-locked') {
        // Entitlement is per job-seeker plan and is not on the wire, so the
        // lock is rendered from the refusal, not pre-computed from context.
        const [offers, seo] = await Promise.all([
          dependencies.getPaywallOffers().catch(() => ({ data: [] })),
          dependencies.getSeoBase(),
        ]);
        return {
          locked: true as const,
          offers: candidateOffersForFeature(offers.data, 'matches'),
          seo,
        };
      }
      if (authFailure === 'email-unverified') {
        throw redirect({
          to: '/auth/verify-email-required',
          search: mergeAuthConversionSearch(
            { returnTo },
            incomingAuthSearch(context?.location),
          ),
        });
      }
      if (authFailure === 'unauthenticated') {
        throw redirect({
          to: '/auth/sign-in',
          search: { returnTo },
        });
      }
      throw error;
    }
  };
}

/** The loader's shapes: the recommendations, the employer state, or the plan lock. */
export type MatchesData = Awaited<
  ReturnType<ReturnType<typeof createMatchesLoader>>
>;
