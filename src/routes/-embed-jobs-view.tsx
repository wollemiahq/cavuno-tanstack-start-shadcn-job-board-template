import { lazy, Suspense, type ReactNode } from 'react';

import { Link } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { useKeywordSuggestions } from './-use-keyword-suggestions';
import { useLocationSuggestions } from './-use-location-suggestions';

import type { JobFormSource } from '@/board/job-form';
import { toJobCardVM } from '@/board/job-view-model';
import { JobCard } from '@/components/board/job-card';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import { resolveJobsSearchTarget } from '@/lib/jobs-search-target';
import { searchString } from '@/lib/pagination';
import { cn } from '@/lib/utils';
import type {
  EmploymentType,
  PublicJobCard,
  RemoteOption,
  Seniority,
} from '@cavuno/board';

/**
 * The header drags in the combobox + sheet + select graph. Static-importing it
 * hoisted all of that into the always-loaded shell chunk and blew the bundle
 * budget for every page on the board — so it is lazy, the same way
 * `header-search-enhanced` and `company-jobs-search-bar` treat these widgets.
 * The reserved height keeps the card list from jumping when it lands.
 */
const LazyEmbedJobsHeader = lazy(() =>
  import('@/components/board/embed-jobs-header').then(
    ({ EmbedJobsHeader }) => ({ default: EmbedJobsHeader }),
  ),
);

export interface EmbedSearch {
  q?: string;
  remoteOption?: RemoteOption;
  employmentType?: EmploymentType;
  /** A board custom employment type key. */
  customEmploymentType?: string;
  seniority?: Seniority;
  location?: string;
  limit?: number;
  cursor?: string;
}

/**
 * The hosted widget's CTA logic (`buildEmbedJobsCta`), reproduced as starter
 * chrome: a "see all jobs" link when there are more matches than this page
 * shows, pointing back at this frontend's own jobs listing.
 */
type EmbedCta = {
  label: string;
  search: Pick<
    EmbedSearch,
    | 'q'
    | 'location'
    | 'remoteOption'
    | 'employmentType'
    | 'customEmploymentType'
    | 'seniority'
  >;
};

function buildEmbedCta(
  search: EmbedSearch,
  pageSize: number,
  total: number | undefined,
): EmbedCta | null {
  const hasFilters = Boolean(
    search.q ||
    search.location ||
    search.employmentType ||
    search.customEmploymentType ||
    search.remoteOption ||
    search.seniority,
  );
  const count = total ?? Number.NaN;
  const hasMoreThanShown = Number.isFinite(count) && count > pageSize;

  if (hasFilters && hasMoreThanShown) {
    return {
      label: m.embedJobs_seeAllMatchingJobsLabel(),
      search: {
        q: search.q,
        location: search.location,
        remoteOption: search.remoteOption,
        employmentType: search.employmentType,
        customEmploymentType: search.customEmploymentType,
        seniority: search.seniority,
      },
    };
  }
  if (hasFilters || hasMoreThanShown) {
    return { label: m.embedJobs_viewAllJobsLabel(), search: {} };
  }
  return null;
}

