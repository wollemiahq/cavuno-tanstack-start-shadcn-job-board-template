import { describe, expect, it } from 'vitest';

import { toAdNavigationKey } from './board-ad-navigation';

describe('toAdNavigationKey', () => {
  it('distinguishes genuine route navigations', () => {
    expect(toAdNavigationKey('/companies/acme/jobs/role-a')).not.toBe(
      toAdNavigationKey('/companies/acme/jobs/role-b'),
    );
    expect(toAdNavigationKey('/blog/post-1')).not.toBe(
      toAdNavigationKey('/blog/post-2'),
    );
  });

  it('normalizes trailing slashes', () => {
    expect(toAdNavigationKey('/jobs/')).toBe('/jobs');
    expect(toAdNavigationKey('/')).toBe('/');
  });

  it('ignores selectedJob and tracking parameters so master-detail clicks never refresh ads', () => {
    const base = toAdNavigationKey('/jobs', '?selectedJob=job-a');
    const next = toAdNavigationKey(
      '/jobs',
      '?selectedJob=job-b&utm_source=newsletter&fbclid=abc',
    );
    expect(base).toBe('/jobs');
    expect(next).toBe(base);
  });

  it('changes when pagination or search filters change', () => {
    const page1 = toAdNavigationKey('/jobs', '?page=1&selectedJob=a');
    const page2 = toAdNavigationKey('/jobs', '?page=2&selectedJob=a');
    const filtered = toAdNavigationKey(
      '/jobs',
      '?workplace=remote&q=partner&selectedJob=b',
    );
    expect(page1).not.toBe(page2);
    expect(filtered).toBe('/jobs?q=partner&workplace=remote');
  });
});
