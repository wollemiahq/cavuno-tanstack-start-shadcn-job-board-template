import type { ComponentPropsWithoutRef, ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type AdRailProps = Omit<
  ComponentPropsWithoutRef<'aside'>,
  'aria-label' | 'children'
> & {
  label: string;
  children: ReactNode;
  side?: 'start' | 'end';
};

/** A provider-neutral 160 × 600 advertising seam for wide viewports. */
export function AdRail({
  label,
  side,
  className,
  children,
  ...props
}: AdRailProps) {
  return (
    <aside
      {...props}
      aria-label={label}
      data-slot="ad-rail"
      data-side={side}
      className={cn(
        'hidden min-h-[600px] w-40 min-w-40 self-start overflow-hidden',
        // The optional second rail waits for room beside the full 80rem core;
        // both rails require 700px viewport height so the 600px unit is never clipped.
        side === 'start'
          ? '[@media(min-width:1600px)_and_(min-height:700px)]:block'
          : '[@media(min-width:1440px)_and_(min-height:700px)]:block',
        className,
      )}
    >
      {children}
    </aside>
  );
}
