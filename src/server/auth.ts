import {
  BoardApiError,
  isBoardApiError,
  type BoardAuthSession,
  type OAuthAuthorizationQuery,
} from '@cavuno/board';
/**
 * Auth server functions. The SDK never
 * stores tokens on the server; these functions move the bearer pair in
 * and out of the `__Host-` session cookie for the **active data source**
 * (dual-source: primary and demo sessions are isolated by cookie name).
 */
import { createServerFn } from '@tanstack/react-start';
import {
  appendResponseHeader,
  getRequestHeader,
} from '@tanstack/react-start/server';
import { waitUntil } from 'cloudflare:workers';

import { AUTH_FLOW_KINDS, authFlowToken } from '../lib/auth-flow';
import { resolveAuthFlowToken, finishAuthFlow } from '../lib/auth-flow.server';
import { getBoard, getSessionRefresher } from '../lib/board';
import {
  clearSessionForSource,
  getDataSource,
  isCurrentRequestSecure,
  persistAuthSession,
  parseSessionForSource,
  serializeSessionForSource,
} from '../lib/data-source.server';
import { emailDomainRefusal } from '../lib/email-domain-refusal';
import {
  hasMagicLinkIntent,
  MAGIC_LINK_BROWSER_BINDING_PARAM,
  magicLinkBrowserCookie,
  matchesMagicLinkBrowser,
  magicLinkIntentCookie,
  matchesMagicLinkIntent,
  clearMagicLinkIntentCookie,
} from '../lib/magic-link-intent';
import {
  createOAuthBrowserProof,
  matchesOAuthBrowser,
  oauthBrowserCookie,
  oauthProofCookie,
  OAUTH_BROWSER_BINDING_PARAM,
  readOAuthProof,
} from '../lib/oauth-browser-binding';
import { safeRedirectPath } from '../lib/safe-redirect-path';
import { sessionMiddleware } from '../lib/session-middleware';
import {
  clearSignedInHintCookie,
  serializeSignedInHintCookie,
} from '../lib/signed-in-hint';
import { getLocale } from '../paraglide/runtime';

/** Presence only: credentials stay in their httpOnly flow cookies. */
export const getAuthFlowState = createServerFn({ method: 'GET' })
  .validator((input: { magicLinkBinding?: string } | undefined) => input)
  .handler(({ data }) =>
    Object.fromEntries([
      ...AUTH_FLOW_KINDS.map((kind) => [
        kind,
        Boolean(authFlowToken(getRequestHeader('cookie'), kind)),
      ]),
      [
        'magic-link-requested',
        hasMagicLinkIntent(getRequestHeader('cookie')) &&
          matchesMagicLinkBrowser(
            getRequestHeader('cookie'),
            data?.magicLinkBinding,
          ),
      ],
    ]),
  );

/** Map API failures to a form-friendly result instead of a 500. */
type AuthActionError = {
  ok: false;
  code: string;
  message: string;
  /** The corrected address the API sent with a refused email domain. */
  suggestion?: string;
};

function authError<T>(error: T): AuthActionError {
  if (isBoardApiError(error)) {
    const result: AuthActionError = {
      ok: false,
      code: error.code,
      message: error.message,
    };
    const suggestion = emailDomainRefusal(error)?.suggestion;
    if (suggestion) result.suggestion = suggestion;
    return result;
  }
  throw error;
}

function authExchangeIsNewUser(
  session: BoardAuthSession & { isNewUser?: boolean },
): boolean {
  return session.isNewUser === true;
}

export const signIn = createServerFn({ method: 'POST' })
  .validator((input: { email: string; password: string }) => input)
  .handler(async ({ data }) => {
    try {
      const session = await getBoard().auth.login(data);
      persistAuthSession(session);
      return { ok: true as const, boardUser: session.boardUser };
    } catch (error) {
      return authError(error);
    }
  });

