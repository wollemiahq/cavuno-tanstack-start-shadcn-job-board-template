import { describe, expect, it } from 'vitest';

import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';
import { toJobCardVM, toSavedJobCardVM } from './job-view-model';

import type { PublicJobCard } from '@cavuno/board';

// Catalog options for a viewer language, as the mapper resolves them (a
// language the build does not compile falls back to the active locale).
const localeOpt = (language: string) =>
  isLocale(language) ? { locale: language } : undefined;
const remoteWorldwide = (language: string) =>
  m.label_locationRemoteWorldwide({}, localeOpt(language));

/**
 * The card mapper is Layer 1b — it owns the derivations (compLine, honest
 * summary, chip hrefs, featured label, detail-link slugs). These pin them
 * so the pure-markup cards can be restyled without changing the data.
 */
const baseJob: PublicJobCard = {
  id: 'job_1',
  object: 'job_card',
  customFieldValues: {},
  slug: 'senior-engineer',
  title: 'Senior Engineer',
  // Server-derived card teaser (always on the wire after API 4.2).
  summary: 'Build great things for the team.',
  publishedAt: null,
  employmentType: 'full_time',
  customEmploymentType: null,
  remoteOption: 'remote',
  remoteLocationLabel: 'Worldwide',
  remoteWorldwide: true,
  remoteWorkPermitCountryCodes: [],
  locationLabel: 'Remote',
  salaryMin: 100000,
  salaryMax: 140000,
  salaryCurrency: 'USD',
  salaryTimeframe: 'year',
  isFeatured: true,
  isSponsored: false,
  isConfidential: false,
  confidentialDisplayMode: 'anonymous',
  confidentialAgencyName: null,
  detailCompanySlug: 'acme-co',
  company: {
    slug: 'acme-co',
    name: 'Acme Co',
    logoUrl: null,
    customFieldValues: {},
  },
  categories: [
    {
      slug: 'engineering',
      name: 'Engineering',
      canonicalSlug: 'engineering',
      displayName: 'Engineering',
    },
  ],
  skills: [
    {
      slug: 'react',
      name: 'React',
      canonicalSlug: 'react',
      displayName: 'React',
    },
  ],
  links: {
    public: 'https://board.example/companies/acme-co/jobs/senior-engineer',
  },
  remotePermits: [],
  distanceKm: null,
};

