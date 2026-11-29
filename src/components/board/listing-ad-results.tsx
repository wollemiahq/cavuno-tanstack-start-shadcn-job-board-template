import { Children, Fragment, type ReactNode } from 'react';

import { BoardAdSlot } from './board-ad-slot';

import type { BoardAdsConfig } from '@/lib/board-ads';

const INLINE_AD_MEDIA =
  '(min-width: 332px) and (max-width: 1439px), (min-width: 332px) and (max-height: 699px)';
const INLINE_AD_RESERVE =
  'hidden min-[332px]:block [@media(min-width:1440px)_and_(min-height:700px)]:hidden';

/** In-list rectangles when the outer skyscraper cannot fit. */
export function ListingAdResults({
  ads,
  children,
}: {
  ads: BoardAdsConfig;
  children: ReactNode;
}) {
  const results = Children.toArray(children);
  const firstAfter = Math.min(3, results.length);
  const secondAfter = results.length > 10 ? 10 : -1;
  return (
    <div className="space-y-3">
      {results.map((result, index) => (
        <Fragment key={index}>
          {result}
          {index + 1 === firstAfter && (
            <BoardAdSlot
              ads={ads}
              placement="search:inline"
              layout="rectangle"
              className="mx-auto w-[300px] max-w-full"
              reserveClassName={INLINE_AD_RESERVE}
              media={INLINE_AD_MEDIA}
            />
          )}
          {index + 1 === secondAfter && (
            <BoardAdSlot
              ads={ads}
              placement="search:inline.secondary"
              layout="rectangle"
              className="mx-auto w-[300px] max-w-full"
              reserveClassName={INLINE_AD_RESERVE}
              media={INLINE_AD_MEDIA}
              lazy
            />
          )}
        </Fragment>
      ))}
    </div>
  );
}
