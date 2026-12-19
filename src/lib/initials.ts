const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, {
  granularity: 'grapheme',
});

/**
 * Two-letter initials for an Avatar fallback (mirrors the JobCard pattern):
 * the first letter of the first two words, uppercased. Returns `undefined`
 * for an empty/whitespace name so the Avatar falls back to its icon.
 */
export function initialsOf(name: string): string | undefined {
  return (
    name
      .trim()
      .split(/\s+/, 2)
      .map(
        (word) =>
          GRAPHEME_SEGMENTER.segment(word)[Symbol.iterator]().next().value
            ?.segment ?? '',
      )
      .join('')
      .toUpperCase() || undefined
  );
}
