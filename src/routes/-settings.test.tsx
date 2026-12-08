// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { BoardApiError, type Assistant } from '@cavuno/board';
import {
  RouterProvider,
  isRedirect,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SettingsPageView,
  createSettingsLoader,
  settingsRouteDependencies,
  type SettingsRouteDependencies,
} from './-settings';

import { localizePath } from '@/lib/localized-path';
import { m } from '@/paraglide/messages';

// The header's session: null unless a test signs someone in.
interface HeaderSession {
  user: { id: string } | null;
  ready: boolean;
}
const session = vi.hoisted((): HeaderSession => ({ user: null, ready: true }));
vi.mock('@/components/root-session', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/components/root-session')>();
  return {
    ...actual,
    useRootSession: () => ({
      ...actual.useRootSession(),
      user: session.user,
      ready: session.ready,
    }),
  };
});

const requestEmailChange =
  vi.fn<SettingsRouteDependencies['requestEmailChange']>();
const updatePassword = vi.fn<SettingsRouteDependencies['updatePassword']>();
const requestSetPassword =
  vi.fn<SettingsRouteDependencies['requestSetPassword']>();
const updateNotificationPreference =
  vi.fn<SettingsRouteDependencies['updateNotificationPreference']>();
const keepUnsubscribeLink =
  vi.fn<SettingsRouteDependencies['keepUnsubscribeLink']>();
const getUnsubscribeLinkChannel =
  vi.fn<SettingsRouteDependencies['getUnsubscribeLinkChannel']>();
const unsubscribeWithLink =
  vi.fn<SettingsRouteDependencies['unsubscribeWithLink']>();
const getNotificationPreferences =
  vi.fn<SettingsRouteDependencies['getNotificationPreferences']>();
const getConnectedAssistants =
  vi.fn<SettingsRouteDependencies['getConnectedAssistants']>();
const disconnectAssistant =
  vi.fn<SettingsRouteDependencies['disconnectAssistant']>();
const dependencies: SettingsRouteDependencies = {
  ...settingsRouteDependencies,
  getSeoBase: vi.fn().mockResolvedValue({ boardName: 'Acme Board' }),
  requestEmailChange,
  updatePassword,
  requestSetPassword,
  updateNotificationPreference,
  keepUnsubscribeLink,
  getUnsubscribeLinkChannel,
  unsubscribeWithLink,
  getNotificationPreferences,
  getConnectedAssistants,
  disconnectAssistant,
};

const LINK = '0123456789abcdef';

const EMAIL_LINK = {
  token: 'signed-token',
  boardUserId: 'candidate-1',
  channel: 'recommendedJobEmails' as const,
};

function settingsLoaderContext(
  deps: Parameters<ReturnType<typeof createSettingsLoader>>[0]['deps'],
) {
  const pathname = '/settings';
  return {
    abortController: new AbortController(),
    preload: false,
    params: {},
    deps,
    context: { origin: 'https://board.example' },
    location: {
      href: pathname,
      pathname,
      search: {},
      searchStr: '',
      state: { __TSR_index: 0 },
      hash: '',
      publicHref: pathname,
      external: false,
    },
    navigate: vi.fn(),
    parentMatchPromise: new Promise<never>(() => undefined),
    cause: 'enter' as const,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  session.user = null;
  session.ready = true;
});

const account = {
  id: 'user-1',
  object: 'board_user' as const,
  role: 'candidate' as const,
  email: 'ada@example.com',
  displayName: 'Ada',
  emailVerified: true,
  hasPassword: true,
};

async function renderSettings(
  overrides: {
    hasPassword?: boolean;
    role?: 'candidate' | 'employer';
    jobRecommendationsEnabled?: boolean;
    jobAlertsEnabled?: boolean;
    assistants?: Assistant[];
    preferences?: {
      object: 'notification_preference';
      channel:
        | 'messageEmails'
        | 'applicationEmails'
        | 'recommendedJobEmails'
        | 'reminderEmails'
        | 'jobAlertEmails';
      subscribed: boolean;
      waitlisted: boolean;
      updatedAt: number | null;
    }[];
  } = {},
) {
  await renderSettingsData(
    {
      mode: 'settings',
      preferences: overrides.preferences ?? [
        {
          object: 'notification_preference',
          channel: 'messageEmails',
          subscribed: true,
          waitlisted: false,
          updatedAt: null,
        },
        {
          object: 'notification_preference',
          channel: 'applicationEmails',
          subscribed: true,
          waitlisted: false,
          updatedAt: null,
        },
        {
          object: 'notification_preference',
          channel: 'recommendedJobEmails',
          subscribed: false,
          waitlisted: false,
          updatedAt: null,
        },
      ],
      consent: null,
      account: {
        ...account,
        hasPassword: overrides.hasPassword ?? true,
        role: overrides.role ?? account.role,
      },
      assistants: overrides.assistants ?? [],
      seo: { boardName: 'Acme Board' },
    },
    overrides.jobRecommendationsEnabled,
    overrides.jobAlertsEnabled,
  );
}

