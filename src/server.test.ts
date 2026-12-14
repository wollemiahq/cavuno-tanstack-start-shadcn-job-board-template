import {
  DEFAULT_SCRIPT_URL,
  WELL_KNOWN_ANALYTICS_SCRIPT_PATH,
  WELL_KNOWN_COLLECT_EVENTS_PATH,
  WELL_KNOWN_COLLECT_PATH,
} from '@cavuno/board/analytics';
import { afterEach, describe, expect, it, vi } from 'vitest';

const startFetch = vi.hoisted(() =>
  vi.fn(
    async (_request: Request) =>
      new Response('start-fallback', { status: 200 }),
  ),
);
let viewAsBoard: string | undefined;

vi.mock('@tanstack/react-start/server', () => ({
  createStartHandler: () => startFetch,
  defaultStreamHandler: {},
  createServerEntry: <T>(entry: T) => entry,
}));

vi.mock('./lib/env', () => ({
  getServerEnv: () => ({
    apiUrl: 'https://api.example.test',
    board: 'pk_test_board',
    viewAsBoard,
    mode: 'live',
  }),
}));

vi.mock('./lib/server-error-log.server', () => ({
  serveWithServerErrorLog: (_request: Request, run: () => Promise<Response>) =>
    run(),
}));

import serverEntry from './server';

afterEach(() => {
  viewAsBoard = undefined;
  startFetch.mockClear();
  vi.unstubAllGlobals();
});

describe('working preview', () => {
  const url = 'https://board.example.com/_serverFn/example';
  const headers = {
    cookie: 'session=real',
    'x-cavuno-editor-scenario': 'candidate-new',
  };
  it('keeps both incoming and outgoing cookies out of sample reads and rejects writes before Start', async () => {
    viewAsBoard = 'pk_shadow';
    startFetch.mockResolvedValueOnce(
      new Response('sample', { headers: { 'set-cookie': 'session=changed' } }),
    );
    const response = await serverEntry.fetch(new Request(url, { headers }));
    expect(startFetch.mock.lastCall?.[0].headers.has('cookie')).toBe(false);
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const write = await serverEntry.fetch(
      new Request(url, { method: 'POST', headers }),
    );
    expect(write.status).toBe(403);
    expect(startFetch).toHaveBeenCalledTimes(1);
  });
  it('ignores the scenario header on a normal deployment', async () => {
    await serverEntry.fetch(new Request(url, { method: 'POST', headers }));
    expect(startFetch.mock.lastCall?.[0].headers.get('cookie')).toBe(
      headers.cookie,
    );
  });
});

describe('server /.well-known/cavuno analytics mount', () => {
  it('handles GET /.well-known/cavuno/analytics.js without hitting Start', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('script()', {
          headers: { 'Content-Type': 'text/javascript' },
        }),
      ),
    );
    const response = await serverEntry.fetch(
      new Request(
        `https://board.example.com${WELL_KNOWN_ANALYTICS_SCRIPT_PATH}`,
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('script()');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(startFetch).not.toHaveBeenCalled();
  });

  it('redirects when the analytics script is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const response = await serverEntry.fetch(
      new Request(
        `https://board.example.com${WELL_KNOWN_ANALYTICS_SCRIPT_PATH}`,
      ),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(DEFAULT_SCRIPT_URL);
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(startFetch).not.toHaveBeenCalled();
  });

  it('handles OPTIONS preflight for /.well-known/cavuno/collect with 204 + CORS', async () => {
    const response = await serverEntry.fetch(
      new Request(`https://board.example.com${WELL_KNOWN_COLLECT_PATH}`, {
        method: 'OPTIONS',
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe(
      'cross-origin',
    );
    expect(startFetch).not.toHaveBeenCalled();
  });

  it('proxies POST /.well-known/cavuno/collect/v0/events without hitting Start', async () => {
    const upstreamFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', upstreamFetch);

    const response = await serverEntry.fetch(
      new Request(
        `https://board.example.com${WELL_KNOWN_COLLECT_EVENTS_PATH}?name=analytics_events`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer pk_test_board',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ event: 'page_hit' }),
        },
      ),
    );
    expect(response.status).toBe(202);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
    expect(startFetch).not.toHaveBeenCalled();
  });
});
