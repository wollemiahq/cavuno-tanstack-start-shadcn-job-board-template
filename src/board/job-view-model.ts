/**
 * Job card VIEW-MODEL — the Layer-1b seam for the job-card / job-search
 * block. `toJobCardVM` is the only place SDK wire
 * types, formatters, i18n copy, the honest-summary derivation, and path
 * helpers touch a job card. It maps a `PublicJobCard` to a plain,
 * fully-resolved `JobCardVM`.
 *
 * The presentational cards (`JobCard`, the search page's featured card)
 * render from `JobCardVM` alone and import nothing from `@cavuno/board*` —
 * so restructuring a card is pure markup over this stable contract.
 */
import {
  formatPublishedRelativeDate,
  type DistanceUnit,
} from '@cavuno/board/format';
import {
  confidentialCompanySlug,
  jobDetailPath,
  jobsCategoryPath,
  jobsSkillPath,
} from '@cavuno/board/paths';

import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

import { resolveJobForm, type JobFormSource } from '@/board/job-form';
import { jobCardCopy } from '@/copy-groups/job-card';
import { cardSummary } from '@/lib/derive-summary';
import { distanceAwayLabel } from '@/lib/distance-away';
import { enumLabel } from '@/lib/enum-labels';
import {
  cardLocationLabel,
  isWorldwideRemote,
  localizedRemoteRegion,
} from '@/lib/location-labels';
import { formatJobSalary } from '@/lib/salary-display';
import type { PublicJobCard } from '@cavuno/board';

export interface JobCardTagVM {
  key: string;
  name: string;
  href: string;
}

export interface JobCardVM {
  id: string;
  title: string;
  /** Slugs for the typed detail route, or `null` when unlinkable. */
  companySlug: string | null;
  jobSlug: string | null;
  /** Canonical board-relative detail href, or `null` when unlinkable. */
  detailHref: string | null;
  companyName: string | null;
  companyLogoUrl: string | null;
  /** Avatar fallback name (company name, else the job title). */
  companyAvatarName: string;
  /** "Salary · Location", omitting whichever half is missing. */
  compLine: string | null;
  /** Salary is independent so dense search cards do not hide location. */
  salaryLabel: string | null;
  /**
   * Raw wire salary values alongside the formatted label. When the
   * operator wants a DIFFERENT salary presentation than the hosted
   * default (full numbers, no currency symbol, monthly, …), re-format
   * these in the component (e.g. `Intl.NumberFormat`) — never parse or
   * post-process `salaryLabel`, whose shape is locale-dependent.
   */
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryTimeframe: string | null;
  /** Raw publish timestamp behind `postedAtLabel`, for re-presentation. */
  publishedAt: string | null;
  /** Physical/applicant geography followed by the workplace type. */
  locationLabel: string;
  /** "12 km away" from the searched place, or `null` without one. */
  distanceLabel: string | null;
  /** Honest one-line teaser from the API card `summary` (or derived), or `null`. */
  summary: string | null;
  isFeatured: boolean;
  isConfidential: boolean;
  featuredLabel: string;
  /** Relative published label ("5d ago"), hosted-board parity, or `null`. */
  postedAtLabel: string | null;
  /** Category + skill chips (categories first) with resolved hrefs. */
  tags: JobCardTagVM[];
}

