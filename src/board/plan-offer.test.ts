import { describe, expect, it } from 'vitest';

import { formatPlanPrice } from './plan-offer';

// Intl output normalised to plain spaces.
const show = (text: string) => text.replace(/\s+/gu, ' ');

describe('formatPlanPrice', () => {
  it('shows Stripe amounts in each currency’s own unit', () => {
    expect(
      show(
        formatPlanPrice({
          currency: 'usd',
          amountCents: 4_900,
          stripePriceId: null,
        }),
      ),
    ).toBe('$49');
    expect(
      show(
        formatPlanPrice({
          currency: 'usd',
          amountCents: 4_950,
          stripePriceId: null,
        }),
      ),
    ).toBe('$49.50');
    expect(
      show(
        formatPlanPrice({
          currency: 'jpy',
          amountCents: 5_000,
          stripePriceId: null,
        }),
      ),
    ).toBe('¥5,000');
    expect(
      show(
        formatPlanPrice({
          currency: 'kwd',
          amountCents: 5_120,
          stripePriceId: null,
        }),
      ),
    ).toBe('KWD 5.12');
  });
});
