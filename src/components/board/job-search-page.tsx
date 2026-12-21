'use client';
import { memo, useMemo } from 'react';

import { Link, useLocation } from '@tanstack/react-router';
import { Search } from 'lucide-react';

import { m } from '../../paraglide/messages';
import { ListingAdResults } from './listing-ad-results';

import type { JobFormSource } from '@/board/job-form';
import type { JobCardVM } from '@/board/job-view-model';
import {
  relatedSearchesTitle,
  relatedSearchesToChips,
} from '@/board/related-searches';
import { JobSearchResult } from '@/components/board/job-search-result';
import {
  JobsFilterControls,
  type JobsCustomFilters,
} from '@/components/board/jobs-filter-controls';
import {
  JobsCappedResultsHint,
  JobsResultsBar,
  type ResultsRange,
} from '@/components/board/jobs-results-bar';
import {
  useListingAdRails,
  type AdPlacement,
} from '@/components/board/listing-ad-rail';
import { ListingPagination } from '@/components/board/listing-pagination';
import { PreviewUnlockAlert } from '@/components/board/preview-unlock-alert';
import { SaveJobButton } from '@/components/board/save-job-button';
import { Box } from '@/components/layout/box';
import { Page } from '@/components/layout/page';
import { InPlaceListingSelect } from '@/components/master-detail-link';
import { Prose } from '@/components/prose';
import {
  SearchResultDetail,
  SearchResultsLayout,
  SearchResultsList,
  SearchResultsToolbar,
} from '@/components/search-results/search-results';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { useSearchSelection } from '@/hooks/use-search-selection';
import { ADS_OFF, type BoardAdsConfig } from '@/lib/board-ads';
import type { CustomFieldSearch } from '@/lib/custom-field-filters';
import type { JobsFilters } from '@/lib/jobs-search';
import type { CountedHeading } from '@/lib/listing-description';
import { localizePath } from '@/lib/localized-path';
import { clampPage, listingPageHref } from '@/lib/pagination';
import type { RelatedSearch } from '@cavuno/board';

