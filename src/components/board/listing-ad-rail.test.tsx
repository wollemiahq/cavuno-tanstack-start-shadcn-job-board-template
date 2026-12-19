// @vitest-environment jsdom
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { listingAdRail, useListingAdRails } from './listing-ad-rail';

import adsJson from '@/ads.json';
import { ADS_OFF } from '@/lib/board-ads';
const ads = {
  enabled: true,
  clientId: 'ca-pub-1234567890123456',
  defaultSlotId: '1234567890',
};
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(adsJson.slots, 'search:rail.start');
  vi.unstubAllGlobals();
});

describe('listingAdRail', () => {
  it('returns nothing when ads are off even when allowed', () => {
    expect(listingAdRail(undefined, 'end', ADS_OFF, true)).toBeUndefined();
  });
  it('uses the default for the end rail and leaves the start rail empty', () => {
    expect(listingAdRail(undefined, 'end', ads, true)).toBeDefined();
    expect(listingAdRail(undefined, 'start', ads, true)).toBeUndefined();
  });
  it('retains an explicitly configured legacy start rail', () => {
    Object.assign(adsJson.slots, {
      'search:rail.start': { enabled: true, slotId: '9876543210' },
    });
    expect(listingAdRail(undefined, 'start', ads, true)).toBeDefined();
  });
  it('does not mount stock rails when disallowed', () => {
    expect(listingAdRail(undefined, 'end', ads, false)).toBeUndefined();
  });
  it('does not mount an end rail without a configured default', () => {
    expect(
      listingAdRail(undefined, 'end', { ...ads, defaultSlotId: null }, true),
    ).toBeUndefined();
  });
  it('previews the end rail even when real advertising is off', () => {
    expect(listingAdRail(undefined, 'end', ADS_OFF, true, true)).toBeDefined();
    expect(
      listingAdRail(undefined, 'end', ADS_OFF, false, true),
    ).toBeUndefined();
  });
  it('still mounts an explicit content override regardless of consent', () => {
    const override = {
      label: 'Sponsor',
      content: <span data-testid="creative" />,
    };
    const node = listingAdRail(override, 'start', ADS_OFF, false);
    expect(node?.props.label).toBe(override.label);
    expect(node?.props.children).toBe(override.content);
  });
  it.each([false, true])(
    'keeps the end rail shell mounted for SSR zero-CLS while gating ad unit on media query (%s)',
    (matches) => {
      const matchMedia = vi.fn(() => ({
        matches,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      vi.stubGlobal('matchMedia', matchMedia);
      const { result } = renderHook(() => useListingAdRails(ads));
      expect(result.current.endAd).toBeDefined();
      expect(result.current.startAd).toBeUndefined();

      const { container } = render(result.current.endAd!);
      expect(matchMedia).toHaveBeenCalledWith(
        '(min-width: 1440px) and (min-height: 700px)',
      );
      expect(Boolean(container.querySelector('ins.adsbygoogle'))).toBe(matches);
    },
  );
  it('gates an explicitly configured start rail ad unit on the 1600px media query', () => {
    Object.assign(adsJson.slots, {
      'search:rail.start': { enabled: true, slotId: '9876543210' },
    });
    const matchMedia = vi.fn((query: string) => ({
      matches: query === '(min-width: 1440px) and (min-height: 700px)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('matchMedia', matchMedia);
    const { result } = renderHook(() => useListingAdRails(ads));
    expect(result.current.startAd).toBeDefined();

    const { container } = render(result.current.startAd!);
    expect(matchMedia).toHaveBeenCalledWith(
      '(min-width: 1600px) and (min-height: 700px)',
    );
    expect(container.querySelector('ins.adsbygoogle')).toBeNull();
  });
});
