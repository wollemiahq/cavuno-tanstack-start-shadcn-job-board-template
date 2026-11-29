'use client';
import { createContext, useContext, type ReactNode } from 'react';

import { ADS_OFF, type BoardAdsConfig } from '@/lib/board-ads';

const BoardAdsContext = createContext<BoardAdsConfig>(ADS_OFF);
const BoardAdNavigationContext = createContext<string>('');

export function BoardAdsProvider({
  ads,
  navigationKey,
  children,
}: {
  ads: BoardAdsConfig;
  navigationKey?: string;
  children: ReactNode;
}) {
  const content =
    navigationKey !== undefined ? (
      <BoardAdNavigationContext.Provider value={navigationKey}>
        {children}
      </BoardAdNavigationContext.Provider>
    ) : (
      children
    );
  return (
    <BoardAdsContext.Provider value={ads}>{content}</BoardAdsContext.Provider>
  );
}

export function BoardAdNavigationProvider({
  navigationKey,
  children,
}: {
  navigationKey: string;
  children: ReactNode;
}) {
  return (
    <BoardAdNavigationContext.Provider value={navigationKey}>
      {children}
    </BoardAdNavigationContext.Provider>
  );
}

export function useBoardAds() {
  return useContext(BoardAdsContext);
}

export function useBoardAdNavigationKey() {
  return useContext(BoardAdNavigationContext);
}
