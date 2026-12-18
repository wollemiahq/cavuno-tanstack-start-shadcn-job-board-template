// @vitest-environment jsdom

import { Suspense, lazy } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FloatingStackItem, FloatingStackProvider } from './floating-stack';

describe('FloatingStackItem hydration', () => {
  it('hydrates a lazy child inside FloatingStackProvider without a React 19 mismatch', async () => {
    function Banner() {
      return (
        <FloatingStackItem order={10}>
          <div data-testid="cookie-banner">Accept cookies</div>
        </FloatingStackItem>
      );
    }

    const ssrHtml = renderToString(
      <FloatingStackProvider>
        <Suspense fallback={null}>
          <Banner />
        </Suspense>
      </FloatingStackProvider>,
    );

    const container = document.createElement('div');
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    let resolveLazy!: (mod: { default: typeof Banner }) => void;
    const LazyBanner = lazy(
      () =>
        new Promise<{ default: typeof Banner }>((resolve) => {
          resolveLazy = resolve;
        }),
    );

    const onRecoverableError = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;

    try {
      await act(async () => {
        root = hydrateRoot(
          container,
          <FloatingStackProvider>
            <Suspense fallback={null}>
              <LazyBanner />
            </Suspense>
          </FloatingStackProvider>,
          { onRecoverableError },
        );
      });

      await act(async () => {
        resolveLazy({ default: Banner });
      });

      expect(onRecoverableError).not.toHaveBeenCalled();
      const stack = container.querySelector('[data-slot="floating-stack"]');
      expect(
        stack?.querySelector('[data-testid="cookie-banner"]'),
      ).not.toBeNull();
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
    }
  });
});
