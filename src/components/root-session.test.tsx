// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DATA_SOURCE_COOKIE } from '../lib/data-source';
import {
  defaultSelectedJobCache,
  selectedJobCacheKey,
} from '../lib/selected-job-cache';
import { SIGNED_IN_HINT_COOKIE } from '../lib/signed-in-hint';
import { EMPTY_GRANT } from '../server/talent-access';
import {
  EMPTY_ROOT_PREVIEW,
  RootSessionProvider,
  type RootSessionDependencies,
  useRootSession,
} from './root-session';

import type { BoardUser, CompanyMembership } from '@cavuno/board';

const verifiedUser = {
  id: 'user-1',
  object: 'board_user',
  role: 'employer',
  email: 'owner@acme.test',
  displayName: 'Ada Lovelace',
  emailVerified: true,
  hasPassword: true,
} satisfies BoardUser;

const membership = {
  id: 'membership-acme',
  object: 'company_membership',
  status: 'approved',
  role: 'owner',
  workEmail: 'owner@acme.test',
  workEmailVerifiedAt: '2026-07-14T00:00:00.000Z',
  company: {
    id: 'company-acme',
    name: 'Acme Ventures',
    slug: 'acme-ventures',
    website: 'acme.test',
    logoUrl: null,
    accountType: 'employer',
    agencyApprovalStatus: null,
    agencyClientPolicy: null,
  },
} satisfies CompanyMembership;

function Observer() {
  const session = useRootSession();
  return (
    <output data-testid="session">
      {JSON.stringify({
        userId: session.user?.id ?? null,
        companyIds: session.employerCompanies?.map(({ id }) => id) ?? null,
        ready: session.ready,
      })}
    </output>
  );
}

function createDependencies(
  overrides: Partial<RootSessionDependencies> = {},
): RootSessionDependencies {
  return {
    getSessionShell: vi.fn().mockResolvedValue({ user: null }),
    getEntitlements: vi.fn().mockResolvedValue({
      preview: EMPTY_ROOT_PREVIEW,
      hasGrant: false,
      talentAccess: EMPTY_GRANT,
    }),
    getCompanies: vi.fn().mockResolvedValue({ data: [] }),
    resolveHasAccessGrant: vi.fn().mockReturnValue(false),
    ...overrides,
  };
}

function createBootstrapDependencies(
  overrides: Partial<RootSessionDependencies> = {},
): RootSessionDependencies {
  return {
    getBootstrap: vi.fn().mockResolvedValue({
      user: null,
      avatarUrl: null,
      employerCompanies: null,
      hasGrant: false,
      talentAccess: EMPTY_GRANT,
      preview: EMPTY_ROOT_PREVIEW,
    }),
    resolveHasAccessGrant: vi.fn((paywall, hasGrant) => paywall && hasGrant),
    ...overrides,
  };
}

function renderSession(
  dependencies: RootSessionDependencies,
  previewAvailable = false,
) {
  return render(
    <RootSessionProvider
      candidatePaywall
      previewAvailable={previewAvailable}
      dependencies={dependencies}
    >
      <Observer />
    </RootSessionProvider>,
  );
}

afterEach(() => {
  cleanup();
  document.cookie = `${SIGNED_IN_HINT_COOKIE}=; Path=/; Max-Age=0`;
  document.cookie = `${DATA_SOURCE_COOKIE}=; Path=/; Max-Age=0`;
});

describe('RootSessionProvider (bootstrap fast path)', () => {
  it('skips session RPCs completely for anonymous production visitors', async () => {
    const dependencies = createBootstrapDependencies();
    renderSession(dependencies, false);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":null,"companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getBootstrap).not.toHaveBeenCalled();
  });

  it('calls getBootstrap once when the signed-in hint cookie is present', async () => {
    document.cookie = `${SIGNED_IN_HINT_COOKIE}=1; Path=/`;
    const dependencies = createBootstrapDependencies({
      getBootstrap: vi.fn().mockResolvedValue({
        user: verifiedUser,
        avatarUrl: 'https://cdn.example/avatar.png',
        employerCompanies: [membership],
        hasGrant: true,
        talentAccess: EMPTY_GRANT,
        preview: EMPTY_ROOT_PREVIEW,
      }),
    });
    renderSession(dependencies, false);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":"user-1","companyIds":["membership-acme"],"ready":true}',
      ),
    );
    expect(dependencies.getBootstrap).toHaveBeenCalledOnce();
  });

  it('calls getBootstrap when previewAvailable is true even without a hint cookie', async () => {
    const dependencies = createBootstrapDependencies();
    renderSession(dependencies, true);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":null,"companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getBootstrap).toHaveBeenCalledOnce();
  });

  it('calls getBootstrap when cavuno_data_source=demo cookie is set', async () => {
    document.cookie = `${DATA_SOURCE_COOKIE}=demo; Path=/`;
    const dependencies = createBootstrapDependencies();
    renderSession(dependencies, false);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":null,"companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getBootstrap).toHaveBeenCalledOnce();
  });

  it('clears the selected-job cache when clearSession runs', () => {
    const cacheKey = selectedJobCacheKey('user-1', 'first-job', true);
    defaultSelectedJobCache.write(cacheKey, {
      status: 'ready',
      companySummary: null,
      companyMembershipPlanName: null,
      applicationState: 'applied',
    });
    expect(defaultSelectedJobCache.read(cacheKey)).not.toBeNull();

    let triggerClear: (() => void) | undefined;
    function ClearTrigger() {
      const { clearSession } = useRootSession();
      triggerClear = clearSession;
      return null;
    }

    render(
      <RootSessionProvider
        candidatePaywall
        dependencies={createBootstrapDependencies()}
      >
        <ClearTrigger />
      </RootSessionProvider>,
    );

    act(() => triggerClear?.());
    expect(defaultSelectedJobCache.read(cacheKey)).toBeNull();
  });
});

