'use client';

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { parseDataSourceCookie } from '../lib/data-source';
import { clearSelectedJobCache } from '../lib/selected-job-cache';
import { clearSelectedTalentCache } from '../lib/selected-talent-cache';
import { hasSignedInHintCookie } from '../lib/signed-in-hint';
import {
  EMPTY_GRANT,
  type TalentAccessGrant,
} from '../lib/talent-access-empty';
import {
  getRootSessionBootstrap,
  resolveRootHasAccessGrant,
  type getRootSessionEntitlements,
  type getRootSessionShellData,
} from '../server/root-shell';

import type { listCompanies } from '../server/employers';
import type { BoardUser, CompanyMembership } from '@cavuno/board';

const EMPTY_TALENT_ACCESS: TalentAccessGrant = EMPTY_GRANT;

type RootPreview = Awaited<
  ReturnType<typeof getRootSessionEntitlements>
>['preview'];

/** Default preview shape while session shell has not resolved yet. */
export const EMPTY_ROOT_PREVIEW: RootPreview = {
  capability: {
    canPreview: false,
    reason: 'not-sandbox',
  },
  personas: [],
  activePersonaId: null,
  demoConfigured: false,
  demoBoardPrivate: false,
  dataSource: 'board',
  devToolsEnabled: false,
};

export type RootSessionValue = {
  user: BoardUser | null;
  /** The viewer's profile photo, for the account button. */
  avatarUrl: string | null;
  employerCompanies: CompanyMembership[] | null;
  hasAccessGrant: boolean;
  talentAccess: TalentAccessGrant;
  preview:
    | typeof EMPTY_ROOT_PREVIEW
    | Awaited<ReturnType<typeof getRootSessionEntitlements>>['preview'];
  /** True after the first client session check settles (success, skip, or failure). */
  ready: boolean;
};

type RootSessionCoreValue = Omit<RootSessionValue, 'ready'>;

type RootSessionCoreContextValue = RootSessionCoreValue & {
  clearSession: () => void;
  /**
   * Re-reads everything this provider holds (user, employer memberships,
   * entitlements) after a write that changes it: name, avatar, email
   * verification, company create/claim/cancel. `router.invalidate()` re-runs
   * loaders but not this provider, so without it the header, messages dock,
   * save gates and `/matches` keep the session as it was at first paint.
   * Rejects when any read fails; slices that did resolve are still applied.
   */
  refreshSession: () => Promise<void>;
};

type RootSessionContextValue = RootSessionCoreContextValue & {
  /** True after the first client session check settles (success, skip, or failure). */
  ready: boolean;
};

export interface RootSessionDependencies {
  getBootstrap?: () => Promise<
    Awaited<ReturnType<typeof getRootSessionBootstrap>>
  >;
  getSessionShell?: () => Promise<
    Awaited<ReturnType<typeof getRootSessionShellData>>
  >;
  getEntitlements?: () => Promise<
    Awaited<ReturnType<typeof getRootSessionEntitlements>>
  >;
  getCompanies?: () => Promise<Awaited<ReturnType<typeof listCompanies>>>;
  resolveHasAccessGrant: (
    candidatePaywall: boolean,
    hasGrant: boolean,
  ) => boolean;
  shouldBootstrap?: (previewAvailable: boolean) => boolean;
}

function defaultShouldBootstrap(previewAvailable: boolean): boolean {
  if (previewAvailable) return true;
  const cookie = globalThis.document?.cookie ?? '';
  return (
    hasSignedInHintCookie(cookie) || parseDataSourceCookie(cookie) === 'demo'
  );
}

const rootSessionDependencies: RootSessionDependencies = {
  getBootstrap: getRootSessionBootstrap,
  resolveHasAccessGrant: resolveRootHasAccessGrant,
  shouldBootstrap: defaultShouldBootstrap,
};

const RootSessionCoreContext = createContext<RootSessionCoreContextValue>({
  user: null,
  avatarUrl: null,
  employerCompanies: null,
  hasAccessGrant: false,
  talentAccess: EMPTY_TALENT_ACCESS,
  preview: EMPTY_ROOT_PREVIEW,
  clearSession: () => undefined,
  refreshSession: async () => undefined,
});

