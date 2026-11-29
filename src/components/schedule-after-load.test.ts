// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import { scheduleAfterLoad } from './schedule-after-load';

const originalReadyState = Object.getOwnPropertyDescriptor(
  Document.prototype,
  'readyState',
);

function setReadyState(state: DocumentReadyState) {
  Object.defineProperty(document, 'readyState', {
    configurable: true,
    get: () => state,
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (originalReadyState) {
    Object.defineProperty(document, 'readyState', originalReadyState);
  }
});

describe('scheduleAfterLoad', () => {
  it('waits for window load and idle callback while document is still loading', () => {
    setReadyState('interactive');
    let idleCallback: IdleRequestCallback | undefined;
    const requestIdleCallback = vi.fn((cb: IdleRequestCallback) => {
      idleCallback = cb;
      return 42;
    });
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', cancelIdleCallback);

    const run = vi.fn();
    const cancel = scheduleAfterLoad(run, 1_500);
    expect(run).not.toHaveBeenCalled();
    expect(requestIdleCallback).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('load'));
    expect(requestIdleCallback).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();

    idleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
    expect(run).toHaveBeenCalledOnce();

    cancel();
    expect(cancelIdleCallback).toHaveBeenCalledWith(42);
  });

  it('falls back to timeout if window load never fires, and cancels cleanly', () => {
    vi.useFakeTimers();
    setReadyState('interactive');

    const run = vi.fn();
    const cancel = scheduleAfterLoad(run, 1_500);
    cancel();
    vi.advanceTimersByTime(2_000);
    expect(run).not.toHaveBeenCalled();

    const run2 = vi.fn();
    scheduleAfterLoad(run2, 1_500);
    vi.advanceTimersByTime(1_500);
    expect(run2).toHaveBeenCalledOnce();
  });

  it('defers via requestIdleCallback when already complete in browsers supporting it', () => {
    setReadyState('complete');
    let idleCallback: IdleRequestCallback | undefined;
    vi.stubGlobal(
      'requestIdleCallback',
      vi.fn((cb: IdleRequestCallback) => {
        idleCallback = cb;
        return 7;
      }),
    );

    const run = vi.fn();
    scheduleAfterLoad(run);
    expect(run).not.toHaveBeenCalled();
    idleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
    expect(run).toHaveBeenCalledOnce();
  });
});
