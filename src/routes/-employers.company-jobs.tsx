import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { formatDate } from '@cavuno/board/format';
import { Await, Link } from '@tanstack/react-router';
import { MoreHorizontalIcon, PlusIcon } from 'lucide-react';

import { incomingAuthSearch } from '../lib/board-datalayer-events';
import {
  employerJobStatusBadgeVariant,
  employerJobStatusLabel,
  employerJobTypeLabel,
  isEmployerJobExpired,
} from '../lib/employer-job-labels';
import {
  handleEmployerLoaderError,
  isReauthRetry,
} from '../lib/employer-loader-auth';
import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import {
  deleteJob,
  getCompanyWorkspace,
  getEmployerJobStats,
  getEmployerJobStatsTimeseries,
  publishJob,
  unpublishJob,
} from '../server/employers';
/**
 * Company workspace — the company's jobs. Each row's role name links to the
 * job's own edit page (a draft publishes + pays there; the inline checkout
 * popover is gone). Every row action — publish included — lives in the single
 * per-row overflow menu; a draft's "Publish" lands on the edit page.
 */
import { getSeoBase } from '../server/queries';

import {
  toEmployerJobStatCellsVM,
  toEmployerJobStatsIndex,
  toEmployerStatsChartVM,
} from '@/board/employer-stats-view-model';
import {
  BoardContactButton,
  canContactBoard,
  type BoardContact,
} from '@/components/board/board-contact-button';
import { EmployerStatsChartPending } from '@/components/employer/employer-stats-chart-pending';
import {
  JobPostPurchaseTracker,
  type GetJobPostingCheckoutAction,
} from '@/components/job-post-purchase-tracker';
import { Page, PageContent } from '@/components/layout/page';
import { Text } from '@/components/text';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { navCopy } from '@/copy-groups/nav';
import { agencyErrorMessage } from '@/lib/agency-error-message';
import type { CompanyJobsSearch } from '@/lib/company-jobs-search';
import { hasJobPostingProduct } from '@/lib/job-posting-catalog';
import type { UrlSearchInput } from '@/lib/pagination';
import type {
  AgencyClientAccess,
  EmployerBillingOption,
  EmployerJobStat,
  EmployerJobStatsPoint,
  EmployerJobSummary,
} from '@cavuno/board';

const LazyEmployerStatsChart = lazy(() =>
  import('@/components/employer/employer-stats-chart').then(
    ({ EmployerStatsChart }) => ({ default: EmployerStatsChart }),
  ),
);

export type CompanyJobsLoaderDependencies = {
  getCompanyWorkspace: (
    ...args: Parameters<typeof getCompanyWorkspace>
  ) => ReturnType<typeof getCompanyWorkspace>;
  getEmployerJobStats: (
    ...args: Parameters<typeof getEmployerJobStats>
  ) => Promise<{ data: EmployerJobStat[] }>;
  getEmployerJobStatsTimeseries: (
    ...args: Parameters<typeof getEmployerJobStatsTimeseries>
  ) => Promise<{ data: EmployerJobStatsPoint[] }>;
  getSeoBase: (
    ...args: Parameters<typeof getSeoBase>
  ) => Promise<{ boardName: string }>;
  handleEmployerLoaderError: typeof handleEmployerLoaderError;
};

const companyJobsLoaderDependencies: CompanyJobsLoaderDependencies = {
  getCompanyWorkspace,
  getEmployerJobStats,
  getEmployerJobStatsTimeseries,
  getSeoBase,
  handleEmployerLoaderError,
};

