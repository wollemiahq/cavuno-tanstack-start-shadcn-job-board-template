// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BoardAuthConversionTracker } from '@/components/board-auth-conversion-tracker';
import { BoardConversionAnalyticsProvider } from '@/components/board-conversion-analytics';
import {
  pickAuthConversionSearch,
  resolvePostAuthConversionRedirect,
  type BoardDataLayerEvent,
} from '@/lib/board-datalayer-events';

function captureDataLayer(): BoardDataLayerEvent[] {
  const pushes: BoardDataLayerEvent[] = [];
  Object.defineProperty(window, 'dataLayer', {
    configurable: true,
    writable: true,
    value: pushes,
  });
  return pushes;
}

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

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
  Reflect.deleteProperty(window, 'dataLayer');
  Reflect.deleteProperty(window, 'fbq');
});

describe('BoardAuthConversionTracker', () => {
  it('sends account_type with sign_up, kept through the verify-email page search', async () => {
    const pushes = captureDataLayer();
    // OAuth sign-up into an employer workspace; the account type has to
    // survive verify-email's search validation to reach the landing page.
    const landing = resolvePostAuthConversionRedirect('/jobs', {
      isNewUser: true,
      fallbackMethod: 'google',
      accountType: 'employer',
    });
    const kept = new URLSearchParams(
      Object.entries(pickAuthConversionSearch(landing)),
    );
    window.history.replaceState({}, '', `/auth/verify-email-required?${kept}`);
    render(
      <BoardConversionAnalyticsProvider boardSlug="demo" analytics={analytics}>
        <BoardAuthConversionTracker />
      </BoardConversionAnalyticsProvider>,
    );
    await waitFor(() => expect(pushes).toHaveLength(1));
    expect(pushes[0]).toEqual({
      event: 'sign_up',
      method: 'google',
      board_slug: 'demo',
      account_type: 'employer',
    });
    expect(window.location.search).toBe('');
  });

  it('never sends account_type with login', async () => {
    const pushes = captureDataLayer();
    window.history.replaceState(
      {},
      '',
      `/jobs?cavuno_auth=login&cavuno_auth_method=password&cavuno_auth_account_type=candidate`,
    );
    render(
      <BoardConversionAnalyticsProvider boardSlug="demo" analytics={analytics}>
        <BoardAuthConversionTracker />
      </BoardConversionAnalyticsProvider>,
    );
    await waitFor(() => expect(pushes).toHaveLength(1));
    expect(pushes[0]).not.toHaveProperty('account_type');
  });

  it('fires sign_up from cavuno_auth query params and strips them', async () => {
    window.history.replaceState(
      {},
      '',
      '/auth/verify-email-required?returnTo=%2Faccount&cavuno_auth=sign_up&cavuno_auth_method=password',
    );
    const pushes = captureDataLayer();

    render(
      <BoardConversionAnalyticsProvider boardSlug="acme" analytics={analytics}>
        <BoardAuthConversionTracker />
      </BoardConversionAnalyticsProvider>,
    );

    await waitFor(() =>
      expect(pushes).toContainEqual({
        event: 'sign_up',
        method: 'password',
        board_slug: 'acme',
      }),
    );
    expect(window.location.search).toBe('?returnTo=%2Faccount');
  });
});
