import { isRedirect, redirect } from '@tanstack/react-router';

import { getMyAlerts } from '../server/account';
import { getPaywallOffers } from '../server/paywall';
import { getAnchorJobPaths, getSeoBase, searchPlaces } from '../server/queries';

import { resolveAnchorJobPaths } from '@/board/job-alert-match';
import { candidateOffersForFeature } from '@/board/paywall-offer';
import {
  incomingAuthSearch,
  mergeAuthConversionSearch,
  type LocationAuthSearch,
} from '@/lib/board-datalayer-events';
import { candidateLoaderError } from '@/lib/candidate-loader-error';

export type AlertsLoaderDependencies = {
  getMyAlerts: typeof getMyAlerts;
  getAnchorJobPaths: typeof getAnchorJobPaths;
  searchPlaces: typeof searchPlaces;
  getSeoBase: () => Promise<{ boardName: string }>;
  getPaywallOffers: () => ReturnType<typeof getPaywallOffers>;
};

const alertsLoaderDependencies: AlertsLoaderDependencies = {
  getMyAlerts,
  getAnchorJobPaths,
  searchPlaces,
  getSeoBase,
  getPaywallOffers,
};

export function createAlertsLoader(
  dependencies: AlertsLoaderDependencies = alertsLoaderDependencies,
) {
  return async ({ location }: { location: LocationAuthSearch }) => {
    try {
      const alertsPromise = dependencies.getMyAlerts();
      const [alerts, anchorJobPaths, places, seo] = await Promise.all([
        alertsPromise,
        alertsPromise.then((list) =>
          resolveAnchorJobPaths(list.data, dependencies.getAnchorJobPaths),
        ),
        // Name resolution only — an unavailable directory must not take the
        // alerts page down (ids render as-is instead).
        dependencies.searchPlaces({ data: {} }).catch(() => ({ data: [] })),
        dependencies.getSeoBase(),
      ]);
      return {
        locked: false as const,
        alerts,
        places,
        anchorJobPaths,
        seo,
      };
    } catch (error) {
      if (isRedirect(error)) throw error;
      const authFailure = candidateLoaderError(error);
      if (authFailure === 'paywall-locked') {
        // Alert entitlement rides the viewer's job-seeker plan and is not on
        // the wire — the lock comes from the board's refusal, not a flag.
        const [offers, seo] = await Promise.all([
          dependencies.getPaywallOffers().catch(() => ({ data: [] })),
          dependencies.getSeoBase(),
        ]);
        return {
          locked: true as const,
          offers: candidateOffersForFeature(offers.data, 'job_alerts'),
          seo,
        };
      }
      if (authFailure === 'email-unverified') {
        throw redirect({
          to: '/auth/verify-email-required',
          search: mergeAuthConversionSearch(
            { returnTo: '/me/alerts' },
            incomingAuthSearch(location),
          ),
        });
      }
      if (authFailure === 'unauthenticated') {
        throw redirect({
          to: '/auth/sign-in',
          search: { returnTo: '/me/alerts' },
        });
      }
      throw error;
    }
  };
}
