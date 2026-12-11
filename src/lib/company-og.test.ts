import { describe, expect, it } from 'vitest';

import { buildCompanyOgHtml } from './company-og';

describe('buildCompanyOgHtml', () => {
  const base = {
    companyName: 'Acme Robotics',
    initials: 'AR',
    summary: 'Building autonomous warehouse robots.',
    metaParts: ['12 open jobs', 'San Francisco', 'Robotics'],
    boardName: 'Robotics Jobs',
    hostname: 'robotics.example',
    logo: 'https://cdn.example.com/acme.png',
    fontFamily: "'Inter'",
  };

  it('renders logo, company name, summary, meta pills, board name, and hostname', () => {
    const html = buildCompanyOgHtml(base);
    expect(html).toContain('https://cdn.example.com/acme.png');
    expect(html).toContain('Acme Robotics');
    expect(html).toContain('Building autonomous warehouse robots.');
    expect(html).toContain('12 open jobs');
    expect(html).toContain('San Francisco');
    expect(html).toContain('Robotics Jobs');
    expect(html).toContain('robotics.example');
  });

  it('falls back to initials when logo is null', () => {
    const html = buildCompanyOgHtml({ ...base, logo: null });
    expect(html).not.toContain('<img');
    expect(html).toContain('AR');
  });

  it('escapes HTML characters and truncates overlong names', () => {
    const longName = 'A'.repeat(120);
    const html = buildCompanyOgHtml({
      ...base,
      companyName: longName,
      summary: '<b>Fast</b> & safe',
    });
    expect(html).not.toContain(longName);
    expect(html).toContain('…');
    expect(html).toContain('&lt;b&gt;Fast&lt;/b&gt; &amp; safe');
  });
});
