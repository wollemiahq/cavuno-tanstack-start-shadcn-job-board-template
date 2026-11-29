/**
 * Non-HttpOnly signed-in hint cookie (`cavuno_signed_in=1`).
 *
 * Carries ONLY a boolean presence flag — never tokens, credentials, or PII.
 * Allows anonymous visitors to skip the post-hydration root session RPC while
 * the real `__Host-cavuno_board_session` HttpOnly cookie stays invisible to JS.
 *
 * Intentionally NOT in `DOC_VARY_COOKIE_PREFIXES`: public HTML remains
 * viewer-anonymous even if a stale hint cookie lingers.
 */
export const SIGNED_IN_HINT_COOKIE = 'cavuno_signed_in';

export function hasSignedInHintCookie(
  cookieHeader: string | null | undefined,
): boolean {
  if (!cookieHeader) return false;
  return cookieHeader
    .split(';')
    .some((part) => part.trim() === `${SIGNED_IN_HINT_COOKIE}=1`);
}

export function isSecureRequestUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return true;
  }
}

export function serializeSignedInHintCookie(secure = true): string {
  return `${SIGNED_IN_HINT_COOKIE}=1; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function clearSignedInHintCookie(secure = true): string {
  return `${SIGNED_IN_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure ? '; Secure' : ''}`;
}
