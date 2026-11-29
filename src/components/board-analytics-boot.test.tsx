// @vitest-environment jsdom

import {
  WELL_KNOWN_ANALYTICS_SCRIPT_PATH,
  WELL_KNOWN_COLLECT_PATH,
} from '@cavuno/board/analytics';
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BoardAnalyticsBoot } from './board-analytics-boot';
import { CookieConsentProvider, useCookieConsent } from './cookie-consent';

import {
  clearBrowserAudienceAttribution,
  readAudienceCookie,
} from '@/lib/audience-attribution';

afterEach(() => {
  cleanup();
  clearBrowserAudienceAttribution('pk_test_board');
  document.cookie = 'cavuno_cookie_consent=; Path=/; Max-Age=0';
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  delete window.__cavunoAnalyticsOff;
});

const EXPECTED_INSTALL_OPTIONS = {
  publishableKey: 'pk_test_board',
  scriptUrl: WELL_KNOWN_ANALYTICS_SCRIPT_PATH,
  collectUrl: WELL_KNOWN_COLLECT_PATH,
};

describe('BoardAnalyticsBoot', () => {
  it('installs Cavuno Analytics after idle for a publishable key', async () => {
    const install = vi.fn();
    render(
      <BoardAnalyticsBoot publishableKey="pk_test_board" install={install} />,
    );
    await waitFor(() =>
      expect(install).toHaveBeenCalledWith(EXPECTED_INSTALL_OPTIONS),
    );
  });

  it('skips install when the key is not publishable', async () => {
    const install = vi.fn();
    render(<BoardAnalyticsBoot publishableKey="not-a-pk" install={install} />);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(install).not.toHaveBeenCalled();
  });

  it.each([
    '5173-workspace-token.preview.cavuno.com',
    '5173-workspace-token.preview-dev.cavuno.com',
  ])('skips install in a WORKING preview on %s', async (hostname) => {
    const install = vi.fn();
    render(
      <BoardAnalyticsBoot
        publishableKey="pk_test_board"
        install={install}
        hostname={hostname}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(install).not.toHaveBeenCalled();
  });
});

function ConsentButtons() {
  const consent = useCookieConsent();
  return (
    <>
      <button onClick={consent.accept}>Accept</button>
      <button onClick={consent.deny}>Deny</button>
      <button onClick={consent.reopenBanner}>Reopen</button>
    </>
  );
}

describe('Cavuno Analytics consent', () => {
  function renderWithConsent(required: boolean) {
    const install = vi.fn();
    const withdraw = vi.fn();
    const screen = render(
      <CookieConsentProvider required={required} withdrawAnalytics={withdraw}>
        <BoardAnalyticsBoot publishableKey="pk_test_board" install={install} />
        <ConsentButtons />
      </CookieConsentProvider>,
    );
    return { install, withdraw, screen };
  }

  it('installs when the board does not require consent', async () => {
    const { install } = renderWithConsent(false);
    await waitFor(() =>
      expect(install).toHaveBeenCalledWith(EXPECTED_INSTALL_OPTIONS),
    );
  });

  it('does not install while the visitor is undecided', async () => {
    const { install } = renderWithConsent(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(install).not.toHaveBeenCalled();
  });

  it('does not install after a saved denial', async () => {
    document.cookie = 'cavuno_cookie_consent=denied; Path=/';
    const { install } = renderWithConsent(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(install).not.toHaveBeenCalled();
  });

  it('installs after a saved acceptance', async () => {
    document.cookie = 'cavuno_cookie_consent=accepted; Path=/';
    const { install } = renderWithConsent(true);
    await waitFor(() =>
      expect(install).toHaveBeenCalledWith(EXPECTED_INSTALL_OPTIONS),
    );
  });

  it('installs when the visitor accepts later, and withdraws on deny', async () => {
    const { install, withdraw, screen } = renderWithConsent(true);
    fireEvent.click(screen.getByText('Accept'));
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    document.cookie = 'session-id=abc; Path=/';
    expect(withdraw).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Deny'));
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(document.cookie).not.toContain('session-id');
  });

  it('sweeps analytics cookies left behind when the page reloads denied', () => {
    document.cookie = 'cavuno_cookie_consent=denied; Path=/';
    document.cookie = '_ga_ABC123=GS2.1; Path=/';
    const { withdraw } = renderWithConsent(true);
    expect(document.cookie).not.toContain('_ga_ABC123');
    expect(withdraw).not.toHaveBeenCalled();
  });

  it('keeps running when the banner is reopened after acceptance', async () => {
    document.cookie = 'cavuno_cookie_consent=accepted; Path=/';
    const { install, withdraw, screen } = renderWithConsent(true);
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('Reopen'));
    fireEvent.click(screen.getByText('Accept'));
    expect(withdraw).not.toHaveBeenCalled();
  });

  it('withdraws once on a decline after reopening', async () => {
    document.cookie = 'cavuno_cookie_consent=accepted; Path=/';
    const { install, withdraw, screen } = renderWithConsent(true);
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('Reopen'));
    fireEvent.click(screen.getByText('Deny'));
    fireEvent.click(screen.getByText('Deny'));
    expect(withdraw).toHaveBeenCalledTimes(1);
  });

  function otherTab(newValue: string | null) {
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'cavuno:cookie-consent', newValue }),
      );
    });
  }

  it('stops, but does not reload, when another tab declines', async () => {
    document.cookie = 'cavuno_cookie_consent=accepted; Path=/';
    const { install, withdraw } = renderWithConsent(true);
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    document.cookie = 'session-id=abc; Path=/';
    otherTab('denied');
    expect(withdraw).not.toHaveBeenCalled();
    expect(window.__cavunoAnalyticsOff).toBe(true);
    expect(document.cookie).not.toContain('session-id');
  });

  it('ignores a reopen in another tab', async () => {
    document.cookie = 'cavuno_cookie_consent=accepted; Path=/';
    const { install, withdraw } = renderWithConsent(true);
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    document.cookie = 'session-id=abc; Path=/';
    otherTab(null);
    expect(withdraw).not.toHaveBeenCalled();
    expect(window.__cavunoAnalyticsOff).toBeUndefined();
    expect(document.cookie).toContain('session-id');
  });

  it('never withdraws what was never installed', () => {
    const { withdraw, screen } = renderWithConsent(true);
    fireEvent.click(screen.getByText('Deny'));
    expect(withdraw).not.toHaveBeenCalled();
  });
});

