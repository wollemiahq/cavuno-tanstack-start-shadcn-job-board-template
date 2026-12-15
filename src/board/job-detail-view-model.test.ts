import { describe, expect, it } from 'vitest';

import { m } from '../paraglide/messages';
import { toJobDetailVM } from './job-detail-view-model';
import {
  jobUploadFields,
  truckPhoto,
  jobBrief,
} from './job-upload-fixture.test-data';

import type { JobFormLayoutSource } from '@/board/form-layout';
import { jobDetailCopy } from '@/copy-groups/job-detail';
import type { PublicBoard, PublicJob, PublicJobCard } from '@cavuno/board';

const copy = jobDetailCopy();

/**
 * The mapper is Layer 1b — it's where the correctness-critical derivations
 * live (facts assembly, custom-field boolean resolution, website
 * normalisation, chip hrefs, similar meta). These assertions pin those
 * derivations so a refactor of the presentational layer can never silently
 * change the data the page renders.
 */
function createJob(overrides: Partial<PublicJob> = {}): PublicJob {
  return {
    id: 'job_1',
    object: 'public_job',
    slug: 'senior-engineer',
    title: 'Senior Engineer',
    status: 'published',
    companyId: 'company_1',
    description: '<p>Build things.</p>',
    publishedAt: null,
    expiresAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    employmentType: 'full_time',
    customEmploymentType: null,
    seniority: 'senior',
    remoteOption: 'remote',
    remotePermits: [],
    remoteWorldwide: false,
    remoteWorkPermitCountryCodes: ['US', 'GB'],
    remoteWorkPermitSubdivisionCodes: [],
    remoteTimezones: [
      {
        type: 'timezone',
        value: 'Europe/Berlin',
        label: 'Europe/Berlin',
        plusMinus: 3,
      },
      { type: 'country', value: 'DE', label: 'Germany' },
    ],
    remoteAllowedTzOffsets: [],
    remoteSponsorship: 'unknown',
    placeHierarchy: [],
    salaryMin: 100000,
    salaryMax: 140000,
    salaryCurrency: 'USD',
    salaryTimeframe: 'per_year',
    isFeatured: false,
    isSponsored: false,
    isConfidential: false,
    confidentialDisplayMode: 'anonymous',
    confidentialAgencyName: null,
    detailCompanySlug: 'acme-co',
    applicationUrl: null,
    applyAction: 'native',
    experienceMonths: 60,
    experienceInPlaceOfEducation: null,
    educationRequirements: ['bachelor_degree'],
    inOfficePeriod: null,
    inOfficeFrequency: null,
    officeLocations: [
      {
        displayName: null,
        city: 'Berlin',
        locality: null,
        region: 'BE',
        regionCode: 'BE',
        country: 'DE',
        countryCode: 'DE',
        postalCode: null,
      },
    ],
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
    customFieldValues: { visa: true, team: 'Platform' },
    resolvedCollectionFields: [],
    company: {
      id: 'company_1',
      slug: 'acme-co',
      name: 'Acme Co',
      logoUrl: 'https://logo.example/acme.png',
      website: 'acme.example',
    },
    links: {
      public: 'https://board.example/companies/acme-co/jobs/senior-engineer',
    },
    ...overrides,
  };
}

const baseJob = createJob();

const customFields = {
  job: [
    {
      key: 'visa',
      label: 'Visa sponsorship',
      type: 'boolean',
      required: false,
    },
    { key: 'team', label: 'Team', type: 'short_text', required: false },
  ],
  jobCollections: [],
} satisfies PublicBoard['customFields'];

