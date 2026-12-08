import { beforeEach, describe, expect, it, vi } from 'vitest';

import { m } from '../paraglide/messages';
import { baseLocale } from '../paraglide/runtime';
import {
  createJobsRssHandler,
  type JobsRssBoard,
  type JobsRssDependencies,
} from './-jobs-rss-handler';

import { localizePath } from '@/lib/localized-path';
import type { PublicJobCard } from '@cavuno/board';

const context = vi.fn<JobsRssBoard['context']>();
const listJobs = vi.fn<JobsRssBoard['jobs']['list']>();
const dependencies: JobsRssDependencies = {
  getRequest: () => new Request('https://board.example/jobs/rss.xml'),
  getPrimaryBoard: () => ({ context, jobs: { list: listJobs } }),
  readPublicOrigin: async () => 'https://board.example',
};
const getRssResponse = createJobsRssHandler(dependencies);

async function getRss(): Promise<Response> {
  return getRssResponse();
}

const olderJob: PublicJobCard = {
  id: 'older',
  object: 'job_card',
  customFieldValues: {},
  slug: 'older-role',
  title: 'Design & Research',
  description: '<p>Build durable systems.</p>',
  publishedAt: '2026-06-01T00:00:00.000Z',
  employmentType: 'full_time',
  customEmploymentType: null,
  remoteOption: null,
  remoteLocationLabel: null,
  remoteWorldwide: false,
  remoteWorkPermitCountryCodes: [],
  locationLabel: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryTimeframe: null,
  isFeatured: false,
  isSponsored: false,
  isConfidential: false,
  confidentialDisplayMode: 'anonymous',
  confidentialAgencyName: null,
  detailCompanySlug: 'acme',
  summary: null,
  company: {
    slug: 'acme',
    name: 'Acme & Co',
    logoUrl: null,
    customFieldValues: {},
  },
  categories: [
    {
      slug: 'design',
      name: 'Design & UX',
      canonicalSlug: 'design',
      displayName: 'Design & UX',
    },
  ],
  skills: [],
  links: {
    public: 'https://board.example/companies/acme/jobs/older-role',
  },
  remotePermits: [],
  distanceKm: null,
};

const newerJob: PublicJobCard = {
  ...olderJob,
  id: 'newer',
  slug: 'newer-role',
  title: 'Newer role',
  description: '<p>Keep ]]> inside the description.</p>',
  publishedAt: '2026-07-01T00:00:00.000Z',
  links: {
    public: 'https://board.example/companies/acme/jobs/newer-role',
  },
};

describe('/jobs/rss.xml', () => {
  beforeEach(() => {
    context.mockResolvedValue({ name: 'Example Jobs', language: 'en' });
    listJobs.mockResolvedValue({ data: [olderJob, newerJob] });
  });

  it('serves newest-first RSS with canonical job links and cache headers', async () => {
    const response = await getRss();
    const xml = await response.text();

    expect(response.headers.get('content-type')).toBe(
      'application/rss+xml; charset=utf-8',
    );
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=60, stale-while-revalidate=300',
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe(
      'public, max-age=300, stale-while-revalidate=3600',
    );
    expect(listJobs).toHaveBeenCalledWith({
      fields: '+description',
      limit: 50,
    });
    expect(xml.indexOf('Newer role')).toBeLessThan(
      xml.indexOf('Design &amp; Research'),
    );
    expect(xml).toContain(
      `https://board.example${localizePath('/companies/acme/jobs/newer-role')}`,
    );
    expect(xml).toContain('<category>Design &amp; UX</category>');
  });

  it('keeps API-authored descriptions inside their CDATA section', async () => {
    const xml = await (await getRss()).text();

    expect(xml).toContain('Keep ]]&gt; inside the description.');
    expect(xml).not.toContain('Keep ]]> inside the description.');
  });

  it("labels a job by the board's custom employment type, not its built-in", async () => {
    // The feed speaks the board language; match the messages' locale to it.
    context.mockResolvedValue({ name: 'Example Jobs', language: baseLocale });
    listJobs.mockResolvedValue({
      data: [
        {
          ...newerJob,
          employmentType: 'part_time',
          customEmploymentType: { key: 'casual', label: 'Casual' },
        },
        olderJob,
      ],
    });
    const xml = await (await getRss()).text();

    expect(xml).toContain(m.rssJobs_typeLine({ type: 'Casual' }));
    expect(xml).not.toContain(
      m.rssJobs_typeLine({ type: m.label_employmentPartTime() }),
    );
    expect(xml).toContain(
      m.rssJobs_typeLine({ type: m.label_employmentFullTime() }),
    );
  });

  it('includes confidential jobs under the confidential URL without leaking a company', async () => {
    context.mockResolvedValue({ name: 'Example Jobs', language: baseLocale });
    listJobs.mockResolvedValue({
      data: [
        {
          ...newerJob,
          id: 'conf-1',
          slug: 'vp-philanthropy',
          title: 'VP of Philanthropy',
          company: null,
          isConfidential: true,
          confidentialDisplayMode: 'via_agency',
          confidentialAgencyName: 'JobElephant',
          detailCompanySlug: 'confidential',
          links: {
            public:
              'https://board.example/companies/confidential/jobs/vp-philanthropy',
          },
        },
      ],
    });
    const xml = await (await getRss()).text();

    expect(xml).toContain('VP of Philanthropy');
    expect(xml).toContain(m.jobCard_confidentialVia({ agency: 'JobElephant' }));
    expect(xml).toContain('/vp-philanthropy</link>');
  });
});
