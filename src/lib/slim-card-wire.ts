import type { PublicCompany, PublicJobCard } from '@cavuno/board';

/**
 * Strip wire fields that card surfaces never render before TanStack Router
 * dehydrates loader payloads into `window.$_TSR`. Keeps the exact
 * `PublicJobCard` / `PublicCompany` TypeScript contract so downstream mappers
 * and tests stay unchanged while cutting listing `$_TSR` bytes dramatically.
 */
export function slimJobCardForClient(
  job: PublicJobCard,
  options?: { includeTags?: boolean; includeSummary?: boolean },
): PublicJobCard {
  const includeTags = options?.includeTags ?? false;
  const includeSummary = options?.includeSummary ?? true;
  return {
    ...job,
    description: null,
    summary: includeSummary ? job.summary : null,
    remoteWorkPermitCountryCodes: [],
    customFieldValues: {},
    company: job.company
      ? {
          slug: job.company.slug,
          name: job.company.name,
          logoUrl: job.company.logoUrl,
          customFieldValues: {},
        }
      : null,
    categories: includeTags ? job.categories : [],
    skills: includeTags ? job.skills : [],
    links: { public: null },
  };
}

/**
 * Slim a job list envelope for `$_TSR` dehydration: strips unused card wire
 * fields and removes the duplicate `relatedSearches` copy (which listing
 * loaders already return at the top level, and home never reads).
 */
export function slimJobListPageForClient<
  T extends { data: PublicJobCard[]; relatedSearches?: unknown },
>(page: T, options?: { includeTags?: boolean; includeSummary?: boolean }): T {
  const { relatedSearches: _omitted, ...rest } = page;
  // SAFETY: Preserves every caller-required envelope field while slimming
  // `data` cards and omitting the duplicate `relatedSearches` copy.
  return {
    ...rest,
    data: page.data.map((job) => slimJobCardForClient(job, options)),
  } as T;
}

/**
 * Strip deprecated full HTML `description`, custom field blobs, and unused
 * links from list/similar company cards before `$_TSR` dehydration.
 */
export function slimCompanyCardForClient(
  company: PublicCompany,
): PublicCompany {
  return {
    ...company,
    website: null,
    description: null,
    customFieldValues: {},
    customFieldMedia: {},
    objectReferences: [],
    links: { public: null },
  };
}

export function slimCompanyListPageForClient<
  T extends { data: PublicCompany[] },
>(page: T): T {
  return {
    ...page,
    data: page.data.map(slimCompanyCardForClient),
  };
}