const similar: PublicJobCard[] = [
  {
    id: 'job_2',
    object: 'job_card',
    customFieldValues: {},
    slug: 'staff-engineer',
    title: 'Staff Engineer',
    company: {
      slug: 'beta-co',
      name: 'Beta Co',
      logoUrl: null,
      customFieldValues: {},
    },
    publishedAt: null,
    employmentType: 'full_time',
    customEmploymentType: null,
    remoteOption: 'remote',
    remoteLocationLabel: 'Worldwide',
    remoteWorldwide: true,
    remoteWorkPermitCountryCodes: [],
    locationLabel: 'Remote',
    salaryMin: 150000,
    salaryMax: 200000,
    salaryCurrency: 'USD',
    salaryTimeframe: 'year',
    isFeatured: false,
    isSponsored: false,
    isConfidential: false,
    confidentialDisplayMode: 'anonymous',
    confidentialAgencyName: null,
    detailCompanySlug: 'beta-co',
    summary: null,
    categories: [],
    skills: [],
    links: {
      public: 'https://board.example/companies/beta-co/jobs/staff-engineer',
    },
    remotePermits: [],
    distanceKm: null,
  },
];

describe('toJobDetailVM', () => {
  const vm = toJobDetailVM(baseJob, customFields, similar, 'Acme intro.', 'en');

  it('suppresses salary when the board job form hides it', () => {
    const hidden = toJobDetailVM(
      baseJob,
      customFields,
      similar,
      null,
      'en',
      'en',
      { salary: { visible: false } },
    );
    expect(hidden.salaryLabel).toBeNull();
  });

  it("labels the employment type by the board's custom type when the job has one", () => {
    expect(vm.employmentTypeLabel).toBe(m.label_employmentFullTime());
    const casual = toJobDetailVM(
      createJob({
        employmentType: 'part_time',
        customEmploymentType: { key: 'casual', label: 'Casual' },
      }),
      customFields,
      similar,
      null,
      'en',
    );
    expect(casual.employmentTypeLabel).toBe('Casual');
  });

  it('builds chip hrefs from the canonical path helpers', () => {
    expect(vm.categoryChips).toEqual([
      { key: 'engineering', name: 'Engineering', href: '/jobs/engineering' },
    ]);
    expect(vm.skillChips).toEqual([
      { key: 'react', name: 'React', href: '/jobs/skills/react' },
    ]);
  });

  it('shows board-language taxonomy names and links their canonical slugs', () => {
    const translated = toJobDetailVM(
      createJob({
        categories: [
          {
            slug: 'engineering',
            name: 'Engineering',
            canonicalSlug: 'technik',
            displayName: 'Technik',
          },
        ],
        skills: [
          {
            slug: 'artificial-intelligence',
            name: 'Artificial Intelligence',
            canonicalSlug: 'kuenstliche-intelligenz',
            displayName: 'Künstliche Intelligenz',
          },
        ],
      }),
      customFields,
      [],
      null,
      'de',
    );
    expect(translated.categoryChips).toEqual([
      { key: 'engineering', name: 'Technik', href: '/jobs/technik' },
    ]);
    expect(translated.skillChips).toEqual([
      {
        key: 'artificial-intelligence',
        name: 'Künstliche Intelligenz',
        href: '/jobs/skills/kuenstliche-intelligenz',
      },
    ]);
  });

  it('renders time zone areas by their board-language label', () => {
    const translated = toJobDetailVM(
      createJob({
        remoteTimezones: [
          { type: 'continent', value: 'Europe', label: 'Europa' },
          { type: 'continent', value: 'Americas', label: 'Amerika' },
        ],
      }),
      customFields,
      [],
      null,
      'de',
    );
    const timezones = translated.facts.find(
      (fact) => fact.label === copy.timezonesLabel,
    );
    expect(timezones?.value).toContain('Europa');
    expect(timezones?.value).toContain('Amerika');
    expect(timezones?.value).not.toContain('Europe');
  });

  // The resolves-or-omits contract: when the loader supplies the set of chips
  // the taxonomy resolver accepts, chips outside it are dropped and survivors
  // link via their canonical slug. This is the defensive guard against a board
  // whose facet/tag read model has drifted from its resolve read model — a chip
  // that 404s is worse than an absent chip. An omitted map means "don't filter".

  it('assembles the facts rows (office, permits, timezones, education, experience)', () => {
    const byLabel = Object.fromEntries(vm.facts.map((f) => [f.label, f.value]));
    // Office label falls back to city/region/country when displayName is null.
    expect(Object.values(byLabel)).toContain('Berlin, BE, DE');
    // Wire values resolve to words: ISO codes through Intl.DisplayNames,
    // joined by Intl.ListFormat — never raw 'US, GB' on a display surface.
    expect(Object.values(byLabel)).toContain(
      'United States and United Kingdom',
    );
    // Timezone entries render their window and country entries their name.
    expect(Object.values(byLabel)).toContain('Europe/Berlin ±3 hr and Germany');
    // 60 months → 5 years via copy.experienceYears — assert the experience
    // fact specifically, not a stray '5' anywhere in the facts.
    expect(byLabel[copy.experienceLabel]).toContain('5');
  });

  it('keeps physical location separate from workplace type', () => {
    const onSite = toJobDetailVM(
      createJob({
        remoteOption: 'on_site',
        officeLocations: [],
      }),
      customFields,
      [],
      null,
      'en',
    );

    expect(onSite.locationLabel).toBeNull();
    expect(onSite.workplaceLabel).toBe(m.label_remoteOnSite());
    // Remote permit codes resolve to country names (card-mapper parity),
    // not the raw "US, GB".
    expect(vm.locationLabel).toBe('United States and United Kingdom');
    expect(vm.workplaceLabel).toBe(m.label_remoteRemote());

    const hybrid = toJobDetailVM(
      createJob({
        remoteOption: 'hybrid',
      }),
      customFields,
      [],
      null,
      'en',
    );

    expect(hybrid.locationLabel).toBe('Berlin, BE, DE');
    expect(hybrid.workplaceLabel).toBe(m.label_remoteHybrid());
  });

  it('resolves a physical location from placeHierarchy when there is no office, matching the card', () => {
    // on_site job whose location lives in the place taxonomy (no geocoded
    // office) — the list card shows "Austin, Texas, US", so the detail must
    // too, not "Location not specified". placeHierarchy is broad→narrow and
    // the country resolves to its ISO code, like the card's server label.
    const onSite = toJobDetailVM(
      createJob({
        remoteOption: 'on_site',
        officeLocations: [],
        placeHierarchy: [
          {
            slug: 'united-states',
            name: 'United States',
            canonicalSlug: 'united-states',
          },
          {
            slug: 'texas-united-states',
            name: 'Texas',
            canonicalSlug: 'texas-united-states',
          },
          {
            slug: 'austin-tx-united-states',
            name: 'Austin',
            canonicalSlug: 'austin-tx-united-states',
          },
        ],
      }),
      customFields,
      [],
      null,
      'en',
    );

    expect(onSite.locationLabel).toBe('Austin, Texas, US');
    expect(onSite.workplaceLabel).toBe(m.label_remoteOnSite());
  });

  it('shows Worldwide for an unconstrained remote job, never "not specified"', () => {
    // A remote job with no worldwide flag AND no permit countries is
    // unconstrained → its scope is Worldwide (the card shows "Worldwide").
    const remoteWorldwide = toJobDetailVM(
      createJob({
        remoteOption: 'remote',
        remoteWorldwide: null,
        remoteWorkPermitCountryCodes: [],
        officeLocations: [],
        placeHierarchy: [],
      }),
      customFields,
      [],
      null,
      'en',
    );

    expect(remoteWorldwide.locationLabel).toBe(copy.worldwideLabel);
  });

  it('lists the constrained countries for a permit-scoped remote job', () => {
    const remoteConstrained = toJobDetailVM(
      createJob({
        remoteOption: 'remote',
        remoteWorldwide: false,
        remoteWorkPermitCountryCodes: ['US', 'GB'],
      }),
      customFields,
      [],
      null,
      'en',
    );

    expect(remoteConstrained.locationLabel).toBe(
      'United States and United Kingdom',
    );
  });

  it('turns job upload URLs into gallery images and named downloads without profile metadata', () => {
    const detail = toJobDetailVM(
      createJob({
        customFieldValues: {
          truck: [truckPhoto, 'javascript:bad'],
          brief: jobBrief,
        },
      }),
      { job: jobUploadFields, jobCollections: [] },
      [],
      null,
      'en',
    );
    expect(detail.customFields.map((field) => field.value)).toMatchObject([
      { kind: 'images', images: [{ name: 'truck.jpg', url: truckPhoto }] },
      { kind: 'files', files: [{ name: 'Job brief.pdf', url: jobBrief }] },
    ]);
  });

  it('resolves a boolean custom field to its yes/no copy, text passes through', () => {
    expect(vm.customFields.map((f) => [f.id, f.value])).toEqual([
      [
        'custom:visa',
        {
          kind: 'text',
          text: m.jobDetail_customFieldYesLabel(),
          multiline: false,
        },
      ],
      ['custom:team', { kind: 'text', text: 'Platform', multiline: false }],
    ]);
  });

  it('orders fields by the job form, renders rich text as HTML and shows collection selections', () => {
    const job = createJob({
      customFieldValues: {
        visa: false,
        team: 'Platform',
        scope: '<p>Fit-out of <strong>three</strong> sites</p>',
      },
      resolvedCollectionFields: [
        {
          key: 'trades',
          label: 'Trade communities',
          entries: [
            {
              id: 'rec_1',
              name: 'Carpentry',
              title: 'Carpentry',
              description: null,
              titleOverride: null,
              descriptionOverride: null,
              fields: [],
              values: {},
            },
          ],
        },
      ],
    });
    const defs = {
      job: [
        ...customFields.job,
        {
          key: 'scope',
          label: 'Scope',
          type: 'rich_text',
          required: false,
        },
      ],
      jobCollections: [],
    } satisfies PublicBoard['customFields'];
    const listed = (key: string, visible = true) => ({
      kind: 'custom' as const,
      key,
      visible,
      required: false,
      definition: defs.job.find((d) => d.key === key)!,
    });
    // The layout lists the rich text before the boolean. `team` and the
    // collection are not listed, so they follow the listed fields.
    const board: JobFormLayoutSource = {
      forms: { job: [listed('scope'), listed('visa')] },
    };
    // A field hidden from the form keeps its answer on the page, but it
    // follows the listed fields instead of taking its layout position.
    const hiddenFirst: JobFormLayoutSource = {
      forms: {
        job: [listed('visa', false), listed('team'), listed('scope')],
      },
    };
    expect(
      toJobDetailVM(
        job,
        defs,
        [],
        null,
        'en',
        'en',
        hiddenFirst,
      ).customFields.map((f) => f.id),
    ).toEqual([
      'custom:team',
      'custom:scope',
      'custom:visa',
      'collection:trades',
    ]);

    const fields = toJobDetailVM(
      job,
      defs,
      [],
      null,
      'en',
      'en',
      board,
    ).customFields;

    expect(fields.map((f) => f.id)).toEqual([
      'custom:scope',
      'custom:visa',
      'custom:team',
      'collection:trades',
    ]);
    expect(fields[0]?.value).toEqual({
      kind: 'html',
      html: '<p>Fit-out of <strong>three</strong> sites</p>',
    });
    expect(fields[3]?.value).toEqual({
      kind: 'collection',
      entries: [{ id: 'rec_1', title: 'Carpentry', logoUrl: null }],
    });
    expect(fields[1]?.value).toMatchObject({
      text: m.jobDetail_customFieldNoLabel(),
    });
  });

  it('normalises the company website (adds https, strips protocol for the label) and builds the profile path', () => {
    expect(vm.company?.websiteHref).toBe('https://acme.example');
    expect(vm.company?.websiteLabel).toBe('acme.example');
    expect(vm.company?.href).toBe('/companies/acme-co');
    expect(vm.company?.intro).toBe('Acme intro.');
  });

  it('derives the similar-rail meta as "Company · Salary" with route slugs', () => {
    expect(vm.similar[0].companySlug).toBe('beta-co');
    expect(vm.similar[0].jobSlug).toBe('staff-engineer');
    expect(vm.similar[0].meta).toContain('Beta Co');
    expect(vm.similar[0].meta).toContain('·');
  });

  it('carries the API canonical URL and the raw sanitized description', () => {
    expect(vm.detailHref).toBe('/companies/acme-co/jobs/senior-engineer');
    expect(vm.canonicalUrl).toBe(
      'https://board.example/companies/acme-co/jobs/senior-engineer',
    );
    expect(vm.descriptionHtml).toBe('<p>Build things.</p>');
  });
});

