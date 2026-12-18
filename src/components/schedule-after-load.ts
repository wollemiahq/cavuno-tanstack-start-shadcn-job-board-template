/**
 * Schedule non-critical third-party script work after the document finishes
 * loading and the main thread goes idle (with a bounded timeout fallback) so
 * analytics and advertising loaders do not contend with LCP or hydration TBT.
 */
export function scheduleAfterLoad(
  callback: () => void,
  timeoutMs = 1_500,
): () => void {
  let cancelled = false;
  let idleId: number | undefined;
  let timerId: number | undefined;

  const run = () => {
    if (cancelled) return;
    cancelled = true;
    callback();
  };

  const scheduleIdle = (deferWithoutIdleCallback: boolean) => {
    if (cancelled) return;
    if (window.requestIdleCallback instanceof Function) {
      idleId = window.requestIdleCallback(run, { timeout: timeoutMs });
    } else if (deferWithoutIdleCallback) {
      timerId = window.setTimeout(run, 0);
    } else {
      run();
    }
  };

  const onLoad = () => {
    window.removeEventListener('load', onLoad);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      timerId = undefined;
    }
    scheduleIdle(true);
  };

  const start = () => {
    if (cancelled) return;
    if (document.readyState === 'complete') {
      scheduleIdle(false);
    } else {
      window.addEventListener('load', onLoad, { once: true });
      timerId = window.setTimeout(run, timeoutMs);
    }
  };

  // Chrome Speculation Rules / Google SERP prerendering executes scripts in a
  // hidden prerendered document before the visitor actually navigates. Wait
  // until activation so analytics and ad loaders never double-count prerenders.
  // SAFETY: `document.prerendering` is part of the HTML Speculation Rules spec
  // (absent from TS's default lib.dom) and guarded by `'prerendering' in document`.
  const isPrerendering =
    'prerendering' in document &&
    (document as Document & { prerendering?: boolean }).prerendering === true;
  const onPrerenderingChange = () => {
    document.removeEventListener('prerenderingchange', onPrerenderingChange);
    start();
  };

  if (isPrerendering) {
    document.addEventListener('prerenderingchange', onPrerenderingChange, {
      once: true,
    });
  } else {
    start();
  }

  return () => {
    cancelled = true;
    document.removeEventListener('prerenderingchange', onPrerenderingChange);
    window.removeEventListener('load', onLoad);
    if (idleId !== undefined && window.cancelIdleCallback instanceof Function) {
      window.cancelIdleCallback(idleId);
    }
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
  };
}