export const signUp = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      email: string;
      password: string;
      displayName: string;
      /** True only when the rendered marketing checkbox was ticked. */
      marketingConsent?: boolean;
      /** Same-origin path the verification email link returns to. */
      returnTo?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    try {
      const session = await getBoard().auth.register({
        ...data,
        role: 'candidate',
        method: 'emailpass',
        locale: getLocale(),
      });
      persistAuthSession(session);
      appendResponseHeader(
        'Set-Cookie',
        await magicLinkIntentCookie(data.email),
      );
      return { ok: true as const, boardUser: session.boardUser };
    } catch (error) {
      return authError(error);
    }
  });

/**
 * Employer sign-up — the branded `/auth/employer/sign-up` funnel. Same
 * emailpass registration as a candidate but `role: 'employer'`, which the API
 * gates on `employersEnabled` and auto-associates to a company by email
 * domain. No new API — mirrors the hosted `signUpEmployerWithPassword` action.
 */
export const signUpEmployer = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      email: string;
      password: string;
      displayName: string;
      /** True only when the rendered marketing checkbox was ticked. */
      marketingConsent?: boolean;
      /** Same-origin path the verification email link returns to. */
      returnTo?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    try {
      const session = await getBoard().auth.register({
        ...data,
        role: 'employer',
        method: 'emailpass',
        locale: getLocale(),
      });
      persistAuthSession(session);
      appendResponseHeader(
        'Set-Cookie',
        await magicLinkIntentCookie(data.email),
      );
      return { ok: true as const, boardUser: session.boardUser };
    } catch (error) {
      return authError(error);
    }
  });

/**
 * Employer sign-up from a company invite link (`/employers/invites/accept`).
 * Passing the invite token lets the API skip the verification email when the
 * address matches the pending invite: accepting the invite, which the join
 * page does right after, marks the address verified. Registering never
 * accepts the invite by itself.
 */
export const signUpInvitedEmployer = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      email: string;
      password: string;
      displayName: string;
      inviteToken: string;
      /** Same-origin path the verification email link returns to. */
      returnTo?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    try {
      const session = await getBoard().auth.register({
        ...data,
        role: 'employer',
        method: 'emailpass',
        locale: getLocale(),
      });
      persistAuthSession(session);
      appendResponseHeader(
        'Set-Cookie',
        await magicLinkIntentCookie(data.email),
      );
      return { ok: true as const, boardUser: session.boardUser };
    } catch (error) {
      return authError(error);
    }
  });

/**
 * Force one bearer-pair rotation from the current session cookie. Unlike the
 * session middleware (which only rotates inside the `isExpiringSoon` window),
 * this always attempts a refresh — the recovery path when the API rejects an
 * access token the client still believes is live (clock skew, early
 * server-side expiry). Returns `{ ok: true }` and re-sets the cookie on
 * success; clears the cookie on a burned/revoked token; `{ ok: false }` when
 * there is nothing to refresh. The shared refresher collapses refreshes of
 * one token per request.
 */
export const refreshSession = createServerFn({ method: 'POST' }).handler(
  async () => {
    const dataSource = getDataSource();
    const session = parseSessionForSource(
      getRequestHeader('cookie') ?? null,
      dataSource,
    );
    if (!session) return { ok: false as const };
    try {
      const next = await getSessionRefresher()(session);
      const secure = isCurrentRequestSecure();
      if (!next) {
        appendResponseHeader('Set-Cookie', clearSessionForSource(dataSource));
        appendResponseHeader('Set-Cookie', clearSignedInHintCookie(secure));
        return { ok: false as const };
      }
      appendResponseHeader(
        'Set-Cookie',
        serializeSessionForSource(next, dataSource),
      );
      appendResponseHeader('Set-Cookie', serializeSignedInHintCookie(secure));
      return { ok: true as const };
    } catch {
      return { ok: false as const };
    }
  },
);

export const signOut = createServerFn({ method: 'POST' })
  .middleware([sessionMiddleware])
  .handler(async ({ context }) => {
    if (context.session && 'scenario' in context.session)
      throw new Error('VIEW_AS_READ_ONLY');
    if (context.session) {
      waitUntil(
        getBoard()
          .auth.logout({ refreshToken: context.session.refreshToken })
          .catch(() => undefined),
      );
    }
    appendResponseHeader(
      'Set-Cookie',
      clearSessionForSource(context.dataSource ?? getDataSource()),
    );
    appendResponseHeader(
      'Set-Cookie',
      clearSignedInHintCookie(isCurrentRequestSecure()),
    );
    return { ok: true as const };
  });

