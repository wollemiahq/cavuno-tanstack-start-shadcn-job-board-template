import { describe, expect, it, vi } from 'vitest';

import {
  createVerifiedBoardUserReader,
  requireVerifiedBoardUserUsing,
} from './me-verification';

interface TestBoardUser {
  id: string;
  role: 'candidate' | 'employer';
  emailVerified: boolean;
}

const retrieve =
  vi.fn<(headers: Record<string, string>) => Promise<TestBoardUser>>();

describe('requireVerifiedBoardUser', () => {
  it('rejects an unverified user before a caller touches protected me data', async () => {
    retrieve.mockResolvedValue({
      id: 'user-1',
      role: 'employer',
      emailVerified: false,
    });

    await expect(
      requireVerifiedBoardUserUsing(retrieve, {
        authorization: 'Bearer token',
      }),
    ).rejects.toThrow('EMAIL_UNVERIFIED');
  });

  it('returns the fresh board user when email is verified', async () => {
    const user: TestBoardUser = {
      id: 'user-1',
      role: 'candidate',
      emailVerified: true,
    };
    retrieve.mockResolvedValue(user);

    await expect(
      requireVerifiedBoardUserUsing(retrieve, {
        authorization: 'Bearer token',
      }),
    ).resolves.toBe(user);
  });
});

describe('createVerifiedBoardUserReader', () => {
  it('coalesces concurrent and repeated checks within one incoming request', async () => {
    const user: TestBoardUser = {
      id: 'user-1',
      role: 'employer',
      emailVerified: true,
    };
    const fetchMe =
      vi.fn<(headers: Record<string, string>) => Promise<TestBoardUser>>();
    fetchMe.mockResolvedValue(user);

    let currentRequest: Request | undefined = new Request(
      'https://board.example/employers/companies/acme/profile',
    );
    const reader = createVerifiedBoardUserReader({
      retrieve: fetchMe,
      getDataSource: () => 'board',
      getRequestScope: () => currentRequest,
    });

    const headers = { authorization: 'Bearer token-1' };
    const [a, b, c] = await Promise.all([
      reader(headers),
      reader(headers),
      reader(headers),
    ]);
    expect(a).toBe(user);
    expect(b).toBe(user);
    expect(c).toBe(user);
    expect(fetchMe).toHaveBeenCalledTimes(1);

    // A different incoming request performs its own fresh lookup.
    currentRequest = new Request(
      'https://board.example/employers/companies/acme/profile',
    );
    await reader(headers);
    expect(fetchMe).toHaveBeenCalledTimes(2);

    // Different bearer headers within the same request do not share a lookup.
    await reader({ authorization: 'Bearer token-2' });
    expect(fetchMe).toHaveBeenCalledTimes(3);
  });

  it('rejects unverified users even when coalesced', async () => {
    const fetchMe =
      vi.fn<(headers: Record<string, string>) => Promise<TestBoardUser>>();
    fetchMe.mockResolvedValue({
      id: 'user-2',
      role: 'employer',
      emailVerified: false,
    });

    const req = new Request('https://board.example/employers/companies/acme');
    const reader = createVerifiedBoardUserReader({
      retrieve: fetchMe,
      getDataSource: () => 'board',
      getRequestScope: () => req,
    });

    await expect(
      reader({ authorization: 'Bearer unverified' }),
    ).rejects.toThrow('EMAIL_UNVERIFIED');
    await expect(
      reader({ authorization: 'Bearer unverified' }),
    ).rejects.toThrow('EMAIL_UNVERIFIED');
    expect(fetchMe).toHaveBeenCalledTimes(1);
  });
});
