import { describe, expect, it } from 'vitest';

import {
  SIGNED_IN_HINT_COOKIE,
  clearSignedInHintCookie,
  hasSignedInHintCookie,
  isSecureRequestUrl,
  serializeSignedInHintCookie,
} from './signed-in-hint';

describe('signed-in hint cookie helpers', () => {
  it('detects cavuno_signed_in=1 among other cookies', () => {
    expect(hasSignedInHintCookie(null)).toBe(false);
    expect(hasSignedInHintCookie('')).toBe(false);
    expect(hasSignedInHintCookie('foo=1; cavuno_signed_in=0')).toBe(false);
    expect(
      hasSignedInHintCookie(
        `cavuno_cookie_consent=accepted; ${SIGNED_IN_HINT_COOKIE}=1`,
      ),
    ).toBe(true);
  });

  it('serializes and clears with Path=/, SameSite=Lax, and conditional Secure', () => {
    expect(serializeSignedInHintCookie(true)).toBe(
      `${SIGNED_IN_HINT_COOKIE}=1; Path=/; SameSite=Lax; Secure`,
    );
    expect(serializeSignedInHintCookie(false)).toBe(
      `${SIGNED_IN_HINT_COOKIE}=1; Path=/; SameSite=Lax`,
    );
    expect(clearSignedInHintCookie(true)).toBe(
      `${SIGNED_IN_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`,
    );
    expect(clearSignedInHintCookie(false)).toBe(
      `${SIGNED_IN_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`,
    );
  });

  it('detects https vs http request URLs safely', () => {
    expect(isSecureRequestUrl('https://board.example/')).toBe(true);
    expect(isSecureRequestUrl('http://localhost:4173/')).toBe(false);
    expect(isSecureRequestUrl(null)).toBe(true);
  });
});
