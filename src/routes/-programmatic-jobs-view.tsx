import { lazy, Suspense, useCallback, useMemo } from 'react';

import { getRouteApi, useNavigate } from '@tanstack/react-router';

import { JobAlertFloatingPrompt } from '../components/job-alert-floating-prompt';
import { jobAlertDefaultsFromSearch } from '../lib/job-alert-defaults';
import { pageSearchValue } from '../lib/pagination';
import { getLocale } from '../paraglide/runtime';
import { prefetchSelectedJob, useSelectedJob } from './-use-selected-job';

import { toJobCardVM } from '@/board/job-view-model';
import { JobSearchPage } from '@/components/board/job-search-page';
import type { ResultsRange } from '@/components/board/jobs-results-bar';
import { useRootSession } from '@/components/root-session';
import { useDesktopMedia } from '@/hooks/use-desktop-media';
import type { JobsSearch } from '@/lib/jobs-search';
import type { CountedHeading } from '@/lib/listing-description';
import type { UrlSearchInput } from '@/lib/pagination';
import {
  isWorkArrangementSlug,
  withWorkArrangementFilter,
  workArrangementRemoteOption,
  workArrangementTarget,
  type JobsListingRoute,
} from '@/lib/work-arrangement';
import type { PublicJobCard, RelatedSearch } from '@cavuno/board';
import type { DistanceUnit } from '@cavuno/board/format';

const LazySelectedJobDetail = lazy(() =>
  import('./-selected-job-detail').then(({ SelectedJobDetail }) => ({
    default: SelectedJobDetail,
  })),
);

const rootApi = getRouteApi('__root__');

type LooseNavigate = (opts: {
  to?: string;
  params?: Record<string, string>;
  search?: (prev: UrlSearchInput) => UrlSearchInput;
  replace?: boolean;
  resetScroll?: boolean;
}) => void;

