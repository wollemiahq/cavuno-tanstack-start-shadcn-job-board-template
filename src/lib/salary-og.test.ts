import { describe, expect, it } from 'vitest';

import { buildSalaryOgHtml } from './salary-og';

describe('buildSalaryOgHtml', () => {
  const base = {
    boardName: 'Robotics Jobs',
    sectionLabel: 'Salaries',
    title: 'Robotics Engineer salaries',
    range: '$140K – $190K',
    detail: '24 job postings',
    hostname: 'robotics.example',
    logo: 'https://cdn.example.com/logo.png',
    initials: 'RJ',
    fontFamily: "'Inter'",
  };

  it('renders board eyebrow, title, salary range, sample detail, logo, and hostname', () => {
    const html = buildSalaryOgHtml(base);
    expect(html).toContain('Robotics Jobs · Salaries');
    expect(html).toContain('Robotics Engineer salaries');
    expect(html).toContain('$140K – $190K');
    expect(html).toContain('24 job postings');
    expect(html).toContain('https://cdn.example.com/logo.png');
    expect(html).toContain('robotics.example');
  });

  it('omits range cleanly when no salary data is available', () => {
    const html = buildSalaryOgHtml({ ...base, range: null, detail: null });
    expect(html).not.toContain('$140K');
    expect(html).toContain('Robotics Engineer salaries');
  });

  it('falls back to initials when logo is null and escapes markup', () => {
    const html = buildSalaryOgHtml({
      ...base,
      logo: null,
      title: 'C++ <Embedded> & Controls',
    });
    expect(html).not.toContain('<img');
    expect(html).toContain('RJ');
    expect(html).toContain('C++ &lt;Embedded&gt; &amp; Controls');
  });
});
