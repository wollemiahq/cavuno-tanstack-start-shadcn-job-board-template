import type { TalentAccess } from '@cavuno/board';

/** Kept out of `server/talent-access.ts` so the shared root shell does not pull employer talent-access server functions into every cold SSR. */
export type TalentAccessGrant = TalentAccess;

export const EMPTY_GRANT: TalentAccessGrant = {
  object: 'talent_access',
  isEmployer: false,
  paywallActive: false,
  hasTalentAccess: false,
  hasUnlimitedUnlocks: false,
  accessModel: 'none',
  companyId: null,
  unlockCreditsRemaining: 0,
  messageCreditsRemaining: 0,
  hasUnlimitedMessages: false,
};
