import {
  cloneElement,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';

import type { AdRailProps } from './ad-rail';
import { cn } from '@/lib/utils';

export type SearchResultsLayoutProps = Omit<
  ComponentPropsWithoutRef<'div'>,
  'children'
> & {
  list: ReactNode;
  detail: ReactNode;
  startAd?: ReactElement<AdRailProps>;
  endAd?: ReactElement<AdRailProps>;
};

type SearchResultsToolbarProps = {
  startAd?: ReactElement<AdRailProps>;
  endAd?: ReactElement<AdRailProps>;
  children: ReactNode;
};

function frameClassName(hasStartAd: boolean, hasEndAd: boolean) {
  return cn(
    'mx-auto grid w-full max-w-[calc(var(--layout-width)+4rem)] min-w-0 grid-cols-1 md:px-8',
    hasStartAd &&
      !hasEndAd &&
      '[@media(min-width:1600px)_and_(min-height:700px)]:max-w-[96rem] [@media(min-width:1600px)_and_(min-height:700px)]:grid-cols-[10rem_minmax(0,80rem)] [@media(min-width:1600px)_and_(min-height:700px)]:gap-8',
    !hasStartAd &&
      hasEndAd &&
      '[@media(min-width:1440px)_and_(min-height:700px)]:max-w-[96rem] [@media(min-width:1440px)_and_(min-height:700px)]:grid-cols-[minmax(0,80rem)_10rem] [@media(min-width:1440px)_and_(min-height:700px)]:gap-8',
    // The start rail is hidden below 1600px (or short viewports), leaving the end-only grid.
    // The 1440–1599.98px range is disjoint from 1600px+ so rule order never matters.
    hasStartAd &&
      hasEndAd &&
      '[@media(min-width:1440px)_and_(max-width:1599.98px)_and_(min-height:700px)]:max-w-[96rem] [@media(min-width:1440px)_and_(max-width:1599.98px)_and_(min-height:700px)]:grid-cols-[minmax(0,80rem)_10rem] [@media(min-width:1440px)_and_(max-width:1599.98px)_and_(min-height:700px)]:gap-8 [@media(min-width:1600px)_and_(min-height:700px)]:max-w-[108rem] [@media(min-width:1600px)_and_(min-height:700px)]:grid-cols-[10rem_minmax(0,80rem)_10rem] [@media(min-width:1600px)_and_(min-height:700px)]:gap-8',
  );
}

/** Keeps filters aligned with the result core as advertising rails appear. */
export function SearchResultsToolbar({
  startAd,
  endAd,
  children,
}: SearchResultsToolbarProps) {
  const hasStartAd = startAd !== undefined;
  const hasEndAd = endAd !== undefined;

  return (
    <div
      data-slot="search-results-toolbar"
      data-start-ad={hasStartAd}
      data-end-ad={hasEndAd}
      className={cn(frameClassName(hasStartAd, hasEndAd), 'px-4')}
    >
      <div
        data-slot="search-results-toolbar-core"
        className={cn(
          'min-w-0 py-3',
          hasStartAd &&
            '[@media(min-width:1600px)_and_(min-height:700px)]:col-start-2',
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Responsive master–detail geometry with optional outer advertising rails. */
export function SearchResultsLayout({
  list,
  detail,
  startAd,
  endAd,
  className,
  ...props
}: SearchResultsLayoutProps) {
  const hasStartAd = startAd !== undefined;
  const hasEndAd = endAd !== undefined;

  return (
    <div
      {...props}
      data-slot="search-results-layout"
      data-start-ad={hasStartAd}
      data-end-ad={hasEndAd}
      className={cn(
        frameClassName(hasStartAd, hasEndAd),
        'md:h-full md:min-h-0',
        className,
      )}
    >
      {startAd ? cloneElement(startAd, { side: 'start' }) : null}
      <div
        data-slot="search-results-core"
        className={cn(
          'grid w-full max-w-full min-w-0 grid-cols-1 md:h-full md:min-h-0 md:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]',
          hasStartAd &&
            '[@media(min-width:1600px)_and_(min-height:700px)]:col-start-2',
        )}
      >
        {list}
        {detail}
      </div>
      {endAd ? cloneElement(endAd, { side: 'end' }) : null}
    </div>
  );
}
