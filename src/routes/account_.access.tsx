/**
 * Candidate job-access paywall reference flow:
 *
 *   offers → connected-account embedded checkout → poll grant → ungated + manage
 *
 * This file owns the route: the loader lives in `./-access-loader` and the
 * page component in `./-access-page`, so this route file exports only `Route`
 * and stays cleanly code-split out of the shared shell.
 */
import { createFileRoute } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { createAccessLoader, type AccessSearch } from './-access-loader';
import { AccessPage } from './-access-page';

import {
  CandidateRouteErrorPage,
  CandidateRoutePendingPage,
} from '@/components/candidate-route-state';
import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export const Route = createFileRoute('/account_/access')({
  staticData: { ownsMain: true },
  pendingComponent: CandidateRoutePendingPage,
  errorComponent: CandidateRouteErrorPage,
  // Keys are omitted rather than set to `undefined` when absent, so plain
  // `<Link to="/account/access">` (the header avatar menu) needs no search
  // prop and renders without a trailing `?`. `returnTo` is kept raw here and
  // sanitized with `safeRedirectPath` at the point of navigation and, in the
  // loader, before it is nested into an auth bounce.
  validateSearch: (search: UrlSearchInput): AccessSearch => {
    const out: AccessSearch = {};
    const sessionId = searchString(search.session_id);
    const returnTo = searchString(search.returnTo);
    const offerKey = searchString(search.offerKey);
    if (sessionId) out.session_id = sessionId;
    if (returnTo) out.returnTo = returnTo;
    if (offerKey) out.offerKey = offerKey;
    return out;
  },
  loader: createAccessLoader(),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(loaderData?.seo.boardName, m.accountAccess_title()),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: AccessPage,
});