export function createCompanyJobsLoader(
  dependencies?: CompanyJobsLoaderDependencies,
) {
  return async ({
    params,
    deps = {},
    location,
  }: {
    params: { slug: string };
    deps?: { clientCompanyId?: string };
    location: { search?: UrlSearchInput; searchStr?: string };
  }) => {
    const loaderDependencies = dependencies ?? companyJobsLoaderDependencies;
    const noTimeseries = (): EmployerJobStatsPoint[] => [];
    try {
      // Reporting is non-critical: both stats reads stream in via <Await> and
      // degrade to empty (dashed stat cells, empty chart state); the retrieve
      // endpoint zero-fills on outage. They need only the slug, so they start
      // BEFORE the workspace batch is awaited — starting them after made them
      // a second serial wave behind it.
      const statsIndex = loaderDependencies
        .getEmployerJobStats({ data: { slug: params.slug } })
        .then((result) => toEmployerJobStatsIndex(result.data))
        .catch(() => new Map<string, EmployerJobStat>());
      const timeseries = loaderDependencies
        .getEmployerJobStatsTimeseries({ data: { slug: params.slug } })
        .then((result) => result.data)
        .catch(noTimeseries);
      const [workspace, seo] = await Promise.all([
        loaderDependencies.getCompanyWorkspace({
          data: { slug: params.slug, clientCompanyId: deps.clientCompanyId },
        }),
        loaderDependencies.getSeoBase(),
      ]);
      return {
        ...workspace,
        seo,
        statsIndex,
        timeseries,
        canPost: hasJobPostingProduct({
          plans: workspace.plans,
          billingOptions: workspace.billingOptions.data,
        }),
      };
    } catch (error) {
      return await loaderDependencies.handleEmployerLoaderError(
        error,
        `/employers/companies/${params.slug}`,
        {
          retried: isReauthRetry(location),
          incomingSearch: incomingAuthSearch(location),
        },
      );
    }
  };
}

export type CompanyJobsViewActions = {
  deleteJob: (
    ...args: Parameters<typeof deleteJob>
  ) => Promise<
    { ok: true; data?: object | null } | { ok: false; message: string }
  >;
  publishJob: (
    ...args: Parameters<typeof publishJob>
  ) => Promise<
    { ok: true; data?: object | null } | { ok: false; message: string }
  >;
  unpublishJob: (
    ...args: Parameters<typeof unpublishJob>
  ) => Promise<
    { ok: true; data?: object | null } | { ok: false; message: string }
  >;
  invalidate: () => Promise<void>;
  navigateToEdit: (slug: string, jobId: string) => Promise<void>;
  /** Drop the one-shot `joined=1` flag from the URL after greeting. */
  dismissJoined: (slug: string) => Promise<void>;
  /** Update `?clientCompanyId=` when filtering agency jobs by client. */
  onClientFilterChange?: (
    slug: string,
    clientCompanyId: string | undefined,
  ) => Promise<void>;
  toastError: (message: string) => void;
  toastSuccess: (message: string) => void;
  /** Reads a paid return's checkout so the page can push GA4 `purchase`. */
  getJobPostingCheckout?: GetJobPostingCheckoutAction;
};

export type CompanyJobsLoaderData = Awaited<
  ReturnType<ReturnType<typeof createCompanyJobsLoader>>
>;

export type CompanyJobsViewData = {
  slug: string;
  membership: {
    company: {
      id?: string;
      name: string;
      accountType?: 'employer' | 'recruitment_agency';
    };
  } | null;
  jobs: { data: EmployerJobSummary[] };
  billingOptions?: {
    data: EmployerBillingOption[];
    capabilities?: {
      canPost: boolean;
      activeJobLimit?: number | null;
      activeJobsCount?: number | null;
    };
  };
  agencyClients?: AgencyClientAccess[];
  statsIndex: Promise<Map<string, EmployerJobStat>>;
  timeseries: Promise<EmployerJobStatsPoint[]>;
  /** False when the board has no job-posting SKU and no leftover credits. */
  canPost: boolean;
  /** True when the plan catalog could not be read, so posting may come back. */
  plansUnavailable?: boolean;
};

function activeJobsSubtitle(count: number) {
  if (count === 0) return m.employerJobs_activeJobsZero();
  const locale = getLocale();
  return m.employerJobs_activeJobs({
    count,
    countLabel: count.toLocaleString(locale),
  });
}

/** Greets a member who just accepted an invite, once, then clears the flag. */
function JoinedToast({
  joined,
  slug,
  companyName,
  actions,
}: {
  joined: boolean;
  slug: string;
  companyName: string;
  actions: CompanyJobsViewActions;
}) {
  const shown = useRef(false);

  useEffect(() => {
    if (!joined || shown.current) return;
    shown.current = true;
    actions.toastSuccess(
      m.employerCompany_joinedToast({ company: companyName }),
    );
    void actions.dismissJoined(slug);
  }, [actions, companyName, joined, slug]);

  return null;
}

