/**
 * Job detail VIEW-MODEL — the Layer-1b seam for the job-detail block.
 * `toJobDetailVM` is the only place SDK wire types,
 * formatters, i18n copy, taxonomy/custom-field resolution, breadcrumbs,
 * and path construction touch the job-detail page. It maps the loader's
 * data to a plain, fully-resolved `JobDetailVM` (strings + booleans).
 *
 * The presentational `JobDetail` component renders from `JobDetailVM`
 * alone and imports nothing from `@cavuno/board*` — so restructuring the
 * design is pure markup over this stable contract, and can't touch the
 * data/logic (correctness) layer.
 */
import {
  countryOptions,
  formatPublishedRelativeDate,
} from '@cavuno/board/format';
import {
  companyPath,
  confidentialCompanySlug,
  jobDetailPath,
  jobsCategoryPath,
  jobsSkillPath,
} from '@cavuno/board/paths';

import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

import {
  resolveFieldDisplay,
  type DisplayFieldSource,
  type FieldDisplayEntry,
} from '@/board/custom-field-display';
import type { JobFormLayoutSource } from '@/board/form-layout';
import { jobFieldMedia } from '@/board/job-field-media';
import { resolveJobForm } from '@/board/job-form';
import { jobDetailCopy } from '@/copy-groups/job-detail';
import { enumLabel } from '@/lib/enum-labels';
import { jobBreadcrumbItems } from '@/lib/job-breadcrumbs';
import { jobEmploymentTypeLabel } from '@/lib/job-employment-type-label';
import { formatJobSalary } from '@/lib/salary-display';
import type { PublicBoard, PublicJob, PublicJobCard } from '@cavuno/board';

export interface JobDetailChipVM {
  key: string;
  name: string;
  href: string;
}

export interface JobDetailFactVM {
  label: string;
  value: string;
}

/** One custom or collection field answer, formatted for its type. */
export type JobDetailCustomFieldVM = FieldDisplayEntry;

export interface JobDetailCompanyVM {
  name: string | null;
  logoUrl: string | null;
  /** Normalised absolute website href (https:// prefixed), or `null`. */
  websiteHref: string | null;
  /** Website without the protocol, for display. */
  websiteLabel: string | null;
  /** Company slug, for typed links to its jobs and salaries pages. */
  slug: string;
  /** Company profile path (canonical). */
  href: string;
  intro: string | null;
  viewProfileLabel: string;
  /**
   * The company's membership plan name. The embedded `job.company` does NOT
   * carry `membership` — this comes from the company read the detail loader
   * already makes for the intro.
   */
  membershipPlanName: string | null;
}

export interface JobDetailSimilarVM {
  id: string;
  title: string;
  /** Slugs for the typed route link, or `null` when unlinkable. */
  companySlug: string | null;
  jobSlug: string | null;
  /** "Company · Salary", omitting whichever half is missing. */
  meta: string | null;
}

export interface JobDetailVM {
  /** A crumb with no `href` is the current page (matches the Breadcrumb API). */
  breadcrumbs: { name: string; href?: string }[];
  breadcrumbAriaLabel: string;

  // Header
  title: string;
  isConfidential: boolean;
  companyName: string | null;
  companyLogoUrl: string | null;
  /** Avatar fallback name (company name, else the job title). */
  companyAvatarName: string;
  sector: string | null;
  /** Physical or applicant geography, kept separate from workplace type. */
  locationLabel: string | null;
  workplaceLabel: string | null;
  employmentTypeLabel: string | null;
  seniorityLabel: string | null;
  salaryLabel: string | null;
  /** Fully-resolved "Posted X" line, or `null`. */
  publishedLabel: string | null;
  /** API canonical URL (for the copy-link control), or `null`. */
  canonicalUrl: string | null;
  /** Canonical board-relative full-page detail href, or `null`. */
  detailHref: string | null;

  // Body
  descriptionHtml: string | null;
  noDescriptionText: string;
  facts: JobDetailFactVM[];
  categoryChips: JobDetailChipVM[];
  skillChips: JobDetailChipVM[];
  categoriesHeading: string;
  skillsHeading: string;
  customFields: JobDetailCustomFieldVM[];
  additionalDetailsHeading: string;
  company: JobDetailCompanyVM | null;

  // Rail
  similar: JobDetailSimilarVM[];
  similarJobsHeading: string;
}