export const verifyEmail = createServerFn({ method: 'POST' })
  .validator((input: { token: string }) => input)
  .handler(async ({ data }) => {
    try {
      await getBoard().auth.verifyEmail(data);
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

/**
 * OTP email verification. The signed-in-but-unverified user submits
 * the 6-digit code from the verification email; the call is scoped to their
 * session bearer, so it verifies THEIR email (no anonymous cross-user guessing).
 */
export const verifyOtpCode = createServerFn({ method: 'POST' })
  .validator((input: { code: string }) => input)
  .middleware([sessionMiddleware])
  .handler(async ({ data, context }) => {
    if (!context.session) {
      return {
        ok: false as const,
        code: 'unauthorized',
        message: 'Sign in first',
      };
    }
    try {
      await getBoard().auth.verifyEmailWithCode(data, {
        headers: context.authHeaders,
      });
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

/**
 * Re-send the verification email (fresh code + magic link) to the signed-in
 * user. `returnTo` rides on the emailed link so it lands where sign-up began.
 */
export const resendOtp = createServerFn({ method: 'POST' })
  .validator((input?: { returnTo?: string }) => input)
  .middleware([sessionMiddleware])
  .handler(async ({ data, context }) => {
    if (!context.session) {
      return {
        ok: false as const,
        code: 'unauthorized',
        message: 'Sign in first',
      };
    }
    try {
      const board = getBoard();
      const options: Parameters<typeof board.auth.resendVerification>[0] = {
        headers: context.authHeaders,
      };
      if (data?.returnTo) options.body = { returnTo: data.returnTo };
      await board.auth.resendVerification(options);
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

export const forgotPassword = createServerFn({ method: 'POST' })
  .validator((input: { email: string }) => input)
  .handler(async ({ data }) => {
    // 204 whether or not the address has an account (no enumeration). The
    // API refuses only an address whose domain takes no mail
    // (`email_domain_undeliverable`), judged on the domain alone.
    try {
      await getBoard().auth.forgotPassword(data);
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

export const resetPassword = createServerFn({ method: 'POST' })
  .validator((input: { token: string; password: string }) => input)
  .handler(async ({ data }) => {
    try {
      await getBoard().auth.resetPassword({
        ...data,
        token: resolveAuthFlowToken('reset-password', data.token),
      });
      finishAuthFlow('reset-password');
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

/** Confirm an email-change token from the verification email. No session. */
export const confirmEmailChange = createServerFn({ method: 'POST' })
  .validator((input: { token: string }) => input)
  .handler(async ({ data }) => {
    try {
      await getBoard().me.confirmEmailChange({
        token: resolveAuthFlowToken('confirm-email-change', data.token),
      });
      finishAuthFlow('confirm-email-change');
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

export const requestMagicLink = createServerFn({ method: 'POST' })
  .validator(
    (input: { email: string; returnTo?: string; intent?: 'sign_in' }) => input,
  )
  .handler(async ({ data }) => {
    try {
      const binding = crypto.randomUUID();
      const returnTo = new URL(
        safeRedirectPath(data.returnTo, '/account'),
        'https://board.invalid',
      );
      returnTo.searchParams.set(MAGIC_LINK_BROWSER_BINDING_PARAM, binding);
      await getBoard().auth.requestMagicLink({
        ...data,
        returnTo: `${returnTo.pathname}${returnTo.search}${returnTo.hash}`,
      });
      appendResponseHeader('Set-Cookie', magicLinkBrowserCookie(binding));
      appendResponseHeader(
        'Set-Cookie',
        await magicLinkIntentCookie(data.email),
      );
      return { ok: true as const };
    } catch (error) {
      return authError(error);
    }
  });

export const consumeMagicLink = createServerFn({ method: 'POST' })
  .validator(
    (input: { token: string; confirmed?: boolean; browserBinding?: string }) =>
      input,
  )
  .handler(async ({ data }) => {
    try {
      if (
        data.confirmed !== true &&
        !matchesMagicLinkBrowser(
          getRequestHeader('cookie'),
          data.browserBinding,
        )
      ) {
        throw new BoardApiError({
          status: 401,
          code: 'board_auth_invalid_token',
          message: 'Confirm this sign-in link before continuing',
          raw: undefined,
        });
      }
      const session = await getBoard().auth.consumeMagicLink({
        token: resolveAuthFlowToken('magic-link', data.token),
        locale: getLocale(),
      });
      if (
        data.confirmed !== true &&
        !(await matchesMagicLinkIntent(
          getRequestHeader('cookie'),
          session.boardUser.email,
        ))
      ) {
        waitUntil(
          getBoard()
            .auth.logout({ refreshToken: session.refreshToken })
            .catch(() => undefined),
        );
        throw new BoardApiError({
          status: 401,
          code: 'board_auth_invalid_token',
          message: 'Sign-in link does not match the requested account',
          raw: undefined,
        });
      }
      finishAuthFlow('magic-link');
      appendResponseHeader('Set-Cookie', clearMagicLinkIntentCookie());
      appendResponseHeader('Set-Cookie', magicLinkBrowserCookie(''));
      persistAuthSession(session);
      return {
        ok: true as const,
        boardUser: session.boardUser,
        isNewUser: authExchangeIsNewUser(session),
      };
    } catch (error) {
      return authError(error);
    }
  });

export const getOAuthAuthorizationUrl = createServerFn({ method: 'GET' })
  .validator(
    (input: {
      provider: 'google' | 'linkedin';
      returnTo?: string;
      /** Role the handshake creates for a NEW user; the API defaults to
       * `candidate`, so only the employer surfaces pass this. */
      role?: 'candidate' | 'employer';
    }) => input,
  )
  .handler(async ({ data }) => {
    try {
      const { provider, ...query } = data;
      const binding = crypto.randomUUID();
      const returnTo = new URL(
        safeRedirectPath(query.returnTo, '/account'),
        'https://board.invalid',
      );
      returnTo.searchParams.set(OAUTH_BROWSER_BINDING_PARAM, binding);
      const proof = await createOAuthBrowserProof();
      const authorizationQuery: OAuthAuthorizationQuery = {
        ...query,
        returnTo: `${returnTo.pathname}${returnTo.search}${returnTo.hash}`,
        browserBindingHash: proof.hash,
      };
      const result = await getBoard().auth.getOAuthAuthorizationUrl(
        provider,
        authorizationQuery,
      );
      appendResponseHeader('Set-Cookie', oauthBrowserCookie(binding));
      appendResponseHeader('Set-Cookie', oauthProofCookie(proof.secret));
      return { ok: true as const, authorizeUrl: result.authorizeUrl };
    } catch (error) {
      return authError(error);
    }
  });

export const exchangeOAuth = createServerFn({ method: 'POST' })
  .validator((input: { token: string; browserBinding?: string }) => input)
  .handler(async ({ data }) => {
    try {
      const cookie = getRequestHeader('cookie');
      if (!matchesOAuthBrowser(cookie, data.browserBinding)) {
        throw new BoardApiError({
          status: 401,
          code: 'board_auth_invalid_token',
          message: 'Start sign-in in this browser',
          raw: undefined,
        });
      }
      const session = await getBoard().auth.exchangeOAuth({
        token: resolveAuthFlowToken('oauth-complete', data.token),
        browserBinding: readOAuthProof(cookie),
      });
      finishAuthFlow('oauth-complete');
      appendResponseHeader('Set-Cookie', oauthBrowserCookie(''));
      appendResponseHeader('Set-Cookie', oauthProofCookie(''));
      persistAuthSession(session);
      return {
        ok: true as const,
        boardUser: session.boardUser,
        isNewUser: authExchangeIsNewUser(session),
      };
    } catch (error) {
      return authError(error);
    }
  });
