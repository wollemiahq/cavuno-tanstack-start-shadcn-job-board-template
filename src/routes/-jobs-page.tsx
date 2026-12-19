import { lazy, Suspense, useCallback, useMemo } from 'react';

import { getRouteApi, useNavigate } from '@tanstack/react-router';

import { getLocale } from '../paraglide/runtime';
import { prefetchSelectedJob, useSelectedJob } from './-use-selected-job';

import { toJobCardVM } from '@/board/job-view-model';
import { JobSearchPage } from '@/components/board/job-search-page';
import { JobAlertFloatingPrompt } from '@/components/job-alert-floating-prompt';
import { useRootSession } from '@/components/root-session';
import { useDesktopMedia } from '@/hooks/use-desktop-media';
import { resolveCustomFieldFilters } from '@/lib/custom-field-filters';
import { jobAlertDefaultsFromSearch } from '@/lib/job-alert-defaults';
import { pageSearchValue } from '@/lib/pagination';
import { workArrangementTarget } from '@/lib/work-arrangement';
import { saveJob } from '@/server/account';

const LazySelectedJobDetail = lazy(() =>
  import('./-selected-job-detail').then(({ SelectedJobDetail }) => ({
    default: SelectedJobDetail,
  })),
);

const JOBS_PAGE_SIZE = 20;
const routeApi = getRouteApi('/jobs/');
const rootApi = getRouteApi('__root__');

export function JobsPage() {
  const { page, relatedSearches, customFilterFields, reachableCount } =
    routeApi.useLoaderData();
  const search = routeApi.useSearch();
  const { board } = rootApi.useLoaderData();
  const { user } = useRootSession();
  const navigate = useNavigate({ from: '/jobs/' });
  const isDesktop = useDesktopMedia();
  const locale = getLocale();
  const jobVms = useMemo(
    () => page.data.map((job) => toJobCardVM(job, locale, board)),
    [page.data, locale, board],
  );
  // Mirror JobSearchPage's selectableSlugs desktop default (first linkable job)
  // immediately so detail RPCs start on the first desktop commit instead of
  // waiting for useSearchSelection's async router replace navigation.
  const firstSelectableSlug =
    jobVms.find((vm) => vm.jobSlug && vm.detailHref)?.jobSlug ?? undefined;
  const selectedSlug = page.data.some((job) => job.slug === search.selectedJob)
    ? search.selectedJob
    : isDesktop
      ? firstSelectableSlug
      : undefined;
  const selectedCard = selectedSlug
    ? page.data.find((job) => job.slug === selectedSlug)
    : undefined;
  // Defer detail pane chunk & RPCs on mobile (<md) unless a deep link
  // (?selectedJob=...) is explicitly present or the viewport resizes to >=md.
  const shouldLoadDetail = isDesktop || Boolean(search.selectedJob);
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
  const handleSaveJob = useCallback(
    async (jobId: string) => saveJob({ data: { jobId } }).then(() => undefined),
    [],
  );
  const handleResultPrefetch = useCallback(
    (jobSlug: string) => {
      const card = page.data.find((job) => job.slug === jobSlug);
      prefetchSelectedJob({
        jobSlug,
        companySlug: card?.company?.slug ?? null,
        includeApplicationState: Boolean(user?.emailVerified),
        viewerId: user?.id ?? null,
      });
    },
    [page.data, user?.emailVerified, user?.id],
  );

  return (
    <>
      <JobSearchPage
        ads={board.ads}
        jobs={jobVms}
        count={page.count}
        gatedCount={page.gatedCount}
        reachableCount={reachableCount}
        page={search.page ?? 1}
        pageSize={JOBS_PAGE_SIZE}
        filters={search}
        jobForm={board}
        customFilters={{
          fields: customFilterFields,
          active: resolveCustomFieldFilters(customFilterFields, search),
        }}
        language={locale}
        viewer={viewer}
        onSaveJob={handleSaveJob}
        relatedSearches={relatedSearches}
        onFiltersChange={(next) => {
          // Choosing one work arrangement opens its page.
          const target = workArrangementTarget({}, next);
          navigate({
            ...(target ?? { to: '/jobs' }),
            search: () => ({
              ...(target ? target.search : next),
              page: undefined,
              selectedJob: undefined,
            }),
          });
        }}
        onPageChange={(next) =>
          navigate({
            to: '/jobs',
            search: (prev) => ({
              ...prev,
              page: pageSearchValue(next),
              selectedJob: undefined,
            }),
          })
        }
        selectedJob={search.selectedJob}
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
        onResultPrefetch={handleResultPrefetch}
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
            query: search.q,
            source: 'board_home',
          })}
        />
      ) : null}
    </>
  );
}