describe('RootSessionProvider', () => {
  it('settles a guest shell without requesting employer companies', async () => {
    const dependencies = createDependencies();
    renderSession(dependencies);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":null,"companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getCompanies).not.toHaveBeenCalled();
    expect(dependencies.getEntitlements).toHaveBeenCalledOnce();
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
  ])('fails closed when the shell resolves %s', async (_label, shell) => {
    const dependencies = createDependencies({
      getSessionShell: vi.fn().mockResolvedValue(shell),
    });
    renderSession(dependencies);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":null,"companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getCompanies).not.toHaveBeenCalled();
    expect(dependencies.getEntitlements).not.toHaveBeenCalled();
  });

  it('fails closed when the shell request rejects', async () => {
    const dependencies = createDependencies({
      getSessionShell: vi.fn().mockRejectedValue(new Error('unavailable')),
    });
    renderSession(dependencies);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":null,"companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getEntitlements).not.toHaveBeenCalled();
  });

  it('loads companies for a verified user', async () => {
    const dependencies = createDependencies({
      getSessionShell: vi.fn().mockResolvedValue({ user: verifiedUser }),
      getCompanies: vi.fn().mockResolvedValue({ data: [membership] }),
    });
    renderSession(dependencies);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":"user-1","companyIds":["membership-acme"],"ready":true}',
      ),
    );
  });

  it('ignores a malformed company response', async () => {
    const dependencies = createDependencies({
      getSessionShell: vi.fn().mockResolvedValue({ user: verifiedUser }),
      getCompanies: vi.fn().mockResolvedValue(undefined),
    });
    renderSession(dependencies);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":"user-1","companyIds":null,"ready":true}',
      ),
    );
  });

  it('does not load companies for an unverified user', async () => {
    const dependencies = createDependencies({
      getSessionShell: vi.fn().mockResolvedValue({
        user: { ...verifiedUser, emailVerified: false },
      }),
    });
    renderSession(dependencies);

    await waitFor(() =>
      expect(screen.getByTestId('session')).toHaveTextContent(
        '{"userId":"user-1","companyIds":null,"ready":true}',
      ),
    );
    expect(dependencies.getCompanies).not.toHaveBeenCalled();
  });

  describe('refreshSession', () => {
    function RefreshProbe() {
      const session = useRootSession();
      return (
        <>
          <output data-testid="name">{session.user?.displayName ?? ''}</output>
          <output data-testid="refreshed">
            {JSON.stringify({
              emailVerified: session.user?.emailVerified ?? null,
              companyIds:
                session.employerCompanies?.map(({ id }) => id) ?? null,
              hasAccessGrant: session.hasAccessGrant,
            })}
          </output>
          <button
            type="button"
            onClick={() => {
              session.refreshSession().catch(() => {
                document.body.dataset.refreshFailed = 'true';
              });
            }}
          >
            refresh
          </button>
        </>
      );
    }

    function renderProbe(dependencies: RootSessionDependencies) {
      return render(
        <RootSessionProvider candidatePaywall dependencies={dependencies}>
          <RefreshProbe />
        </RootSessionProvider>,
      );
    }

    const unverifiedUser = { ...verifiedUser, emailVerified: false };

    afterEach(() => {
      delete document.body.dataset.refreshFailed;
    });

    it('replaces the user with the re-read one', async () => {
      const dependencies = createDependencies({
        getSessionShell: vi
          .fn()
          .mockResolvedValueOnce({ user: verifiedUser })
          .mockResolvedValueOnce({
            user: { ...verifiedUser, displayName: 'Grace Hopper' },
          }),
      });
      renderProbe(dependencies);
      await waitFor(() =>
        expect(screen.getByTestId('name')).toHaveTextContent('Ada Lovelace'),
      );

      await act(async () => screen.getByRole('button').click());

      await waitFor(() =>
        expect(screen.getByTestId('name')).toHaveTextContent('Grace Hopper'),
      );
      expect(document.body.dataset.refreshFailed).toBeUndefined();
    });

    it('loads companies and re-applies entitlements once the user is verified', async () => {
      const dependencies = createDependencies({
        getSessionShell: vi
          .fn()
          .mockResolvedValueOnce({ user: unverifiedUser })
          .mockResolvedValueOnce({ user: verifiedUser }),
        getCompanies: vi.fn().mockResolvedValue({ data: [membership] }),
        resolveHasAccessGrant: vi
          .fn()
          .mockReturnValueOnce(false)
          .mockReturnValueOnce(true),
      });
      renderProbe(dependencies);
      await waitFor(() =>
        expect(screen.getByTestId('refreshed')).toHaveTextContent(
          '{"emailVerified":false,"companyIds":null,"hasAccessGrant":false}',
        ),
      );
      expect(dependencies.getEntitlements).toHaveBeenCalledOnce();

      await act(async () => screen.getByRole('button').click());

      await waitFor(() =>
        expect(screen.getByTestId('refreshed')).toHaveTextContent(
          '{"emailVerified":true,"companyIds":["membership-acme"],"hasAccessGrant":true}',
        ),
      );
      expect(dependencies.getEntitlements).toHaveBeenCalledTimes(2);
      expect(document.body.dataset.refreshFailed).toBeUndefined();
    });

    it('keeps the user and rejects when the re-read has no user', async () => {
      const dependencies = createDependencies({
        getSessionShell: vi
          .fn()
          .mockResolvedValueOnce({ user: verifiedUser })
          .mockResolvedValueOnce({ user: null }),
      });
      renderProbe(dependencies);
      await waitFor(() =>
        expect(screen.getByTestId('name')).toHaveTextContent('Ada Lovelace'),
      );

      await act(async () => screen.getByRole('button').click());

      await waitFor(() =>
        expect(document.body.dataset.refreshFailed).toBe('true'),
      );
      expect(screen.getByTestId('name')).toHaveTextContent('Ada Lovelace');
    });

    it.each([
      [
        'companies',
        {
          getCompanies: vi
            .fn()
            .mockResolvedValueOnce({ data: [membership] })
            .mockRejectedValueOnce(new Error('unavailable')),
          getEntitlements: vi.fn().mockResolvedValue({
            preview: EMPTY_ROOT_PREVIEW,
            hasGrant: true,
            talentAccess: EMPTY_GRANT,
          }),
        },
      ],
      [
        'entitlements',
        {
          getCompanies: vi.fn().mockResolvedValue({ data: [membership] }),
          getEntitlements: vi
            .fn()
            .mockResolvedValueOnce({
              preview: EMPTY_ROOT_PREVIEW,
              hasGrant: true,
              talentAccess: EMPTY_GRANT,
            })
            .mockRejectedValueOnce(new Error('unavailable')),
        },
      ],
    ])(
      'keeps the current %s, applies the new user, and rejects when that read fails',
      async (_label, overrides) => {
        const dependencies = createDependencies({
          getSessionShell: vi
            .fn()
            .mockResolvedValueOnce({ user: verifiedUser })
            .mockResolvedValueOnce({
              user: { ...verifiedUser, displayName: 'Grace Hopper' },
            }),
          getCompanies: overrides.getCompanies,
          getEntitlements: overrides.getEntitlements,
          resolveHasAccessGrant: vi.fn().mockReturnValue(true),
        });
        renderProbe(dependencies);
        await waitFor(() =>
          expect(screen.getByTestId('refreshed')).toHaveTextContent(
            '{"emailVerified":true,"companyIds":["membership-acme"],"hasAccessGrant":true}',
          ),
        );

        await act(async () => screen.getByRole('button').click());

        await waitFor(() =>
          expect(document.body.dataset.refreshFailed).toBe('true'),
        );
        expect(screen.getByTestId('name')).toHaveTextContent('Grace Hopper');
        expect(screen.getByTestId('refreshed')).toHaveTextContent(
          '{"emailVerified":true,"companyIds":["membership-acme"],"hasAccessGrant":true}',
        );
      },
    );
  });

  it('stops the session chain after unmount', async () => {
    let resolveShell: ((value: { user: null }) => void) | undefined;
    const dependencies = createDependencies({
      getSessionShell: vi.fn().mockReturnValue(
        new Promise<{ user: null }>((resolve) => {
          resolveShell = resolve;
        }),
      ),
    });
    const view = renderSession(dependencies);

    view.unmount();
    await act(async () => resolveShell?.({ user: null }));

    expect(dependencies.getEntitlements).not.toHaveBeenCalled();
    expect(dependencies.getCompanies).not.toHaveBeenCalled();
  });
});