export function CompanyJobsPageView({
  data,
  actions,
  search = {},
  contact = null,
}: {
  data: CompanyJobsViewData;
  actions: CompanyJobsViewActions;
  search?: CompanyJobsSearch;
  /** How an employer reaches the board, offered when it takes no posts. */
  contact?: BoardContact | null;
}) {
  const {
    slug,
    membership,
    jobs,
    billingOptions,
    agencyClients = [],
    statsIndex,
    timeseries,
    canPost,
    plansUnavailable = false,
  } = data;
  const copy = {
    nav: navCopy(),
  };
  const company = membership?.company;
  const companyName = company?.name ?? slug;
  const isAgency = company?.accountType === 'recruitment_agency';
  const hasUnlimitedOption = (billingOptions?.data ?? []).some(
    (option) => option.jobsUnlimited === true,
  );
  const totalCreditsRemaining = (billingOptions?.data ?? []).reduce(
    (sum, option) =>
      option.jobsUnlimited ? sum : sum + Math.max(0, option.jobsRemaining),
    0,
  );
  const showAgencyCapacityBanner =
    isAgency &&
    (hasUnlimitedOption ||
      totalCreditsRemaining > 0 ||
      (billingOptions?.data.length ?? 0) > 0);
  const clientFilterOptions = (() => {
    if (!isAgency) return [];
    const seen = new Map<string, string>();
    if (company?.id) {
      seen.set(company.id, companyName);
    }
    for (const entry of agencyClients) {
      if (entry.status === 'approved') {
        seen.set(entry.client.id, entry.client.name);
      }
    }
    for (const job of jobs.data) {
      if (job.hiringCompany) {
        seen.set(job.hiringCompany.id, job.hiringCompany.name);
      }
    }
    return [
      { value: '__all__', label: m.employerJobs_allClientsOption() },
      ...Array.from(seen.entries()).map(([value, label]) => ({ value, label })),
    ];
  })();
  // "Active" = live on the public board (published and not past expiry).
  const activeCount = jobs.data.filter(
    (job) => job.status === 'published' && !isEmployerJobExpired(job),
  ).length;

  const postJobLink = canPost ? (
    <Link
      to="/employers/companies/$slug/jobs/new"
      params={{ slug }}
      className={buttonVariants()}
    >
      <PlusIcon data-icon="inline-start" aria-hidden />
      {copy.nav.post}
    </Link>
  ) : null;

  // A board with no posting plans can only be fixed by its operator, so the
  // employer gets a way to reach them instead of a retry they cannot use.
  const contactLink =
    !canPost && !plansUnavailable && canContactBoard(contact) ? (
      <BoardContactButton contact={contact} />
    ) : null;

  const outcome = postingOutcome(search, jobs.data);

  return (
    <Page width="content">
      <PageContent>
        {search.checkout_success && actions.getJobPostingCheckout ? (
          <JobPostPurchaseTracker
            sessionId={search.session_id}
            getCheckoutAction={actions.getJobPostingCheckout}
          />
        ) : null}
        <JoinedToast
          joined={search.joined === '1'}
          slug={slug}
          companyName={companyName}
          actions={actions}
        />
        <div className="space-y-6">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <Text as="h1" variant="heading1">
                {m.employerJobs_companyJobsHeading({ company: companyName })}
              </Text>
              {jobs.data.length > 0 ? (
                <p className="text-muted-foreground text-sm">
                  {activeJobsSubtitle(activeCount)}
                </p>
              ) : null}
            </div>
            {jobs.data.length > 0 ? postJobLink : null}
          </header>

          {outcome ? (
            <Alert>
              <AlertTitle>{outcome.title}</AlertTitle>
              <AlertDescription>{outcome.body}</AlertDescription>
            </Alert>
          ) : null}

          {showAgencyCapacityBanner ? (
            <Alert>
              <AlertTitle>{m.employerJobs_agencyCapacityHeading()}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {m.employerJobs_agencyCapacitySummary({
                    agency: companyName,
                  })}
                </span>
                <Badge variant="secondary">
                  {hasUnlimitedOption
                    ? m.employerJobs_agencyUnlimitedSlots()
                    : m.employerJobs_agencyCreditsRemaining({
                        count: totalCreditsRemaining,
                      })}
                </Badge>
              </AlertDescription>
            </Alert>
          ) : null}

          {isAgency &&
          clientFilterOptions.length > 1 &&
          actions.onClientFilterChange ? (
            <div className="flex items-center justify-end gap-2">
              <NativeSelect
                aria-label={m.employerJobs_clientColumn()}
                className="w-56"
                value={search.clientCompanyId ?? '__all__'}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  void actions.onClientFilterChange?.(
                    slug,
                    !value || value === '__all__' ? undefined : value,
                  );
                }}
              >
                {clientFilterOptions.map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          ) : null}

          {jobs.data.length === 0 ? (
            <Empty className="min-h-96 border-0">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PlusIcon aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>{m.employerCompany_noJobsText()}</EmptyTitle>
                <EmptyDescription>
                  {canPost
                    ? m.employerCompany_jobsEmptyText()
                    : plansUnavailable
                      ? m.postJob_noPlansBody()
                      : m.postJob_notTakingPostsText()}
                </EmptyDescription>
              </EmptyHeader>
              {postJobLink ? (
                <EmptyContent>{postJobLink}</EmptyContent>
              ) : contactLink ? (
                <EmptyContent>{contactLink}</EmptyContent>
              ) : null}
            </Empty>
          ) : (
            <>
              {/* Reporting chart — deferred (streamed via <Await>) so it never
                  blocks the table below. Its empty state covers the zero-activity
                  window; the fallback reserves the chart's height. */}
              <Await
                promise={timeseries}
                fallback={<EmployerStatsChartPending />}
              >
                {(points) => (
                  <Suspense fallback={<EmployerStatsChartPending />}>
                    <LazyEmployerStatsChart
                      vm={toEmployerStatsChartVM(points, getLocale())}
                    />
                  </Suspense>
                )}
              </Await>

              <Card className="py-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{m.employerJobs_roleColumn()}</TableHead>
                      {isAgency ? (
                        <TableHead>{m.employerJobs_clientColumn()}</TableHead>
                      ) : null}
                      <TableHead>{m.employerJobs_typeColumn()}</TableHead>
                      <TableHead>{m.employerJobs_statusColumn()}</TableHead>
                      <TableHead className="text-end">
                        {m.employerJobs_viewsColumn()}
                      </TableHead>
                      <TableHead className="text-end">
                        {m.employerJobs_applyClicksColumn()}
                      </TableHead>
                      <TableHead className="text-end">
                        {m.employerJobs_applicationsColumn()}
                      </TableHead>
                      <TableHead className="text-end">
                        {m.employerJobs_actionsColumn()}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {jobs.data.map((job) => (
                      <JobRow
                        key={job.id}
                        slug={slug}
                        job={job}
                        isAgency={isAgency}
                        language={getLocale()}
                        statsIndex={statsIndex}
                        actions={actions}
                        highlighted={search.job_id === job.id}
                      />
                    ))}
                  </TableBody>
                </Table>
              </Card>
            </>
          )}
        </div>
      </PageContent>
    </Page>
  );
}

