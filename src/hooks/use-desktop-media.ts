'use client';

import { useSyncExternalStore } from 'react';

/** Canonical master–detail desktop gate. Same string as Tailwind `md` / 48rem. */
export const DESKTOP_MEDIA_QUERY = '(min-width: 48rem)' as const;

type MatchMediaFn = typeof window.matchMedia;

let cachedMatchMediaFn: MatchMediaFn | null = null;
let cachedMediaList: MediaQueryList | null = null;
const desktopListeners = new Set<() => void>();
let activeChangeHandler: (() => void) | null = null;

function attachChangeHandler(media: MediaQueryList) {
  if (activeChangeHandler) return;
  activeChangeHandler = () => {
    for (const listener of Array.from(desktopListeners)) listener();
  };
  media.addEventListener('change', activeChangeHandler);
}

function getSharedDesktopMediaList(): MediaQueryList | null {
  try {
    const matchMediaFn = window.matchMedia;
    if (!(matchMediaFn instanceof Function)) return null;
    if (matchMediaFn !== cachedMatchMediaFn) {
      const nextMedia = matchMediaFn.call(window, DESKTOP_MEDIA_QUERY);
      if (cachedMediaList && activeChangeHandler) {
        cachedMediaList.removeEventListener('change', activeChangeHandler);
      }
      activeChangeHandler = null;
      cachedMatchMediaFn = matchMediaFn;
      cachedMediaList = nextMedia;
      if (desktopListeners.size > 0 && cachedMediaList) {
        attachChangeHandler(cachedMediaList);
      }
    }
    return cachedMediaList;
  } catch {
    return null;
  }
}

function subscribeToDesktop(callback: () => void) {
  const media = getSharedDesktopMediaList();
  if (!media) return () => {};
  desktopListeners.add(callback);
  attachChangeHandler(media);
  return () => {
    desktopListeners.delete(callback);
    if (desktopListeners.size === 0 && activeChangeHandler) {
      const target = cachedMediaList ?? media;
      target.removeEventListener('change', activeChangeHandler);
      activeChangeHandler = null;
    }
  };
}

function getDesktopSnapshot() {
  return getSharedDesktopMediaList()?.matches ?? false;
}

function getServerDesktopSnapshot() {
  return false;
}

/** Live `matchMedia` for the master–detail desktop gate. SSR snapshot is false. */
export function useDesktopMedia(): boolean {
  return useSyncExternalStore(
    subscribeToDesktop,
    getDesktopSnapshot,
    getServerDesktopSnapshot,
  );
}
