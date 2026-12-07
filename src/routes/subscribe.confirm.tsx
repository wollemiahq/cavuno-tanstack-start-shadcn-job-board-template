/**
 * /subscribe/confirm?token=… — the double-opt-in landing a confirmation
 * email links to, for a job alert or a newsletter sign-up
 * (`BOARD_PATHS.subscribeConfirm`). `/go/alerts-confirm` lands here.
 * /alerts/confirm serves the same page for links sent before this path.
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

export const Route = createFileRoute('/subscribe/confirm')({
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