/** The three right-aligned stat cells for one row, resolved from the join. */
function StatCells({
  cells,
}: {
  cells: {
    views: string;
    applyClicks: string;
    applications: string;
    applicationsNotApplicable: boolean;
  };
}) {
  return (
    <>
      <TableCell className="text-muted-foreground text-end tabular-nums">
        {cells.views}
      </TableCell>
      <TableCell className="text-muted-foreground text-end tabular-nums">
        {cells.applyClicks}
      </TableCell>
      <TableCell
        className="text-muted-foreground text-end tabular-nums"
        title={
          cells.applicationsNotApplicable
            ? m.employerJobs_statUnavailableLabel()
            : undefined
        }
      >
        {cells.applicationsNotApplicable ? (
          <>
            <span aria-hidden>{cells.applications}</span>
            <span className="sr-only">
              {m.employerJobs_statUnavailableLabel()}
            </span>
          </>
        ) : (
          cells.applications
        )}
      </TableCell>
    </>
  );
}

/** The pending placeholder for the three stat cells while stats stream in. */
function StatCellsPending() {
  return (
    <>
      <TableCell className="text-end">
        <Skeleton className="ms-auto h-4 w-8" />
      </TableCell>
      <TableCell className="text-end">
        <Skeleton className="ms-auto h-4 w-8" />
      </TableCell>
      <TableCell className="text-end">
        <Skeleton className="ms-auto h-4 w-8" />
      </TableCell>
    </>
  );
}