async function renderSettingsData(
  data: Parameters<typeof SettingsPageView>[0]['data'],
  jobRecommendationsEnabled = true,
  jobAlertsEnabled = true,
) {
  const rootRoute = createRootRoute();
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <SettingsPageView
        data={data}
        jobRecommendationsEnabled={jobRecommendationsEnabled}
        jobAlertsEnabled={jobAlertsEnabled}
        dependencies={dependencies}
      />
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
}

describe('settings unsubscribe recovery', () => {
  it('keeps the email link in a cookie and opens the page with only its key', async () => {
    keepUnsubscribeLink.mockResolvedValue(LINK);
    let error;
    try {
      await createSettingsLoader(dependencies)(
        settingsLoaderContext(EMAIL_LINK),
      );
    } catch (thrown) {
      error = thrown;
    }

    if (!isRedirect(error)) throw new Error('Expected a redirect');
    expect(error.options).toMatchObject({
      to: '/settings',
      search: { link: LINK },
    });
    expect(keepUnsubscribeLink).toHaveBeenCalledWith({ data: EMAIL_LINK });
    expect(unsubscribeWithLink).not.toHaveBeenCalled();
    expect(getNotificationPreferences).not.toHaveBeenCalled();
  });

  it('opening the link only reads, before auth; the click unsubscribes', async () => {
    getUnsubscribeLinkChannel.mockResolvedValue('recommendedJobEmails');
    const data = await createSettingsLoader(dependencies)(
      settingsLoaderContext({ link: LINK }),
    );
    expect(data).toMatchObject({
      mode: 'unsubscribe',
      channel: 'recommendedJobEmails',
      link: LINK,
      seo: { boardName: 'Acme Board' },
    });
    expect(unsubscribeWithLink).not.toHaveBeenCalled();
    expect(getNotificationPreferences).not.toHaveBeenCalled();

    unsubscribeWithLink.mockResolvedValue({ ok: true });
    await renderSettingsData({
      mode: 'unsubscribe',
      channel: 'recommendedJobEmails',
      link: LINK,
      seo: { boardName: 'Acme Board' },
    });
    const channel = m.settings_channelRecommendedJobs();
    expect(unsubscribeWithLink).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', {
        name: m.settings_unsubscribeCta({ channel }),
      }),
    );

    expect(
      within(await screen.findByRole('status')).getByRole('heading', {
        name: m.settings_unsubscribedHeading(),
      }),
    ).toBeInTheDocument();
    expect(unsubscribeWithLink).toHaveBeenCalledExactlyOnceWith({
      data: { link: LINK },
    });
  });

  it.each([
    ['its cookie expired', new Error('email_link_expired')],
    [
      'the API refused its token',
      new BoardApiError({
        status: 401,
        code: 'board_auth_invalid_token',
        message: 'Invalid or expired unsubscribe link',
        raw: undefined,
      }),
    ],
  ])('offers sign-in when the link fails because %s', async (_, failure) => {
    unsubscribeWithLink.mockRejectedValue(failure);
    await renderSettingsData({
      mode: 'unsubscribe',
      channel: 'messageEmails',
      link: LINK,
      seo: { boardName: 'Acme Board' },
    });
    const name = m.settings_unsubscribeCta({
      channel: m.settings_channelMessage(),
    });
    fireEvent.click(screen.getByRole('button', { name }));

    const alert = await screen.findByRole('alert');
    expect(
      within(alert).getByRole('heading', {
        name: m.settings_linkExpiredHeading(),
      }),
    ).toBeInTheDocument();
    expect(
      within(alert).getByRole('link', {
        name: m.settings_allEmailSettingsLink(),
      }),
    ).toBeInTheDocument();
  });

  it('keeps the button for another try when the API is briefly down', async () => {
    unsubscribeWithLink.mockRejectedValue(
      new BoardApiError({
        status: 503,
        code: 'service_unavailable',
        message: 'Try again',
        raw: undefined,
      }),
    );
    await renderSettingsData({
      mode: 'unsubscribe',
      channel: 'messageEmails',
      link: LINK,
      seo: { boardName: 'Acme Board' },
    });
    const name = m.settings_unsubscribeCta({
      channel: m.settings_channelMessage(),
    });
    fireEvent.click(screen.getByRole('button', { name }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      m.alertsManage_actionErrorText(),
    );
    expect(screen.getByRole('button', { name })).toBeEnabled();
    expect(
      screen.queryByRole('heading', { name: m.settings_linkExpiredHeading() }),
    ).toBeNull();
  });

  it('opens a malformed link on a key that is never kept', async () => {
    keepUnsubscribeLink.mockResolvedValue(null);
    let error;
    try {
      await createSettingsLoader(dependencies)(
        settingsLoaderContext({ ...EMAIL_LINK, token: 'bad;token' }),
      );
    } catch (thrown) {
      error = thrown;
    }

    if (!isRedirect(error)) throw new Error('Expected a redirect');
    expect(error.options.search).toEqual({ link: 'invalid' });
  });

  it('shows the expired-link page when nothing is kept under the key', async () => {
    getUnsubscribeLinkChannel.mockResolvedValue(null);
    await expect(
      createSettingsLoader(dependencies)(
        settingsLoaderContext({ link: 'invalid' }),
      ),
    ).resolves.toMatchObject({ mode: 'unsubscribe-failed' });
  });

  it('offers no sign-in button until it knows whether the recipient is signed in', async () => {
    session.ready = false;
    await renderSettingsData({
      mode: 'unsubscribe',
      channel: 'reminderEmails',
      link: LINK,
      seo: { boardName: 'Acme Board' },
    });

    expect(
      screen.queryByRole('link', { name: m.settings_allEmailSettingsLink() }),
    ).toBeNull();
    expect(
      screen.getByRole('button', {
        name: m.settings_unsubscribeCta({
          channel: m.settings_channelReminders(),
        }),
      }),
    ).toBeInTheDocument();
  });

  it('sends a signed-in recipient straight to their email settings', async () => {
    session.user = { id: 'candidate-1' };
    await renderSettingsData({
      mode: 'unsubscribe',
      channel: 'reminderEmails',
      link: LINK,
      seo: { boardName: 'Acme Board' },
    });

    expect(
      screen.getByRole('heading', {
        name: m.settings_unsubscribeTitle({
          channel: m.settings_channelReminders(),
        }),
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: m.settings_manageEmailSettingsLink() }),
    ).toHaveAttribute('href', '/settings');
    expect(
      screen.queryByRole('link', { name: m.settings_allEmailSettingsLink() }),
    ).toBeNull();
  });

  it('returns an expired-link recipient to settings after sign in', async () => {
    await renderSettingsData({ mode: 'unsubscribe-failed' });

    expect(
      screen.getByRole('link', { name: m.settings_allEmailSettingsLink() }),
    ).toHaveAttribute(
      'href',
      `/auth/sign-in?returnTo=${encodeURIComponent(localizePath('/settings'))}`,
    );
  });
});

