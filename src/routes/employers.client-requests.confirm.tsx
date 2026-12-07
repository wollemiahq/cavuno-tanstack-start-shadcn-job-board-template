import { createFileRoute, getRouteApi } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import {
  ClientRequestConfirmView,
  loadClientRequestConfirm,
  parseClientRequestAnswer,
} from './-employers.client-requests.confirm';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

const rootApi = getRouteApi('__root__');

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