function postingOutcome(
  search: CompanyJobsSearch,
  jobs: EmployerJobSummary[],
): { title: string; body: string } | null {
  if (!search.checkout_success && !search.posted) return null;
  const job = search.job_id
    ? jobs.find((candidate) => candidate.id === search.job_id)
    : undefined;
  const listed = !search.job_id || job !== undefined;
  if (search.checkout_success) {
    return {
      title: m.employerJobs_checkoutSuccessTitle(),
      body: listed
        ? m.employerJobs_checkoutSuccessBody()
        : m.employerJobs_postedMissingBody(),
    };
  }
  // `review=1` means the board holds new posts for approval: the row is a
  // draft awaiting the board team, not a job the employer can treat as saved
  // and publishable at will.
  if (search.review) {
    // Same wording the public posting form uses for a held job, rather than a
    // second pair of keys saying the same thing in six locales.
    return {
      title: m.postJob_pendingTitle(),
      body: listed
        ? m.postJob_pendingBody()
        : m.employerJobs_postedMissingBody(),
    };
  }
  // A credit, membership post or free plan publishes at once; only a job
  // saved as a draft should hear that drafts stay off the board.
  if (job?.status === 'published') {
    return {
      title: m.postJob_publishedTitle(),
      body: m.postJob_publishedBody(),
    };
  }
  return {
    title: m.employerJobs_postedTitle(),
    body: listed
      ? m.employerJobs_postedBody()
      : m.employerJobs_postedMissingBody(),
  };
}

