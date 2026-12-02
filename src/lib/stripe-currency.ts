/**
 * Board API money is in Stripe's smallest unit for its currency
 * (`amountCents` and friends). That is not always cents: JPY has no
 * subunit, KWD has three decimals, and ISK and UGX are whole currencies that
 * Stripe still counts in hundredths. `Intl` disagrees with Stripe on that
 * last pair, so convert with these rules, never with `Intl`'s digits or a
 * fixed `/ 100`.
 * @see https://docs.stripe.com/currencies#zero-decimal
 * @see https://docs.stripe.com/currencies#special-cases
 */

const ZERO_DECIMAL_CURRENCIES = new Set([
  'bif',
  'clp',
  'djf',
  'gnf',
  'jpy',
  'kmf',
  'krw',
  'mga',
  'pyg',
  'rwf',
  'vnd',
  'vuv',
  'xaf',
  'xof',
  'xpf',
]);

/** Stripe counts these in thousandths: 5.12 KWD is `5120`. */
const THREE_DECIMAL_CURRENCIES = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);

/**
 * Digits between a Stripe amount and the amount a person reads: 0 for JPY,
 * 3 for KWD, 2 for everything else (including ISK and UGX).
 */
export function stripeMinorUnitDigits(currency: string): 0 | 2 | 3 {
  const code = currency.toLowerCase();
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  return 2;
}

/** A Stripe amount in the currency's normal units: `4900` USD is `49`. */
export function fromStripeAmount(amount: number, currency: string): number {
  return amount / 10 ** stripeMinorUnitDigits(currency);
}
