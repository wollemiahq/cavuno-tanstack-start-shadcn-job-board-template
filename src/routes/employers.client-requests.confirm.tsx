import { createFileRoute, getRouteApi } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import {
  ClientRequestConfirmView,
  loadClientRequestConfirm,
  type ClientRequestAnswer,
} from './-employers.client-requests.confirm';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

const rootApi = getRouteApi('__root__');

/**
 * The answer an email link carries in `?answer=`, if it is one. It lives here,
 * not in the page module, because `validateSearch` rides the shared shell.
 */
function parseClientRequestAnswer(
  value: string | undefined,
): ClientRequestAnswer | undefined {
  return value === 'confirm' || value === 'decline' ? value : undefined;
}

export const Route = createFileRoute('/employers/client-requests/confirm')({
  validateSearch: (search: UrlSearchInput) => ({
    token: searchString(search.token) ?? '',
    answer: parseClientRequestAnswer(searchString(search.answer)),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadClientRequestConfirm(deps),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(
          loaderData?.seo.boardName,
          m.clientRequestConfirm_pageTitle(),
        ),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: ClientRequestConfirmPage,
});

function ClientRequestConfirmPage() {
  const { request, token, answer } = Route.useLoaderData();
  const { board } = rootApi.useLoaderData();
  return (
    <ClientRequestConfirmView
      key={token}
      token={token}
      initialAnswer={answer}
      initialRequest={request}
      boardName={board.name}
    />
  );
}
