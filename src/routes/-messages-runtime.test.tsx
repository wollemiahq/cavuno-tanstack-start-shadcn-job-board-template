// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BlockedController,
  InboxController,
  messagesRuntimeDependencies,
  ThreadController,
  type MessagesRuntimeDependencies,
} from './-messages-runtime';

import { m } from '@/paraglide/messages';
import type {
  BlockedUser,
  Conversation,
  ConversationDetail,
  Message,
} from '@cavuno/board';

const getInbox = vi.fn<MessagesRuntimeDependencies['getInbox']>();
const markRead = vi.fn<MessagesRuntimeDependencies['markRead']>();
const unblockUser = vi.fn<MessagesRuntimeDependencies['unblockUser']>();
const useVisiblePoll = vi.fn<MessagesRuntimeDependencies['useVisiblePoll']>();
const dependencies: MessagesRuntimeDependencies = {
  ...messagesRuntimeDependencies,
  getInbox,
  markRead,
  unblockUser,
  useVisiblePoll,
};

const conversation: Conversation = {
  id: 'conversation-1',
  object: 'conversation',
  lastMessageAt: '2026-07-14T05:00:00.000Z',
  lastMessageSnippet: 'Latest reply',
  lastMessageAuthorBoardUserId: 'candidate-1',
  archivedAt: null,
  hasUnread: true,
  counterparty: {
    boardUserId: 'candidate-1',
    displayName: 'Hue Le',
    avatarUrl: null,
    companyName: null,
    handle: 'hue',
    companySlug: null,
    isConfidential: false,
    confidentialDisplayMode: 'anonymous',
    confidentialAgencyName: null,
  },
};

const blockedUser: BlockedUser = {
  id: 'block-1',
  object: 'blocked_user',
  boardUserId: 'candidate-1',
  displayName: 'Hue Le',
  avatarUrl: null,
  createdAt: '2026-07-14T00:00:00.000Z',
};

const detail: ConversationDetail = {
  ...conversation,
  viewerRole: 'employer',
  viewerLastReadMessageId: null,
};

afterEach(cleanup);

