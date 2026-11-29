import type {
  PreviewBoardConfig,
  TalentAccessModel,
  TalentDirectoryVisibility,
} from './preview';

/**
 * Project the public board context into the sandbox toolbar's board-config
 * shape. Kept in its own tiny leaf module so `__root.tsx` does not pull the
 * full `src/lib/preview.ts` (feature-flag descriptions, email link rewriting,
 * whitelist tables) into every public page's shared shell.
 */
export function toPreviewBoardConfig(context: {
  features: {
    candidatePaywall: boolean;
    blog: boolean;
    jobAlerts: boolean;
    jobRecommendationsEnabled?: boolean;
    candidates: boolean;
    employers: boolean;
    registrationWall: boolean;
    talentDirectory?: 'off' | 'public' | 'employers_only';
    /**
     * Runtime flags `@cavuno/board@1.38.0` does not type yet (see
     * `src/board/board-feature-flags.ts`) — optional here, absent ⇒ ON.
     */
    nativeApplications?: boolean;
    messaging?: boolean;
  };
  /** Nullable off an API deployment predating the tri-state slice — defaults to `'off'`. */
  talentDirectoryVisibility: TalentDirectoryVisibility | null;
  /**
   * `null` when the operator has not chosen a model explicitly. The board API
   * documents the fallback as inference from the published talent plans; the
   * toolbar has no plan list, so it shows the unlocks model, which is what a
   * board selling unlocks infers to and what the sandbox baseline sets.
   */
  talentAccessModel?: TalentAccessModel | null;
}): PreviewBoardConfig {
  return {
    jobAccessPaywallEnabled: context.features.candidatePaywall,
    talentAccessModel:
      context.talentAccessModel ?? 'paid_unlocks_and_messaging',
    talentDirectoryVisibility:
      // 4.0.0: enum lives on features.talentDirectory ('off' is truthy!).
      context.features.talentDirectory ??
      context.talentDirectoryVisibility ??
      'off',
    blogEnabled: context.features.blog,
    jobAlertsEnabled: context.features.jobAlerts,
    jobRecommendationsEnabled:
      context.features.jobRecommendationsEnabled ?? true,
    candidatesEnabled: context.features.candidates,
    employersEnabled: context.features.employers,
    nativeApplicationsEnabled: context.features.nativeApplications ?? true,
    applicantMessagingEnabled: context.features.messaging ?? true,
    registrationWallEnabled: context.features.registrationWall,
  };
}
