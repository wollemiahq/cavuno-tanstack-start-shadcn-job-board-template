/**
 * `/me/purchases` — the signed-in user's purchased digital products, over
 * `board.purchases.mine()`. Signed out, it sends the visitor to sign in.
 */
import { createFileRoute } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { PurchasesPageView } from './-me.purchases';
import { createPurchasesLoader } from './-me.purchases-loader';

import {
  CandidateRouteErrorPage,
  CandidateRoutePendingPage,
} from '@/components/candidate-route-state';
import { headTitle } from '@/lib/page-title';

export const cavunoPage = 'mePurchases';

export const Route = createFileRoute('/me/purchases')({
  staticData: { ownsMain: true },
  pendingComponent: CandidateRoutePendingPage,
  errorComponent: CandidateRouteErrorPage,
  loader: () => createPurchasesLoader()(),
  head: ({ loaderData }) => ({
    meta: [
      { title: headTitle(loaderData?.seo.boardName, m.mePurchases_title()) },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: PurchasesPage,
});

function PurchasesPage() {
  const { purchases } = Route.useLoaderData();
  return <PurchasesPageView purchases={purchases} />;
}
