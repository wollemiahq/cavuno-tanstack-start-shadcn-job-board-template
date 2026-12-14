import { beforeEach, describe, expect, it, vi } from 'vitest';
type ShellTestContext = {
  session: Record<string, never> | null;
  boardAccessHeaders: Record<string, string>;
};
const mocks = vi.hoisted(() => {
  const context: ShellTestContext = { session: null, boardAccessHeaders: {} };
  return {
    context,
    boardContext: vi.fn(),
    fresh: vi.fn(),
    stale: vi.fn(),
    seo: vi.fn(),
    offer: vi.fn(),
    productsFallback: vi.fn(),
    tipFallback: vi.fn(),
    contact: vi.fn(),
    me: vi.fn(),
    profile: vi.fn(),
    grant: vi.fn(),
    talentAccess: vi.fn(),
    companies: vi.fn(),
    preview: vi.fn(),
    impressum: vi.fn(() => false),
  };
});
vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<typeof import('@tanstack/react-start')>()),
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      handler:
        <TResult>(
          handler: (input: { context: typeof mocks.context }) => TResult,
        ) =>
        () =>
          handler({ context: mocks.context }),
    };
    return chain;
  },
}));
vi.mock('@tanstack/react-start/server', () => ({
  getRequest: () => new Request('https://fixture.example/page'),
}));
vi.mock('../lib/board-access-middleware', () => ({
  boardAccessMiddleware: {},
}));
vi.mock('../lib/env', () => ({
  getServerEnv: () => ({ board: 'pk_fixture', devTools: false }),
}));
vi.mock('../lib/data-source.server', () => ({
  getDataSource: () => 'board',
  isDemoBoardConfigured: () => false,
  isDemoBoardPrivate: () => false,
}));
vi.mock('../lib/board', () => ({
  getBoard: () => ({
    me: {
      retrieve: mocks.me,
      profile: { retrieve: mocks.profile },
      access: { grant: mocks.grant },
      companies: { list: mocks.companies },
      talentAccess: { retrieve: mocks.talentAccess },
    },
    companies: { list: mocks.companies },
  }),
}));
vi.mock('./preview', () => ({ resolvePreviewStateForViewer: mocks.preview }));
vi.mock('./contact', () => ({ getContactForRoot: mocks.contact }));
vi.mock('./queries', () => ({
  getBoardContext: mocks.boardContext,
  getFreshBoardContext: mocks.fresh,
  getStaleBoardContext: mocks.stale,
  getBoardSeo: mocks.seo,
  getEmployerOfferGate: mocks.offer,
  getProductsLinkFallback: mocks.productsFallback,
  getTipLinkFallback: mocks.tipFallback,
}));
vi.mock('./talent-access', () => ({ EMPTY_GRANT: {} }));
vi.mock('../content/legal/impressum-availability', () => ({
  impressumHasContent: mocks.impressum,
}));
import {
  getRootSessionBootstrap,
  getRootSessionShellData,
  getRootShellData,
} from './root-shell';
beforeEach(() => {
  vi.clearAllMocks();
  mocks.impressum.mockReturnValue(false);
  mocks.context = { session: null, boardAccessHeaders: {} };
  mocks.boardContext.mockResolvedValue({
    name: 'Fixture board',
    features: { contactPage: true, products: false, tipJar: true },
  });
  mocks.seo.mockResolvedValue({
    canonicalBase: 'https://fixture.example',
    googleSiteVerification: 'gsc-token',
  });
  mocks.offer.mockResolvedValue({ visible: true });
  mocks.productsFallback.mockResolvedValue(true);
  mocks.tipFallback.mockResolvedValue(false);
  mocks.contact.mockResolvedValue({
    object: 'board_contact',
    enabled: true,
    boardName: 'Fixture board',
  });
  mocks.preview.mockResolvedValue({
    capability: { canPreview: false, reason: 'not-sandbox' },
    personas: [],
    activePersonaId: null,
    demoConfigured: false,
    demoBoardPrivate: false,
    dataSource: 'board',
    devToolsEnabled: false,
  });
  mocks.talentAccess.mockResolvedValue({});
});
describe('public and session shells', () => {
  it('public document exposes only public fields without viewer reads', async () => {
    expect(await getRootShellData()).toEqual({
      origin: 'https://fixture.example',
      publicOrigin: 'https://fixture.example',
      publishableKey: 'pk_fixture',
      board: {
        name: 'Fixture board',
        features: { contactPage: true, products: false, tipJar: true },
      },
      seo: { googleSiteVerification: 'gsc-token' },
      offerGate: { visible: true, hasProductsPage: false, hasTipPage: true },
      contactEnabled: true,
      impressumAvailable: false,
      mcpServerAvailable: false,
      previewAvailable: false,
    });
    expect(mocks.me).not.toHaveBeenCalled();
    expect(mocks.grant).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.contact).not.toHaveBeenCalled();
    expect(mocks.productsFallback).not.toHaveBeenCalled();
    expect(mocks.tipFallback).not.toHaveBeenCalled();
  });
  it('publicOrigin prefers seo.canonicalBase and falls back to the request origin', async () => {
    mocks.seo.mockResolvedValue({
      canonicalBase: 'https://careers.example.com/',
      googleSiteVerification: null,
    });
    expect(await getRootShellData()).toMatchObject({
      origin: 'https://fixture.example',
      publicOrigin: 'https://careers.example.com',
    });

    mocks.seo.mockRejectedValue(new Error('seo unavailable'));
    expect(await getRootShellData()).toMatchObject({
      origin: 'https://fixture.example',
      publicOrigin: 'https://fixture.example',
    });
  });
  it('a context without the Products and Tip flags falls back to one read each', async () => {
    mocks.boardContext.mockResolvedValue({
      name: 'Fixture board',
      features: { contactPage: true },
    });
    expect(await getRootShellData()).toMatchObject({
      offerGate: { visible: true, hasProductsPage: true, hasTipPage: false },
    });
    expect(mocks.productsFallback).toHaveBeenCalledTimes(1);
    expect(mocks.tipFallback).toHaveBeenCalledTimes(1);
  });
  it('footer Contact link reads the board context, not /contact', async () => {
    mocks.boardContext.mockResolvedValue({
      name: 'Fixture board',
      features: { contactPage: false },
    });
    expect(await getRootShellData()).toMatchObject({ contactEnabled: false });
    expect(mocks.contact).not.toHaveBeenCalled();
  });
  it('links the footer impressum from its content alone', async () => {
    mocks.impressum.mockReturnValue(true);
    mocks.boardContext.mockResolvedValue({
      name: 'Fixture board',
      features: { contactPage: true, impressum: false },
    });
    expect(await getRootShellData()).toMatchObject({
      impressumAvailable: true,
    });
  });
  it('a context without the Contact flag falls back to one /contact read', async () => {
    mocks.boardContext.mockResolvedValue({
      name: 'Fixture board',
      features: {},
    });
    expect(await getRootShellData()).toMatchObject({ contactEnabled: true });
    expect(mocks.contact).toHaveBeenCalledTimes(1);

    mocks.contact.mockResolvedValue(null);
    expect(await getRootShellData()).toMatchObject({ contactEnabled: false });
  });
  it('reads board context through the isolate memo, not a fresh read', async () => {
    await getRootShellData();
    expect(mocks.boardContext).toHaveBeenCalledTimes(1);
    expect(mocks.fresh).not.toHaveBeenCalled();
  });
  it('serves the last good context with recommendations closed when the read fails', async () => {
    mocks.boardContext.mockRejectedValue(new Error('upstream down'));
    mocks.stale.mockResolvedValue({
      name: 'Fixture board',
      features: { contactPage: true, jobRecommendationsEnabled: true },
    });
    expect(await getRootShellData()).toMatchObject({
      board: {
        name: 'Fixture board',
        features: { contactPage: true, jobRecommendationsEnabled: false },
      },
      contactEnabled: true,
    });
  });
  it('anonymous session makes no viewer calls', async () => {
    expect(await getRootSessionShellData()).toEqual({
      user: null,
      avatarUrl: null,
    });
    expect(mocks.me).not.toHaveBeenCalled();
    expect(mocks.profile).not.toHaveBeenCalled();
  });
  it('authenticated chrome reads only identity and photo with access headers', async () => {
    const headers = { 'x-board-access': 'fixture' };
    mocks.me.mockResolvedValue({ id: 'viewer' });
    mocks.profile.mockResolvedValue({
      avatarUrl: 'https://cdn.example/me.jpg',
    });
    mocks.context = { session: {}, boardAccessHeaders: headers };
    expect(await getRootSessionShellData()).toEqual({
      user: { id: 'viewer' },
      avatarUrl: 'https://cdn.example/me.jpg',
    });
    expect(mocks.me).toHaveBeenCalledWith(undefined, { headers });
    expect(mocks.profile).toHaveBeenCalledWith(undefined, { headers });
    expect(mocks.companies).not.toHaveBeenCalled();
    expect(mocks.grant).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
  });
  it('a failed photo read keeps the viewer signed in', async () => {
    mocks.me.mockResolvedValue({ id: 'viewer' });
    mocks.profile.mockRejectedValue(new Error('offline'));
    mocks.context = { session: {}, boardAccessHeaders: {} };
    expect(await getRootSessionShellData()).toEqual({
      user: { id: 'viewer' },
      avatarUrl: null,
    });
  });
  it('identity failure returns anonymous chrome', async () => {
    mocks.me.mockRejectedValue(new Error('offline'));
    mocks.profile.mockResolvedValue({ avatarUrl: null });
    mocks.context = { session: {}, boardAccessHeaders: {} };
    expect(await getRootSessionShellData()).toEqual({
      user: null,
      avatarUrl: null,
    });
  });

  it('combined bootstrap resolves user, avatar, memberships, and entitlements in one RPC', async () => {
    const headers = { 'x-board-access': 'fixture' };
    mocks.me.mockResolvedValue({
      id: 'viewer',
      email: 'viewer@example.com',
      emailVerified: true,
    });
    mocks.profile.mockResolvedValue({
      avatarUrl: 'https://cdn.example/me.jpg',
    });
    mocks.companies.mockResolvedValue({ data: [{ companyId: 'co_1' }] });
    mocks.grant.mockResolvedValue({ hasAccess: true });
    mocks.context = { session: {}, boardAccessHeaders: headers };

    const result = await getRootSessionBootstrap();
    expect(result).toMatchObject({
      user: { id: 'viewer', emailVerified: true },
      avatarUrl: 'https://cdn.example/me.jpg',
      employerCompanies: [{ companyId: 'co_1' }],
      hasGrant: true,
    });
    expect(mocks.me).toHaveBeenCalledTimes(1);
    expect(mocks.profile).toHaveBeenCalledWith(undefined, { headers });
    expect(mocks.companies).toHaveBeenCalledWith({ headers });
    expect(mocks.grant).toHaveBeenCalledWith({ headers });
  });
});