const RootSessionReadyContext = createContext<boolean>(false);

/** Validates a company list response; throws on a malformed one. */
function employerCompaniesFrom(
  result: Awaited<ReturnType<typeof listCompanies>>,
): CompanyMembership[] {
  if (!result || !Array.isArray(result.data)) {
    throw new TypeError('Invalid employer companies response');
  }
  return result.data;
}

/**
 * Loads signed-in chrome (user, avatar, employer memberships, paywall grant,
 * preview toolbar) after first paint. Public SSR never waits on these.
 *
 * Anonymous production visitors (no `cavuno_signed_in=1` hint cookie, no demo
 * data-source cookie, and `!previewAvailable`) settle immediately with zero
 * `/_serverFn` calls. Signed-in or preview visitors collapse all session reads
 * into a single `getRootSessionBootstrap` RPC.
 */
export function RootSessionProvider({
  candidatePaywall,
  previewAvailable = false,
  children,
  dependencies = rootSessionDependencies,
}: {
  candidatePaywall: boolean;
  previewAvailable?: boolean;
  children: ReactNode;
  dependencies?: RootSessionDependencies;
}) {
  const [session, setSession] = useState<RootSessionCoreValue>({
    user: null,
    avatarUrl: null,
    employerCompanies: null,
    hasAccessGrant: false,
    talentAccess: EMPTY_TALENT_ACCESS,
    preview: EMPTY_ROOT_PREVIEW,
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    if (dependencies.getBootstrap) {
      const shouldFetch = (
        dependencies.shouldBootstrap ?? defaultShouldBootstrap
      )(previewAvailable);
      if (!shouldFetch) {
        startTransition(() => {
          setReady(true);
        });
        return;
      }

      void dependencies
        .getBootstrap()
        .then((data) => {
          if (cancelled) return;
          if (!data || !('user' in data)) {
            throw new TypeError('Invalid root session bootstrap response');
          }
          const hasAccessGrant = dependencies.resolveHasAccessGrant(
            candidatePaywall,
            Boolean(data.hasGrant),
          );
          startTransition(() => {
            setSession({
              user: data.user,
              avatarUrl: data.avatarUrl ?? null,
              employerCompanies: Array.isArray(data.employerCompanies)
                ? data.employerCompanies
                : null,
              hasAccessGrant,
              talentAccess: data.talentAccess ?? EMPTY_TALENT_ACCESS,
              preview: data.preview ?? EMPTY_ROOT_PREVIEW,
            });
            setReady(true);
          });
        })
        .catch(() => {
          if (cancelled) return;
          startTransition(() => {
            setReady(true);
          });
        });

      return () => {
        cancelled = true;
      };
    }

    const { getSessionShell, getCompanies, getEntitlements } = dependencies;
    if (!getSessionShell || !getEntitlements || !getCompanies) {
      startTransition(() => {
        setReady(true);
      });
      return;
    }

    void getSessionShell()
      .then((data) => {
        if (cancelled) return;
        if (!data || !('user' in data)) {
          throw new TypeError('Invalid root session shell response');
        }
        const user = data.user;
        const avatarUrl = data.avatarUrl ?? null;
        startTransition(() => {
          setSession((current) => ({
            ...current,
            user,
            avatarUrl,
          }));
          setReady(true);
        });
        if (user?.emailVerified) {
          void getCompanies()
            .then((result) => {
              if (cancelled) return;
              const employerCompanies = employerCompaniesFrom(result);
              startTransition(() => {
                setSession((current) => ({
                  ...current,
                  employerCompanies,
                }));
              });
            })
            .catch(() => undefined);
        }
        return getEntitlements();
      })
      .then((data) => {
        if (cancelled || !data) return;
        const hasAccessGrant = dependencies.resolveHasAccessGrant(
          candidatePaywall,
          data.hasGrant,
        );
        const talentAccess = data.talentAccess;
        const preview = data.preview;
        startTransition(() => {
          setSession((current) => ({
            ...current,
            hasAccessGrant,
            talentAccess,
            preview,
          }));
        });
      })
      .catch(() => {
        if (cancelled) return;
        startTransition(() => {
          setReady(true);
        });
      });
    return () => {
      cancelled = true;
    };
  }, [candidatePaywall, dependencies, previewAvailable]);

  const clearSession = useCallback(() => {
    clearSelectedJobCache();
    clearSelectedTalentCache();
    setSession((current) => ({
      ...current,
      user: null,
      avatarUrl: null,
      employerCompanies: null,
      hasAccessGrant: false,
      talentAccess: EMPTY_TALENT_ACCESS,
    }));
  }, []);

  const refreshSession = useCallback(async () => {
    clearSelectedTalentCache();
    if (dependencies.getBootstrap) {
      const data = await dependencies.getBootstrap();
      // Only called after a signed-in write succeeded, so a missing user is a
      // failed read, not a sign-out: keep the current session and report it.
      if (!data?.user) throw new Error('Session user refresh failed');
      const hasAccessGrant = dependencies.resolveHasAccessGrant(
        candidatePaywall,
        Boolean(data.hasGrant),
      );
      clearSelectedTalentCache();
      setSession((current) => ({
        ...current,
        user: data.user,
        avatarUrl: data.avatarUrl ?? null,
        employerCompanies: Array.isArray(data.employerCompanies)
          ? data.employerCompanies
          : current.employerCompanies,
        hasAccessGrant,
        talentAccess: data.talentAccess ?? current.talentAccess,
        preview: data.preview ?? current.preview,
      }));
      setReady(true);
      return;
    }

    const { getSessionShell, getCompanies, getEntitlements } = dependencies;
    if (!getSessionShell || !getCompanies || !getEntitlements) {
      throw new Error('Session user refresh failed');
    }
    const data = await getSessionShell();
    // Only called after a signed-in write succeeded, so a missing user is a
    // failed read, not a sign-out: keep the current session and report it.
    if (!data?.user) throw new Error('Session user refresh failed');
    const user = data.user;
    const avatarUrl = data.avatarUrl ?? null;
    setSession((current) => ({ ...current, user, avatarUrl }));
    // Same gate as the mount chain: memberships are only readable once the
    // email is verified. A failed slice keeps its current value.
    const [companies, entitlements] = await Promise.allSettled([
      user.emailVerified
        ? getCompanies().then(employerCompaniesFrom)
        : Promise.resolve(null),
      getEntitlements().then((result) => {
        if (!result) throw new TypeError('Invalid entitlements response');
        return result;
      }),
    ]);
    const refreshed: Partial<RootSessionValue> = {};
    if (companies.status === 'fulfilled') {
      refreshed.employerCompanies = companies.value;
    }
    if (entitlements.status === 'fulfilled') {
      refreshed.hasAccessGrant = dependencies.resolveHasAccessGrant(
        candidatePaywall,
        entitlements.value.hasGrant,
      );
      refreshed.talentAccess = entitlements.value.talentAccess;
      refreshed.preview = entitlements.value.preview;
    }
    setSession((current) => ({ ...current, ...refreshed }));
    if (companies.status === 'rejected' || entitlements.status === 'rejected') {
      throw new Error('Session refresh failed');
    }
  }, [candidatePaywall, dependencies]);

  const coreValue = useMemo(
    () => ({ ...session, clearSession, refreshSession }),
    [clearSession, refreshSession, session],
  );

  return (
    <RootSessionCoreContext.Provider value={coreValue}>
      <RootSessionReadyContext.Provider value={ready}>
        {children}
      </RootSessionReadyContext.Provider>
    </RootSessionCoreContext.Provider>
  );
}

/**
 * Session state without subscribing to the `ready` flag, so shell components
 * like `RootChrome` do not re-render when an anonymous visitor settles on mount.
 */
export function useRootSessionCore(): RootSessionCoreContextValue {
  return useContext(RootSessionCoreContext);
}

export function useRootSession(): RootSessionContextValue {
  const core = useContext(RootSessionCoreContext);
  const ready = useContext(RootSessionReadyContext);
  return useMemo(() => ({ ...core, ready }), [core, ready]);
}
