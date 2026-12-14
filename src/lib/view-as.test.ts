import { createServerEntry, getRequest } from '@tanstack/react-start/server';
import { afterEach, expect, it, vi } from 'vitest';

import { getBoard } from './board';
import { readBoardContext, readProductsGate } from './board-context-cache';
import { createSettledCache } from './settled-cache';
import { enabledScenarios, VIEW_AS_HEADER } from './view-as';
import { switchScenario } from './view-as-navigation';
import {
  activateSample,
  currentSample,
  requestedSample,
} from './view-as-request.server';

vi.mock('./env', () => ({
  getServerEnv: () => ({
    apiUrl: 'https://api.example.test',
    board: 'pk_primary',
    viewAsBoard: 'pk_shadow',
  }),
}));

afterEach(() => vi.unstubAllGlobals());

const features = { candidates: true, employers: true };

it('offers only the real board’s enabled roles and rejects disabled scenarios', () => {
  expect(enabledScenarios(features)).toEqual([
    'guest',
    'candidate-new',
    'candidate-complete',
    'candidate-premium',
    'employer-new',
    'employer-admin',
  ]);
  const disabled = { candidates: false, employers: false };
  expect(enabledScenarios(disabled)).toEqual(['guest']);
  const request = new Request(
    'http://localhost:5173/account?__cavuno_view_as=candidate-new',
  );
  const guest = activateSample(
    request,
    'pk_shadow',
    'candidate-new',
    disabled,
    'router',
  );
  expect(guest?.status).toBe(302);
  expect(guest?.headers.get('location')).toBe('/');
  expect(
    activateSample(request, 'pk_shadow', 'candidate-new', disabled, 'serverFn')
      ?.status,
  ).toBe(403);
  const employer = activateSample(
    new Request('http://localhost:5173/saved-jobs'),
    'pk_shadow',
    'employer-admin',
    features,
    'router',
  );
  expect(employer?.headers.get('location')).toBe(
    '/?__cavuno_view_as=employer-admin',
  );
});

it('keeps public filters, removes the guest parameter and leaves private pages on identity changes', () => {
  const jobs = new URL('https://example.test/jobs?q=design#list');
  const sample = switchScenario(jobs, '/jobs', 'candidate-new');
  expect(sample.search).toBe('?q=design&__cavuno_view_as=candidate-new');
  expect(switchScenario(sample, '/jobs', 'guest').href).toBe(
    'https://example.test/jobs?q=design#list',
  );
  expect(
    switchScenario(
      new URL('https://example.test/employers/companies/example?tab=jobs'),
      '/employers/companies/example',
      'candidate-complete',
    ).href,
  ).toBe('https://example.test/?__cavuno_view_as=candidate-complete');
});

it('leaves a job detail only when crossing between real and sample data', () => {
  const company = new URL('https://example.test/companies/acme');
  expect(
    switchScenario(company, company.pathname, 'candidate-new').pathname,
  ).toBe('/companies');
  const path = '/companies/acme/jobs/designer';
  const job = new URL(path, 'https://example.test');
  expect(switchScenario(job, path, 'candidate-new').pathname).toBe('/jobs');
  job.searchParams.set('__cavuno_view_as', 'candidate-new');
  expect(switchScenario(job, path, 'candidate-complete').pathname).toBe(path);
  expect(switchScenario(job, path, 'guest').href).toBe(
    'https://example.test/jobs',
  );
});

it('keeps primary branding but separates sample product links from guest links', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json({
      name: String(url).endsWith('/pk_primary') ? 'Real' : 'Demo',
    }),
  );
  const entry = createServerEntry({
    fetch: async () => {
      expect(await readProductsGate(async () => false)).toBe(false);
      activateSample(
        getRequest(),
        'pk_shadow',
        'candidate-new',
        features,
        'router',
      );
      expect(await readBoardContext()).toMatchObject({ name: 'Real' });
      expect(await readProductsGate(async () => true)).toBe(true);
      return new Response(null);
    },
  });
  await entry.fetch(new Request('https://example.test/'));
});

it('isolates simultaneous SSR, RPC and guest reads through the real SDK, without credentials, cache reuse or writes', async () => {
  const calls: Request[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(new Request(url, init));
    return Response.json({ emailVerified: true });
  });
  const cache = createSettledCache<string, string>({ ttlMs: 60_000 });
  cache.set('context', 'real');
  const entry = createServerEntry({
    fetch: async () => {
      const request = getRequest();
      const scenario = requestedSample(request);
      if (scenario)
        activateSample(
          request,
          'pk_shadow',
          scenario,
          features,
          request.headers.has(VIEW_AS_HEADER) ? 'serverFn' : 'router',
        );
      await Promise.resolve();
      const board = getBoard();
      if (currentSample()) {
        expect(cache.get('context')).toBeUndefined();
        expect(cache.getStale('context')).toBeUndefined();
        cache.set('context', 'shadow');
        await expect(
          board.auth.logout({ refreshToken: 'unused' }),
        ).rejects.toThrow('VIEW_AS_READ_ONLY');
        await board.me.retrieve(undefined, {
          headers: {
            authorization: 'Bearer unused',
            'x-board-access': 'unused',
          },
        });
      } else {
        await board.context();
      }
      return new Response(null);
    },
  });
  await Promise.all([
    entry.fetch(
      new Request(
        'https://example.test/account?__cavuno_view_as=candidate-new',
      ),
    ),
    entry.fetch(
      new Request('https://example.test/_serverFn/bootstrap', {
        headers: { [VIEW_AS_HEADER]: 'employer-admin' },
      }),
    ),
    entry.fetch(new Request('https://example.test/')),
  ]);
  expect(calls).toHaveLength(3);
  const shadow = calls.filter((call) => call.url.includes('/pk_shadow/'));
  expect(shadow.map((call) => call.headers.get(VIEW_AS_HEADER)).sort()).toEqual(
    ['candidate-new', 'employer-admin'],
  );
  for (const call of shadow) {
    expect(call.headers.has('authorization')).toBe(false);
    expect(call.headers.has('x-board-access')).toBe(false);
    expect(call.cache).toBe('no-store');
  }
  expect(
    calls
      .find((call) => call.url.endsWith('/pk_primary'))
      ?.headers.has(VIEW_AS_HEADER),
  ).toBe(false);
  expect(cache.get('context')).toBe('real');
});
