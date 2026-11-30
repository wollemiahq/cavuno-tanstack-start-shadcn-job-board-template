/** OAuth completion landing — exchanges the callback one-time token. */
import { createFileRoute, redirect } from '@tanstack/react-router';

import { AuthLinkConfirmation } from '../components/auth-link-confirmation';
import { STORED_AUTH_FLOW_TOKEN } from '../lib/auth-flow';
import { candidateReturnTo } from '../lib/candidate-return-to';
import { m } from '../paraglide/messages';
import { exchangeOAuth } from '../server/auth';
import { OAuthCompleteView } from './-auth.oauth-complete';
import {
  loadOAuthComplete,
  type OAuthCompleteSearch,
} from './-auth.oauth-complete-loader';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export const Route = createFileRoute('/auth/oauth-complete')({
  validateSearch: (search: UrlSearchInput): OAuthCompleteSearch => ({
    token: searchString(search.token),
    returnTo: candidateReturnTo(search.returnTo),
  }),
  beforeLoad: ({ search, location }) => {
    if (!import.meta.env.SSR && search.token)
      throw redirect({ href: location.href, reloadDocument: true });
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadOAuthComplete(deps),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(
          loaderData?.seo?.boardName,
          m.authOauthComplete_title(),
        ),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: OAuthCompletePage,
});

function OAuthCompletePage() {
  const { status } = Route.useLoaderData();
  const { returnTo, token } = Route.useSearch();
  if (status === 'ready')
    return (
      <AuthLinkConfirmation
        token={token ?? STORED_AUTH_FLOW_TOKEN}
        returnTo={returnTo}
        action={exchangeOAuth}
        method="google"
        autoContinue
      />
    );
  return <OAuthCompleteView status={status} returnTo={returnTo} />;
}