describe('toJobCardVM', () => {
  const vm = toJobCardVM(baseJob, 'en');

  it('exposes the detail-route slugs for the typed link', () => {
    expect(vm.companySlug).toBe('acme-co');
    expect(vm.jobSlug).toBe('senior-engineer');
    expect(vm.detailHref).toBe('/companies/acme-co/jobs/senior-engineer');
  });

  it('suppresses salary when the board job form hides it', () => {
    const hidden = toJobCardVM(baseJob, 'en', {
      salary: { visible: false },
      seniority: { visible: true },
      location: { visible: true },
      sponsorship: { visible: true },
    });
    expect(hidden.salaryLabel).toBeNull();
    expect(hidden.compLine).not.toContain('$');
  });

  it('exposes a salary label and a two-part compLine when salary is visible', () => {
    // Pretty strings live in the SDK goldens. This pins wiring: the label
    // is present, the wire numbers survive, and compLine joins two parts.
    expect(vm.salaryLabel).toEqual(expect.any(String));
    expect(vm.salaryLabel?.length).toBeGreaterThan(0);
    expect(vm.compLine).toContain(' · ');
    expect(vm.salaryMin).toBe(100000);
    expect(vm.salaryMax).toBe(140000);
  });

  it('exposes the raw wire salary values for component-level re-presentation', () => {
    expect(vm.salaryMin).toBe(100000);
    expect(vm.salaryMax).toBe(140000);
    expect(vm.salaryCurrency).toBe('USD');
    expect(vm.salaryTimeframe).toBe('year');
    expect(vm.publishedAt).toBeNull();
  });

  it('composes locationLabel from the place label and the SDK workplace label', () => {
    // Worldwide remote cards use the catalog's own phrasing (same as the
    // detail header), not a composition around the wire's English word.
    expect(vm.locationLabel).toBe(remoteWorldwide('en'));
  });

  it('states when an on-site card is missing its physical location', () => {
    const missingLocation = toJobCardVM(
      {
        ...baseJob,
        remoteOption: 'on_site',
        remoteWorldwide: null,
        remoteLocationLabel: null,
        locationLabel: null,
      },
      'en',
    );

    expect(missingLocation.locationLabel).toBe(
      `${m.jobDetail_locationNotSpecifiedLabel({}, localeOpt('en'))} (${m.label_remoteOnSite({}, localeOpt('en'))})`,
    );
  });

  it('uses the API card summary as the teaser', () => {
    expect(vm.summary).toBe('Build great things for the team.');
  });

  it('does not re-derive a teaser from description HTML when summary is absent', () => {
    const legacy = toJobCardVM(
      {
        ...baseJob,
        summary: null,
        description: '<p>Legacy description still works.</p>',
      },
      'en',
    );
    expect(legacy.summary).toBeNull();
  });

  it('builds chip hrefs from the canonical path helpers (categories then skills)', () => {
    expect(vm.tags).toEqual([
      { key: 'c-engineering', name: 'Engineering', href: '/jobs/engineering' },
      { key: 's-react', name: 'React', href: '/jobs/skills/react' },
    ]);
  });

  it('shows board-language chip names and links their canonical slugs', () => {
    const translated = toJobCardVM(
      {
        ...baseJob,
        categories: [],
        skills: [
          {
            slug: 'artificial-intelligence',
            name: 'Artificial Intelligence',
            canonicalSlug: 'kuenstliche-intelligenz',
            displayName: 'Künstliche Intelligenz',
          },
        ],
      },
      'de',
    );
    expect(translated.tags).toEqual([
      {
        key: 's-artificial-intelligence',
        name: 'Künstliche Intelligenz',
        href: '/jobs/skills/kuenstliche-intelligenz',
      },
    ]);
  });

  it('carries the featured flag + resolved label', () => {
    expect(vm.isFeatured).toBe(true);
    expect(vm.featuredLabel.length).toBeGreaterThan(0);
    expect(vm.companyAvatarName).toBe('Acme Co');
  });

  it('marks a company-less job as unlinkable', () => {
    const noCompany = toJobCardVM({ ...baseJob, company: null }, 'en');
    expect(noCompany.detailHref).toBeNull();
    expect(noCompany.companyAvatarName).toBe('Senior Engineer');
  });

  it('masks confidential jobs and routes to the localized confidential slug', () => {
    const anonymous = toJobCardVM(
      {
        ...baseJob,
        company: null,
        isConfidential: true,
        confidentialDisplayMode: 'anonymous',
        confidentialAgencyName: null,
        detailCompanySlug: 'confidential',
      },
      'en',
    );
    expect(anonymous.isConfidential).toBe(true);
    expect(anonymous.companySlug).toBe('confidential');
    expect(anonymous.detailHref).toBe(
      '/companies/confidential/jobs/senior-engineer',
    );
    expect(anonymous.companyName).toBe(
      m.jobCard_confidential({}, localeOpt('en')),
    );
    expect(anonymous.companyLogoUrl).toBeNull();

    const viaAgency = toJobCardVM(
      {
        ...baseJob,
        company: null,
        isConfidential: true,
        confidentialDisplayMode: 'via_agency',
        confidentialAgencyName: 'JobElephant',
        detailCompanySlug: 'confidential',
      },
      'de',
    );
    expect(viaAgency.companySlug).toBe('vertraulich');
    expect(viaAgency.detailHref).toBe(
      '/companies/vertraulich/jobs/senior-engineer',
    );
    expect(viaAgency.companyName).toBe(
      m.jobCard_confidentialVia({ agency: 'JobElephant' }, localeOpt('de')),
    );
  });
});

