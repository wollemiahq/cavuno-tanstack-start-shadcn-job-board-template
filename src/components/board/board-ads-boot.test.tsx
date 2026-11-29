// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactElement, ReactNode } from 'react';

import {
  cleanup,
  fireEvent,
  render as renderUI,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BoardAdPreviewProvider } from './board-ad-preview';
import { BoardAdsBoot } from './board-ads-boot';
import { BoardAdsProvider } from './board-ads-provider';

import {
  CookieConsentProvider,
  useCookieConsent,
} from '@/components/cookie-consent';
import type { BoardAdsConfig } from '@/lib/board-ads';

const withdraw = vi.fn();
const CLIENT_ID = 'ca-pub-1234567890123456';
const ads: BoardAdsConfig = {
  enabled: true,
  clientId: CLIENT_ID,
  defaultSlotId: '1234567890',
};
const state = { previewAds: false, required: false, width: 1280, ads };
// Same order as the root: the consent provider reads the ads config.
function TestProviders({ children }: { children: ReactNode }) {
  return (
    <BoardAdPreviewProvider enabled={state.previewAds}>
      <BoardAdsProvider ads={state.ads}>
        <CookieConsentProvider
          required={state.required}
          withdrawAnalytics={withdraw}
        >
          {children}
        </CookieConsentProvider>
      </BoardAdsProvider>
    </BoardAdPreviewProvider>
  );
}
function render(element: ReactElement) {
  sessionStorage.setItem(
    'cavuno:preview-ad-placements',
    String(state.previewAds),
  );
  return renderUI(element, { wrapper: TestProviders });
}
const loader = () => document.getElementById('cavuno-adsense-loader');
function ConsentButtons() {
  const { accept, deny } = useCookieConsent();
  return (
    <>
      <button type="button" onClick={accept}>
        accept
      </button>
      <button type="button" onClick={deny}>
        decline
      </button>
    </>
  );
}
function setup(config = ads, hasMobileBottomBar = false, adPage = true) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: state.width >= Number(query.match(/\d+/)?.[0]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  state.ads = config;
  return render(
    <>
      <BoardAdsBoot adPage={adPage} hasMobileBottomBar={hasMobileBottomBar} />
      {state.required && <ConsentButtons />}
    </>,
  );
}
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  document.cookie = 'cavuno_cookie_consent=; Max-Age=0; Path=/';
  loader()?.remove();
  vi.unstubAllGlobals();
  withdraw.mockReset();
  Object.assign(state, {
    previewAds: false,
    required: false,
    width: 1280,
    ads,
  });
});
describe('public AdSense loader', () => {
  it('loads AdSense after idle without forcing anchors or rendering a unit', async () => {
    const view = setup();
    await waitFor(() =>
      expect(loader()).toHaveAttribute(
        'src',
        expect.stringContaining(CLIENT_ID),
      ),
    );
    expect(loader()).not.toHaveAttribute('data-overlays');
    expect(view.container.querySelector('ins')).toBeNull();
    expect(
      view.container.querySelector('[data-slot="board-ad-footer"]'),
    ).toBeNull();
  });
  it('does not load when advertising is off', async () => {
    setup({ ...ads, enabled: false });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(loader()).toBeNull();
  });
  it('waits for required consent', async () => {
    state.required = true;
    setup();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(loader()).toBeNull();
  });
  it('does not load or render a footer in placement preview', async () => {
    state.previewAds = true;
    const view = setup();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(loader()).toBeNull();
    expect(view.container).toBeEmptyDOMElement();
  });
  it('does not request or preview over the initial mobile Apply bar', async () => {
    state.width = 390;
    const view = setup(ads, true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(loader()).toBeNull();
    expect(view.container).toBeEmptyDOMElement();
  });
  it('does not load on routes without ads', async () => {
    setup(ads, false, false);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(loader()).toBeNull();
  });
  it('withdraws on decline once AdSense has loaded', async () => {
    state.required = true;
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'accept' }));
    await waitFor(() => expect(loader()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'decline' }));
    expect(withdraw).toHaveBeenCalledOnce();
  });
  it('has nothing to withdraw when AdSense never loaded', async () => {
    state.required = true;
    setup({ ...ads, enabled: false });
    fireEvent.click(screen.getByRole('button', { name: 'accept' }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    fireEvent.click(screen.getByRole('button', { name: 'decline' }));
    expect(loader()).toBeNull();
    expect(withdraw).not.toHaveBeenCalled();
  });
});

describe('with Google’s consent message', () => {
  const googleAds = { ...ads, googleConsentMessage: true };

  it('loads on page load without waiting for the board’s banner', async () => {
    state.required = true;
    setup(googleAds);
    await waitFor(() => expect(loader()).not.toBeNull());
  });

  it('loads on mobile job pages so Google’s CMP can ask there too', async () => {
    state.width = 390;
    setup(googleAds, true);
    await waitFor(() => expect(loader()).not.toBeNull());
  });

  it('loads on routes without ads so Google’s CMP can ask there too', async () => {
    setup(googleAds, false, false);
    await waitFor(() => expect(loader()).not.toBeNull());
  });

  it('is not withdrawn by a decline on the board’s banner', async () => {
    state.required = true;
    setup(googleAds);
    await waitFor(() => expect(loader()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'decline' }));
    expect(loader()).not.toBeNull();
    expect(withdraw).not.toHaveBeenCalled();
  });
});
