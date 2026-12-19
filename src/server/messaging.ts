/**
 * Authenticated server functions — the `/messages` surface (board-to-board
 * messaging. Transport is polled REST: the routes poll
 * the read fns on an interval (see `use-visible-poll`), the API stays
 * stateless. Auth is enforced here per function via the session middleware,
 * plus the board-access grant so a password-protected board answers.
 *
 * Reads are `gatedRead`-wrapped (a walled board redirects to `/password`).
 * Writes are merge-only (the grant is already established by page load) and
 * verify-gated (only a verified board user may send).
 */
import { isBoardApiError } from '@cavuno/board';
import { createServerFn } from '@tanstack/react-start';

import { getBoard } from '../lib/board';
import {
  boardAccessMiddleware,
  type BoardAccessContext,
} from '../lib/board-access-middleware';
import {
  requireSessionMiddleware,
  type SessionContext,
} from '../lib/session-middleware';
import { gatedRead } from './board-access';
import { requireVerifiedBoardUser } from './me-verification';

import type {
  BlockUserBody,
  EditMessageBody,
  ReplyBody,
  ReportBody,
  StartConversationBody,
} from '@cavuno/board';

/** Bearer + board-access grant for one gated `/me/*` call. */
function authedHeaders(context: SessionContext & BoardAccessContext) {
  return { ...context.authHeaders, ...context.boardAccessHeaders };
}

// ── Reads (polled) ───────────────────────────────────────────────────────

/** The inbox (or archived view) — one page of conversations. Unread is polled
 * separately by the nav badge (`getUnreadCount`), so it's not fetched here. */
export const getInbox = createServerFn({ method: 'GET' })
  .validator(
    (input: { archived?: boolean; cursor?: string } | undefined) => input,
  )
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (access) => {
      const headers = { ...context.authHeaders, ...access };
      await requireVerifiedBoardUser(headers);
      const conversations = await getBoard().me.conversations.list(
        { archived: data?.archived, cursor: data?.cursor, limit: 20 },
        { headers },
      );
      return { conversations };
    }),
  );

/** Just the unread count — polled by the nav badge without the list payload. */
export const getUnreadCount = createServerFn({ method: 'GET' })
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(({ context }) =>
    gatedRead(context, async (access) => {
      const headers = { ...context.authHeaders, ...access };
      await requireVerifiedBoardUser(headers);
      return getBoard().me.conversations.unreadCount({ headers });
    }),
  );

/** The users the viewer has blocked. */
export const getBlocked = createServerFn({ method: 'GET' })
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(({ context }) =>
    gatedRead(context, async (access) => {
      const headers = { ...context.authHeaders, ...access };
      await requireVerifiedBoardUser(headers);
      return getBoard().me.blocks.list({ headers });
    }),
  );

/** One thread: the conversation header, its messages, and the block status. */
export const getThread = createServerFn({ method: 'GET' })
  .validator((input: { id: string; cursor?: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (access) => {
      const board = getBoard();
      const headers = { ...context.authHeaders, ...access };
      await requireVerifiedBoardUser(headers);
      // listMessages only needs the conversation id, so start it alongside
      // conversations.retrieve instead of waiting a full RTT behind it.
      const messagesP = board.me.conversations.listMessages(
        data.id,
        { limit: 200, cursor: data.cursor },
        { headers },
      );
      messagesP.catch(() => undefined);
      const conversation = await board.me.conversations.retrieve(data.id, {
        headers,
      });
      const [messages, blockStatus] = await Promise.all([
        messagesP,
        board.me.blocks.status(conversation.counterparty.boardUserId, {
          headers,
        }),
      ]);
      return { conversation, messages, blockStatus };
    }),
  );

// ── Writes (merge-only, verify-gated) ──────────────────────────────────────

export const sendReply = createServerFn({ method: 'POST' })
  .validator((input: { id: string; body: ReplyBody }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.conversations.reply(data.id, data.body, { headers });
  });

export const startConversation = createServerFn({ method: 'POST' })
  .validator((input: StartConversationBody & { companyId?: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    try {
      const message = await getBoard().me.conversations.start(data, {
        headers,
      });
      return { ok: true as const, data: message };
    } catch (error) {
      if (isBoardApiError(error)) {
        return { ok: false as const, code: error.code, message: error.message };
      }
      throw error;
    }
  });

export const markRead = createServerFn({ method: 'POST' })
  .validator((input: { id: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.conversations.markRead(data.id, { headers });
  });

export const archiveConversation = createServerFn({ method: 'POST' })
  .validator((input: { id: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.conversations.archive(data.id, { headers });
  });

export const unarchiveConversation = createServerFn({ method: 'POST' })
  .validator((input: { id: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.conversations.unarchive(data.id, { headers });
  });

export const editMessage = createServerFn({ method: 'POST' })
  .validator((input: { id: string; body: EditMessageBody }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.messages.edit(data.id, data.body, { headers });
  });

export const unsendMessage = createServerFn({ method: 'POST' })
  .validator((input: { id: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.messages.unsend(data.id, { headers });
  });

export const reportMessage = createServerFn({ method: 'POST' })
  .validator((input: { id: string; body: ReportBody }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.messages.report(data.id, data.body, { headers });
  });

export const blockUser = createServerFn({ method: 'POST' })
  .validator((input: BlockUserBody) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.blocks.create(data, { headers });
  });

export const unblockUser = createServerFn({ method: 'POST' })
  .validator((input: { boardUserId: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(async ({ data, context }) => {
    const headers = authedHeaders(context);
    await requireVerifiedBoardUser(headers);
    return getBoard().me.blocks.remove(data.boardUserId, { headers });
  });
