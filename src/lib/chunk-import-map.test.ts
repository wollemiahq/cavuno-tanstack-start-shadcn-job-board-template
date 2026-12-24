import { describe, expect, it } from 'vitest';

import { withChunkImportMap } from './chunk-import-map';

const TAG = '<script type="importmap">{"imports":{}}</script>';

function streamOf(parts: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
}

const html = () => new Headers({ 'content-type': 'text/html; charset=utf-8' });

describe('withChunkImportMap', () => {
  it('puts the map first in the head even when <head> spans two chunks', async () => {
    const body = withChunkImportMap(
      streamOf([
        '<!DOCTYPE html><html lang="en"><he',
        'ad><link rel="modulepreload" href="/a.js">',
        '<p>é</p>',
      ]),
      html(),
      TAG,
    );
    expect(await new Response(body).text()).toBe(
      `<!DOCTYPE html><html lang="en"><head>${TAG}<link rel="modulepreload" href="/a.js"><p>é</p>`,
    );
  });

  it('leaves responses that are not HTML documents unchanged', async () => {
    const json = '{"head":"<head>"}';
    const body = withChunkImportMap(
      streamOf([json]),
      new Headers({ 'content-type': 'application/json' }),
      TAG,
    );
    expect(await new Response(body).text()).toBe(json);
  });
});