/**
 * The job's custom and collection fields: the ones the job form shows, in
 * its order, then every other public field, in definition order. A field
 * the operator hides from the form, or that the layout does not list, still
 * shows its stored answer after the listed ones, as the job page did before
 * layouts ordered it. (Profiles differ: a hidden profile field is not
 * shown.) `resolveFieldDisplay` drops the repeats.
 *
 * Reads `forms.job` directly rather than through `resolveJobFormLayout`,
 * which would add the job form's layout code to every job page bundle for
 * the one rule needed here: listed, visible entries first.
 */
function jobDisplayFields(
  jobForm: JobFormLayoutSource | null | undefined,
  definitions: PublicBoard['customFields']['job'],
  collections: PublicJob['resolvedCollectionFields'],
): DisplayFieldSource[] {
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  const collectionLabel = new Map(collections.map((f) => [f.key, f.label]));
  const listed = (jobForm?.forms?.job ?? []).flatMap(
    (entry): DisplayFieldSource[] => {
      if (!entry.visible) return [];
      const definition = entry.kind === 'custom' && byKey.get(entry.key);
      if (definition) return [{ kind: 'custom', definition }];
      const label =
        entry.kind === 'collection' && collectionLabel.get(entry.key);
      return label ? [{ kind: 'collection', key: entry.key, label }] : [];
    },
  );
  return [
    ...listed,
    ...definitions.map((definition) => ({
      kind: 'custom' as const,
      definition,
    })),
    ...collections.map((field) => ({
      kind: 'collection' as const,
      key: field.key,
      label: field.label,
    })),
  ];
}

const factRegionNamesCache = new Map<string, Intl.DisplayNames | null>();
const factListFormatCache = new Map<string, Intl.ListFormat>();
const hourUnitFormatCache = new Map<string, Intl.NumberFormat>();

function getFactRegionNames(locale: string): Intl.DisplayNames | null {
  const hit = factRegionNamesCache.get(locale);
  if (hit !== undefined) return hit;
  let created: Intl.DisplayNames | null;
  try {
    created = new Intl.DisplayNames([locale], { type: 'region' });
  } catch {
    created = null;
  }
  if (factRegionNamesCache.size >= 32) factRegionNamesCache.clear();
  factRegionNamesCache.set(locale, created);
  return created;
}

function getFactListFormat(locale: string): Intl.ListFormat {
  let fmt = factListFormatCache.get(locale);
  if (!fmt) {
    if (factListFormatCache.size >= 32) factListFormatCache.clear();
    fmt = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
    factListFormatCache.set(locale, fmt);
  }
  return fmt;
}

function getHourUnitFormat(locale: string): Intl.NumberFormat {
  let fmt = hourUnitFormatCache.get(locale);
  if (!fmt) {
    if (hourUnitFormatCache.size >= 32) hourUnitFormatCache.clear();
    fmt = new Intl.NumberFormat(locale, { style: 'unit', unit: 'hour' });
    hourUnitFormatCache.set(locale, fmt);
  }
  return fmt;
}

