import { BOARD_API_ERROR_CODES } from '@cavuno/board';
import { describe, expect, it } from 'vitest';

import { m } from '../paraglide/messages';
import {
  AGENCY_CODE_MESSAGES,
  agencyErrorMessage,
} from './agency-error-message';

describe('agencyErrorMessage', () => {
  it('maps only real Board API error codes', () => {
    const known = new Set<string>(BOARD_API_ERROR_CODES);
    const impostors = Object.keys(AGENCY_CODE_MESSAGES).filter(
      (code) => !known.has(code),
    );
    expect(impostors).toEqual([]);
  });

  it('resolves agency and confidential error codes and falls through otherwise', () => {
    expect(agencyErrorMessage({ code: 'agency_not_approved' })).toBe(
      m.boardError_agencyNotApprovedText(),
    );
    expect(agencyErrorMessage({ code: 'client_access_required' })).toBe(
      m.boardError_clientAccessRequiredText(),
    );
    expect(
      agencyErrorMessage({ code: 'confidential_posting_agencies_only' }),
    ).toBe(m.boardError_confidentialPostingAgenciesOnlyText());
    expect(agencyErrorMessage({ code: 'employer_job_not_found' })).toBe(
      m.boardError_jobNotFoundText(),
    );
  });
});