describe('toSavedJobCardVM', () => {
  // me/saved-jobs embeds a PublicJobCard. Categories / skills can still be
  // absent on a partial fixture — the mapper defaults them so one stale row
  // never takes down /saved-jobs.
  const slimSavedJob: PublicJobCard = {
    id: 'job_2',
    object: 'job_card',
    customFieldValues: {},
    slug: 'staff-engineer',
    title: 'Staff Engineer',
    publishedAt: null,
    employmentType: 'full_time',
    customEmploymentType: null,
    remoteOption: 'remote',
    remoteWorldwide: true,
    remoteWorkPermitCountryCodes: [],
    remoteLocationLabel: null,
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
    detailCompanySlug: 'acme-co',
    summary: null,
    company: {
      slug: 'acme-co',
      name: 'Acme Co',
      logoUrl: null,
      customFieldValues: {},
    },
    categories: [],
    skills: [],
    links: {
      public: 'https://board.example/companies/acme-co/jobs/staff-engineer',
    },
    remotePermits: [],
    distanceKm: null,
  };

  it('maps the slim saved-list card embed without requiring full-job fields', () => {
    const vm = toSavedJobCardVM(slimSavedJob, 'en');

    expect(vm).not.toBeNull();
    expect(vm?.title).toBe('Staff Engineer');
    expect(vm?.jobSlug).toBe('staff-engineer');
    expect(vm?.detailHref).toBe('/companies/acme-co/jobs/staff-engineer');
    expect(vm?.tags).toEqual([]);
  });

  it('returns null instead of throwing when a row cannot map at all', () => {
    expect(toSavedJobCardVM(undefined, 'en')).toBeNull();
  });
});

describe('worldwide remote card wording', () => {
  it('trusts the structured remoteWorldwide boolean over the label string', () => {
    // A non-English board bakes its own word into the label — the sentinel
    // match can never catch it, the 4.1.0 boolean does.
    const job = {
      ...baseJob,
      remoteOption: 'remote',
      remoteWorldwide: true,
      remoteLocationLabel: 'Weltweit',
      locationLabel: 'Weltweit (Remote)',
    } satisfies PublicJobCard;
    expect(toJobCardVM(job, 'en').locationLabel).toBe(remoteWorldwide('en'));
    // Chrome catalog follows compiled locales; a dormant locale falls back.
    expect(toJobCardVM(job, 'de').locationLabel).toBe(remoteWorldwide('de'));
  });

  it('names the remote scope from remotePermits in the board language', () => {
    const job = {
      ...baseJob,
      remoteOption: 'remote',
      remoteWorldwide: false,
      remoteWorkPermitCountryCodes: ['US', 'GB'],
      remotePermits: [
        { type: 'country', value: 'US' },
        { type: 'country', value: 'GB' },
      ],
      remoteLocationLabel: 'United States + 1 more',
      locationLabel: 'United States + 1 more',
    } satisfies PublicJobCard;
    const names = new Intl.DisplayNames(['de'], { type: 'region' });
    const place = new Intl.ListFormat(['de'], {
      style: 'long',
      type: 'conjunction',
    }).format([names.of('US') ?? 'US', names.of('GB') ?? 'GB']);
    const vm = toJobCardVM(job, 'de');
    expect(vm.locationLabel).toContain(place);
    expect(vm.compLine).toContain(
      m.label_locationRemoteIn({ region: place }, localeOpt('de')),
    );
  });

  it('keeps the wire region label when a permit has no language-neutral name', () => {
    const job = {
      ...baseJob,
      remoteOption: 'remote',
      remoteWorldwide: false,
      remoteWorkPermitCountryCodes: ['US'],
      remotePermits: [
        { type: 'country', value: 'DE' },
        { type: 'subdivision', value: 'US-NY' },
      ],
      remoteLocationLabel: 'Germany + 1 more',
      locationLabel: 'Germany + 1 more',
    } satisfies PublicJobCard;
    expect(toJobCardVM(job, 'de').locationLabel).toContain('Germany + 1 more');
  });

  it('re-words the wire "Worldwide" sentinel per viewer locale', () => {
    const job = {
      ...baseJob,
      remoteOption: 'remote',
      remoteLocationLabel: 'Worldwide',
      locationLabel: 'Worldwide (Remote)',
    } satisfies PublicJobCard;
    expect(toJobCardVM(job, 'de').locationLabel).toBe(remoteWorldwide('de'));
    // Unified with the detail header's catalog phrasing (was the wire's
    // 'Worldwide (Remote)').
    expect(toJobCardVM(job, 'en').locationLabel).toBe(remoteWorldwide('en'));
  });
});
