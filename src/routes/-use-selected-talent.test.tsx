// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearSelectedTalentCache,
  prefetchSelectedTalent,
  useSelectedTalent,
  type SelectedTalentDependencies,
} from './-use-selected-talent';

import type { TalentProfile } from '@cavuno/board';

const getTalentProfile =
  vi.fn<SelectedTalentDependencies['getTalentProfile']>();
const dependencies: SelectedTalentDependencies = { getTalentProfile };

function profile(handle: string): TalentProfile {
  return {
    object: 'talent_profile',
    lastActive: null,
    id: `bu_${handle}`,
    handle,
    displayName: handle,
    headline: null,
    location: null,
    bio: null,
    avatarUrl: null,
    jobSearchStatus: null,
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    customFieldMedia: {},
    customFieldValues: {},
    objectReferences: [],
    resumeUrl: null,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

beforeEach(() => {
  clearSelectedTalentCache(dependencies);
  getTalentProfile.mockReset();
});
afterEach(cleanup);

describe('useSelectedTalent', () => {
  it('loads the URL-selected profile and preserves stale detail during transition', async () => {
    getTalentProfile.mockResolvedValueOnce(profile('ada'));
    const nextProfile = deferred<ReturnType<typeof profile>>();
    getTalentProfile.mockReturnValueOnce(nextProfile.promise);

    const { result, rerender } = renderHook(
      ({ handle }: { handle: string | undefined }) =>
        useSelectedTalent(handle, dependencies),
      {
        initialProps: { handle: 'ada' },
      },
    );

    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ handle: 'grace' });
    await waitFor(() => expect(result.current.status).toBe('loading'));
    expect(result.current.profile?.handle).toBe('ada');

    await act(async () => nextProfile.resolve(profile('grace')));
    await waitFor(() => expect(result.current.profile?.handle).toBe('grace'));
  });

  it('exposes a recoverable error and retries the same handle', async () => {
    getTalentProfile
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce(profile('ada'));
    const { result } = renderHook(() => useSelectedTalent('ada', dependencies));

    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getTalentProfile).toHaveBeenCalledTimes(2);
  });

  it('returns to idle without fetching when there is no public handle', async () => {
    const { result } = renderHook(() =>
      useSelectedTalent(undefined, dependencies),
    );
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(getTalentProfile).not.toHaveBeenCalled();
  });

  it('warms the viewer-scoped cache via prefetchSelectedTalent and isolates across viewers and access tiers', async () => {
    getTalentProfile
      .mockResolvedValueOnce(profile('ada'))
      .mockResolvedValueOnce(profile('ada'));

    prefetchSelectedTalent({
      handle: 'ada',
      viewerId: 'emp-1',
      hasTalentAccess: false,
      dependencies,
    });
    await waitFor(() => expect(getTalentProfile).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    const { result, rerender } = renderHook(
      ({ viewerId, hasTalentAccess }) =>
        useSelectedTalent('ada', dependencies, { viewerId, hasTalentAccess }),
      { initialProps: { viewerId: 'emp-1', hasTalentAccess: false } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getTalentProfile).toHaveBeenCalledTimes(1);

    // Upgrading talent access must miss the redacted entry and refetch.
    rerender({ viewerId: 'emp-1', hasTalentAccess: true });
    await waitFor(() => expect(getTalentProfile).toHaveBeenCalledTimes(2));
  });

  it('discards an in-flight talent prefetch if the cache is cleared before it resolves', async () => {
    const pending = deferred<ReturnType<typeof profile>>();
    getTalentProfile
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(profile('ada'));

    prefetchSelectedTalent({
      handle: 'ada',
      viewerId: 'emp-1',
      hasTalentAccess: true,
      dependencies,
    });
    clearSelectedTalentCache(dependencies);
    pending.resolve(profile('ada'));
    await Promise.resolve();
    await Promise.resolve();

    const { result } = renderHook(() =>
      useSelectedTalent('ada', dependencies, {
        viewerId: 'emp-1',
        hasTalentAccess: true,
      }),
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getTalentProfile).toHaveBeenCalledTimes(2);
  });

  it('skips prefetch and caching while sessionReady is false so authenticated responses cannot poison anon cache', async () => {
    getTalentProfile
      .mockResolvedValueOnce(profile('ada'))
      .mockResolvedValueOnce(profile('ada'));

    prefetchSelectedTalent({
      handle: 'ada',
      viewerId: null,
      hasTalentAccess: false,
      sessionReady: false,
      dependencies,
    });
    expect(getTalentProfile).not.toHaveBeenCalled();

    const { result, rerender } = renderHook(
      ({ sessionReady }) =>
        useSelectedTalent('ada', dependencies, {
          viewerId: null,
          hasTalentAccess: false,
          sessionReady,
        }),
      { initialProps: { sessionReady: false } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getTalentProfile).toHaveBeenCalledTimes(1);

    // Once sessionReady flips true, the pre-bootstrap fetch was not cached under anon::0.
    rerender({ sessionReady: true });
    await waitFor(() => expect(getTalentProfile).toHaveBeenCalledTimes(2));
  });
});
