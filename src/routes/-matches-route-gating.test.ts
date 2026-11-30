// @vitest-environment jsdom

import {
  isNotFound as isRouteNotFound,
  isRedirect,
} from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createMatchesLoader,
  type MatchesLoaderDependencies,
} from './-matches-loader';

const getBoardContext = vi.fn<MatchesLoaderDependencies['getBoardContext']>();
const getRecommendedJobs =
  vi.fn<MatchesLoaderDependencies['getRecommendedJobs']>();
const getSeoBase = vi.fn<MatchesLoaderDependencies['getSeoBase']>();
const getPaywallOffers = vi.fn<MatchesLoaderDependencies['getPaywallOffers']>();
const getNotificationPreferences =
  vi.fn<MatchesLoaderDependencies['getNotificationPreferences']>();

const dependencies: MatchesLoaderDependencies = {
  getBoardContext,
  getRecommendedJobs,
  getSeoBase,
  getPaywallOffers,
  getNotificationPreferences,
};

beforeEach(() => {
  getBoardContext.mockResolvedValue({
    features: { jobRecommendationsEnabled: true },
  });
  getRecommendedJobs.mockResolvedValue({
    employerOnly: false,
    object: 'list',
    url: '/v1/me/recommended-jobs',
    data: [],
    hasMore: false,
    nextCursor: null,
    skillCount: 2,
    interestedRoleCount: 0,
    parseStatus: null,
    resume: {
      object: 'resume',
      parseStatus: null,
      parseFailureReason: null,
      parsedAt: null,
      keepResumeOnFile: false,
      hasResumeOnFile: false,
      file: null,
      shareWithEmployers: false,
    },
  });
  getSeoBase.mockResolvedValue({ boardName: 'Acme Board' });
  getNotificationPreferences.mockResolvedValue({
    object: 'list',
    url: '/v1/me/notification-preferences',
    data: [
      {
        object: 'notification_preference',
        channel: 'recommendedJobEmails',
        subscribed: false,
        waitlisted: false,
        updatedAt: null,
      },
    ],
    hasMore: false,
    nextCursor: null,
  });
  getPaywallOffers.mockResolvedValue({
    object: 'list',
    url: '/v1/paywall/offers',
    data: [],
    hasMore: false,
    nextCursor: null,
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('matches route — recommendations feature gate', () => {
  it('loads recommendations when the feature is on', async () => {
    const data = await createMatchesLoader(dependencies)();

    expect(data).toMatchObject({ data: [] });
    expect(getRecommendedJobs).toHaveBeenCalledOnce();
    expect(data).toMatchObject({
      emailPreference: { subscribed: false, waitlisted: false },
    });
    expect(getNotificationPreferences).toHaveBeenCalledOnce();
  });

  it('keeps matches available when the email preference cannot be read', async () => {
    getNotificationPreferences.mockRejectedValue(new Error('read failed'));

    const data = await createMatchesLoader(dependencies)();

    expect(data).toMatchObject({
      locked: false,
      data: [],
      emailPreference: null,
    });
  });

  it.each([
    { skillCount: 0, parseStatus: null },
    { skillCount: 2, parseStatus: 'parsing' as const },
    { skillCount: 0, parseStatus: 'failed' as const },
  ])(
    'waits for a usable profile before reading email preferences: %j',
    async (state) => {
      const recommended = await getRecommendedJobs();
      if (recommended.employerOnly)
        throw new Error('Expected candidate fixture');
      getRecommendedJobs.mockResolvedValue({ ...recommended, ...state });
      getRecommendedJobs.mockClear();

      const data = await createMatchesLoader(dependencies)();

      expect(data).toMatchObject({ locked: false, emailPreference: null });
      expect(getNotificationPreferences).not.toHaveBeenCalled();
    },
  );

  it.each([
    'UNAUTHENTICATED',
    'EMAIL_UNVERIFIED',
    'CANDIDATE_PAYWALL_ACCESS_REQUIRED',
  ])(
    'does not read email preferences before matches access succeeds: %s',
    async (error) => {
      getRecommendedJobs.mockRejectedValue(new Error(error));
      await createMatchesLoader(dependencies)().catch(() => undefined);
      expect(getNotificationPreferences).not.toHaveBeenCalled();
    },
  );

  it('gives an employer account the employer state, not the resume prompt', async () => {
    getRecommendedJobs.mockResolvedValue({ employerOnly: true });

    const data = await createMatchesLoader(dependencies)();

    expect(data).toEqual({
      locked: false,
      employerOnly: true,
      seo: { boardName: 'Acme Board' },
    });
    expect(getPaywallOffers).not.toHaveBeenCalled();
    expect(getNotificationPreferences).not.toHaveBeenCalled();
  });

  it('falls through to the authoritative API when the fresh context read fails', async () => {
    getBoardContext.mockRejectedValue(new Error('context unavailable'));

    const data = await createMatchesLoader(dependencies)();

    expect(data).toMatchObject({ data: [] });
    expect(getRecommendedJobs).toHaveBeenCalledOnce();
  });

  it('is not-found when recommendations are off, and never reads matches', async () => {
    getBoardContext.mockResolvedValue({
      features: { jobRecommendationsEnabled: false },
    });
    let outcome: unknown;
    try {
      await createMatchesLoader(dependencies)();
    } catch (error) {
      outcome = error;
    }

    expect(isRouteNotFound(outcome)).toBe(true);
    expect(getRecommendedJobs).not.toHaveBeenCalled();
    expect(getSeoBase).not.toHaveBeenCalled();
    expect(getNotificationPreferences).not.toHaveBeenCalled();
  });

  it('returns unauthenticated visitors to matches after sign-in', async () => {
    getRecommendedJobs.mockRejectedValue(new Error('UNAUTHENTICATED'));
    let outcome: unknown;
    try {
      await createMatchesLoader(dependencies)();
    } catch (error) {
      outcome = error;
    }

    expect(isRedirect(outcome)).toBe(true);
    if (!isRedirect(outcome)) return;
    expect(outcome.options).toMatchObject({
      to: '/auth/sign-in',
      search: { returnTo: '/matches' },
    });
  });

  it.each(['/matches?selectedJob=job-1', '/fr/matches?selectedJob=job-1'])(
    'preserves the complete matches return URL through auth: %s',
    async (href) => {
      getRecommendedJobs.mockRejectedValue(new Error('UNAUTHENTICATED'));
      let outcome: unknown;
      try {
        await createMatchesLoader(dependencies)({ location: { href } });
      } catch (error) {
        outcome = error;
      }

      expect(isRedirect(outcome)).toBe(true);
      if (!isRedirect(outcome)) return;
      expect(outcome.options).toMatchObject({
        to: '/auth/sign-in',
        search: { returnTo: href },
      });
    },
  );

  it('re-attaches cavuno_auth params when bouncing unverified visitors to verify-email', async () => {
    getRecommendedJobs.mockRejectedValue(new Error('EMAIL_UNVERIFIED'));
    const href = '/matches?cavuno_auth=login&cavuno_auth_method=password';
    let outcome: unknown;
    try {
      await createMatchesLoader(dependencies)({ location: { href } });
    } catch (error) {
      outcome = error;
    }

    expect(isRedirect(outcome)).toBe(true);
    if (!isRedirect(outcome)) return;
    expect(outcome.options).toMatchObject({
      to: '/auth/verify-email-required',
      search: {
        returnTo: href,
        cavuno_auth: 'login',
        cavuno_auth_method: 'password',
      },
    });
  });

  it('still redirects unauthenticated visitors when the context probe fails', async () => {
    getBoardContext.mockRejectedValue(new Error('context unavailable'));
    getRecommendedJobs.mockRejectedValue(new Error('UNAUTHENTICATED'));
    let outcome: unknown;
    try {
      await createMatchesLoader(dependencies)();
    } catch (error) {
      outcome = error;
    }

    expect(isRedirect(outcome)).toBe(true);
    if (!isRedirect(outcome)) return;
    expect(outcome.options).toMatchObject({
      to: '/auth/sign-in',
      search: { returnTo: '/matches' },
    });
  });
});

describe('matches route — job-seeker plan gate', () => {
  it('renders the plan lock instead of the list when the board refuses with 403', async () => {
    // The API answers `candidate_paywall_access_required`; the server function
    // rethrows it as the boundary signal the candidate loaders read.
    getRecommendedJobs.mockRejectedValue(
      new Error('CANDIDATE_PAYWALL_ACCESS_REQUIRED'),
    );
    getPaywallOffers.mockResolvedValue({
      object: 'list',
      url: '/v1/paywall/offers',
      data: [
        {
          object: 'paywall_offer',
          offerKey: 'monthly',
          label: 'Monthly',
          billingLabel: 'per month',
          amountCents: 900,
          currency: 'usd',
          offerType: 'recurring',
          intervalUnit: 'month',
          intervalCount: 1,
          isDefault: true,
          entitlements: { listings: true, matches: true, job_alerts: true },
        },
      ],
      hasMore: false,
      nextCursor: null,
    });

    const data = await createMatchesLoader(dependencies)();

    expect(data).toMatchObject({ locked: true });
    expect(data.locked && data.offers).toHaveLength(1);
  });

  it('offers only plans that unlock matches, even when an alerts plan is the default', async () => {
    getRecommendedJobs.mockRejectedValue(
      new Error('CANDIDATE_PAYWALL_ACCESS_REQUIRED'),
    );
    const base = {
      object: 'paywall_offer' as const,
      label: 'Plan',
      billingLabel: 'per month',
      amountCents: 900,
      currency: 'usd',
      offerType: 'recurring' as const,
      intervalUnit: 'month',
      intervalCount: 1,
    };
    getPaywallOffers.mockResolvedValue({
      object: 'list',
      url: '/v1/paywall/offers',
      hasMore: false,
      nextCursor: null,
      data: [
        {
          ...base,
          offerKey: 'alerts',
          isDefault: true,
          entitlements: { listings: false, matches: false, job_alerts: true },
        },
        {
          ...base,
          offerKey: 'matches',
          isDefault: false,
          entitlements: { listings: false, matches: true, job_alerts: false },
        },
        {
          ...base,
          offerKey: 'combined',
          isDefault: false,
          entitlements: { listings: true, matches: true, job_alerts: true },
        },
      ],
    });
    const data = await createMatchesLoader(dependencies)();
    expect(data.locked && data.offers.map((row) => row.offerKey)).toEqual([
      'matches',
      'combined',
    ]);
  });

  it('does not sign the viewer out when their plan is what is missing', async () => {
    getRecommendedJobs.mockRejectedValue(
      new Error('CANDIDATE_PAYWALL_ACCESS_REQUIRED'),
    );

    const data = await createMatchesLoader(dependencies)();

    expect(data).toMatchObject({ locked: true });
  });

  it('keeps the recommendations unlocked when the board does not refuse', async () => {
    const data = await createMatchesLoader(dependencies)();

    expect(data).toMatchObject({ locked: false, data: [] });
    expect(getPaywallOffers).not.toHaveBeenCalled();
  });
});
