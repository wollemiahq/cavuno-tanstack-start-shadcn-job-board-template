import { describe, expect, it } from 'vitest';

import {
  formatMoney,
  formatMoneyExact,
  moneyParts,
  parseAmountCents,
  productFactRows,
  ratingHistogramRows,
} from './product-view-model';

describe('productFactRows', () => {
  const computed = [
    { kind: 'text' as const, label: 'Pages', value: '20' },
    { kind: 'text' as const, label: 'Files', value: 'PDF' },
  ];

  it('drops each computed row the seller already gave, ignoring case and spaces', () => {
    expect(
      productFactRows(
        [
          {
            kind: 'text' as const,
            label: '  pages ',
            value: '1 or 2 per template',
          },
        ],
        computed,
      ),
    ).toEqual([
      {
        kind: 'text' as const,
        label: '  pages ',
        value: '1 or 2 per template',
      },
      { kind: 'text' as const, label: 'Files', value: 'PDF' },
    ]);
    expect(
      productFactRows(
        [{ kind: 'text' as const, label: 'FILES', value: 'Google Docs' }],
        computed,
      ),
    ).toEqual([
      { kind: 'text' as const, label: 'FILES', value: 'Google Docs' },
      { kind: 'text' as const, label: 'Pages', value: '20' },
    ]);
  });

  it('keeps every computed row when the seller gave none of them', () => {
    expect(
      productFactRows(
        [{ kind: 'text' as const, label: 'Format', value: 'A4' }],
        computed,
      ),
    ).toEqual([
      { kind: 'text' as const, label: 'Format', value: 'A4' },
      ...computed,
    ]);
  });

  it('lets a seller yes/no row win over a computed row with its label', () => {
    expect(
      productFactRows(
        [{ kind: 'check', label: 'Pages', checked: false }],
        computed,
      ),
    ).toEqual([
      { kind: 'check', label: 'Pages', checked: false },
      { kind: 'text', label: 'Files', value: 'PDF' },
    ]);
  });
});

describe('ratingHistogramRows', () => {
  it('lists 5 stars first with each star’s share of all ratings', () => {
    const rows = ratingHistogramRows([0, 0, 1, 1, 2]);
    expect(rows.map((row) => [row.stars, row.count, row.share])).toEqual([
      [5, 2, 0.5],
      [4, 1, 0.25],
      [3, 1, 0.25],
      [2, 0, 0],
      [1, 0, 0],
    ]);
  });

  it('rounds to whole percents that add up to 100', () => {
    const percents = (histogram: number[]) =>
      ratingHistogramRows(histogram).map((row) => Math.round(row.share * 100));

    // 4 + 1 + 1 + 1 + 1: plain rounding shows 50/13/13/13/13 = 102%.
    expect(percents([1, 1, 1, 1, 4])).toEqual([50, 13, 13, 12, 12]);
    // 5 + 1 + 1 of 7: plain rounding shows 71/14/14 = 99%.
    expect(percents([0, 0, 1, 1, 5])).toEqual([72, 14, 14, 0, 0]);
  });

  it('gives every row a zero share when nothing is counted', () => {
    expect(ratingHistogramRows([]).every((row) => row.share === 0)).toBe(true);
  });
});

describe('moneyParts', () => {
  it('splits the sign and cents off in the locale’s own order', () => {
    expect(moneyParts('en-US', 1425, 'usd')).toEqual({
      before: '$',
      whole: '14',
      fraction: '25',
      after: '',
    });
    // German euros: the sign after the amount.
    expect(moneyParts('de-DE', 123456, 'eur')).toMatchObject({
      before: '',
      whole: '1.234',
      fraction: '56',
      after: '€',
    });
    // Yen has no minor unit: ¥2,000 is 2000, with no fraction.
    expect(moneyParts('en-US', 2000, 'jpy')).toEqual({
      before: '¥',
      whole: '2,000',
      fraction: '',
      after: '',
    });
    // ISK is whole, but Stripe counts it in hundredths: 50000 is 500 kr.
    expect(moneyParts('en-US', 50_000, 'isk').whole).toBe('500');
  });
});

describe('formatMoney', () => {
  // Stripe amounts are in each currency's smallest unit, which is not
  // always cents (Intl output normalised to plain spaces).
  const show = (text: string) => text.replace(/\s+/gu, ' ');

  it('reads the amount in the currency’s own unit', () => {
    expect(show(formatMoney('en-US', 4_900, 'usd'))).toBe('$49');
    expect(show(formatMoney('en-US', 1_425, 'usd'))).toBe('$14.25');
    expect(show(formatMoney('en-US', 5_000, 'jpy'))).toBe('¥5,000');
    expect(show(formatMoney('en-US', 5_120, 'kwd'))).toBe('KWD 5.12');
    expect(show(formatMoney('en-US', 500, 'isk'))).toBe('ISK 5');
    expect(show(formatMoneyExact('en-US', 5_000, 'jpy'))).toBe('¥5,000');
    expect(show(formatMoneyExact('en-US', 5_120, 'kwd'))).toBe('KWD 5.120');
  });
});

describe('parseAmountCents', () => {
  // What the buyer types is in the same units formatMoney shows, so a
  // JPY buyer who types the shown minimum of ¥500 is charged ¥500.
  it('reads a typed amount in the currency’s own unit', () => {
    expect(parseAmountCents('12,50', 'usd')).toBe(1_250);
    expect(parseAmountCents('500', 'jpy')).toBe(500);
    expect(parseAmountCents('5.12', 'kwd')).toBe(5_120);
    expect(parseAmountCents('5', 'isk')).toBe(500);
    expect(parseAmountCents('5.5', 'jpy')).toBeNull();
    expect(parseAmountCents('12.505', 'usd')).toBeNull();
  });
});
