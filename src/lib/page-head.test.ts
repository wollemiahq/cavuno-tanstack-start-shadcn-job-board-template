import { describe, expect, it } from 'vitest';

import { pageHead } from './page-head';

describe('pageHead', () => {
  it('emits title, description, canonical, and Open Graph metadata', () => {
    const head = pageHead({
      title: 'About | Acme Jobs',
      description: 'About Acme Jobs.',
      canonical: 'https://jobs.acme.example/about',
    });

    expect(head).toEqual({
      meta: [
        { title: 'About | Acme Jobs' },
        { name: 'description', content: 'About Acme Jobs.' },
        { property: 'og:description', content: 'About Acme Jobs.' },
        { property: 'og:title', content: 'About | Acme Jobs' },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: 'https://jobs.acme.example/about' },
      ],
      links: [{ rel: 'canonical', href: 'https://jobs.acme.example/about' }],
    });
  });

  it('adds per-page og:image and twitter card tags when ogImage is provided', () => {
    const head = pageHead({
      title: 'Acme Corp | Acme Jobs',
      description: 'Open roles at Acme Corp.',
      canonical: 'https://jobs.acme.example/companies/acme',
      ogTitle: 'Acme Corp',
      ogType: 'website',
      ogImage: 'https://jobs.acme.example/companies/acme/og',
      siteName: 'Acme Jobs',
    });

    expect(head.meta).toContainEqual({
      property: 'og:title',
      content: 'Acme Corp',
    });
    expect(head.meta).toContainEqual({
      property: 'og:site_name',
      content: 'Acme Jobs',
    });
    expect(head.meta).toContainEqual({
      property: 'og:image',
      content: 'https://jobs.acme.example/companies/acme/og',
    });
    expect(head.meta).toContainEqual({
      name: 'twitter:card',
      content: 'summary_large_image',
    });
    expect(head.meta).toContainEqual({
      name: 'twitter:image',
      content: 'https://jobs.acme.example/companies/acme/og',
    });
  });

  it('omits empty descriptions cleanly', () => {
    const head = pageHead({
      title: 'Jane Doe | Acme Jobs',
      description: '   ',
      canonical: 'https://jobs.acme.example/p/jane',
      ogType: 'profile',
    });

    expect(head.meta).not.toContainEqual(
      expect.objectContaining({ name: 'description' }),
    );
    expect(head.meta).not.toContainEqual(
      expect.objectContaining({ property: 'og:description' }),
    );
    expect(head.meta).toContainEqual({
      property: 'og:type',
      content: 'profile',
    });
  });
});