describe('template-side custom-field localization', () => {
  const defs = {
    job: [
      {
        key: 'visa_sponsorship',
        label: 'Visa sponsorship',
        type: 'single_select',
        required: false,
        options: [
          { key: 'yes', label: 'Yes' },
          { key: 'no', label: 'No' },
          { key: 'case_by_case', label: 'Case-by-case' },
        ],
      },
    ],
    jobCollections: [],
  } satisfies PublicBoard['customFields'];
  const job = createJob({
    customFieldValues: { visa_sponsorship: 'case_by_case' },
  });

  it('re-words mapped fields and option keys from the chrome catalog', () => {
    const field = toJobDetailVM(job, defs, [], null, 'en').customFields[0]!;
    expect(field.label).toBe(
      m.customField_visaSponsorship_label({}, { locale: 'en' }),
    );
    expect(field.value).toEqual({
      kind: 'chips',
      items: [
        m.customField_visaSponsorship_optionCaseByCase({}, { locale: 'en' }),
      ],
    });
  });

  it('falls back to the wire authoring labels for unmapped fields', () => {
    const unmapped = {
      job: [
        {
          key: 'quest_preference',
          label: 'Quest preference',
          type: 'single_select',
          required: false,
          options: [{ key: 'dragons', label: 'Dragons' }],
        },
      ],
      jobCollections: [],
    } satisfies PublicBoard['customFields'];
    const j = createJob({
      customFieldValues: { quest_preference: 'dragons' },
    });
    const vm = toJobDetailVM(j, unmapped, [], null, 'de').customFields[0]!;
    expect(vm.label).toBe('Quest preference');
    expect(vm.value).toEqual({ kind: 'chips', items: ['Dragons'] });
  });

  it('masks confidential job details, breadcrumbs, and company card', () => {
    const confidentialJob = createJob({
      company: null,
      companyId: null,
      isConfidential: true,
      confidentialDisplayMode: 'via_agency',
      confidentialAgencyName: 'JobElephant',
      detailCompanySlug: 'confidential',
    });
    const confidentialVm = toJobDetailVM(
      confidentialJob,
      customFields,
      [],
      'Should never appear',
      'en',
      'en',
    );
    expect(confidentialVm.isConfidential).toBe(true);
    expect(confidentialVm.company).toBeNull();
    expect(confidentialVm.companyLogoUrl).toBeNull();
    expect(confidentialVm.companyName).toBe(
      m.jobCard_confidentialVia({ agency: 'JobElephant' }, { locale: 'en' }),
    );
    expect(confidentialVm.detailHref).toBe(
      '/companies/confidential/jobs/senior-engineer',
    );
    expect(
      confidentialVm.breadcrumbs.some((c) => c.href?.startsWith('/companies/')),
    ).toBe(false);
  });
});

describe('two-locale contract', () => {
  it('words follow the display locale while the reverse map keeps board language', () => {
    const vm = toJobDetailVM(baseJob, customFields, [], null, 'en', 'de');
    // Chrome words German (display locale)…
    expect(vm.facts.some((f) => f.value.includes('Vereinigte'))).toBe(true);
  });
});
