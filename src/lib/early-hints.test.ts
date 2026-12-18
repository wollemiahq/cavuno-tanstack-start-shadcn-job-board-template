import { describe, expect, it } from 'vitest';

import { withEarlyHintsLinkHeader } from './early-hints';

describe('withEarlyHintsLinkHeader', () => {
  it('adds Link rel=preload as=style and as=font on 200 HTML responses', () => {
    const response = withEarlyHintsLinkHeader(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
      ['/assets/index-abc123.css'],
      ['/assets/geist-latin-wght-normal-xyz789.woff2'],
    );
    expect(response.headers.get('Link')).toBe(
      '</assets/index-abc123.css>; rel=preload; as=style, </assets/geist-latin-wght-normal-xyz789.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
    );
  });

  it('skips non-HTML, non-200, and unsafe stylesheet hrefs', () => {
    const jsonRes = new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(
      withEarlyHintsLinkHeader(jsonRes, ['/assets/index-abc.css']).headers.get(
        'Link',
      ),
    ).toBeNull();

    const redirectRes = new Response(null, {
      status: 302,
      headers: { 'Content-Type': 'text/html', Location: '/jobs' },
    });
    expect(
      withEarlyHintsLinkHeader(redirectRes, [
        '/assets/index-abc.css',
      ]).headers.get('Link'),
    ).toBeNull();

    const htmlRes = new Response('<html></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
    expect(
      withEarlyHintsLinkHeader(htmlRes, [
        'https://evil.example/x.css',
        '/assets/bad\r\n.css',
      ]).headers.get('Link'),
    ).toBeNull();
  });

  it('does not duplicate an existing Link preload for the same stylesheet', () => {
    const htmlRes = new Response('<html></html>', {
      status: 200,
      headers: {
        'Content-Type': 'text/html',
        Link: '</assets/index-abc.css>; rel=preload; as=style',
      },
    });
    const out = withEarlyHintsLinkHeader(htmlRes, ['/assets/index-abc.css']);
    expect(out.headers.get('Link')).toBe(
      '</assets/index-abc.css>; rel=preload; as=style',
    );
  });
});