function JobsEmpty({
  filters,
  hasCustomFilters,
  hasRouteConstraint,
}: {
  filters: JobsFilters;
  hasCustomFilters: boolean;
  hasRouteConstraint: boolean;
}) {
  const hasFilters = Boolean(
    filters.remoteOption ||
    filters.employmentType ||
    filters.customEmploymentType ||
    filters.seniority?.length ||
    hasCustomFilters,
  );
  const noMatch = hasRouteConstraint || hasFilters || Boolean(filters.q);

  return (
    <Empty className="min-h-[calc(100dvh-16rem)] border-0">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Search aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>
          {noMatch
            ? m.jobSearch_noMatchingResultsHeading()
            : m.jobSearch_headingJobs()}
        </EmptyTitle>
        <EmptyDescription>
          {noMatch
            ? m.jobSearch_queryEmptyText()
            : m.jobSearch_initialEmptyText()}
        </EmptyDescription>
      </EmptyHeader>
      {noMatch ? (
        <EmptyContent>
          <Link to="/jobs" className={buttonVariants()}>
            {m.jobSearch_resetFiltersAction()}
          </Link>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

type SaveJobLabels = React.ComponentProps<typeof SaveJobButton>['labels'];

const JobSearchResultRow = memo(function JobSearchResultRow({
  vm,
  selected,
  viewer,
  returnTo,
  saveLabels,
  onSaveJob,
}: {
  vm: JobCardVM;
  selected: boolean;
  viewer: { emailVerified: boolean } | null;
  returnTo: string;
  saveLabels: SaveJobLabels;
  onSaveJob: (jobId: string) => Promise<void>;
}) {
  return (
    <div data-result-id={vm.jobSlug ?? undefined}>
      <JobSearchResult
        vm={vm}
        selected={selected}
        saveSlot={
          <SaveJobButton
            jobId={vm.id}
            viewer={viewer}
            returnTo={returnTo}
            presentation="icon"
            labels={saveLabels}
            onSave={onSaveJob}
          />
        }
      />
    </div>
  );
});

export function JobSearchPage({
  jobs,
  count,
  gatedCount,
  reachableCount,
  page: requestedPage,
  pageSize,
  filters,
  customFilters,
  jobForm,
  distanceSort,
  language,
  heading,
  countedHeading,
  resultsScope,
  introHtml,
  introLink,
  relatedSearches,
  relatedSearchesPlace,
  onFiltersChange,
  onPageChange,
  selectedJob,
  onSelectedJobReplace,
  onSelectedJobPush,
  onResultPrefetch,
  detail,
  startAd,
  endAd,
  ads = ADS_OFF,
  viewer,
  onSaveJob,
}: {
  jobs: JobCardVM[];
  count?: number;
  /** Honest count of paywalled results withheld from this viewer. */
  gatedCount?: number;
  /**
   * The deepest result this search can page to, when below `count` (see
   * `reachableCountOf`). Pages stop here; `count` stays the displayed total.
   */
  reachableCount?: number;
  page: number;
  pageSize: number;
  filters: JobsFilters;
  /** Job custom fields for the "All filters" sheet; omit for none. */
  customFilters?: JobsCustomFilters;
  /** The board context: its employment types become the Type options. */
  jobForm?: JobFormSource | null;
  /** Offer the `distance` sort; see `JobsFilterControls`. */
  distanceSort?: boolean;
  language: string;
  heading?: string;
  /** See `JobsResultsBar` `countedHeading`. */
  countedHeading?: CountedHeading;
  /** Replaces the results range line; see `JobsResultsBar` `scope`. */
  resultsScope?: (range: ResultsRange | null) => React.ReactNode;
  /**
   * The landing page's intro under the heading: pre-sanitized Board API HTML
   * (a category or place `introHtml`), rendered as-is.
   */
  introHtml?: string;
  /** A related page linked under the intro, such as the role's salaries. */
  introLink?: React.ReactNode;
  relatedSearches?: RelatedSearch[];
  /** Scopes category and skill chips to this place's combination pages. */
  relatedSearchesPlace?: string | null;
  onFiltersChange: (next: JobsFilters & CustomFieldSearch) => void;
  onPageChange: (page: number) => void;
  selectedJob?: string;
  onSelectedJobReplace: (jobSlug: string) => void;
  onSelectedJobPush: (jobSlug: string) => void;
  onResultPrefetch?: (jobSlug: string) => void;
  detail: React.ReactNode;
  startAd?: AdPlacement;
  endAd?: AdPlacement;
  ads?: BoardAdsConfig;
  viewer: { emailVerified: boolean } | null;
  onSaveJob: (jobId: string) => Promise<void>;
}) {
  // The loader served the last API-reachable page for anything deeper, so
  // the range label, the active page and Next/Previous must agree with it.
  const page = clampPage(requestedPage, pageSize, reachableCount);
  const rails = useListingAdRails(ads, startAd, endAd);
  // The EXTERNAL localized URL — post-auth redirects must land back on
  // /fr/emplois, not the delocalized router path.
  const returnTo = useLocation({
    select: (location) => localizePath(location.href),
  });
  const saveLabels = useMemo<SaveJobLabels>(
    () => ({
      save: m.companyJobDetail_saveJobLabel(),
      saving: m.companyJobDetail_savingLabel(),
      saved: m.companyJobDetail_savedViewInAccountLabel(),
      error: m.saveJobButton_errorText(),
    }),
    [language],
  );
  const jobVms = jobs;
  const selectableSlugs = jobVms.flatMap((vm) =>
    vm.jobSlug && vm.detailHref ? [vm.jobSlug] : [],
  );
  const selection = useSearchSelection({
    selectedId: selectedJob,
    resultIds: selectableSlugs,
    page,
    onReplace: onSelectedJobReplace,
    onPush: onSelectedJobPush,
  });
  const relatedChips = relatedSearchesToChips(
    relatedSearches,
    relatedSearchesPlace,
  );
  const resultsBar = (
    <JobsResultsBar
      visibleCount={count}
      gatedCount={gatedCount}
      reachableCount={reachableCount}
      page={page}
      pageSize={pageSize}
      heading={heading}
      countedHeading={countedHeading}
      language={language}
      scope={resultsScope}
    />
  );
  const intro = (
    <>
      {introHtml ? <Prose data-slot="listing-intro" html={introHtml} /> : null}
      {introLink ? <p className="text-sm">{introLink}</p> : null}
    </>
  );
  return (
    <Page width="wide" fill>
      <main
        data-layout="job-search-page"
        className="md:flex md:h-full md:min-h-0 md:flex-col"
      >
        <Box border="bottom">
          <SearchResultsToolbar startAd={rails.startAd} endAd={rails.endAd}>
            <JobsFilterControls
              filters={filters}
              customFilters={customFilters}
              jobForm={jobForm}
              distanceSort={distanceSort}
              language={language}
              onChange={onFiltersChange}
            />
          </SearchResultsToolbar>
        </Box>

        <div
          data-slot="job-search-viewport"
          className="min-w-0 overflow-x-clip md:flex md:min-h-0 md:flex-1 md:overflow-hidden"
        >
          {jobVms.length === 0 ? (
            <SearchResultsLayout
              startAd={rails.startAd}
              endAd={rails.endAd}
              list={
                <div
                  data-slot="job-empty-results"
                  className="space-y-4 px-4 pt-4 pb-4 md:col-span-2 md:px-0"
                >
                  <div className="space-y-4">
                    {resultsBar}
                    {intro}
                  </div>
                  <JobsEmpty
                    filters={filters}
                    hasCustomFilters={Boolean(customFilters?.active.length)}
                    hasRouteConstraint={Boolean(heading)}
                  />
                </div>
              }
              detail={null}
            />
          ) : (
            <SearchResultsLayout
              startAd={rails.startAd}
              endAd={rails.endAd}
              list={
                <SearchResultsList
                  ref={selection.listRef}
                  label={m.jobSearch_resultsRegionLabel()}
                  scrollRestorationId="jobs-search-results"
                >
                  <div className="space-y-4">
                    {resultsBar}
                    {intro}
                  </div>

                  <InPlaceListingSelect
                    onSelect={selection.onResultActivate}
                    onPrefetch={onResultPrefetch}
                  >
                    <ListingAdResults ads={ads}>
                      {jobVms.map((vm) => (
                        <JobSearchResultRow
                          key={vm.id}
                          vm={vm}
                          selected={vm.jobSlug === selection.selectedId}
                          viewer={viewer}
                          returnTo={returnTo}
                          saveLabels={saveLabels}
                          onSaveJob={onSaveJob}
                        />
                      ))}
                    </ListingAdResults>
                  </InPlaceListingSelect>

                  <JobsCappedResultsHint
                    count={count}
                    reachableCount={reachableCount}
                    page={page}
                    pageSize={pageSize}
                    rows={jobVms.length}
                    language={language}
                  />

                  <PreviewUnlockAlert
                    gatedCount={gatedCount}
                    page={page}
                    pageSize={pageSize}
                    visibleCount={count ?? 0}
                    reachableCount={reachableCount}
                    returnTo={returnTo}
                    language={language}
                  />

                  <ListingPagination
                    compact
                    page={page}
                    count={count ?? 0}
                    reachableCount={reachableCount}
                    pageSize={pageSize}
                    hrefForPage={(nextPage) =>
                      listingPageHref(returnTo, nextPage, ['selectedJob'])
                    }
                    onPageChange={onPageChange}
                  />

                  {relatedChips.length > 0 ? (
                    <section
                      aria-label={relatedSearchesTitle()}
                      className="border-border space-y-3 border-t pt-4"
                    >
                      <h2 className="text-sm font-semibold">
                        {relatedSearchesTitle()}
                      </h2>
                      <div className="flex flex-wrap gap-1.5">
                        {relatedChips.map((chip) => (
                          <Badge
                            key={chip.key}
                            variant="outline"
                            render={<Link to={chip.href} />}
                          >
                            {chip.name}
                          </Badge>
                        ))}
                      </div>
                    </section>
                  ) : null}
                  {/* The places directory is otherwise linked from the footer
                      only; every listing links it in its content. */}
                  <Link
                    to="/jobs/locations"
                    className={buttonVariants({ variant: 'link', size: 'sm' })}
                  >
                    {m.jobSearch_browseLocationsLabel()}
                  </Link>
                </SearchResultsList>
              }
              detail={
                <SearchResultDetail
                  ref={selection.detailRef}
                  label={m.jobSearch_selectedJobRegionLabel()}
                  scrollRestorationId="jobs-selected-detail"
                >
                  {detail}
                </SearchResultDetail>
              }
            />
          )}
        </div>
      </main>
    </Page>
  );
}
