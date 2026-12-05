// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BoardConversionAnalyticsProvider } from '@/components/board-conversion-analytics';
import {
  JobPostPurchaseTracker,
  type GetJobPostingCheckoutAction,
} from '@/components/job-post-purchase-tracker';
import type { JobPostingCheckoutStatus } from '@cavuno/board';

const analytics = {
  ga4MeasurementId: null,
  gtmId: 'GTM-TEST',
  metaPixelId: null,
  linkedInPartnerId: null,
  linkedInConversionSignUpId: null,
  linkedInConversionLoginId: null,
  linkedInConversionApplyClickId: null,
  linkedInConversionApplySubmitId: null,
  linkedInConversionJobAlertSubscribeId: null,
};

function checkout(
  overrides: Partial<JobPostingCheckoutStatus>,
): JobPostingCheckoutStatus {
  return {
    object: 'job_posting_checkout_status',
    status: 'paid',
    jobId: 'job_1',
    jobTitle: 'Tidal Array Engineer',
    jobStatus: 'published',
    jobUrl: null,
    amountCents: 4_900,
    currency: 'usd',
    ...overrides,
  };
}

function captureDataLayer(): unknown[] {
  const pushes: unknown[] = [];
  Object.defineProperty(window, 'dataLayer', {
    configurable: true,
    writable: true,
    value: pushes,
  });
  return pushes;
}

/** Let the tracker's awaited read settle, so a push it would make has happened. */
const settle = () => act(async () => {});

function renderTracker(
  action: GetJobPostingCheckoutAction,
  sessionId = 'cs_1',
) {
  return render(
    <BoardConversionAnalyticsProvider boardSlug="demo" analytics={analytics}>
      <JobPostPurchaseTracker
        sessionId={sessionId}
        getCheckoutAction={action}
      />
    </BoardConversionAnalyticsProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  Reflect.deleteProperty(window, 'dataLayer');
});

describe('JobPostPurchaseTracker', () => {
  it('pushes one GA4 purchase in the currency’s own units, and not again on reload', async () => {
    const pushes = captureDataLayer();
    const action = vi.fn<GetJobPostingCheckoutAction>(async () =>
      checkout({ amountCents: 5_000, currency: 'jpy' }),
    );
    renderTracker(action);
    await waitFor(() => expect(pushes).toHaveLength(2));
    expect(pushes).toEqual([
      { ecommerce: null },
      {
        event: 'purchase',
        board_slug: 'demo',
        ecommerce: {
          transaction_id: 'cs_1',
          value: 5_000,
          currency: 'JPY',
          items: [
            {
              item_id: 'job_1',
              item_name: 'Tidal Array Engineer',
              item_category: 'job_post',
              price: 5_000,
              quantity: 1,
            },
          ],
        },
      },
    ]);

    cleanup();
    renderTracker(action);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    await settle();
    expect(pushes).toHaveLength(2);
  });

  it('waits out awaiting_payment, then pushes when the webhook lands', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pushes = captureDataLayer();
    const action = vi
      .fn<GetJobPostingCheckoutAction>()
      .mockResolvedValueOnce(checkout({ status: 'awaiting_payment' }))
      .mockResolvedValue(checkout({}));
    renderTracker(action);
    await vi.advanceTimersByTimeAsync(2_100);
    await waitFor(() => expect(pushes).toHaveLength(2));
    expect(pushes[1]).toMatchObject({
      ecommerce: { value: 49, currency: 'USD' },
    });
  });

  it('pushes nothing while a delayed payment is processing, or for an unknown session', async () => {
    const pushes = captureDataLayer();
    const processing = vi.fn<GetJobPostingCheckoutAction>(async () =>
      checkout({ status: 'processing' }),
    );
    renderTracker(processing, 'cs_processing');
    const unknown = vi.fn<GetJobPostingCheckoutAction>(async () => null);
    renderTracker(unknown, 'cs_unknown');
    await waitFor(() => {
      expect(processing).toHaveBeenCalledTimes(1);
      expect(unknown).toHaveBeenCalledTimes(1);
    });
    await settle();
    expect(pushes).toEqual([]);
  });
});
