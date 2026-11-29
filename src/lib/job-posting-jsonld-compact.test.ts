import { createJobPostingJsonLd } from '@cavuno/board/seo';
import { describe, expect, it } from 'vitest';

import { publicJobFixture } from '../routes/-route-test-fixtures';
import {
  compactJobPostingJsonLd,
  hydrateJobPostingJsonLd,
  type JsonObject,
} from './job-posting-jsonld-compact';

describe('JobPosting JSON-LD compaction round-trip', () => {
  it('produces byte-identical JSON-LD after compact + hydrate for worldwide remote jobs', () => {
    const job = {
      ...publicJobFixture('staff-engineer'),
      id: 'job_123',
      title: 'Staff Engineer',
      description: '<p>Build resilient distributed systems.</p>'.repeat(50),
      publishedAt: '2026-09-01T12:00:00.000Z',
      expiresAt: '2026-10-01T12:00:00.000Z',
      employmentType: 'full_time' as const,
      remoteOption: 'remote' as const,
      remoteWorldwide: true,
      remoteWorkPermitCountryCodes: [],
      remoteWorkPermitSubdivisionCodes: [],
      officeLocations: [],
      salaryCurrency: 'USD',
      salaryMin: 180_000,
      salaryMax: 220_000,
      salaryTimeframe: 'per_year' as const,
    };
    const original = createJobPostingJsonLd({
      job,
      board: { name: 'Board', logoUrl: null },
      shareUrl: 'https://board.example/companies/acme/jobs/staff-engineer',
    });
    expect(original).not.toBeNull();
    // SAFETY: `createJobPostingJsonLd` returns a plain JSON-compatible schema.org object.
    const wire = [JSON.parse(JSON.stringify(original)) as JsonObject];

    const compacted = compactJobPostingJsonLd(wire, job.description);
    expect(JSON.stringify(compacted).length).toBeLessThan(
      JSON.stringify(wire).length / 4,
    );

    const hydrated = hydrateJobPostingJsonLd(compacted, job.description);
    expect(JSON.stringify(hydrated)).toBe(JSON.stringify(wire));
  });

  it('preserves country-restricted applicantLocationRequirements verbatim', () => {
    const job = {
      ...publicJobFixture('product-designer'),
      id: 'job_456',
      title: 'Product Designer',
      description: '<p>Design clear interfaces.</p>',
      publishedAt: '2026-09-01T12:00:00.000Z',
      expiresAt: null,
      employmentType: 'full_time' as const,
      remoteOption: 'remote' as const,
      remoteWorldwide: false,
      remoteWorkPermitCountryCodes: ['DE', 'AT'],
      remoteWorkPermitSubdivisionCodes: [],
      officeLocations: [],
    };
    const original = createJobPostingJsonLd({
      job,
      board: { name: 'Board', logoUrl: null },
      shareUrl: 'https://board.example/companies/acme/jobs/product-designer',
    });
    // SAFETY: `createJobPostingJsonLd` returns a plain JSON-compatible schema.org object.
    const wire = [JSON.parse(JSON.stringify(original)) as JsonObject];

    const compacted = compactJobPostingJsonLd(wire, job.description);
    expect(compacted[0]?.applicantLocationRequirements).toEqual([
      { '@type': 'Country', name: 'DE' },
      { '@type': 'Country', name: 'AT' },
    ]);

    const hydrated = hydrateJobPostingJsonLd(compacted, job.description);
    expect(JSON.stringify(hydrated)).toBe(JSON.stringify(wire));
  });
});