describe('messaging runtime failures', () => {
  it('loads forward history before marking the conversation read', async () => {
    let resolvePage!: (
      value: Awaited<
        ReturnType<MessagesRuntimeDependencies['getThreadMessages']>
      >,
    ) => void;
    const getThread = vi.fn<MessagesRuntimeDependencies['getThread']>();
    const getThreadMessages =
      vi.fn<MessagesRuntimeDependencies['getThreadMessages']>();
    getThreadMessages.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePage = resolve;
        }),
    );
    markRead.mockResolvedValue({
      object: 'read_receipt',
      markedAt: '2026-07-14T05:00:00.000Z',
    });
    render(
      <ThreadController
        initialConversation={detail}
        initialMessages={{
          object: 'list',
          url: '/messages',
          data: [],
          hasMore: true,
          nextCursor: 'page-two',
        }}
        initialBlockStatus={{ object: 'block_status', blocked: false }}
        onExit={vi.fn()}
        dependencies={{ ...dependencies, getThread, getThreadMessages }}
      />,
    );
    await waitFor(() =>
      expect(getThreadMessages).toHaveBeenCalledWith({
        data: { id: detail.id, cursor: 'page-two' },
      }),
    );
    expect(getThread).not.toHaveBeenCalled();
    expect(markRead).not.toHaveBeenCalled();
    resolvePage({
      object: 'list',
      url: '/messages',
      data: [],
      hasMore: false,
      nextCursor: null,
    });
    await waitFor(() =>
      expect(markRead).toHaveBeenCalledWith({ data: { id: detail.id } }),
    );
  });

  it('refreshes older edits and unsends as well as new replies in a paged thread', async () => {
    const history: Message[] = Array.from({ length: 201 }, (_, index) => ({
      id: `message-${index}`,
      object: 'message',
      conversationId: detail.id,
      authorBoardUserId: conversation.counterparty.boardUserId,
      recipientBoardUserId: 'viewer-1',
      author: { ...conversation.counterparty },
      body: `Reply ${index}`,
      sentAt: new Date(Date.UTC(2026, 6, 14, 0, index)).toISOString(),
      editedAt: null,
      deletedAt: null,
      readAt: null,
    }));
    const pageOfHistory = (cursor?: string) => {
      const start = Number(cursor ?? 0);
      const next = start + 200;
      return {
        object: 'list' as const,
        url: '/messages',
        data: history.slice(start, next),
        hasMore: next < history.length,
        nextCursor: next < history.length ? String(next) : null,
      };
    };
    const getThread = vi.fn<MessagesRuntimeDependencies['getThread']>();
    getThread.mockImplementation(async () => ({
      conversation: detail,
      messages: pageOfHistory(),
      blockStatus: { object: 'block_status', blocked: false },
    }));
    const getThreadMessages =
      vi.fn<MessagesRuntimeDependencies['getThreadMessages']>();
    getThreadMessages.mockImplementation(async ({ data }) =>
      pageOfHistory(data.cursor),
    );
    markRead.mockResolvedValue({
      object: 'read_receipt',
      markedAt: '2026-07-14T05:00:00.000Z',
    });
    render(
      <ThreadController
        initialConversation={detail}
        initialMessages={pageOfHistory()}
        initialBlockStatus={{ object: 'block_status', blocked: false }}
        onExit={vi.fn()}
        dependencies={{ ...dependencies, getThread, getThreadMessages }}
      />,
    );
    expect(await screen.findByText(history[200].body)).toBeVisible();
    await waitFor(() =>
      expect(markRead).toHaveBeenCalledWith({ data: { id: detail.id } }),
    );

    const oldBody = history[0].body;
    const unsentBody = history[1].body;
    history[0] = {
      ...history[0],
      body: 'Updated earlier reply',
      editedAt: '2026-07-14T05:00:00.000Z',
    };
    history[1] = {
      ...history[1],
      body: '',
      deletedAt: '2026-07-14T05:00:00.000Z',
    };
    history.push({
      ...history[200],
      id: 'new-reply',
      body: 'New reply after history loaded',
      sentAt: '2026-07-14T05:01:00.000Z',
    });
    await act(async () => {
      await useVisiblePoll.mock.calls.at(-1)?.[0]();
    });

    expect(screen.queryByText(oldBody)).toBeNull();
    expect(screen.queryByText(unsentBody)).toBeNull();
    expect(screen.getByText(history[0].body)).toBeVisible();
    expect(
      screen.getByText(m.messageBubble_messageDeletedText()),
    ).toBeVisible();
    expect(screen.getAllByText(history[201].body)).toHaveLength(1);
    expect(screen.getAllByText(history[200].body)).toHaveLength(1);
  });

  it('stops a pending history refresh when the thread is closed', async () => {
    let resolvePage!: (
      value: Awaited<ReturnType<MessagesRuntimeDependencies['getThread']>>,
    ) => void;
    const getThread = vi.fn<MessagesRuntimeDependencies['getThread']>();
    getThread.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePage = resolve;
        }),
    );
    markRead.mockResolvedValue({
      object: 'read_receipt',
      markedAt: '2026-07-14T05:00:00.000Z',
    });
    const view = render(
      <ThreadController
        initialConversation={detail}
        initialMessages={{
          object: 'list',
          url: '/messages',
          data: [],
          hasMore: false,
          nextCursor: null,
        }}
        initialBlockStatus={{ object: 'block_status', blocked: false }}
        onExit={vi.fn()}
        dependencies={{ ...dependencies, getThread }}
      />,
    );
    let refresh: void | Promise<void>;
    act(() => {
      refresh = useVisiblePoll.mock.calls.at(-1)?.[0]();
    });
    view.unmount();
    await act(async () => {
      resolvePage({
        conversation: detail,
        messages: {
          object: 'list',
          url: '/messages',
          data: [],
          hasMore: true,
          nextCursor: '200',
        },
        blockStatus: { object: 'block_status', blocked: false },
      });
      await refresh;
    });
    expect(getThread).toHaveBeenCalledTimes(1);
  });

  it('reconciles an authoritative inbox refresh after a conversation is archived', () => {
    const initial = {
      object: 'list' as const,
      url: '/conversations',
      data: [conversation],
      hasMore: false,
      nextCursor: null,
    };
    const view = render(
      <InboxController
        initial={initial}
        archived={false}
        onSelect={vi.fn()}
        dependencies={dependencies}
      />,
    );
    expect(
      screen.getByText(conversation.counterparty.displayName),
    ).toBeVisible();
    view.rerender(
      <InboxController
        initial={{ ...initial, data: [] }}
        archived={false}
        onSelect={vi.fn()}
        dependencies={dependencies}
      />,
    );
    expect(
      screen.queryByText(conversation.counterparty.displayName),
    ).toBeNull();
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('announces a failed inbox pagination request and leaves Load more available', async () => {
    getInbox.mockRejectedValue(new Error('Network failed'));

    render(
      <InboxController
        initial={{
          object: 'list',
          url: '/v1/me/conversations',
          data: [conversation],
          hasMore: true,
          nextCursor: 'next-page',
        }}
        archived={false}
        onSelect={vi.fn()}
        dependencies={dependencies}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: m.inboxList_loadMoreLabel(),
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      m.boardError_genericText(),
    );
    expect(screen.getByRole('alert')).toHaveAttribute('data-slot', 'alert');
    expect(
      screen.getByRole('button', {
        name: m.inboxList_loadMoreLabel(),
      }),
    ).toBeEnabled();
  });

  it('announces a failed unblock without removing the blocked user', async () => {
    unblockUser.mockRejectedValue(new Error('Network failed'));

    render(
      <BlockedController initial={[blockedUser]} dependencies={dependencies} />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: m.blockedList_unblockLabel(),
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      m.boardError_genericText(),
    );
    expect(screen.getByRole('alert')).toHaveAttribute('data-slot', 'alert');
    expect(screen.getByText('Hue Le')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: m.blockedList_unblockLabel(),
      }),
    ).toBeEnabled();
  });

  it('announces when a conversation could not be marked as read', async () => {
    markRead.mockRejectedValue(new Error('Mark read failed'));

    render(
      <ThreadController
        initialConversation={detail}
        initialMessages={{
          object: 'list',
          url: `/v1/me/conversations/${conversation.id}/messages`,
          data: [],
          hasMore: false,
          nextCursor: null,
        }}
        initialBlockStatus={{ object: 'block_status', blocked: false }}
        onExit={vi.fn()}
        dependencies={dependencies}
      />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      m.boardError_genericText(),
    );
  });

  it('keeps an open inbox and thread comfortably inside the API call budget', () => {
    markRead.mockResolvedValue({
      object: 'read_receipt',
      markedAt: '2026-07-14T05:00:00.000Z',
    });

    render(
      <InboxController
        initial={{
          object: 'list',
          url: '/v1/me/conversations',
          data: [conversation],
          hasMore: false,
          nextCursor: null,
        }}
        archived={false}
        onSelect={vi.fn()}
        dependencies={dependencies}
      />,
    );
    render(
      <ThreadController
        initialConversation={detail}
        initialMessages={{
          object: 'list',
          url: `/v1/me/conversations/${conversation.id}/messages`,
          data: [],
          hasMore: false,
          nextCursor: null,
        }}
        initialBlockStatus={{ object: 'block_status', blocked: false }}
        onExit={vi.fn()}
        dependencies={dependencies}
      />,
    );

    const [inboxPoll, threadPoll] = useVisiblePoll.mock.calls.map(
      (call) => call[1] ?? 4_000,
    );
    const unreadCallsPerMinute = 8;
    const inboxCallsPerMinute = (60_000 / inboxPoll) * 2;
    const threadCallsPerMinute = (60_000 / threadPoll) * 4;

    // Leave at least 60% of the per-board-user 100/minute allowance for
    // initial loads, read receipts, replies, and ordinary navigation.
    expect(
      unreadCallsPerMinute + inboxCallsPerMinute + threadCallsPerMinute,
    ).toBeLessThanOrEqual(40);
  });
});
