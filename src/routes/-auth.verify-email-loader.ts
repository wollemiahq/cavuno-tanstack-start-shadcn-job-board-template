import { isRedirect, redirect } from '@tanstack/react-router';

import { candidateVerifyEmailHref } from '../lib/candidate-return-to';
import { getSessionUserStrict } from '../server/account';
import { verifyEmail } from '../server/auth';
import { getSeoBase } from '../server/queries';

export interface VerifySearch {
  token?: string;
  returnTo: string;
}

export async function loadVerifyEmail(
  deps: VerifySearch,
  actions: {
    getSeoBase: () => Promise<{
      boardName: string;
      language: string;
      origin: string;
    }>;
    getSessionUserStrict: () => Promise<{
      id: string;
      role?: string;
      emailVerified: boolean;
    } | null>;
    verifyEmail: (input: { data: { token: string } }) => Promise<{
      ok: boolean;
    }>;
  } = { getSeoBase, getSessionUserStrict, verifyEmail },
) {
  // Started before the token branch so it overlaps the verify call.
  // A throwing SEO/context read must not become the root error boundary on
  // this landing — the user still needs the missing/invalid card.
  const seoPromise = actions.getSeoBase().catch(() => ({
    boardName: '',
    language: 'en',
    origin: '',
  }));
  if (!deps.token)
    return { status: 'missing-token' as const, seo: await seoPromise };
  // Capture the session before consuming the public token. Its role is safe
  // to use only if this exact user transitions from unverified to verified;
  // an unrelated or already-verified browser session must not choose where
  // the token's subject continues.
  // An unverified (or flaky) session probe must not turn this landing into
  // the root "Something went wrong" boundary — the token is why the user is
  // here. Treat a throwing probe as signed-out and still consume the token.
  let sessionBefore: {
    id: string;
    role?: string;
    emailVerified: boolean;
  } | null = null;
  try {
    sessionBefore = await actions.getSessionUserStrict();
  } catch {
    sessionBefore = null;
  }
  try {
    const [result, seo] = await Promise.all([
      actions.verifyEmail({ data: { token: deps.token } }),
      seoPromise,
    ]);
    if (!result.ok) {
      if (sessionBefore?.emailVerified && sessionBefore.role !== 'employer') {
        throw postEmailLinkRedirect(sessionBefore, deps.returnTo);
      }
      return { status: 'invalid' as const, returnTo: deps.returnTo, seo };
    }
    const sessionAfter =
      sessionBefore && !sessionBefore.emailVerified
        ? await actions.getSessionUserStrict().catch(() => null)
        : null;
    const verifiedSameSession =
      sessionAfter !== null &&
      sessionAfter.id === sessionBefore?.id &&
      sessionAfter.emailVerified;
    throw postEmailLinkRedirect(
      verifiedSameSession ? sessionAfter : null,
      deps.returnTo,
    );
  } catch (error) {
    if (isRedirect(error)) throw error;
    if (sessionBefore?.emailVerified && sessionBefore.role !== 'employer') {
      throw postEmailLinkRedirect(sessionBefore, deps.returnTo);
    }
    return {
      status: 'invalid' as const,
      returnTo: deps.returnTo,
      seo: await seoPromise,
    };
  }
}

function postEmailLinkRedirect(
  session: { role?: string } | null,
  returnTo: string,
) {
  return redirect({
    href:
      session?.role === 'employer'
        ? '/employers/dashboard'
        : candidateVerifyEmailHref(returnTo),
  });
}
