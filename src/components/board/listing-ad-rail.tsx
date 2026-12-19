'use client';

import type { ReactElement, ReactNode } from 'react';

import { m } from '../../paraglide/messages';
import { useBoardAdPreview } from './board-ad-preview';

import { BoardAdSlot } from '@/components/board/board-ad-slot';
import { useCookieConsent } from '@/components/cookie-consent';
import {
  AdRail,
  type AdRailProps,
} from '@/components/search-results/search-results';
import type { BoardAdsConfig } from '@/lib/board-ads';
import { adsSlot, resolveAdsSlot } from '@/lib/site-ads';

export type AdPlacement = {
  label: string;
  content: ReactNode;
};

// One rail fits alongside the core and the page gutters; shorter screens get
// the in-list rectangle instead, so the 600px unit is never clipped.
const RAIL_MIN_WIDTH = '(min-width: 1440px) and (min-height: 700px)';
// A second rail leaves the core under ~60rem until very wide viewports.
const DUAL_RAIL_MIN_WIDTH = '(min-width: 1600px) and (min-height: 700px)';

/**
 * Seek-style 160×600 rail, or an explicit test override. Collapses when ads are off.
 *
 * The rail shell renders on SSR so CSS reserves its grid track on wide viewports
 * from first paint (zero CLS on hydration), while `BoardAdSlot`'s `media` gate
 * ensures hidden viewports never request an ad impression.
 */
export function listingAdRail(
  override: AdPlacement | undefined,
  side: 'start' | 'end',
  ads: BoardAdsConfig,
  allowed: boolean,
  preview = false,
): ReactElement<AdRailProps> | undefined {
  if (override) {
    return <AdRail label={override.label}>{override.content}</AdRail>;
  }
  if (!allowed) return undefined;
  if (!preview && (!ads.enabled || !ads.clientId)) return undefined;
  const placement = side === 'start' ? 'search:rail.start' : 'search:rail.end';
  if (side === 'start' && !adsSlot(placement)) return undefined;
  if (!preview && !resolveAdsSlot(placement, ads.defaultSlotId))
    return undefined;
  const media = side === 'start' ? DUAL_RAIL_MIN_WIDTH : RAIL_MIN_WIDTH;
  return (
    <AdRail label={m.adRail_label()}>
      <BoardAdSlot
        placement={placement}
        ads={ads}
        layout="rail"
        media={media}
      />
    </AdRail>
  );
}

export function useListingAdRails(
  ads: BoardAdsConfig,
  startOverride?: AdPlacement,
  endOverride?: AdPlacement,
) {
  const { previewAds } = useBoardAdPreview();
  const { adsAllowed } = useCookieConsent();
  const allowed = previewAds || adsAllowed;
  return {
    startAd: listingAdRail(startOverride, 'start', ads, allowed, previewAds),
    endAd: listingAdRail(endOverride, 'end', ads, allowed, previewAds),
  };
}
