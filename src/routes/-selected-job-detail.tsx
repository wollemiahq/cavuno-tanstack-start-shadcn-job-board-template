import { confidentialCompanySlug } from '@cavuno/board/paths';
import { useLocation, useRouter } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { getSessionUser, saveJob } from '../server/account';
import {
  applyToJob,
  applyToJobAsGuest,
  prepareApplyToJob,
  uploadApplicationResume,
} from '../server/applications';
import { getBoardContext } from '../server/queries';

import type { SelectedJobState } from './-use-selected-job';
import { toJobDetailVM } from '@/board/job-detail-view-model';
import { ApplyButton } from '@/components/board/apply-button';
import { JobSearchDetailState } from '@/components/board/job-search-detail-state';
import { JobSearchResultDetail } from '@/components/board/job-search-result-detail';
import { SaveJobButton } from '@/components/board/save-job-button';
import { applicationResumeFormData } from '@/lib/apply-resume';
import { companyIntro } from '@/lib/company-intro';
import { invalidateSelectedJobCache } from '@/lib/selected-job-cache';

export type SelectedJobDetailDependencies = {
  applyToJob: (options: {
    data: Parameters<typeof applyToJob>[0]['data'];
  }) => ReturnType<typeof applyToJob>;
  prepareApplyToJob: (options: {
    data: { jobSlug: string };
  }) => ReturnType<typeof prepareApplyToJob>;
  applyToJobAsGuest: (options: {
    data: Parameters<typeof applyToJobAsGuest>[0]['data'];
  }) => ReturnType<typeof applyToJobAsGuest>;
  uploadApplicationResume: (options: {
    data: FormData;
  }) => ReturnType<typeof uploadApplicationResume>;
  saveJob: (options: { data: { jobId: string } }) => ReturnType<typeof saveJob>;
};

const selectedJobDetailDependencies: SelectedJobDetailDependencies = {
  applyToJob,
  prepareApplyToJob,
  applyToJobAsGuest,
  uploadApplicationResume,
  saveJob,
};

export function SelectedJobDetail({
  state,
  board,
  user,
  saveSlot,
  dependencies = selectedJobDetailDependencies,
}: {
  state: SelectedJobState;
  board: Awaited<ReturnType<typeof getBoardContext>>;
  user: Awaited<ReturnType<typeof getSessionUser>>;
  /** Override for surfaces where the job is already saved (saved-jobs page). */
  saveSlot?: React.ReactNode;
  dependencies?: SelectedJobDetailDependencies;
}) {
  const router = useRouter();
  const returnTo = useLocation({ select: (location) => location.href });
  const vm = state.job
    ? toJobDetailVM(
        state.job,
        board.customFields,
        [],
        companyIntro(state.companySummary),
        board.language,
        getLocale(),
        board,
        state.companyMembershipPlanName,
      )
    : undefined;

  // On a failed transition the previous job stays readable but its actions must
  // not be operable — the same inert guard the detail-state block used to own.
  const inertOnError = (slot: React.ReactNode) =>
    state.status === 'error' ? (
      <span data-inert="true" inert className="contents">
        {slot}
      </span>
    ) : (
      slot
    );

  const applySlot = state.job ? (
    <ApplyButton
      key={state.job.id}
      jobId={state.job.id}
      jobSlug={state.job.slug}
      companySlug={
        state.job.isConfidential
          ? confidentialCompanySlug(board.language)
          : (state.job.company?.slug ?? '')
      }
      applicationUrl={state.job.applicationUrl}
      applyAction={state.job.applyAction}
      isSponsored={state.job.isSponsored}
      language={board.language}
      returnTo={returnTo}
      nativeApplications={board.features.nativeApplications}
      registrationWall={board.features.registrationWall}
      onGuestApply={async (input) => {
        const result = await dependencies.applyToJobAsGuest({ data: input });
        if (result.ok) {
          invalidateSelectedJobCache(input.jobSlug);
        }
        return result;
      }}
      viewer={user ? { emailVerified: user.emailVerified } : null}
      applicationState={state.applicationState}
      onRetryApplicationState={state.retry}
      onPrepareApply={(jobSlug) =>
        dependencies.prepareApplyToJob({ data: { jobSlug } })
      }
      onApply={async (jobSlug, approvalReceipt, body) => {
        const result = await dependencies.applyToJob({
          data: { jobSlug, approvalReceipt, body },
        });
        invalidateSelectedJobCache(jobSlug);
        return result;
      }}
      onUploadResume={({ jobSlug, file }) =>
        dependencies.uploadApplicationResume({
          data: applicationResumeFormData(jobSlug, file),
        })
      }
    />
  ) : undefined;

  const saveSlotNode =
    saveSlot !== undefined ? (
      saveSlot
    ) : state.job ? (
      <SaveJobButton
        key={state.job.id}
        jobId={state.job.id}
        viewer={user ? { emailVerified: user.emailVerified } : null}
        returnTo={returnTo}
        labels={{
          save: m.companyJobDetail_saveJobLabel(),
          saving: m.companyJobDetail_savingLabel(),
          saved: m.companyJobDetail_savedViewInAccountLabel(),
          error: m.saveJobButton_errorText(),
        }}
        onSave={async (jobId) => {
          await dependencies.saveJob({ data: { jobId } });
        }}
        onSaved={() => router.invalidate()}
      />
    ) : undefined;

  // Assemble the detail node here (Layer 2 pane), handing the detail-state a
  // prebuilt `detail` like its company/talent siblings. The pending skeleton
  // and error/idle chrome stay in the dumb wrapper; `loading` is always false
  // because the wrapper renders the skeleton for the loading status itself.
  const detail = vm?.detailHref ? (
    <JobSearchResultDetail
      vm={vm}
      loading={false}
      loadingLabel={m.jobSearch_detailLoadingLabel()}
      applySlot={inertOnError(applySlot)}
      saveSlot={inertOnError(saveSlotNode)}
      companySalariesLinked={state.companyHasSalaries}
    />
  ) : undefined;

  return (
    <JobSearchDetailState
      status={state.status}
      detail={detail}
      loadingLabel={m.jobSearch_detailLoadingLabel()}
      errorTitle={m.jobSearch_detailErrorTitle()}
      retryLabel={m.jobSearch_retryLabel()}
      onRetry={state.retry}
    />
  );
}
