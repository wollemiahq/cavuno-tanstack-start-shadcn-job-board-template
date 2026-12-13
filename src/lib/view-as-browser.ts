import { createIsomorphicFn } from '@tanstack/react-start';

import { canonicalPathname } from './localized-path';
import {
  sampleFrom,
  switchScenario,
  VIEW_AS_PARAM,
  type ViewAs,
} from './view-as';
import { currentSample } from './view-as-request.server';

// Pin all RPCs and navigation to the identity validated for this document,
// including intent preloads before the next URL is committed.
export const documentSample = createIsomorphicFn()
  .server(() => currentSample()?.scenario)
  .client(() => sampleFrom(document.documentElement.dataset.cavunoViewAs));

export function listenForViewAs({ scenario, scenarios }: ViewAs) {
  const parent = window.parent;
  function receive(event: MessageEvent<{ type?: string; scenario?: string }>) {
    if (
      parent === window ||
      event.source !== parent ||
      !event.origin ||
      event.origin === 'null'
    )
      return;
    if (event.data?.type === 'cavuno-builder:view-as-describe') {
      parent.postMessage(
        { type: 'cavuno-builder:view-as-ready', scenario, scenarios },
        event.origin,
      );
    } else if (event.data?.type === 'cavuno-builder:view-as-set') {
      const next = scenarios.find((id) => id === event.data.scenario);
      if (!next || next === scenario) return;
      const url = new URL(window.location.href);
      window.location.replace(
        switchScenario(url, canonicalPathname(url.pathname), next).href,
      );
    }
  }

  // Raw anchors (including operator-provided links) bypass router rewrites.
  function follow(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest('a[href]');
    if (
      !(link instanceof HTMLAnchorElement) ||
      link.download ||
      link.origin !== location.origin
    )
      return;
    const url = new URL(link.href);
    url.searchParams.set(VIEW_AS_PARAM, scenario);
    link.href = url.href;
  }
  if (scenario !== 'guest') {
    document.addEventListener('click', follow, true);
    document.addEventListener('auxclick', follow, true);
  }
  if (parent !== window) {
    window.addEventListener('message', receive);
    parent.postMessage({ type: 'cavuno-builder:view-as-mounted' }, '*');
  }
  return () => {
    window.removeEventListener('message', receive);
    document.removeEventListener('click', follow, true);
    document.removeEventListener('auxclick', follow, true);
  };
}
