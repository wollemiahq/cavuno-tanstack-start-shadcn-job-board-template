'use client';

import { lazy, Suspense, useEffect, useState } from 'react';

import { cn } from '@/lib/utils';

const LazyDithering = lazy(() =>
  import('@paper-design/shaders-react').then(({ Dithering }) => ({
    default: Dithering,
  })),
);

/**
 * The decorative hero dithering band — the real paper.design Dithering
 * shader (https://shaders.paper.design/dithering), tuned for Stripe-landing
 * restraint: a faint, theme-coloured texture behind a headline, never a
 * poster. Content contrast always wins.
 *
 *  - Theme-driven: the `--foreground` token (which the browser reports as
 *    `oklch(…)`, a format paper's colour parser rejects) is round-tripped to
 *    an `rgb()` string through a 1×1 2D canvas once activated and re-read on
 *    theme flips, so light/dark just work.
 *  - Kept faint via a low element opacity — the shader's own output is a
 *    hard two-colour field; the opacity is what makes it a texture.
 *  - Static under `prefers-reduced-motion`; a slow drift otherwise.
 *  - Client-only + WebGL2-guarded + interaction-deferred: passive page loads
 *    skip WebGL2 probing, DOM style reads, and observers completely, so TBT
 *    and LCP pay zero shader setup cost.
 *  - Decorative: `aria-hidden`, non-interactive.
 *
 * The public API is a single `className` (positioning/sizing owned by the
 * caller), unchanged from the previous canvas-2D implementation so every
 * consumer is a drop-in.
 */
export function DitherCanvas({ className }: { className?: string }) {
  // `ink` doubles as the mount gate: null until the visitor has interacted and
  // the client has resolved both WebGL2 availability and the sRGB foreground.
  const [ink, setInk] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let idleId: number | undefined;
    let requested = false;
    let teardownActive: (() => void) | undefined;

    const activate = () => {
      if (cancelled) return;
      // The shader needs WebGL2 — probe on a throwaway canvas and release the
      // probe context immediately so we do not hold a spare GPU context.
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return;
      gl.getExtension('WEBGL_lose_context')?.loseContext();

      // Resolve `--foreground` to an `rgb()` string paper can parse: paint the
      // computed colour into a 1×1 2D canvas and read the sRGB bytes back, so
      // no `oklch(…)` ever reaches the shader's colour parser.
      const swatch = document.createElement('canvas');
      swatch.width = swatch.height = 1;
      const ctx = swatch.getContext('2d', { willReadFrequently: true });
      const readInk = () => {
        const span = document.createElement('span');
        span.style.color = 'var(--foreground)';
        span.style.display = 'none';
        document.body.appendChild(span);
        const resolved = getComputedStyle(span).color || 'rgb(0, 0, 0)';
        span.remove();
        if (!ctx) {
          setInk(resolved);
          return;
        }
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = '#000';
        try {
          ctx.fillStyle = resolved;
        } catch {
          /* keep the black fallback for exotic colour spaces */
        }
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        setInk(`rgb(${r}, ${g}, ${b})`);
      };
      readInk();

      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReducedMotion(motion.matches);
      const onMotion = () => setReducedMotion(motion.matches);
      motion.addEventListener('change', onMotion);

      const themeObserver = new MutationObserver(readInk);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });

      teardownActive = () => {
        motion.removeEventListener('change', onMotion);
        themeObserver.disconnect();
      };
    };

    // This shader is decorative, so a passive page load keeps the static band
    // and spends zero main-thread or GPU time on WebGL. After the visitor first
    // interacts, schedule activation in idle time so LCP and INP stay clean.
    const enhance = () => {
      if (requested || cancelled) return;
      requested = true;
      idleId = window.requestIdleCallback?.(activate, { timeout: 1_500 });
      if (idleId === undefined) activate();
    };
    const interactionEvents = ['pointerdown', 'keydown', 'scroll'] as const;
    for (const event of interactionEvents) {
      window.addEventListener(event, enhance, { once: true, passive: true });
    }

    return () => {
      cancelled = true;
      teardownActive?.();
      for (const event of interactionEvents) {
        window.removeEventListener(event, enhance);
      }
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
    };
  }, []);

  if (!ink) return null;

  const ditheringOptions = {
    ['shape']: 'simplex',
    type: '8x8',
    size: 2,
    scale: 0.9,
    speed: reducedMotion ? 0 : 0.6,
  } as const;

  return (
    <Suspense fallback={null}>
      <LazyDithering
        aria-hidden
        className={cn('pointer-events-none opacity-[0.12]', className)}
        colorBack="rgba(0, 0, 0, 0)" // transparent — composite over the band bg
        colorFront={ink}
        {...ditheringOptions}
      />
    </Suspense>
  );
}
