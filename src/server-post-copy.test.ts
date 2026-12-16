import { createBoardClient } from '@cavuno/board';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardErrorMessage } from './lib/board-error-message';
import { m } from './paraglide/messages';

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const builder = {
      validator: () => builder,
      middleware: () => builder,
      handler:
        <TData, TResult>(
          handler: (input: { data: TData; context: object }) => TResult,
        ) =>
        (input: { data: TData }) =>
          handler({ ...input, context: {} }),
    };
    return builder;
  },
}));
vi.mock('./lib/board-access-middleware', () => ({ boardAccessMiddleware: {} }));
vi.mock('./server/board-access', () => ({
  gatedRead: <TResult>(
    _context: Record<string, never>,
    read: (headers: Record<string, string>) => TResult,
  ) => read({}),
}));
vi.mock('./lib/board', () => ({ getBoard: vi.fn() }));

import { getBoard } from './lib/board';
import { uploadJobFieldFile, uploadLogo } from './server/post';

afterEach(() => vi.unstubAllGlobals());

describe('post-job upload feedback', () => {
  it('returns a recoverable code for a missing image before calling the SDK', async () => {
    const result = await uploadLogo({ data: new FormData() });
    expect(result).toMatchObject({ ok: false, code: 'invalid_file' });
    expect(getBoard).not.toHaveBeenCalled();
  });

  it('posts the file and field together through the board client', async () => {
    vi.mocked(getBoard).mockReturnValueOnce(
      createBoardClient({ baseUrl: 'https://api.example', board: 'pk_board' }),
    );
    const publicUrl =
      'https://files.example/api/job-field-files/file/brief/123/info.txt';
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe(
        'https://api.example/v1/boards/pk_board/job-postings/field-files',
      );
      const parts = await new Request(url, init).formData();
      expect(parts.get('fieldKey')).toBe('brief');
      expect(parts.get('file')).toMatchObject({ name: 'info.txt', size: 5 });
      return Response.json(
        { object: 'job_field_file', publicUrl },
        { status: 201 },
      );
    });
    vi.stubGlobal('fetch', fetch);
    const data = new FormData();
    data.set('fieldKey', 'brief');
    data.set('file', new File(['hello'], 'info.txt', { type: 'text/plain' }));
    await expect(uploadJobFieldFile({ data })).resolves.toEqual({
      ok: true,
      publicUrl,
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    ['invalid_file', m.postJob_chooseImageError],
    ['job_posting_logo_not_found', m.postJob_logoNotFoundError],
  ] as const)(
    'resolves %s through the viewer message catalog',
    (code, message) => {
      expect(
        boardErrorMessage({ code, message: 'server transport text' }),
      ).toBe(message());
    },
  );
});