describe('signed-in settings account cards', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('renders notifications, email, password, then danger zone', async () => {
    await renderSettings();

    const notifications = document.querySelector(
      '[data-test="notification-settings"]',
    );
    const email = document.querySelector('[data-test="settings-email-card"]');
    const password = document.querySelector(
      '[data-test="settings-password-card"]',
    );
    const danger = document.querySelector('[data-test="danger-zone"]');
    if (!notifications || !email || !password || !danger) {
      throw new Error('Expected every settings section to render');
    }

    expect(
      notifications.compareDocumentPosition(email) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      email.compareDocumentPosition(password) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      password.compareDocumentPosition(danger) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Sign-in and security' }),
    ).toBeNull();
  });

  it('shows the candidate-controlled recommendation email preference', async () => {
    await renderSettings();
    const checkbox = screen.getByRole('checkbox', {
      name: m.notificationSettings_recommendedJobEmailsTitle(),
    });
    expect(checkbox).not.toBeChecked();
    expect(document.getElementById('job-match-emails')).toContainElement(
      checkbox,
    );
  });

  it('shows the Reminders switch and skips a channel it has no label for', async () => {
    const pref = (channel: string, subscribed: boolean) => ({
      object: 'notification_preference' as const,
      channel,
      subscribed,
      waitlisted: false,
      updatedAt: null,
    });
    await renderSettings({
      // SAFETY: the third row is deliberately a channel outside the typed
      // union, as an API newer than this starter would send.
      preferences: [
        pref('messageEmails', true),
        pref('reminderEmails', false),
        // A channel the Board API adds after this starter was built.
        pref('futureEmails', true),
      ] as never,
    });

    expect(
      screen.getByRole('checkbox', {
        name: m.notificationSettings_reminderEmailsTitle(),
      }),
    ).not.toBeChecked();
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  });

  it('gives an employer the new-application channel without job-seeker emails', async () => {
    await renderSettings({ role: 'employer' });

    expect(
      screen.getByRole('checkbox', {
        name: m.notificationSettings_messageEmailsTitle(),
      }),
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', {
        name: m.notificationSettings_employerApplicationEmailsTitle(),
      }),
    ).toBeChecked();
    expect(
      screen.getByText(
        m.notificationSettings_employerApplicationEmailsDescription(),
      ),
    ).toBeInTheDocument();
    for (const name of [
      m.notificationSettings_applicationEmailsTitle(),
      m.notificationSettings_recommendedJobEmailsTitle(),
    ]) {
      expect(screen.queryByRole('checkbox', { name })).toBeNull();
    }
    expect(
      screen.queryByRole('link', {
        name: m.notificationSettings_jobAlertsLink(),
      }),
    ).toBeNull();
    expect(
      document.querySelector('[data-test="settings-email-card"]'),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-test="danger-zone"]'),
    ).toBeInTheDocument();
  });

  it('persists the recommendation preference immediately from settings', async () => {
    updateNotificationPreference.mockResolvedValue({
      object: 'list',
      url: '/v1/me/notification-preferences',
      count: 0,
      limit: 0,
      offset: 0,
      hasMore: false,
      nextCursor: null,
      data: [],
    });
    await renderSettings();
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: m.notificationSettings_recommendedJobEmailsTitle(),
      }),
    );
    await waitFor(() => {
      expect(updateNotificationPreference).toHaveBeenCalledWith({
        data: {
          channel: 'recommendedJobEmails',
          subscribed: true,
        },
      });
    });
  });

  const preferencesFor = (
    channels: readonly (
      | 'messageEmails'
      | 'recommendedJobEmails'
      | 'reminderEmails'
      | 'jobAlertEmails'
    )[],
  ) =>
    channels.map((channel) => ({
      object: 'notification_preference' as const,
      channel,
      // Job alerts turned off, so a row reading another switch fails.
      subscribed: channel !== 'jobAlertEmails',
      waitlisted: false,
      updatedAt: null,
    }));

  it('puts the Job alerts switch and its alerts link between Job matches and Reminders', async () => {
    updateNotificationPreference.mockResolvedValue({
      object: 'list',
      url: '/v1/me/notification-preferences',
      count: 0,
      limit: 0,
      offset: 0,
      hasMore: false,
      nextCursor: null,
      data: [],
    });
    // The Board API lists Job alerts last.
    await renderSettings({
      preferences: preferencesFor([
        'messageEmails',
        'recommendedJobEmails',
        'reminderEmails',
        'jobAlertEmails',
      ]),
    });

    const rows = [
      ...document.querySelectorAll('[data-test="notification-settings"] li'),
    ];
    expect(rows.map((row) => row.id)).toEqual([
      '',
      'job-match-emails',
      'job-alerts',
      '',
    ]);
    expect(
      screen.getByRole('link', {
        name: m.notificationSettings_jobAlertsLink(),
      }),
    ).toHaveAttribute('href', '/me/alerts');
    const toggle = screen.getByRole('checkbox', {
      name: m.accountShell_jobAlertsNav(),
    });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(updateNotificationPreference).toHaveBeenCalledWith({
        data: { channel: 'jobAlertEmails', subscribed: true },
      });
    });
  });

  it('shows no Job alerts row to someone without an alert', async () => {
    await renderSettings();

    expect(
      screen.queryByRole('checkbox', { name: m.accountShell_jobAlertsNav() }),
    ).toBeNull();
  });

  it('hides Job matches and Job alerts when the board has them off', async () => {
    await renderSettings({
      jobRecommendationsEnabled: false,
      jobAlertsEnabled: false,
      preferences: preferencesFor([
        'messageEmails',
        'recommendedJobEmails',
        'reminderEmails',
        'jobAlertEmails',
      ]),
    });

    for (const name of [
      m.notificationSettings_recommendedJobEmailsTitle(),
      m.accountShell_jobAlertsNav(),
    ]) {
      expect(screen.queryByRole('checkbox', { name })).toBeNull();
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  });

  it('requests an email change and swaps to the pending notice', async () => {
    requestEmailChange.mockResolvedValue({ ok: true });
    await renderSettings();

    fireEvent.change(screen.getByLabelText(m.settingsEmail_title()), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: m.settingsEmail_submitLabel() }),
    );

    expect(
      await screen.findByText(
        m.settingsEmail_pendingBody({ email: 'new@example.com' }),
      ),
    ).toBeInTheDocument();
    expect(requestEmailChange).toHaveBeenCalledWith({
      data: { email: 'new@example.com' },
    });
  });

  it('renders email_taken and same_email inline', async () => {
    requestEmailChange.mockResolvedValue({
      ok: false,
      code: 'email_taken',
      message: 'taken',
    });
    await renderSettings();

    fireEvent.change(screen.getByLabelText(m.settingsEmail_title()), {
      target: { value: 'taken@example.com' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: m.settingsEmail_submitLabel() }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      m.settingsEmail_takenError(),
    );

    // The input is prefilled with the current address and the submit
    // button disables while the value is unchanged, so same_email can no
    // longer be triggered from the UI (the server backstop remains).
    fireEvent.change(screen.getByLabelText(m.settingsEmail_title()), {
      target: { value: 'ada@example.com' },
    });
    expect(
      screen.getByRole('button', { name: m.settingsEmail_submitLabel() }),
    ).toBeDisabled();
  });

  it('updates a password and surfaces invalid_current_password inline', async () => {
    updatePassword.mockResolvedValue({
      ok: false,
      code: 'invalid_current_password',
      message: 'wrong',
    });
    await renderSettings();

    fireEvent.change(screen.getByLabelText(m.settingsPassword_currentLabel()), {
      target: { value: 'oldpass99' },
    });
    fireEvent.change(screen.getByLabelText(m.settingsPassword_newLabel()), {
      target: { value: 'newpass99' },
    });
    fireEvent.change(screen.getByLabelText(m.settingsPassword_confirmLabel()), {
      target: { value: 'newpass99' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: m.settingsPassword_submitLabel() }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      m.settingsPassword_invalidCurrentError(),
    );
    expect(updatePassword).toHaveBeenCalledWith({
      data: { currentPassword: 'oldpass99', newPassword: 'newpass99' },
    });
  });

  it('sends a set-password email for passwordless accounts', async () => {
    requestSetPassword.mockResolvedValue({ ok: true });
    await renderSettings({ hasPassword: false });

    expect(
      document.querySelector('[data-test="settings-password-card"]'),
    ).toHaveAttribute('data-mode', 'set-password');
    fireEvent.click(
      screen.getByRole('button', { name: m.settingsPassword_setSubmitLabel() }),
    );

    await waitFor(() => {
      expect(requestSetPassword).toHaveBeenCalledWith({
        data: { email: 'ada@example.com' },
      });
    });
    expect(
      await screen.findByText(m.settingsPassword_checkInbox()),
    ).toBeInTheDocument();
  });
});

