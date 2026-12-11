import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readBoardContext: vi.fn(),
  readPublicOrigin: vi.fn(),
  ogImageSrc: vi.fn(),
  loadOgFont: vi.fn(),
  renderOgPng: vi.fn(),
}));

vi.mock('../lib/board-context-cache', () => ({
  readBoardContext: mocks.readBoardContext,
}));
vi.mock('../lib/public-origin', () => ({
  readPublicOrigin: mocks.readPublicOrigin,
}));
vi.mock('../lib/og-image', () => ({
  ogImageSrc: mocks.ogImageSrc,
}));
vi.mock('../lib/og-font', () => ({
  loadOgFont: mocks.loadOgFont,
  ogFontStack: (font: { name: string }) => `'${font.name}'`,
}));
vi.mock('../lib/og-render', () => ({
  renderOgPng: mocks.renderOgPng,
}));

import {
  SHED_RETRY_AFTER_SECONDS,
  serveShedAware,
} from '../lib/board-api-shed.server';
import { m } from '../paraglide/messages';
import { baseLocale } from '../paraglide/runtime';
import { Route as SiteOgRoute } from './og';

function siteOgHandler() {
  const handlers = SiteOgRoute.options.server?.handlers;
  if (!handlers || !('GET' in handlers) || !handlers.GET) {
    throw new Error('expected the site OG route to export a GET handler');
  }
  return handlers.GET;
}

async function callSiteOg(): Promise<Response> {
  const result = await siteOgHandler()({
    context: undefined,
    request: new Request('https://board.example/og'),
    params: {},
    pathname: '/og',
    next: () => {
      throw new Error('The site OG handler must not defer');
    },
  });
  if (!(result instanceof Response)) {
    throw new Error('The site OG GET handler must return a response');
  }
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readBoardContext.mockResolvedValue({
    name: 'Fixture Board',
    language: baseLocale,
    logoUrl: 'https://assets.example.com/logo.png',
  });
  mocks.readPublicOrigin.mockResolvedValue('https://jobs.fixture.example');
  mocks.ogImageSrc.mockResolvedValue('https://assets.example.com/logo.png');
  mocks.loadOgFont.mockResolvedValue({
    name: 'Inter',
    data: new ArrayBuffer(8),
    language: baseLocale,
  });
  mocks.renderOgPng.mockResolvedValue(
    new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    }),
  );
});

describe('GET /og', () => {
  it('renders a branded site share card with the board logo, copy, and hostname', async () => {
    const response = await callSiteOg();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(mocks.ogImageSrc).toHaveBeenCalledWith(
      'https://assets.example.com/logo.png',
    );
    const firstCall = mocks.renderOgPng.mock.calls[0];
    expect(firstCall).toBeDefined();
    const html = String(firstCall?.[0] ?? '');
    expect(html).toContain('Fixture Board');
    expect(html).toContain('https://assets.example.com/logo.png');
    expect(html).toContain('jobs.fixture.example');
    expect(html).toContain(m.home_heroHeadline({}, { locale: baseLocale }));
  });

  it('returns 503 when card rendering fails', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.loadOgFont.mockRejectedValue(new Error('font unreachable'));

    const response = await callSiteOg();

    expect(response.status).toBe(503);
    expect(errorLog).toHaveBeenCalled();
    errorLog.mockRestore();
  });

  it('rethrows Board API shedding so middleware responds 503 with Retry-After', async () => {
    mocks.readBoardContext.mockRejectedValue(
      Object.assign(new Error('rate_limited'), {
        name: 'BoardApiError',
        status: 429,
        code: 'rate_limited',
        requestId: 'req_test',
        raw: {},
      }),
    );

    const result = await serveShedAware(
      async () => ({ response: await callSiteOg() }),
      new Request('https://board.example/og'),
    );
    const response = result instanceof Response ? result : result.response;

    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe(
      String(SHED_RETRY_AFTER_SECONDS),
    );
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
