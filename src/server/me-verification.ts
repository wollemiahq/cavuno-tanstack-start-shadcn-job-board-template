import { getBoard } from '../lib/board';
import { tryGetRequest } from '../lib/current-request.server';
import { getDataSource } from '../lib/data-source.server';
import { createRequestMemo } from '../lib/request-memo';

import type { BoardUser } from '@cavuno/board';

function meMemoKey(dataSource: string, headers: Record<string, string>) {
  const auth = headers.authorization ?? headers.Authorization ?? '';
  const access = headers['x-board-access'] ?? '';
  const viewAs = headers['x-cavuno-view-as'] ?? '';
  return `${dataSource}\0${auth}\0${access}\0${viewAs}`;
}

/**
 * Per-request memoized email-verification reader. Coalesces repeated
 * `me.retrieve` checks across server functions invoked during the SAME
 * incoming request (e.g. an SSR route loader running several verified
 * server functions in parallel) while never sharing in-flight I/O or
 * resolved identities across different requests.
 */
export function createVerifiedBoardUserReader<
  User extends { emailVerified: boolean },
>(deps: {
  retrieve: (headers: Record<string, string>) => Promise<User>;
  getDataSource: () => string;
  getRequestScope: () => Request | undefined;
}) {
  const memo = createRequestMemo<Promise<User>>();
  return async (headers: Record<string, string>): Promise<User> => {
    const scope = deps.getRequestScope();
    const read = () => deps.retrieve(headers);
    const me = scope
      ? await memo.getOrCreate(
          scope,
          meMemoKey(deps.getDataSource(), headers),
          read,
        )
      : await read();
    if (!me.emailVerified) throw new Error('EMAIL_UNVERIFIED');
    return me;
  };
}

const requireRequestVerifiedBoardUser =
  createVerifiedBoardUserReader<BoardUser>({
    retrieve: (headers) => getBoard().me.retrieve(undefined, { headers }),
    getDataSource,
    getRequestScope: tryGetRequest,
  });

/** Freshly enforce email verification before protected `/me/*` work. */
export async function requireVerifiedBoardUser(
  headers: Record<string, string>,
) {
  return requireRequestVerifiedBoardUser(headers);
}

/** Dependency-explicit verification boundary for protected `/me/*` work. */
export async function requireVerifiedBoardUserUsing<
  User extends { emailVerified: boolean },
>(
  retrieve: (headers: Record<string, string>) => Promise<User>,
  headers: Record<string, string>,
) {
  const me = await retrieve(headers);
  if (!me.emailVerified) throw new Error('EMAIL_UNVERIFIED');
  return me;
}
