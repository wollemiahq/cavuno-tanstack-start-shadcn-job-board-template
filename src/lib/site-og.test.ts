import { describe, expect, it } from 'vitest';

import { buildSiteOgHtml } from './site-og';

describe('buildSiteOgHtml', () => {
  const base = {
    boardName: 'Acme Jobs',
    initials: 'AJ',
    title: 'Find your next role',
    description: 'Explore curated roles from top teams.',
    hostname: 'jobs.acme.example',
    logo: 'https://cdn.example.com/logo.png',
    fontFamily: "'Inter'",
  };

  it('renders the board logo, name, headline, description, and hostname', () => {
    const html = buildSiteOgHtml(base);
    expect(html).toContain('https://cdn.example.com/logo.png');
    expect(html).toContain('Acme Jobs');
    expect(html).toContain('Find your next role');
    expect(html).toContain('Explore curated roles from top teams.');
    expect(html).toContain('jobs.acme.example');
  });

  it('falls back to initials when no logo is available', () => {
    const html = buildSiteOgHtml({ ...base, logo: null });
    expect(html).not.toContain('<img');
    expect(html).toContain('AJ');
    expect(html).toContain('Acme Jobs');
  });

  it('does not repeat the board name when the title equals the board name', () => {
    const html = buildSiteOgHtml({ ...base, title: 'Acme Jobs' });
    expect(html.split('Acme Jobs')).toHaveLength(2);
  });

  it('omits the description block when description is null', () => {
    const html = buildSiteOgHtml({ ...base, description: null });
    expect(html).not.toContain('Explore curated roles');
    expect(html).toContain('Find your next role');
  });

  it('escapes markup-like text without removing visible characters', () => {
    const html = buildSiteOgHtml({
      ...base,
      boardName: 'A & <B>',
      title: '<b>Roles</b> & more',
    });
    expect(html).toContain('A &amp; &lt;B&gt;');
    expect(html).toContain('&lt;b&gt;Roles&lt;/b&gt; &amp; more');
    expect(html).not.toContain('<b>Roles</b>');
  });

  it('truncates overlong titles and descriptions into the frame', () => {
    const longTitle = 'a'.repeat(120);
    const longDescription = 'b'.repeat(240);
    const html = buildSiteOgHtml({
      ...base,
      title: longTitle,
      description: longDescription,
    });
    expect(html).not.toContain(longTitle);
    expect(html).not.toContain(longDescription);
    expect(html).toContain('…');
  });
});
