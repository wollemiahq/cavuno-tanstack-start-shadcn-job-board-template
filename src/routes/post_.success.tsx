import { createFileRoute } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { getJobPostingCheckout } from '../server/post';
import { getSeoBase } from '../server/queries';
import { PostCheckoutSuccessView } from './-post-checkout-outcome';

import { JobPostPurchaseTracker } from '@/components/job-post-purchase-tracker';
import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

export const Route = createFileRoute('/post_/success')({
  staticData: { ownsMain: true },
  // Stripe appends `session_id`; the page reads the checkout with it to push
  // GA4 `purchase` once the payment is confirmed.
  validateSearch: (search: UrlSearchInput): { session_id?: string } => {
    const sessionId = searchString(search.session_id);
    return sessionId ? { session_id: sessionId } : {};
  },
  loader: () => getSeoBase(),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(loaderData?.boardName, m.postCheckout_successTitle()),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: PostSuccessPage,
});

function PostSuccessPage() {
  const { session_id: sessionId } = Route.useSearch();
  return (
    <>
      <JobPostPurchaseTracker
        sessionId={sessionId}
        getCheckoutAction={getJobPostingCheckout}
      />
      <PostCheckoutSuccessView />
    </>
  );
}