function JobRow({
  slug,
  job,
  isAgency,
  language,
  statsIndex,
  actions,
  highlighted,
}: {
  slug: string;
  job: EmployerJobSummary;
  isAgency: boolean;
  language: string;
  statsIndex: Promise<Map<string, EmployerJobStat>>;
  actions: CompanyJobsViewActions;
  highlighted: boolean;
}) {
  const expired = isEmployerJobExpired(job);
  const displayStatus = expired ? 'expired' : job.status;
  const isDraft = job.status === 'draft';
  const isPublished = job.status === 'published' && !expired;
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    'status' | 'republish' | 'delete' | null
  >(null);
  const deletePendingRef = useRef(false);

  async function reconcile() {
    try {
      await actions.invalidate();
    } catch {
      actions.toastError(m.employerCompany_reconciliationError());
    }
  }

  async function act(fn: () => Promise<{ ok: boolean; message?: string }>) {
    if (pendingAction) return;
    setPendingAction('status');
    let result: { ok: boolean; message?: string };
    try {
      result = await fn();
    } catch {
      // A rejecting call (network drop, 5xx) must surface, not vanish.
      actions.toastError(m.employerCompany_genericError());
      setPendingAction(null);
      return;
    }
    if (!result.ok) {
      actions.toastError(agencyErrorMessage(result));
      setPendingAction(null);
      return;
    }
    await reconcile();
    setPendingAction(null);
  }

  // The one smart "Republish": try to publish with the job's existing
  // entitlement. If the server still honours it the job goes live and we
  // toast; anything the server refuses (payment required, expired credit)
  // routes to the edit page, where the plan picker + payment live.
  async function republish() {
    if (pendingAction) return;
    setPendingAction('republish');
    let result;
    try {
      result = await actions.publishJob({ data: { slug, id: job.id } });
    } catch {
      // A transport failure is not a server refusal — routing to the edit
      // page would misread it as "payment required". Surface and stop.
      actions.toastError(m.employerCompany_genericError());
      setPendingAction(null);
      return;
    }
    if (result.ok) {
      actions.toastSuccess(m.employerJobs_republishedToast());
      await reconcile();
      setPendingAction(null);
      return;
    }
    try {
      await actions.navigateToEdit(slug, job.id);
    } catch {
      actions.toastError(m.employerCompany_genericError());
    } finally {
      setPendingAction(null);
    }
  }

  async function confirmDelete() {
    if (pendingAction || deletePendingRef.current) return;
    deletePendingRef.current = true;
    setPendingAction('delete');
    let result;
    try {
      result = await actions.deleteJob({ data: { slug, id: job.id } });
    } catch {
      actions.toastError(m.employerCompany_genericError());
      setPendingAction(null);
      deletePendingRef.current = false;
      return;
    }
    if (!result.ok) {
      actions.toastError(agencyErrorMessage(result));
      setPendingAction(null);
      deletePendingRef.current = false;
      return;
    }
    setDeleteOpen(false);
    actions.toastSuccess(m.employerJobs_deletedToast({ title: job.title }));
    await reconcile();
    setPendingAction(null);
    deletePendingRef.current = false;
  }

  const dateLine = expired
    ? job.expiresAt
      ? m.employerJobs_expiredOn({
          date: formatDate(language, job.expiresAt) ?? '',
        })
      : null
    : job.publishedAt
      ? m.jobDetail_posted({
          date: formatDate(language, job.publishedAt) ?? '',
        })
      : null;

  return (
    <TableRow data-state={highlighted ? 'selected' : undefined}>
      <TableCell>
        <div className="min-w-48">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/employers/companies/$slug/jobs/$jobId/edit"
              params={{ slug, jobId: job.id }}
              className="text-foreground font-medium underline-offset-4 hover:underline"
            >
              {job.title}
            </Link>
            {job.isConfidential ? (
              <Badge variant="outline">
                {m.employerJobs_confidentialBadge()}
              </Badge>
            ) : null}
          </div>
          {dateLine ? (
            <p className="text-muted-foreground text-xs">{dateLine}</p>
          ) : null}
        </div>
      </TableCell>
      {isAgency ? (
        <TableCell className="text-muted-foreground">
          {job.hiringCompany?.name ??
            (job.isConfidential ? m.employerJobs_confidentialBadge() : '—')}
        </TableCell>
      ) : null}
      <TableCell className="text-muted-foreground">
        {employerJobTypeLabel(language, job)}
      </TableCell>
      <TableCell>
        <Badge variant={employerJobStatusBadgeVariant(displayStatus)}>
          {employerJobStatusLabel(displayStatus)}
        </Badge>
      </TableCell>
      <Await promise={statsIndex} fallback={<StatCellsPending />}>
        {(index) => (
          <StatCells
            cells={toEmployerJobStatCellsVM(index.get(job.id), language)}
          />
        )}
      </Await>
      <TableCell>
        <div className="flex min-w-max items-center justify-end gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.employerJobs_actionsMenuLabel({
                    title: job.title,
                  })}
                />
              }
            >
              <MoreHorizontalIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/* A draft publishes from its own edit page (plan picker + pay). */}
              {isDraft ? (
                <DropdownMenuItem
                  nativeButton={false}
                  render={
                    <Link
                      to="/employers/companies/$slug/jobs/$jobId/edit"
                      params={{ slug, jobId: job.id }}
                    />
                  }
                >
                  {m.employerJobs_publishLabel()}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                nativeButton={false}
                render={
                  <Link
                    to="/employers/companies/$slug/jobs/$jobId/edit"
                    params={{ slug, jobId: job.id }}
                  />
                }
              >
                {m.employerJobs_editLabel()}
              </DropdownMenuItem>
              {!isDraft && !isPublished ? (
                <DropdownMenuItem onClick={() => void republish()}>
                  {m.employerCompany_republishLabel()}
                </DropdownMenuItem>
              ) : null}
              {isPublished ? (
                <DropdownMenuItem
                  onClick={() =>
                    act(() =>
                      actions.unpublishJob({ data: { slug, id: job.id } }),
                    )
                  }
                >
                  {m.employerCompany_unpublishLabel()}
                </DropdownMenuItem>
              ) : null}
              {!isDraft && job.links.public ? (
                <DropdownMenuItem
                  nativeButton={false}
                  render={
                    <a
                      href={job.links.public}
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                >
                  {m.employerCompany_viewLabel()}
                </DropdownMenuItem>
              ) : null}
              {/* Drafts have never taken applications — hide the pipeline. */}
              {!isDraft ? (
                <DropdownMenuItem
                  nativeButton={false}
                  render={
                    <Link
                      to="/employers/companies/$slug/jobs/$jobId/applicants"
                      params={{ slug, jobId: job.id }}
                    />
                  }
                >
                  {m.employerCompany_applicantsLabel()}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setDeleteOpen(true)}
              >
                {m.employerCompany_deleteLabel()}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <AlertDialog
            open={deleteOpen}
            onOpenChange={(open) => {
              if (!open && pendingAction === 'delete') return;
              setDeleteOpen(open);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {m.employerJobs_deleteConfirmTitle({ title: job.title })}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {m.employerJobs_deleteConfirmBody({ title: job.title })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={pendingAction === 'delete'}>
                  {m.dangerZone_cancelLabel()}
                </AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={pendingAction === 'delete'}
                  onClick={confirmDelete}
                >
                  {pendingAction === 'delete'
                    ? m.employerJobs_deletingLabel()
                    : m.employerCompany_deleteLabel()}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </TableCell>
    </TableRow>
  );
}
