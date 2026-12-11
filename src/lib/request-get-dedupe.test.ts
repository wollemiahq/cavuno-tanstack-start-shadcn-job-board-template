import { describe, expect, it, vi } from 'vitest';

import { createRequestGetDedupe } from './request-get-dedupe';

import type { BoardFetch } from './session-recovery';

function mockBoardFetch<TResult>(impl: () => Promise<TResult>) {
  const spy = vi.fn<() => Promise<TResult>>(impl);
  const fn: BoardFetch = async <T>() =>
    // SAFETY: Each test controls `TResult` and reads it back as `T`.
    (await spy()) as T;
  return { fn, spy };
}

describe('createRequestGetDedupe', () => {
  it('coalesces concurrent identical GETs within the same Request', async () => {
    const scope = new Request('https://board.test/jobs');
    let resolveFetch!: (value: { ok: true }) => void;
    const { fn, spy } = mockBoardFetch(
      () =>
        new Promise<{ ok: true }>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const deduped = createRequestGetDedupe({
      getRequestScope: () => scope,
    }).wrapFetch(fn, 'board');

    const a = deduped<{ ok: true }>('/jobs', {
      query: { limit: 10, offset: 0 },
    });
    const b = deduped<{ ok: true }>('/jobs', {
      query: { offset: 0, limit: 10 },
    });
    expect(spy).toHaveBeenCalledTimes(1);

    resolveFetch({ ok: true });
    await expect(Promise.all([a, b])).resolves.toEqual([
      { ok: true },
      { ok: true },
    ]);

    // After settling, a subsequent call hits upstream fresh (safe for GET -> POST -> GET).
    spy.mockResolvedValueOnce({ ok: true });
    await deduped<{ ok: true }>('/jobs', { query: { limit: 10, offset: 0 } });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('never coalesces across different Requests or different data sources', async () => {
    let scope: Request | null = new Request('https://board.test/a');
    const { fn, spy } = mockBoardFetch(() => new Promise<string>(() => {}));
    const dedupe = createRequestGetDedupe({ getRequestScope: () => scope });
    const primary = dedupe.wrapFetch(fn, 'board');
    const demo = dedupe.wrapFetch(fn, 'demo');

    void primary('/jobs');
    void demo('/jobs');
    expect(spy).toHaveBeenCalledTimes(2);

    scope = new Request('https://board.test/b');
    void primary('/jobs');
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('separates requests with different headers and bypasses non-GET, no-store, signal, and conditional reads', async () => {
    const scope = new Request('https://board.test/jobs');
    const { fn, spy } = mockBoardFetch(async () => ({ ok: true }));
    const deduped = createRequestGetDedupe({
      getRequestScope: () => scope,
    }).wrapFetch(fn, 'board');

    // Different auth headers never coalesce.
    await Promise.all([
      deduped('/me', { headers: { authorization: 'Bearer a' } }),
      deduped('/me', { headers: { authorization: 'Bearer b' } }),
    ]);
    expect(spy).toHaveBeenCalledTimes(2);

    // POST never coalesces.
    spy.mockClear();
    await Promise.all([
      deduped('/jobs', { method: 'POST', body: { title: 'A' } }),
      deduped('/jobs', { method: 'POST', body: { title: 'A' } }),
    ]);
    expect(spy).toHaveBeenCalledTimes(2);

    // cache: 'no-store' never coalesces.
    spy.mockClear();
    await Promise.all([
      deduped('/context', { cache: 'no-store' }),
      deduped('/context', { cache: 'no-store' }),
    ]);
    expect(spy).toHaveBeenCalledTimes(2);

    // AbortSignal never coalesces.
    spy.mockClear();
    const ac = new AbortController();
    await Promise.all([
      deduped('/jobs', { signal: ac.signal }),
      deduped('/jobs', { signal: ac.signal }),
    ]);
    expect(spy).toHaveBeenCalledTimes(2);

    // Conditional requests never coalesce.
    spy.mockClear();
    await Promise.all([
      deduped('/jobs', { headers: { 'If-None-Match': '"abc"' } }),
      deduped('/jobs', { headers: { 'If-None-Match': '"abc"' } }),
    ]);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
