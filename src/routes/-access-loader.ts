import {
  defaultStringifySearch,
  isRedirect,
  redirect,
} from '@tanstack/react-router';

import { getAccessGrant, getPaywallOffers } from '../server/paywall';
import { getSeoBase } from '../server/queries';
import { accessReturnPath, safeReturnTo } from './-access-return';

import {
  incomingAuthSearch,
  mergeAuthConversionSearch,
  type LocationAuthSearch,
} from '@/lib/board-datalayer-events';
import { candidateLoaderError } from '@/lib/candidate-loader-error';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export type AccessSearch = {
  session_id?: string;
  returnTo?: string;
  offerKey?: string;
};

/** Search values are read before nesting this page's path into an auth bounce. */
export type AccessLocation = { search?: UrlSearchInput };

export type AccessLoaderDependencies = {
  getAccessGrant: () => ReturnType<typeof getAccessGrant>;
  getPaywallOffers: () => ReturnType<typeof getPaywallOffers>;
  getSeoBase: () => ReturnType<typeof getSeoBase>;
};

const accessLoaderDependencies: AccessLoaderDependencies = {
  getAccessGrant,
  getPaywallOffers,
  getSeoBase,
};

/**
 * The loader, dependency-explicit so its auth bounces are testable. Both
 * bounces carry the buyer's OWN destination nested inside this page's path:
 * sending bare `/account/access` truncates the listing they were unlocking,
 * so they come back from sign-in with no memory of it.
 */
export function createAccessLoader(
  dependencies: AccessLoaderDependencies = accessLoaderDependencies,
) {
  return async (context: { location: LocationAuthSearch & AccessLocation }) => {
    const { location } = context;
    const accessPath = accessReturnPath(
      safeReturnTo(searchString(location.search?.returnTo)),
    );
    const offerKey = searchString(location.search?.offerKey);
    const sessionId = searchString(location.search?.session_id);
    // Preserve the chosen opaque key through authentication only. Stripe's
    // return path intentionally omits it so a payment return cannot restart
    // checkout. Use the router codec to preserve numeric-looking strings too.
    const authValues: Pick<AccessSearch, 'offerKey' | 'session_id'> = {};
    if (offerKey) authValues.offerKey = offerKey;
    if (sessionId) authValues.session_id = sessionId;
    const authSearch = defaultStringifySearch(authValues);
    const returnTo = authSearch
      ? `${accessPath}${accessPath.includes('?') ? '&' : '?'}${authSearch.slice(1)}`
      : accessPath;
    try {
      const [grant, offers, seo] = await Promise.all([
        dependencies.getAccessGrant(),
        dependencies.getPaywallOffers(),
        // Was `seo: await getSeoBase()` in the return — a second serial wave
        // hidden in an object literal.
        dependencies.getSeoBase(),
      ]);
      return { grant, offers: offers.data, seo };
    } catch (error) {
      if (isRedirect(error)) throw error;
      const authFailure = candidateLoaderError(error);
      if (authFailure === 'email-unverified') {
        throw redirect({
          to: '/auth/verify-email-required',
          search: mergeAuthConversionSearch(
            { returnTo },
            incomingAuthSearch(location),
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
