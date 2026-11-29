import { describe, expect, it } from 'vitest';

import { lcpImagePreloadLinks } from './image-preload-links';

describe('lcpImagePreloadLinks', () => {
  it('returns empty array when imageUrl is absent or blank', () => {
    expect(lcpImagePreloadLinks(null, 'https://board.example')).toEqual([]);
    expect(lcpImagePreloadLinks(undefined, 'https://board.example')).toEqual(
      [],
    );
    expect(lcpImagePreloadLinks('   ', 'https://board.example')).toEqual([]);
  });

  it('adds cross-origin preconnect and high-priority preload for external cover images', () => {
    expect(
      lcpImagePreloadLinks(
        'https://assets.cavuno.com/blog_image/cover.webp',
        'https://board.example',
      ),
    ).toEqual([
      { rel: 'preconnect', href: 'https://assets.cavuno.com' },
      {
        rel: 'preload',
        as: 'image',
        href: 'https://assets.cavuno.com/blog_image/cover.webp',
        fetchPriority: 'high',
      },
    ]);
  });

  it('omits preconnect for same-origin images', () => {
    expect(
      lcpImagePreloadLinks(
        'https://board.example/hero.webp',
        'https://board.example',
      ),
    ).toEqual([
      {
        rel: 'preload',
        as: 'image',
        href: 'https://board.example/hero.webp',
        fetchPriority: 'high',
      },
    ]);
  });
});
