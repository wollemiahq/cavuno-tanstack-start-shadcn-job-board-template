/** Magic-link landing — consumes ?token= and creates the starter session. */
import { createFileRoute, redirect } from '@tanstack/react-router';

import { AuthLinkConfirmation } from '../components/auth-link-confirmation';
import { STORED_AUTH_FLOW_TOKEN } from '../lib/auth-flow';
import { candidateReturnTo } from '../lib/candidate-return-to';
import { m } from '../paraglide/messages';
import { consumeMagicLink } from '../server/auth';
import { MagicLinkView } from './-auth.magic-link';
import { loadMagicLink, type MagicLinkSearch } from './-auth.magic-link-loader';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export const Route = createFileRoute('/auth/magic-link')({
  validateSearch: (search: UrlSearchInput): MagicLinkSearch => ({
    token: searchString(search.token),
    returnTo: candidateReturnTo(search.returnTo),
  }),
  beforeLoad: ({ search, location }) => {
    if (!import.meta.env.SSR && search.token)
      throw redirect({ href: location.href, reloadDocument: true });
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMagicLink(deps),
  head: ({ loaderData }) => ({
    meta: [
      { title: headTitle(loaderData?.seo?.boardName, m.authMagicLink_title()) },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: MagicLinkPage,
});

function MagicLinkPage() {
  const { status, automatic } = Route.useLoaderData();
  const { returnTo, token } = Route.useSearch();
  if (status === 'ready')
    return (
      <AuthLinkConfirmation
        token={token ?? STORED_AUTH_FLOW_TOKEN}
        returnTo={returnTo}
        action={consumeMagicLink}
        method="magic_link"
        autoContinue={automatic}
      />
    );
  return <MagicLinkView status={status} returnTo={returnTo} />;
}
