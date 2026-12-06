/**
 * Recruitment agency & confidential posting errors → viewer-locale copy.
 * Kept out of the shared `CODE_MESSAGES` (`board-error-message.ts`), following
 * `product-error-message.ts`, so candidate and public auth routes do not carry
 * agency error copy. Any other code falls through to `boardErrorMessage`.
 */
import { m } from '../paraglide/messages';
import { boardErrorMessage } from './board-error-message';

export const AGENCY_CODE_MESSAGES = {
  recruitment_agencies_disabled: m.boardError_recruitmentAgenciesDisabledText,
  agency_not_approved: m.boardError_agencyNotApprovedText,
  client_access_required: m.boardError_clientAccessRequiredText,
  confidential_posting_disabled: m.boardError_confidentialPostingDisabledText,
  confidential_posting_agencies_only:
    m.boardError_confidentialPostingAgenciesOnlyText,
  company_posting_banned: m.boardError_companyPostingBannedText,
};

export function agencyErrorMessage(result: {
  code?: string | null;
  message?: string | null;
}): string {
  const code = result.code;
  if (
    code &&
    Object.prototype.hasOwnProperty.call(AGENCY_CODE_MESSAGES, code)
  ) {
    // SAFETY: the hasOwnProperty check proves code is a key of the map.
    return AGENCY_CODE_MESSAGES[code as keyof typeof AGENCY_CODE_MESSAGES]();
  }
  return boardErrorMessage(result);
}