export function ProgrammaticJobsView({
  heading,
  countedHeading,
  resultsScope,
  introHtml,
  introLink,
  count,
  gatedCount,
  reachableCount,
  jobs,
  page,
  pageSize,
  relatedSearches,
  relatedSearchesPlace,
  filters,
  listingRoute,
  location,
  distanceUnit = null,
  listedTermSlug,
  onSaveJob,
}: {
  heading: string;
  /** `heading` with the result count, inflected for it. */
  countedHeading: CountedHeading;
  /** Replaces the results range line, such as the location search distance. */
  resultsScope?: (range: ResultsRange | null) => React.ReactNode;
  /** The landing page's pre-sanitized intro HTML; see `JobSearchPage`. */
  introHtml?: string;
  /** See `JobSearchPage` `introLink`. */
  introLink?: React.ReactNode;
  count?: number;
  gatedCount?: number;
  /** The search's reachable depth; see `JobSearchPage`. */
  reachableCount?: number;
  jobs: PublicJobCard[];
  page: number;
  pageSize: number;
  relatedSearches?: RelatedSearch[];
  /** Scopes category and skill chips to this place's combination pages. */
  relatedSearchesPlace?: string | null;
  filters: JobsSearch;
  /**
   * The route params this listing was opened with. On a work arrangement
   * page (`remote`, `hybrid` or `on-site` in the location slot) the
   * arrangement filter moves between pages instead of the query string.
   */
  listingRoute: JobsListingRoute;
  location?: { slug: string; label: string };
  /**
   * The unit of the place's distances (`placeDistanceUnit`), or `null` when
   * the place has no point. Set, the cards show each job's distance and the
   * sort offers `distance`.
   */
  distanceUnit?: DistanceUnit | null;
  /**
   * The source slug of the category or skill this page lists, for its job
   * alert. Listing pages without one leave it out.
   */
  listedTermSlug?: string;
  /** Save-job mutation, threaded from the route (server fns stay route-owned). */
  onSaveJob: (jobId: string) => Promise<void>;
}) {
  const { board } = rootApi.useLoaderData();
  const { user } = useRootSession();
  const routeNavigate = useNavigate();
  const isDesktop = useDesktopMedia();
  const locale = getLocale();
  // SAFETY: This component only uses stable search-object updates supported by
  // TanStack navigate; route-specific typing is erased at this shared view seam.
  const navigate = routeNavigate as LooseNavigate;
  const jobVms = useMemo(
    () => jobs.map((job) => toJobCardVM(job, locale, board, distanceUnit)),
    [jobs, locale, board, distanceUnit],
  );
  // Mirror JobSearchPage's selectableSlugs desktop default (first linkable job)
  // immediately so detail RPCs start on the first desktop commit instead of
  // waiting for useSearchSelection's async router replace navigation.
  const firstSelectableSlug =
    jobVms.find((vm) => vm.jobSlug && vm.detailHref)?.jobSlug ?? undefined;
  const selectedSlug = jobs.some((job) => job.slug === filters.selectedJob)
    ? filters.selectedJob
    : isDesktop
      ? firstSelectableSlug
      : undefined;
  const selectedCard = selectedSlug
    ? jobs.find((job) => job.slug === selectedSlug)
    : undefined;
  const shouldLoadDetail = isDesktop || Boolean(filters.selectedJob);
  const selectedJob = useSelectedJob(
    selectedSlug,
    Boolean(user?.emailVerified),
    selectedCard?.company?.slug ?? null,
    undefined,
    shouldLoadDetail,
    user?.id ?? null,
  );
  const viewer = useMemo(
    () => (user ? { emailVerified: user.emailVerified } : null),
    [user],
  );
  const onResultPrefetch = useCallback(
    (jobSlug: string) => {
      const card = jobs.find((job) => job.slug === jobSlug);
      prefetchSelectedJob({
        jobSlug,
        companySlug: card?.company?.slug ?? null,
        includeApplicationState: Boolean(user?.emailVerified),
        viewerId: user?.id ?? null,
      });
    },
    [jobs, user?.emailVerified, user?.id],
  );
  const arrangement = isWorkArrangementSlug(location?.slug)
    ? location.slug
    : undefined;
  return (
    <>
      <JobSearchPage
        ads={board.ads}
        heading={heading}
        countedHeading={countedHeading}
        resultsScope={resultsScope}
        introHtml={introHtml}
        introLink={introLink}
        count={count}
        gatedCount={gatedCount}
        reachableCount={reachableCount}
        jobs={jobVms}
        page={page}
        pageSize={pageSize}
        relatedSearches={relatedSearches}
        relatedSearchesPlace={relatedSearchesPlace}
        filters={withWorkArrangementFilter(listingRoute.location, filters)}
        jobForm={board}
        distanceSort={distanceUnit !== null}
        language={locale}
        viewer={viewer}
        onSaveJob={onSaveJob}
        onFiltersChange={(next) => {
          const target = workArrangementTarget(listingRoute, next);
          if (target) {
            navigate({
              to: target.to,
              params: target.params,
              search: () => ({
                ...target.search,
                page: undefined,
                selectedJob: undefined,
              }),
            });
            return;
          }
          navigate({
            search: (prev) => ({
              ...prev,
              ...next,
              page: undefined,
              selectedJob: undefined,
            }),
          });
        }}
        onPageChange={(next) =>
          navigate({
            search: (prev) => ({
              ...prev,
              page: pageSearchValue(next),
              selectedJob: undefined,
            }),
          })
        }
        selectedJob={filters.selectedJob}
        onSelectedJobReplace={(jobSlug) =>
          navigate({
            search: (prev) => ({ ...prev, selectedJob: jobSlug }),
            replace: true,
          })
        }
        onSelectedJobPush={(jobSlug) =>
          navigate({
            search: (prev) => ({ ...prev, selectedJob: jobSlug }),
            resetScroll: false,
          })
        }
        onResultPrefetch={onResultPrefetch}
        detail={
          shouldLoadDetail ? (
            <Suspense fallback={null}>
              <LazySelectedJobDetail
                state={selectedJob}
                board={board}
                user={user}
              />
            </Suspense>
          ) : null
        }
      />

      {board.features.jobAlerts ? (
        <JobAlertFloatingPrompt
          language={board.language}
          defaults={jobAlertDefaultsFromSearch({
            query: filters.q,
            listedTermSlug,
            // A work arrangement page alerts on the arrangement, not a place.
            locationSlug: arrangement ? undefined : location?.slug,
            remoteOption: arrangement
              ? workArrangementRemoteOption(arrangement)
              : undefined,
            source: 'jobs_list',
          })}
        />
      ) : null}
    </>
  );
}