describe('signed-in settings connected assistants', () => {
  const claude: Assistant = {
    id: 'assistant-1',
    object: 'assistant',
    name: 'Claude',
    host: 'claude.ai',
    scopes: ['candidate'],
    connectedAt: '2026-10-02T09:00:00.000Z',
    lastUsedAt: '2026-11-18T09:00:00.000Z',
  };
  const local: Assistant = {
    id: 'assistant-2',
    object: 'assistant',
    name: 'Local agent',
    host: null,
    scopes: ['profile.read', 'jobs.publish', 'future.scope'],
    connectedAt: '2026-09-01T09:00:00.000Z',
    lastUsedAt: '2026-09-03T09:00:00.000Z',
  };
  const card = () =>
    document.querySelector<HTMLElement>(
      '[data-test="settings-assistants-card"]',
    );
  const disconnectButton = (name: string) =>
    screen.getByRole('button', {
      name: m.settingsAssistants_disconnectAriaLabel({ name }),
    });

  it('lists each assistant with its website and dates, before the danger zone', async () => {
    await renderSettings({ assistants: [claude, local] });

    const assistants = card();
    const danger = document.querySelector('[data-test="danger-zone"]');
    if (!assistants || !danger) throw new Error('Expected both cards');
    expect(
      assistants.compareDocumentPosition(danger) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const view = within(assistants);
    expect(
      view.getByRole('heading', { name: m.settingsAssistants_title() }),
    ).toBeInTheDocument();
    const rows = Array.from(assistants.querySelector('ul')?.children ?? []);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(claude.name);
    expect(rows[0]).toHaveTextContent('claude.ai');
    // Formatting is the SDK's to pin; here, both dates are shown, not raw.
    expect(rows[0].querySelector('p')).not.toBeNull();
    expect(rows[0]).not.toHaveTextContent(claude.connectedAt);
    expect(rows[0]).not.toHaveTextContent(claude.lastUsedAt);
    expect(rows[1]).toHaveTextContent(local.name);
    expect(rows[1].querySelector('[data-slot="item-description"]')).toBeNull();
  });

  it('shows what each assistant was allowed to do, in the board’s words', async () => {
    await renderSettings({ assistants: [claude, local] });

    const [umbrella, fine] = within(card()!).getAllByRole('list', {
      name: m.settingsAssistants_scopesLabel(),
    });
    expect(
      within(umbrella!)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([m.mcpScope_candidateLabel()]);
    // A scope this site doesn't know yet is shown by its ID.
    expect(
      within(fine!)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      m.mcpScope_profileReadLabel(),
      m.mcpScope_jobsPublishLabel(),
      'future.scope',
    ]);
  });

  it('is absent when no assistant is connected', async () => {
    await renderSettings({ assistants: [] });

    expect(card()).toBeNull();
    expect(
      screen.queryByRole('heading', { name: m.settingsAssistants_title() }),
    ).toBeNull();
  });

  it('disconnects through the server function and removes the row', async () => {
    disconnectAssistant.mockResolvedValue({ ok: true });
    await renderSettings({ assistants: [claude, local] });

    fireEvent.click(disconnectButton(claude.name));

    await waitFor(() => {
      expect(screen.queryByText(claude.name)).toBeNull();
    });
    expect(disconnectAssistant).toHaveBeenCalledExactlyOnceWith({
      data: { assistantId: claude.id },
    });
    expect(screen.getByText(local.name)).toBeInTheDocument();
    expect(getConnectedAssistants).not.toHaveBeenCalled();
  });

  it('treats an assistant that is already gone as removed', async () => {
    disconnectAssistant.mockResolvedValue({
      ok: false,
      code: 'assistant_not_found',
      message: 'Assistant not found',
    });
    await renderSettings({ assistants: [claude] });

    fireEvent.click(disconnectButton(claude.name));

    await waitFor(() => {
      expect(card()).toBeNull();
    });
  });

  it('still loads the page when the assistants read fails', async () => {
    getConnectedAssistants.mockRejectedValue(new Error('Board API 503'));
    const loader = createSettingsLoader({
      ...dependencies,
      getNotificationPreferences: vi.fn().mockResolvedValue({ data: [] }),
      getMarketingConsent: vi.fn().mockResolvedValue(null),
      getSettingsAccount: vi.fn().mockResolvedValue(account),
    });

    await expect(loader(settingsLoaderContext({}))).resolves.toMatchObject({
      mode: 'settings',
      assistants: [],
    });
  });

  it('keeps the row when the disconnect fails', async () => {
    disconnectAssistant.mockResolvedValue({
      ok: false,
      code: 'rate_limited',
      message: 'Too many requests',
    });
    await renderSettings({ assistants: [claude] });

    fireEvent.click(disconnectButton(claude.name));

    await waitFor(() => {
      expect(disconnectButton(claude.name)).toBeEnabled();
    });
    expect(screen.getByText(claude.name)).toBeInTheDocument();
  });
});
