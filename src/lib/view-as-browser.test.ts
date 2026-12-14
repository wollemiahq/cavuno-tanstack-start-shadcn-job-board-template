// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

import { listenForViewAs } from './view-as-listener';

afterEach(() => vi.unstubAllGlobals());

it('announces mount, accepts only the parent and replies to its exact origin', () => {
  const parent = document.createElement('iframe');
  document.body.appendChild(parent);
  const source = parent.contentWindow!;
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {});
  vi.stubGlobal('parent', source);
  const stop = listenForViewAs({
    scenario: 'guest',
    scenarios: ['guest', 'employer-new'],
  });
  expect(post).toHaveBeenCalledWith(
    { type: 'cavuno-builder:view-as-mounted' },
    '*',
  );
  const origin = 'https://builder.example.test';
  const data = { type: 'cavuno-builder:view-as-describe' };
  window.dispatchEvent(
    new MessageEvent('message', { origin, source: window, data }),
  );
  expect(post).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new MessageEvent('message', { origin, source, data }));
  expect(post).toHaveBeenLastCalledWith(
    {
      type: 'cavuno-builder:view-as-ready',
      scenario: 'guest',
      scenarios: ['guest', 'employer-new'],
    },
    origin,
  );
  stop();
  window.dispatchEvent(new MessageEvent('message', { origin, source, data }));
  expect(post).toHaveBeenCalledTimes(2);
  parent.remove();
});