export function toJobDetailVM(
  job: PublicJob,
  customFields: PublicBoard['customFields'],
  similar: PublicJobCard[],
  companyIntro: string | null,
  language: string,
  /**
   * Locale for everything the VIEWER reads — words, joins, dates, numbers.
   * `language` stays the BOARD language and is only used to reverse-match
   * strings the API pre-resolved in board language (country names →
   * ISO codes); re-pointing that lookup at the chrome locale silently
   * breaks it, which is why this is two arguments and not one.
   */
  displayLocale: string = language,
  jobForm?: JobFormLayoutSource | null,
  /**
   * The company's membership plan name from the separate company read; the
   * embedded `job.company` has no membership field.
   */
  companyMembershipPlanName: string | null = null,
): JobDetailVM {
  const copy = jobDetailCopy();
  const company = job.company;

  // Every emitted slug resolves — the platform guarantees it (ADR-0099), so
  // chips link directly with no resolve round trip and no filtering.
  // Chips show the board-language `displayName` and link `canonicalSlug`.
  const taxonomyChip = (
    type: 'category' | 'skill',
    term: { slug: string; canonicalSlug: string; displayName: string },
  ): JobDetailChipVM => {
    return {
      key: term.slug,
      name: term.displayName,
      href:
        type === 'skill'
          ? jobsSkillPath(term.canonicalSlug)
          : jobsCategoryPath(term.canonicalSlug),
    };
  };

  const offices = job.officeLocations
    .map(
      (o) =>
        o.displayName ??
        [o.city ?? o.locality, o.region, o.country].filter(Boolean).join(', '),
    )
    .filter(Boolean);

  // Resolve wire values to words HERE, with the board displayLocale — the facts
  // row must agree with the header, which already renders DisplayNames
  // region names (a page showing "US, GB" in one row and "United States,
  // United Kingdom" in another is the discard-the-input sin).
  const factRegionNames = getFactRegionNames(displayLocale);
  const regionName = (code: string) => {
    try {
      return factRegionNames?.of(code) ?? code;
    } catch {
      return code;
    }
  };
  const listJoin = (values: string[]) => {
    try {
      return getFactListFormat(displayLocale).format(values);
    } catch {
      return values.join(', ');
    }
  };
  const permitCountries = job.remoteWorldwide
    ? [copy.worldwideLabel]
    : job.remoteWorkPermitCountryCodes.map(regionName);
  // Timezone windows: `all` → the worldwide word; every other entry → the
  // API's board-language `label` (country, area or time zone name, falling
  // back to the region name / raw value), with a localized ±N hr window
  // (Intl unit formatting supplies the unit word).
  const timezoneEntries = job.remoteTimezones.map((tz) => {
    if (tz.type === 'all') return copy.worldwideLabel;
    const zone =
      tz.label || (tz.type === 'country' ? regionName(tz.value) : tz.value);
    if (Number.isFinite(tz.plusMinus) && Number(tz.plusMinus) > 0) {
      try {
        const window = getHourUnitFormat(displayLocale).format(
          Number(tz.plusMinus),
        );
        return `${zone} ±${window}`;
      } catch {
        return zone;
      }
    }
    return zone;
  });

  const experience = Number.isFinite(job.experienceMonths)
    ? job.experienceMonths === 0
      ? copy.noExperienceRequiredLabel
      : copy.experienceYears(Math.round(Number(job.experienceMonths) / 12))
    : null;

  const education =
    job.educationRequirements.length > 0
      ? listJoin(
          job.educationRequirements.map(
            (value) => enumLabel(value) ?? value.replace(/_/g, ' '),
          ),
        )
      : null;

  const facts: JobDetailFactVM[] = [];
  if (offices.length > 0)
    facts.push({ label: copy.locationsLabel, value: offices.join(' · ') });
  if (job.remoteOption === 'remote' && permitCountries.length > 0)
    facts.push({
      label: copy.workPermitsLabel,
      value: listJoin(permitCountries),
    });
  if (timezoneEntries.length > 0)
    facts.push({
      label: copy.timezonesLabel,
      value: listJoin(timezoneEntries),
    });
  if (education) facts.push({ label: copy.educationLabel, value: education });
  if (experience)
    facts.push({ label: copy.experienceLabel, value: experience });

  // 4.0.0 keys definitions by model (`customFields.job`).
  const customFieldDefinitions = Array.isArray(customFields)
    ? customFields
    : customFields.job;
  const customFieldVms = resolveFieldDisplay(
    jobDisplayFields(
      jobForm,
      customFieldDefinitions,
      job.resolvedCollectionFields ?? [],
    ),
    {
      values: job.customFieldValues,
      media: jobFieldMedia(job.customFieldValues),
      collections: new Map(
        (job.resolvedCollectionFields ?? []).map((field) => [
          field.key,
          field.entries,
        ]),
      ),
    },
    displayLocale,
  );

  const isConfidential = job.isConfidential === true;
  const displayLocaleOpt = isLocale(displayLocale)
    ? { locale: displayLocale }
    : undefined;
  const resolvedCompanyName = isConfidential
    ? job.confidentialAgencyName
      ? m.jobCard_confidentialVia(
          { agency: job.confidentialAgencyName },
          displayLocaleOpt,
        )
      : m.jobCard_confidential({}, displayLocaleOpt)
    : (company?.name ?? null);
  const resolvedDetailCompanySlug = isConfidential
    ? confidentialCompanySlug(language)
    : (company?.slug ?? null);

  const website =
    !isConfidential && company?.website
      ? /^https?:\/\//i.test(company.website)
        ? company.website
        : `https://${company.website}`
      : null;

  const companyVm: JobDetailCompanyVM | null =
    !isConfidential && company?.slug
      ? {
          name: company.name ?? null,
          logoUrl: company.logoUrl ?? null,
          websiteHref: website,
          websiteLabel: website ? website.replace(/^https?:\/\//, '') : null,
          slug: company.slug,
          href: companyPath(company.slug),
          intro: companyIntro,
          viewProfileLabel: copy.viewCompanyProfileLabel,
          membershipPlanName: companyMembershipPlanName,
        }
      : null;

  const salaryLabel = resolveJobForm(jobForm).salary.visible
    ? formatJobSalary(
        displayLocale,
        job.salaryMin,
        job.salaryMax,
        job.salaryTimeframe,
        job.salaryCurrency,
      )
    : null;
  const published = formatPublishedRelativeDate(displayLocale, job.publishedAt);
  // Resolve remote work-permit ISO codes to country names the same way the
  // card mapper does (the SDK's card location label reads names the API
  // pre-resolved with `Intl.DisplayNames` region names) — so the detail
  // header no longer renders raw codes like "US, GB", and the two mappers
  // agree on the remote location.
  const regionNames = factRegionNames;
  // Country display-name → ISO code, so a place-hierarchy country renders the
  // way the card's server label does ("United States" → "US", "United
  // Kingdom" → "GB"). `countryOptions` is the SDK's canonical, board-displayLocale
  // country lexicon.
  const countryNameToCode = new Map(
    countryOptions(language).map((option) => [option.name, option.code]),
  );
  // The list card resolves its location from the API's pre-computed
  // `locationLabel`, which the full job payload does NOT carry. When a job has
  // no geocoded office, reconstruct the same place string from
  // `placeHierarchy` (broad→narrow: country, region, city) — otherwise a job
  // whose location lives only in the place taxonomy shows "Location not
  // specified" on the detail page while its card shows the place.
  const placeHierarchyLabel =
    job.placeHierarchy
      .map((place) => countryNameToCode.get(place.name) ?? place.name)
      .filter(Boolean)
      .reverse()
      .join(', ') || null;
  // Remote permit ISO codes → country names (card-mapper parity).
  const remoteScopeLabel = job.remoteWorkPermitCountryCodes.length
    ? listJoin(
        job.remoteWorkPermitCountryCodes
          .map((code) => regionNames?.of(code) ?? code)
          .filter(Boolean),
      ) || null
    : null;
  const location =
    job.remoteOption === 'remote'
      ? // A remote job's location is its scope: the constrained permit
        // countries when constrained, else Worldwide. `remoteWorldwide` is only
        // true for an explicit single worldwide selection, so an unconstrained
        // remote job (no permits) also resolves to Worldwide — never
        // "unspecified", matching the card's "Worldwide".
        (remoteScopeLabel ?? copy.worldwideLabel)
      : (offices[0] ?? placeHierarchyLabel);

  return {
    breadcrumbs: jobBreadcrumbItems(job),
    breadcrumbAriaLabel: copy.breadcrumbAriaLabel,

    title: job.title,
    isConfidential,
    companyName: resolvedCompanyName,
    companyLogoUrl: isConfidential ? null : (company?.logoUrl ?? null),
    companyAvatarName: resolvedCompanyName ?? job.title,
    sector: job.categories[0]?.displayName ?? null,
    locationLabel: location,
    workplaceLabel: job.remoteOption ? enumLabel(job.remoteOption) : null,
    employmentTypeLabel: jobEmploymentTypeLabel(job),
    seniorityLabel: job.seniority ? enumLabel(job.seniority) : null,
    salaryLabel,
    publishedLabel: published ? copy.posted(published) : null,
    canonicalUrl: job.links?.public ?? null,
    detailHref:
      resolvedDetailCompanySlug && job.slug
        ? jobDetailPath(resolvedDetailCompanySlug, job.slug)
        : null,

    descriptionHtml: job.description ?? null,
    noDescriptionText: copy.noDescriptionText,
    facts,
    categoryChips: job.categories.map((c) => taxonomyChip('category', c)),
    skillChips: job.skills.map((s) => taxonomyChip('skill', s)),
    categoriesHeading: copy.categoriesHeading,
    skillsHeading: copy.skillsHeading,
    customFields: customFieldVms,
    additionalDetailsHeading: copy.additionalDetailsHeading,
    company: companyVm,

    similar: similar.map((s) => {
      const similarConfidential = s.isConfidential === true;
      const similarCompanyName = similarConfidential
        ? s.confidentialAgencyName
          ? m.jobCard_confidentialVia(
              { agency: s.confidentialAgencyName },
              displayLocaleOpt,
            )
          : m.jobCard_confidential({}, displayLocaleOpt)
        : s.company?.name;
      return {
        id: s.id,
        title: s.title,
        companySlug: similarConfidential
          ? confidentialCompanySlug(language)
          : (s.company?.slug ?? null),
        jobSlug: s.slug ?? null,
        meta:
          [
            similarCompanyName,
            formatJobSalary(
              displayLocale,
              s.salaryMin,
              s.salaryMax,
              s.salaryTimeframe,
              s.salaryCurrency,
            ),
          ]
            .filter(Boolean)
            .join(' · ') || null,
      };
    }),
    similarJobsHeading: copy.similarJobsHeading,
  };
}
