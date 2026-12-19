'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Link } from '@tanstack/react-router';
import { Search } from 'lucide-react';

import { m } from '../paraglide/messages';
import {
  mergeConversations,
  mergeMessages,
  type MessagesView,
} from './-messages-controller';

import { BlockedList } from '@/components/messages/blocked-list';
import { InboxList } from '@/components/messages/inbox-list';
import { ThreadView } from '@/components/messages/thread-view';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@/components/ui/input-group';
import { errorMessage } from '@/lib/message-error';
import { useVisiblePoll } from '@/lib/use-visible-poll';
import { cn } from '@/lib/utils';
import {
  archiveConversation,
  blockUser,
  editMessage,
  getInbox,
  getThread,
  markRead,
  reportMessage,
  sendReply,
  unarchiveConversation,
  unblockUser,
  unsendMessage,
} from '@/server/messaging';
import { getThreadMessages } from '@/server/messaging-thread';
import type {
  BlockStatus,
  BlockedUser,
  Conversation,
  ConversationDetail,
  ListEnvelope,
  Message,
} from '@cavuno/board';

export type MessagesRuntimeDependencies = {
  archiveConversation: typeof archiveConversation;
  blockUser: typeof blockUser;
  editMessage: typeof editMessage;
  getInbox: typeof getInbox;
  getThread: typeof getThread;
  getThreadMessages: typeof getThreadMessages;
  markRead: typeof markRead;
  reportMessage: typeof reportMessage;
  sendReply: typeof sendReply;
  unarchiveConversation: typeof unarchiveConversation;
  unblockUser: typeof unblockUser;
  unsendMessage: typeof unsendMessage;
  useVisiblePoll: typeof useVisiblePoll;
};

export const messagesRuntimeDependencies: MessagesRuntimeDependencies = {
  archiveConversation,
  blockUser,
  editMessage,
  getInbox,
  getThread,
  getThreadMessages,
  markRead,
  reportMessage,
  sendReply,
  unarchiveConversation,
  unblockUser,
  unsendMessage,
  useVisiblePoll,
};
const MESSAGING_POLL_INTERVAL_MS = 15_000;
type ThreadMessagePage = {
  nextCursor: string | null;
  hasMore: boolean;
};

export function InboxController({
  initial,
  archived,
  selectedConversationId,
  onSelect,
  query = '',
  dependencies = messagesRuntimeDependencies,
}: {
  initial: ListEnvelope<Conversation>;
  archived: boolean;
  selectedConversationId?: string;
  onSelect?: (conversationId: string) => void;
  query?: string;
  dependencies?: MessagesRuntimeDependencies;
}) {
  const [conversations, setConversations] = useState(initial.data);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [hasMore, setHasMore] = useState(initial.hasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    setConversations(initial.data);
    setNextCursor(initial.nextCursor);
    setHasMore(initial.hasMore);
  }, [initial]);

  dependencies.useVisiblePoll(
    () =>
      dependencies
        .getInbox({ data: { archived } })
        .then(({ conversations: page }) => {
          setConversations((current) => mergeConversations(current, page.data));
          setLoadError(null);
        })
        .catch((error) => setLoadError(errorMessage(error))),
    MESSAGING_POLL_INTERVAL_MS,
  );

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleConversations = normalizedQuery
    ? conversations.filter((conversation) => {
        const searchable = [
          conversation.counterparty.displayName,
          conversation.counterparty.companyName,
          conversation.lastMessageSnippet,
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase();
        return searchable.includes(normalizedQuery);
      })
    : conversations;

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const { conversations: page } = await dependencies.getInbox({
        data: { archived, cursor: nextCursor },
      });
      setConversations((current) => mergeConversations(current, page.data));
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <>
      {loadError ? (
        <Alert
          variant="destructive"
          className="rounded-none border-x-0 border-t-0"
        >
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : null}
      <InboxList
        conversations={visibleConversations}
        archived={archived}
        selectedConversationId={selectedConversationId}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={() => void loadMore()}
        onSelect={onSelect}
        emptyText={
          normalizedQuery ? m.messagesPage_noSearchResultsText() : undefined
        }
      />
    </>
  );
}

