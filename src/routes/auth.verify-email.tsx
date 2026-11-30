/**
 * Email-verification landing — the route linked from board-auth emails.
 * The emailed link carries this deployment's origin when its publishable
 * key has a registered origin. Consumes ?token= on load.
 */
import { createFileRoute, isRedirect } from '@tanstack/react-router';

import { candidateReturnTo } from '../lib/candidate-return-to';
import { m } from '../paraglide/messages';
import { VerifyEmailView } from './-auth.verify-email';
import {
  loadVerifyEmail,
  type VerifySearch,
} from './-auth.verify-email-loader';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export const Route = createFileRoute('/auth/verify-email')({
  validateSearch: (search: UrlSearchInput): VerifySearch => ({
    token: searchString(search.token),
    returnTo: candidateReturnTo(search.returnTo),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    try {
      return await loadVerifyEmail(deps);
    } catch (error) {
      if (isRedirect(error)) throw error;
      return {
        status: 'invalid' as const,
        returnTo: deps.returnTo,
        seo: { boardName: '', language: 'en', origin: '' },
      };
    }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(loaderData?.seo.boardName, m.authVerifyEmail_title()),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const { status, returnTo } = Route.useLoaderData();
  const search = Route.useSearch();
  const fallbackReturnTo = returnTo ?? search.returnTo;
  return <VerifyEmailView status={status} returnTo={fallbackReturnTo} />;
}
