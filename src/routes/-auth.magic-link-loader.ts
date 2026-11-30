import { MAGIC_LINK_BROWSER_BINDING_PARAM } from '../lib/magic-link-intent';
import { getAuthFlowState } from '../server/auth';
import { getSeoBase } from '../server/queries';

export interface MagicLinkSearch {
  token?: string;
  returnTo: string;
}

export async function loadMagicLink(
  deps: MagicLinkSearch,
  actions: {
    getSeoBase: () => ReturnType<typeof getSeoBase>;
    getAuthFlowState?: (input: {
      data: { magicLinkBinding?: string };
    }) => Promise<Record<string, boolean>>;
  } = { getSeoBase, getAuthFlowState },
) {
  const flow = await actions.getAuthFlowState?.({
    data: {
      magicLinkBinding:
        new URL(deps.returnTo, 'https://board.invalid').searchParams.get(
          MAGIC_LINK_BROWSER_BINDING_PARAM,
        ) ?? undefined,
    },
  });
  const hasToken = Boolean(deps.token) || Boolean(flow?.['magic-link']);
  const seo = await actions.getSeoBase().catch(() => undefined);
  return {
    status: hasToken ? ('ready' as const) : ('missing-token' as const),
    automatic: Boolean(flow?.['magic-link-requested']),
    seo,
  };
}
