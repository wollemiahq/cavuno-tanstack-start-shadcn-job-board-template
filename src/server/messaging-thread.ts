import { createServerFn } from '@tanstack/react-start';

import { getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import { requireSessionMiddleware } from '../lib/session-middleware';
import { gatedRead } from './board-access';
import { requireVerifiedBoardUser } from './me-verification';

/**
 * Subsequent cursor page for an already-loaded thread — skips redundant
 * conversation and block-status reads. Kept in its own module so routes
 * that only import `startConversation` from `messaging.ts` (such as
 * `/talent`) do not carry this RPC stub.
 */
export const getThreadMessages = createServerFn({ method: 'GET' })
  .validator((input: { id: string; cursor: string }) => input)
  .middleware([requireSessionMiddleware, boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (access) => {
      const headers = { ...context.authHeaders, ...access };
      await requireVerifiedBoardUser(headers);
      return getBoard().me.conversations.listMessages(
        data.id,
        { limit: 200, cursor: data.cursor },
        { headers },
      );
    }),
  );
