/**
 * The Board API lists `reminderEmails` and `jobAlertEmails` only when a
 * request asks for them, so both preference calls must ask: without it the
 * Reminders and Job alerts switches quietly disappear from Settings.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mocks, context } = vi.hoisted(() => ({
  mocks: { retrieve: vi.fn(), update: vi.fn() },
  context: {
    authHeaders: { authorization: 'Bearer fixture' },
    boardAccessHeaders: {},
  },
}));
vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<typeof import('@tanstack/react-start')>()),
  createServerFn: () => {
    const chain = {
      validator: () => chain,
      middleware: () => chain,
      // The session and board-access middleware would supply this context.
      handler:
        <TData, TResult>(
          handler: (input: {
            data?: TData;
            context: typeof context;
          }) => TResult,
        ) =>
        (input: { data?: TData } = {}) =>
          handler({ ...input, context }),
    };
    return chain;
  },
}));
vi.mock('../lib/board', () => ({
  getBoard: () => ({
    me: {
      notificationPreferences: {
        retrieve: mocks.retrieve,
        update: mocks.update,
      },
    },
  }),
}));
vi.mock('../lib/session-middleware', () => ({ requireSessionMiddleware: {} }));
vi.mock('../lib/board-access-middleware', () => ({
  boardAccessMiddleware: {},
}));
vi.mock('./board-access', () => ({
  gatedRead: <T>(_context: typeof context, read: () => T) => read(),
}));
vi.mock('./me-verification', () => ({ requireVerifiedBoardUser: vi.fn() }));

beforeEach(() => {
  mocks.retrieve.mockReset().mockResolvedValue([]);
  mocks.update.mockReset().mockResolvedValue([]);
});

describe('notification preference calls', () => {
  it('ask the Board API to list reminderEmails and jobAlertEmails on read and on update', async () => {
    const { getNotificationPreferences, updateNotificationPreference } =
      await import('./settings');

    await getNotificationPreferences();
    await updateNotificationPreference({
      data: { channel: 'reminderEmails', subscribed: false },
    });

    expect(mocks.retrieve).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { include: 'reminderEmails,jobAlertEmails' },
      }),
    );
    expect(mocks.update).toHaveBeenCalledWith(
      { channel: 'reminderEmails', subscribed: false },
      expect.objectContaining({
        query: { include: 'reminderEmails,jobAlertEmails' },
      }),
    );
  });
});
