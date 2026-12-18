'use client';

import {
  createContext,
  useContext,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';

import { Link, useNavigate, useRouter } from '@tanstack/react-router';

import { useDesktopMedia } from '@/hooks/use-desktop-media';
import type { MasterDetailDestination } from '@/lib/master-detail-destination';

const PreferListingWorkspaceContext = createContext(false);

type InPlaceSelect = (
  event: ReactMouseEvent<HTMLAnchorElement>,
  resultId: string,
) => void;

type InPlacePrefetch = (resultId: string) => void;

const InPlaceListingSelectContext = createContext<InPlaceSelect | null>(null);
const InPlaceListingPrefetchContext = createContext<InPlacePrefetch | null>(
  null,
);

/** Homepage rails: unmodified desktop clicks open the family's listing workspace. */
export function PreferListingWorkspace({
  children,
}: {
  children: ReactNode;
}): React.ReactElement {
  return (
    <PreferListingWorkspaceContext.Provider value={true}>
      {children}
    </PreferListingWorkspaceContext.Provider>
  );
}

/** Listing compositions: unmodified desktop clicks select in place via `onSelect`. */
export function InPlaceListingSelect({
  onSelect,
  onPrefetch,
  children,
}: {
  onSelect: InPlaceSelect;
  onPrefetch?: InPlacePrefetch;
  children: ReactNode;
}): React.ReactElement {
  return (
    <InPlaceListingSelectContext.Provider value={onSelect}>
      <InPlaceListingPrefetchContext.Provider value={onPrefetch ?? null}>
        {children}
      </InPlaceListingPrefetchContext.Provider>
    </InPlaceListingSelectContext.Provider>
  );
}

type MasterDetailLinkProps = {
  destination: MasterDetailDestination;
  openInNewTab?: boolean;
  children: ReactNode;
  className?: string;
  'aria-current'?: React.ComponentProps<'a'>['aria-current'];
  onClick?: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
  preload?: React.ComponentProps<typeof Link>['preload'];
};

function isModifiedClick(event: ReactMouseEvent<HTMLAnchorElement>) {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/**
 * Always renders a TanStack `Link` to `destination.canonical`. Providers only
 * rewrite unmodified desktop primary clicks (in-place select wins over prefer-listing).
 */
export function MasterDetailLink({
  destination,
  openInNewTab = false,
  children,
  onClick: userOnClick,
  preload,
  className,
  'aria-current': ariaCurrent,
}: MasterDetailLinkProps): React.ReactElement {
  const preferListing = useContext(PreferListingWorkspaceContext);
  const onSelectInPlace = useContext(InPlaceListingSelectContext);
  const onPrefetchInPlace = useContext(InPlaceListingPrefetchContext);
  const isDesktop = useDesktopMedia();
  const navigate = useNavigate();
  const router = useRouter();
  const rewriteOnDesktop = preferListing || Boolean(onSelectInPlace);

  function onIntent() {
    if (openInNewTab || !isDesktop) return;
    if (onSelectInPlace) {
      onPrefetchInPlace?.(destination.selectionKey);
      return;
    }
    if (preferListing) {
      void router.preloadRoute(destination.listing).catch(() => undefined);
    }
  }

  function onClick(event: ReactMouseEvent<HTMLAnchorElement>) {
    userOnClick?.(event);
    if (event.defaultPrevented || openInNewTab || isModifiedClick(event)) {
      return;
    }

    if (isDesktop && onSelectInPlace) {
      onSelectInPlace(event, destination.selectionKey);
      return;
    }

    if (isDesktop && preferListing) {
      event.preventDefault();
      void navigate(destination.listing);
    }
  }

  const newTabProps = openInNewTab
    ? { target: '_blank' as const, rel: 'noopener noreferrer' }
    : {};

  return (
    <Link
      {...destination.canonical}
      className={className}
      aria-current={ariaCurrent}
      // On desktop, clicks rewrite to the listing/split-pane target so avoid
      // preloading the canonical detail route; on mobile, clicks follow the
      // canonical link so keep intent preloading active.
      preload={rewriteOnDesktop && isDesktop ? false : preload}
      data-no-speculation={rewriteOnDesktop && isDesktop ? '' : undefined}
      onClick={onClick}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      {...newTabProps}
    >
      {children}
    </Link>
  );
}