export function EmbedJobsView({
  page,
  showCavunoBranding,
  boardName,
  logoUrl,
  search,
  jobForm,
  dependencies = embedJobsViewDependencies,
}: {
  page: { data: PublicJobCard[]; count?: number };
  showCavunoBranding: boolean;
  boardName: string;
  logoUrl: string | null;
  search: EmbedSearch;
  jobForm?: JobFormSource | null;
  dependencies?: EmbedJobsViewDependencies;
}) {
  const jobs = page.data;
  const pageSize = search.limit ?? 8;
  const cta = buildEmbedCta(search, pageSize, page.count);
  // The route owns the suggestion controllers and passes them down, so the
  // header stays a props-only component (AGENTS.md: components never fetch) —
  // the same split `__root.tsx` and the company-jobs subpage already use.
  const locale = dependencies.getLocale();
  const keywordSuggestions = dependencies.useKeywordSuggestions(true);
  const locationSuggestions = dependencies.useLocationSuggestions(locale);

  return (
    <section className="space-y-4" data-test="embed-jobs-widget">
      <Suspense fallback={<div className="mb-6 h-9" />}>
        {dependencies.renderHeader({
          boardName,
          logoUrl,
          initialSearch: {
            q: search.q,
            location: search.location,
            remoteOption: search.remoteOption,
            employmentType: search.employmentType,
            customEmploymentType: search.customEmploymentType,
            seniority: search.seniority ? [search.seniority] : undefined,
          },
          jobForm,
          keywordSuggestions,
          locationSuggestions,
        })}
      </Suspense>
      {jobs.length > 0 ? (
        <div className="flex flex-col gap-4" data-test="embed-jobs-list">
          {jobs.map((job) => (
            <div key={job.id}>
              {dependencies.renderJobCard({
                job,
                locale,
                openInNewTab: true,
                jobForm,
              })}
            </div>
          ))}
        </div>
      ) : (
        <Empty className="border py-8">
          <EmptyHeader>
            <EmptyTitle>{m.embedJobs_noJobsMatchText()}</EmptyTitle>
            <EmptyDescription>
              {m.embedJobs_tryRelaxingFiltersText()}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {showCavunoBranding || cta ? (
        <div
          className="grid min-h-8 grid-cols-[1fr_auto_1fr] items-center gap-2"
          data-test="embed-jobs-footer"
        >
          <div className="justify-self-start">
            {showCavunoBranding ? (
              <Badge
                render={
                  <a
                    href="https://cavuno.com"
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
                variant="secondary"
              >
                {m.embedJobs_poweredByCavunoLabel()}
              </Badge>
            ) : null}
          </div>
          {cta ? dependencies.renderCtaLink(cta) : <span />}
          <span />
        </div>
      ) : null}
    </section>
  );
}

type EmbedJobsHeaderInput = {
  boardName: string;
  logoUrl: string | null;
  initialSearch: {
    q?: string;
    location?: string;
    remoteOption?: RemoteOption;
    employmentType?: EmploymentType;
    customEmploymentType?: string;
    seniority?: Seniority[];
  };
  /** The board context: its employment types become the Type options. */
  jobForm?: JobFormSource | null;
  keywordSuggestions: ReturnType<typeof useKeywordSuggestions>;
  locationSuggestions: ReturnType<typeof useLocationSuggestions>;
};

export type EmbedJobsViewDependencies = {
  getLocale: typeof getLocale;
  renderCtaLink: (
    cta: NonNullable<ReturnType<typeof buildEmbedCta>>,
  ) => ReactNode;
  renderHeader: (input: EmbedJobsHeaderInput) => ReactNode;
  renderJobCard: (input: {
    job: PublicJobCard;
    locale: string;
    openInNewTab: boolean;
    jobForm?: JobFormSource | null;
  }) => ReactNode;
  useKeywordSuggestions: typeof useKeywordSuggestions;
  useLocationSuggestions: typeof useLocationSuggestions;
};

export const embedJobsViewDependencies: EmbedJobsViewDependencies = {
  getLocale,
  renderCtaLink: (cta) => (
    <Link
      {...resolveJobsSearchTarget({
        query: searchString(cta.search.q),
        term: null,
        location: searchString(cta.search.location)
          ? {
              slug: String(cta.search.location),
              name: String(cta.search.location),
            }
          : null,
        filters: {
          remoteOption: cta.search.remoteOption,
          employmentType: cta.search.employmentType,
          customEmploymentType: searchString(cta.search.customEmploymentType),
          seniority: cta.search.seniority ? [cta.search.seniority] : undefined,
        },
      })}
      target="_blank"
      className={cn(
        buttonVariants({ variant: 'outline', size: 'sm' }),
        'no-underline',
      )}
    >
      {cta.label}
    </Link>
  ),
  renderHeader: (input) => <LazyEmbedJobsHeader {...input} />,
  renderJobCard: ({ job, locale, openInNewTab, jobForm }) => (
    <JobCard
      vm={toJobCardVM(job, locale, jobForm)}
      openInNewTab={openInNewTab}
    />
  ),
  useKeywordSuggestions,
  useLocationSuggestions,
};
