'use client';

import { useEffect } from 'react';

import { useBoardConversionAnalytics } from '@/components/board-conversion-analytics';
import { pushPurchaseDataLayerEvent } from '@/lib/board-datalayer-events';
import { fromStripeAmount } from '@/lib/stripe-currency';
import type { JobPostingCheckoutStatus } from '@cavuno/board';

export type GetJobPostingCheckoutAction = (input: {
  data: { sessionId: string };
}) => Promise<JobPostingCheckoutStatus | null>;

const POLL_INTERVAL_MS = 2000;
/** Stripe usually confirms within seconds; stop after about half a minute. */
const MAX_ATTEMPTS = 15;

/**
 * Push a GA4 `purchase` once Stripe returns a job poster with `session_id`
 * and the Board API reports the checkout `paid`. Polls while the payment
 * webhook is still on its way; a delayed bank payment still `processing`, a
 * failed or expired one, and an unknown session push nothing.
 */
export function JobPostPurchaseTracker({
  sessionId,
  getCheckoutAction,
}: {
  sessionId: string | undefined;
  getCheckoutAction: GetJobPostingCheckoutAction;
}) {
  const ctx = useBoardConversionAnalytics();
  const boardSlug = ctx?.boardSlug;

  useEffect(() => {
    if (!sessionId || !boardSlug) return;
    let stopped = false;
    let timerId: number | undefined;
    let attempts = 0;

    const tick = async () => {
      attempts += 1;
      let checkout: JobPostingCheckoutStatus | null;
      try {
        checkout = await getCheckoutAction({ data: { sessionId } });
      } catch {
        checkout = null;
      }
      if (stopped) return;
      if (checkout?.status === 'awaiting_payment' && attempts < MAX_ATTEMPTS) {
        timerId = window.setTimeout(tick, POLL_INTERVAL_MS);
        return;
      }
      if (
        checkout?.status !== 'paid' ||
        checkout.amountCents === null ||
        !checkout.currency
      ) {
        return;
      }
      const value = fromStripeAmount(checkout.amountCents, checkout.currency);
      pushPurchaseDataLayerEvent({
        event: 'purchase',
        board_slug: boardSlug,
        ecommerce: {
          transaction_id: sessionId,
          value,
          currency: checkout.currency.toUpperCase(),
          items: [
            {
              item_id: checkout.jobId,
              item_name: checkout.jobTitle,
              item_category: 'job_post',
              price: value,
              quantity: 1,
            },
          ],
        },
      });
    };

    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timerId);
    };
  }, [boardSlug, getCheckoutAction, sessionId]);

  return null;
}