export function BlockedController({
  initial,
  query = '',
  dependencies = messagesRuntimeDependencies,
}: {
  initial: BlockedUser[];
  query?: string;
  dependencies?: MessagesRuntimeDependencies;
}) {
  const [users, setUsers] = useState(initial);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleUsers = normalizedQuery
    ? users.filter((user) =>
        user.displayName.toLocaleLowerCase().includes(normalizedQuery),
      )
    : users;

  const unblock = async (boardUserId: string) => {
    setPendingUserId(boardUserId);
    setActionError(null);
    try {
      await dependencies.unblockUser({ data: { boardUserId } });
      setUsers((current) =>
        current.filter((user) => user.boardUserId !== boardUserId),
      );
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setPendingUserId(null);
    }
  };

  return (
    <>
      {actionError ? (
        <Alert
          variant="destructive"
          className="rounded-none border-x-0 border-t-0"
        >
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}
      <BlockedList
        users={visibleUsers}
        pendingUserId={pendingUserId}
        onUnblock={(boardUserId) => void unblock(boardUserId)}
        emptyText={
          normalizedQuery ? m.messagesPage_noSearchResultsText() : undefined
        }
      />
    </>
  );
}

const MESSAGE_TABS: { view: MessagesView; label: () => string }[] = [
  { view: 'inbox', label: m.messagesPage_inboxTabLabel },
  { view: 'archived', label: m.messagesPage_archivedTabLabel },
  { view: 'blocked', label: m.messagesPage_blockedTabLabel },
];

type MessagesSidebarControllerProps = {
  view: MessagesView;
  initialInbox?: ListEnvelope<Conversation>;
  initialBlocked?: BlockedUser[];
  selectedConversationId?: string;
  onSelect?: (conversationId: string) => void;
  showTitle?: boolean;
  showTabs?: boolean;
  dependencies?: MessagesRuntimeDependencies;
};

export function MessagesSidebarController({
  view,
  initialInbox,
  initialBlocked,
  selectedConversationId,
  onSelect,
  showTitle = true,
  showTabs = true,
  dependencies = messagesRuntimeDependencies,
}: MessagesSidebarControllerProps) {
  const [query, setQuery] = useState('');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showTitle ? (
        <div className="border-border flex h-16 shrink-0 items-center border-b px-4">
          <h1 className="text-lg font-semibold">{m.messagesPage_title()}</h1>
        </div>
      ) : null}

      <div className="border-border shrink-0 border-b p-3">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={m.messagesPage_searchPlaceholder()}
            aria-label={m.messagesPage_searchPlaceholder()}
          />
        </InputGroup>
      </div>

      {showTabs ? (
        <nav
          aria-label={m.messagesPage_title()}
          className="border-border flex shrink-0 gap-1 overflow-x-auto border-b px-2"
          data-test="message-tabs"
        >
          {MESSAGE_TABS.map((tab) => (
            <Link
              key={tab.view}
              to="/messages"
              search={tab.view === 'inbox' ? {} : { view: tab.view }}
              className={cn(
                'border-b-2 px-3 py-2 text-sm',
                view === tab.view
                  ? 'border-primary text-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {tab.label()}
            </Link>
          ))}
        </nav>
      ) : null}

      {view === 'blocked' && initialBlocked ? (
        <BlockedController
          initial={initialBlocked}
          query={query}
          dependencies={dependencies}
        />
      ) : initialInbox ? (
        <InboxController
          key={view}
          initial={initialInbox}
          archived={view === 'archived'}
          selectedConversationId={selectedConversationId}
          onSelect={onSelect}
          query={query}
          dependencies={dependencies}
        />
      ) : null}
    </div>
  );
}

export function ThreadController({
  initialConversation,
  initialMessages,
  initialBlockStatus,
  companyHref,
  onBack,
  onClose,
  onExit,
  dependencies = messagesRuntimeDependencies,
}: {
  initialConversation: ConversationDetail;
  initialMessages: ListEnvelope<Message>;
  initialBlockStatus: BlockStatus;
  companyHref?: string;
  onBack?: () => void;
  onClose?: () => void;
  onExit: () => void;
  dependencies?: MessagesRuntimeDependencies;
}) {
  const [conversation, setConversation] = useState(initialConversation);
  const [messages, setMessages] = useState(initialMessages.data);
  const [blocked, setBlocked] = useState(initialBlockStatus.blocked);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [page, setPage] = useState<ThreadMessagePage>({
    nextCursor: initialMessages.nextCursor,
    hasMore: initialMessages.hasMore,
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const inFlight = useRef<symbol | null>(null);
  const latestMessageId = messages.at(-1)?.id;

  useEffect(
    () => () => {
      inFlight.current = null;
    },
    [],
  );

  const loadPage = useCallback(
    async (cursor?: string, refreshHistory = false) => {
      if (inFlight.current) return;
      const request = Symbol();
      inFlight.current = request;
      setLoadingMore(true);
      try {
        let currentCursor = cursor;
        const visited = new Set<string | undefined>();
        do {
          visited.add(currentCursor);
          let nextMessages: ListEnvelope<Message>;
          if (currentCursor !== undefined) {
            nextMessages = await dependencies.getThreadMessages({
              data: { id: initialConversation.id, cursor: currentCursor },
            });
            if (inFlight.current !== request) return;
          } else {
            const result = await dependencies.getThread({
              data: { id: initialConversation.id },
            });
            if (inFlight.current !== request) return;
            setConversation(result.conversation);
            setBlocked(result.blockStatus.blocked);
            nextMessages = result.messages;
          }
          const next = nextMessages.nextCursor;
          if (nextMessages.hasMore && (!next || visited.has(next)))
            throw new Error('Invalid message cursor');
          setMessages((current) => mergeMessages(current, nextMessages.data));
          setPage({ nextCursor: next, hasMore: nextMessages.hasMore });
          setSyncError(null);
          if (!refreshHistory || !nextMessages.hasMore) break;
          currentCursor = next ?? undefined;
        } while (currentCursor !== undefined);
      } catch (error) {
        if (inFlight.current === request) setSyncError(errorMessage(error));
        throw error;
      } finally {
        if (inFlight.current === request) {
          inFlight.current = null;
          setLoadingMore(false);
        }
      }
    },
    [dependencies, initialConversation.id],
  );
  // Earlier pages contain editable messages and unsend tombstones too.
  const refresh = () => loadPage(undefined, true);

  // Drain forward pages so oldest-first histories reach current replies.
  // A failed page stays available through the explicit retry control.
  useEffect(() => {
    if (page.hasMore && page.nextCursor)
      void loadPage(page.nextCursor).catch(() => {});
  }, [loadPage, page.hasMore, page.nextCursor]);

  dependencies.useVisiblePoll(
    () => refresh().catch(() => {}),
    MESSAGING_POLL_INTERVAL_MS,
  );

  useEffect(() => {
    if (page.hasMore || loadingMore || syncError) return;
    void dependencies
      .markRead({ data: { id: conversation.id } })
      .catch((error) => setSyncError(errorMessage(error)));
  }, [
    conversation.id,
    dependencies,
    latestMessageId,
    page.hasMore,
    loadingMore,
    syncError,
  ]);

  return (
    <ThreadView
      conversation={conversation}
      messages={messages}
      blocked={blocked}
      statusError={syncError}
      historyControl={
        page.hasMore ? (
          <Button
            variant="outline"
            disabled={loadingMore}
            onClick={() =>
              void loadPage(page.nextCursor ?? undefined).catch(() => {})
            }
          >
            {m.threadView_loadMoreMessagesLabel()}
          </Button>
        ) : null
      }
      companyHref={companyHref}
      onBack={onBack}
      onClose={onClose}
      onArchive={async () => {
        await dependencies.archiveConversation({
          data: { id: conversation.id },
        });
        onExit();
      }}
      onUnarchive={async () => {
        await dependencies.unarchiveConversation({
          data: { id: conversation.id },
        });
        setConversation((current) => ({ ...current, archivedAt: null }));
      }}
      onBlock={async () => {
        await dependencies.blockUser({
          data: { boardUserId: conversation.counterparty.boardUserId },
        });
        onExit();
      }}
      onUnblock={async () => {
        await dependencies.unblockUser({
          data: { boardUserId: conversation.counterparty.boardUserId },
        });
        setBlocked(false);
      }}
      onEditMessage={async (messageId, body) => {
        await dependencies.editMessage({
          data: { id: messageId, body: { body } },
        });
      }}
      onUnsendMessage={async (messageId) => {
        await dependencies.unsendMessage({ data: { id: messageId } });
      }}
      onReportMessage={async (messageId, reason) => {
        await dependencies.reportMessage({
          data: { id: messageId, body: { reason } },
        });
        setBlocked(true);
      }}
      onSend={async (body) => {
        const sent = await dependencies.sendReply({
          data: { id: conversation.id, body: { body } },
        });
        setMessages((current) => mergeMessages(current, [sent]));
      }}
      onRefresh={() => void refresh().catch(() => {})}
      onReported={onExit}
    />
  );
}
