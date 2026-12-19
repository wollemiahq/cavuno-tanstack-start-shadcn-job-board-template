import { describe, expect, it } from 'vitest';

import { asJsonObjects } from './json-ld-value';

describe('asJsonObjects', () => {
  it('strips undefined object keys and normalizes non-finite numbers without JSON round-tripping', () => {
    const result = asJsonObjects([
      {
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title: 'Engineer',
        optionalField: undefined,
        nested: {
          keep: true,
          drop: undefined,
          list: [1, undefined, Number.NaN, { inner: 'ok', omit: undefined }],
        },
      },
    ]);

    expect(result).toEqual([
      {
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title: 'Engineer',
        nested: {
          keep: true,
          list: [1, null, null, { inner: 'ok' }],
        },
      },
    ]);
    expect(Object.hasOwn(result[0]!, 'optionalField')).toBe(false);
  });
});
