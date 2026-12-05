import { describe, expect, it } from 'vitest';

import { fromStripeAmount } from './stripe-currency';

describe('fromStripeAmount', () => {
  it('reads Stripe amounts in each currency’s own unit', () => {
    expect(fromStripeAmount(4_900, 'usd')).toBe(49);
    expect(fromStripeAmount(4_950, 'usd')).toBe(49.5);
    expect(fromStripeAmount(5_000, 'jpy')).toBe(5000);
    expect(fromStripeAmount(5_120, 'kwd')).toBe(5.12);
    expect(fromStripeAmount(50_000, 'isk')).toBe(500);
  });
});
