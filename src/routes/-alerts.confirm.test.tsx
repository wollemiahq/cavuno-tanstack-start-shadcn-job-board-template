// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  ConfirmPageView,
  confirmTitle,
  type ConfirmData,
} from './-alerts.confirm';

import { m } from '@/paraglide/messages';

afterEach(cleanup);

const seo: ConfirmData['seo'] = {
  boardName: 'Board',
  language: 'en',
  origin: 'https://board.example',
};

function renderConfirm(data: Omit<ConfirmData, 'seo'>) {
  render(<ConfirmPageView data={{ ...data, seo }} />);
}

describe('confirm page', () => {
  it('words a confirmed newsletter link for the newsletter', () => {
    renderConfirm({ status: 'confirmed', subscription: 'marketing' });
    expect(
      screen.getByRole('heading', {
        name: m.alertsConfirm_newsletterConfirmedHeading(),
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        m.alertsConfirm_newsletterConfirmedBody({ boardName: 'Board' }),
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(m.alertsConfirm_confirmedBody())).toBeNull();
  });

  it('words a reopened newsletter link for the newsletter', () => {
    renderConfirm({ status: 'already_confirmed', subscription: 'marketing' });
    expect(
      screen.getByRole('heading', {
        name: m.alertsConfirm_newsletterAlreadyConfirmedHeading(),
      }),
    ).toBeInTheDocument();
  });

  it('words a confirmed job alert link for job alerts', () => {
    renderConfirm({ status: 'confirmed', subscription: 'job_alerts' });
    expect(
      screen.getByRole('heading', { name: m.alertsConfirm_confirmedHeading() }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(m.alertsConfirm_confirmedBody()),
    ).toBeInTheDocument();
  });

  it('titles only a job alert link as job alerts', () => {
    expect(
      confirmTitle({ status: 'confirmed', subscription: 'job_alerts', seo }),
    ).toBe(m.alertsConfirm_title());
    expect(
      confirmTitle({ status: 'confirmed', subscription: 'marketing', seo }),
    ).toBe(m.alertsConfirm_subscriptionTitle());
    expect(confirmTitle({ status: 'not_found', seo })).toBe(
      m.alertsConfirm_subscriptionTitle(),
    );
  });
});