describe('audience capture consent', () => {
  it('captures the original landing page after consent and clears on revoke', () => {
    window.history.replaceState({}, '', '/?utm_medium=email');
    const screen = render(
      <CookieConsentProvider required withdrawAnalytics={vi.fn()}>
        <BoardAnalyticsBoot publishableKey="pk_test_board" install={vi.fn()} />
        <ConsentButtons />
      </CookieConsentProvider>,
    );
    expect(
      readAudienceCookie(document.cookie, 'pk_test_board'),
    ).toBeUndefined();
    window.history.replaceState({}, '', '/jobs?utm_medium=cpc');
    fireEvent.click(screen.getByText('Accept'));
    expect(readAudienceCookie(document.cookie, 'pk_test_board')?.channel).toBe(
      'email',
    );
    fireEvent.click(screen.getByText('Reopen'));
    expect(
      readAudienceCookie(document.cookie, 'pk_test_board'),
    ).toBeUndefined();
    fireEvent.click(screen.getByText('Deny'));
    expect(
      readAudienceCookie(document.cookie, 'pk_test_board'),
    ).toBeUndefined();
  });
  it('never captures a persisted denial even when consent is optional', () => {
    document.cookie = 'cavuno_cookie_consent=denied; Path=/';
    render(
      <CookieConsentProvider required={false}>
        <BoardAnalyticsBoot publishableKey="pk_test_board" install={vi.fn()} />
      </CookieConsentProvider>,
    );
    expect(
      readAudienceCookie(document.cookie, 'pk_test_board'),
    ).toBeUndefined();
  });
  it('does not capture on previews', () => {
    render(
      <BoardAnalyticsBoot
        publishableKey="pk_test_board"
        hostname="5173-workspace-token.preview.cavuno.com"
        install={vi.fn()}
      />,
    );
    expect(
      readAudienceCookie(document.cookie, 'pk_test_board'),
    ).toBeUndefined();
  });
});
