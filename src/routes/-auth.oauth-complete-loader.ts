import { getAuthFlowState } from '../server/auth';
import { getSeoBase } from '../server/queries';

export interface OAuthCompleteSearch {
  token?: string;
  returnTo: string;
}

export async function loadOAuthComplete(
  deps: OAuthCompleteSearch,
  actions: {
    getSeoBase: () => ReturnType<typeof getSeoBase>;
    getAuthFlowState?: () => Promise<Record<string, boolean>>;
  } = { getSeoBase, getAuthFlowState },
) {
  const hasToken =
    Boolean(deps.token) ||
    Boolean((await actions.getAuthFlowState?.())?.['oauth-complete']);
  const seo = await actions.getSeoBase().catch(() => undefined);
  return {
    status: hasToken ? ('ready' as const) : ('missing-token' as const),
    seo,
  };
}