export function toJobCardVM(
  job: PublicJobCard,
  language: string,
  jobForm?: JobFormSource | null,
  /** The searched place's unit (`placeDistanceUnit`); omit for no distance. */
  distanceUnit?: DistanceUnit | null,
): JobCardVM {
  const company = job.company;

  // Every emitted slug resolves — the platform guarantees it (ADR-0099), so
  // pills link directly with no resolve round trip and no filtering. Show
  // the board-language `displayName` and link its `canonicalSlug` (the
  // English `slug` page redirects on a translated board).
  const tagPill = (
    type: 'category' | 'skill',
    term: { slug: string; canonicalSlug: string; displayName: string },
  ): JobCardTagVM => {
    const prefix = type === 'category' ? 'c' : 's';
    const path = type === 'category' ? jobsCategoryPath : jobsSkillPath;
    return {
      key: `${prefix}-${term.slug}`,
      name: term.displayName,
      href: path(term.canonicalSlug),
    };
  };
  const salaryVisible = resolveJobForm(jobForm).salary.visible;
  const salaryLabel = salaryVisible
    ? formatJobSalary(
        language,
        job.salaryMin,
        job.salaryMax,
        job.salaryTimeframe,
        job.salaryCurrency,
      )
    : null;
  const workplaceLabel = job.remoteOption
    ? enumLabel(job.remoteOption, language)
    : null;
  const localeOpt = isLocale(language) ? { locale: language } : undefined;
  // Unrestricted remote jobs read as the catalog's "Remote (worldwide)";
  // constrained ones name their scope in the board language from
  // `remotePermits` (see `localizedRemoteRegion`).
  const worldwideRemote = isWorldwideRemote(job);
  const placeLabel =
    job.remoteOption === 'remote'
      ? localizedRemoteRegion(job, language)
      : job.locationLabel;
  const locationLabel = worldwideRemote
    ? m.label_locationRemoteWorldwide({}, localeOpt)
    : [
        placeLabel || m.jobDetail_locationNotSpecifiedLabel({}, localeOpt),
        workplaceLabel ? `(${workplaceLabel})` : null,
      ]
        .filter(Boolean)
        .join(' ');
  const compLine =
    [salaryLabel, cardLocationLabel(job, language)]
      .filter(Boolean)
      .join(' · ') || null;

  const isConfidential = job.isConfidential === true;
  const resolvedCompanySlug = isConfidential
    ? confidentialCompanySlug(language)
    : (company?.slug ?? null);
  const resolvedCompanyName = isConfidential
    ? job.confidentialAgencyName
      ? m.jobCard_confidentialVia(
          { agency: job.confidentialAgencyName },
          localeOpt,
        )
      : m.jobCard_confidential({}, localeOpt)
    : (company?.name ?? null);

  return {
    id: job.id,
    title: job.title,
    companySlug: resolvedCompanySlug,
    jobSlug: job.slug ?? null,
    detailHref:
      resolvedCompanySlug && job.slug
        ? jobDetailPath(resolvedCompanySlug, job.slug)
        : null,
    companyName: resolvedCompanyName,
    companyLogoUrl: isConfidential ? null : (company?.logoUrl ?? null),
    companyAvatarName: resolvedCompanyName ?? job.title,
    compLine,
    salaryLabel,
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
    salaryCurrency: job.salaryCurrency ?? null,
    salaryTimeframe: job.salaryTimeframe ?? null,
    publishedAt: job.publishedAt ?? null,
    locationLabel,
    distanceLabel: distanceAwayLabel(job.distanceKm, distanceUnit, language),
    // Platform card teaser only — never re-derive from description HTML.
    summary: cardSummary(job),
    isFeatured: job.isFeatured,
    isConfidential,
    featuredLabel: jobCardCopy().featuredLabel,
    postedAtLabel: formatPublishedRelativeDate(language, job.publishedAt),
    tags: [
      ...job.categories.map((c) => tagPill('category', c)),
      ...job.skills.map((s) => tagPill('skill', s)),
    ],
  };
}

/**
 * Card VM for a saved-jobs row. `me/saved-jobs` embeds a `PublicJobCard`
 * (same slim card as listings) — map with the same card view-model; do not
 * convert a full job. Defensive defaults for arrays keep a partial embed from
 * taking down the page. Returns `null` when a row cannot map at all.
 */
export function toSavedJobCardVM(
  job: PublicJobCard | null | undefined,
  language: string,
  jobForm?: JobFormSource | null,
): JobCardVM | null {
  if (!job) return null;
  try {
    return toJobCardVM(
      {
        ...job,
        categories: job.categories ?? [],
        skills: job.skills ?? [],
      },
      language,
      jobForm,
    );
  } catch {
    return null;
  }
}
