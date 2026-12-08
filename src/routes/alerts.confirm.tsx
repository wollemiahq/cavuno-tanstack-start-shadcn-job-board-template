/**
 * /alerts/confirm?token=… — where confirmation emails sent before
 * /subscribe/confirm link (the board's canonical domain, which this starter
 * serves). Kept working for those links; it renders the same page as
 * /subscribe/confirm.
 */
import { createFileRoute } from '@tanstack/react-router';

import {
  ConfirmPageView,
  confirmTitle,
  loadConfirm,
  type ConfirmSearch,
} from './-alerts.confirm';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export const Route = createFileRoute('/alerts/confirm')({
  staticData: { ownsMain: true },
  validateSearch: (search: UrlSearchInput): ConfirmSearch => ({
    token: searchString(search.token),
  }),
  loaderDeps: ({ search }) => search,
  loader: loadConfirm,
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(loaderData?.seo.boardName, confirmTitle(loaderData)),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: ConfirmPage,
});

function ConfirmPage() {
  return <ConfirmPageView data={Route.useLoaderData()} />;
}
