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

/** Whole currencies Stripe still counts in hundredths: 5 ISK is `500`. */
const WHOLE_CURRENCIES_IN_HUNDREDTHS = new Set(['isk', 'ugx']);

/**
 * An amount a person typed ("12", "12.50", "12,50") → Stripe's unit for the
 * currency; null when it is not a number or has more decimals than the
 * currency allows (none for JPY or ISK, two otherwise, since Stripe needs a
 * three-decimal currency's last digit to be 0).
 */
export function toStripeAmount(input: string, currency: string): number | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.');
  const digits = stripeMinorUnitDigits(currency);
  const typedDecimals =
    digits === 0 || WHOLE_CURRENCIES_IN_HUNDREDTHS.has(currency.toLowerCase())
      ? 0
      : 2;
  const pattern = typedDecimals === 0 ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  if (!pattern.test(normalized)) return null;
  return Math.round(Number(normalized) * 10 ** digits);
}
