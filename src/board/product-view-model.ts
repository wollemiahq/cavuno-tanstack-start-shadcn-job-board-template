/**
 * Display values for digital products: prices, file sizes, file-type chips
 * and star ratings. Pure functions over the Board API wire shapes so the
 * listing, product page, download page and library word them the same way.
 */

import { fromStripeAmount, toStripeAmount } from '@/lib/stripe-currency';

const numberFormats = new Map<string, Intl.NumberFormat>();
function getNumberFormat(
  key: string,
  locale: string,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  let fmt = numberFormats.get(key);
  if (!fmt) {
    if (numberFormats.size >= 64) numberFormats.clear();
    fmt = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, fmt);
  }
  return fmt;
}
import type {
  BoardUser,
  Product,
  ProductDetailRow,
  ProductPrice,
  PurchaseSummary,
} from '@cavuno/board';

export function formatMoney(
  locale: string,
  amountCents: number,
  currency: string,
): string {
  const amount = fromStripeAmount(amountCents, currency);
  const whole = Number.isInteger(amount);
  const code = currency.toUpperCase();
  return getNumberFormat(`m:${locale}:${code}:${whole ? 0 : 2}`, locale, {
    style: 'currency',
    currency: code,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Exact amount with cents, for receipts and order summaries. */
export function formatMoneyExact(
  locale: string,
  amountCents: number,
  currency: string,
): string {
  const code = currency.toUpperCase();
  return getNumberFormat(`e:${locale}:${code}`, locale, {
    style: 'currency',
    currency: code,
  }).format(fromStripeAmount(amountCents, currency));
}

/**
 * An amount split for a deal price ("$14²⁵"): the currency sign and the
 * fraction set small, in the locale's own order ("14,25 €" keeps the sign
 * after). Zero-decimal currencies have no fraction.
 */
export function moneyParts(
  locale: string,
  amountCents: number,
  currency: string,
) {
  const code = currency.toUpperCase();
  const format = getNumberFormat(`e:${locale}:${code}`, locale, {
    style: 'currency',
    currency: code,
  });
  const parts = format.formatToParts(fromStripeAmount(amountCents, currency));
  const result = { before: '', whole: '', fraction: '', after: '' };
  let seenNumber = false;
  for (const part of parts) {
    if (part.type === 'integer' || part.type === 'group') {
      result.whole += part.value;
      seenNumber = true;
    } else if (part.type === 'fraction') {
      result.fraction = part.value;
    } else if (part.type === 'decimal') {
      // Implied by the raised fraction.
    } else if (seenNumber) {
      result.after += part.value;
    } else {
      result.before += part.value;
    }
  }
  return {
    ...result,
    before: result.before.trim(),
    after: result.after.trim(),
  };
}

export type PriceLabel =
  | { kind: 'free' }
  | { kind: 'fixed'; amount: string }
  /** "$5+": the minimum a buyer may pay. */
  | { kind: 'pay_what_you_want'; minimum: string; suggested: string | null };

export function priceLabel(price: ProductPrice, locale: string): PriceLabel {
  if (price.kind === 'free' || !price.currency) return { kind: 'free' };
  if (price.kind === 'fixed') {
    return {
      kind: 'fixed',
      amount: formatMoney(locale, price.amountCents, price.currency),
    };
  }
  const minimumCents = price.minimumCents ?? price.amountCents;
  return {
    kind: 'pay_what_you_want',
    minimum: formatMoney(locale, minimumCents, price.currency),
    suggested:
      price.suggestedCents != null
        ? formatMoney(locale, price.suggestedCents, price.currency)
        : null,
  };
}

/** The minimum a pay-what-you-want buyer may pay, in cents. */
export function minimumAmountCents(price: ProductPrice): number {
  return price.kind === 'pay_what_you_want'
    ? (price.minimumCents ?? price.amountCents)
    : price.amountCents;
}

/**
 * The amount the buyer typed, in the currency's normal units ("12", "12.50",
 * "12,50") → Stripe's unit for it, the same unit `formatMoney` reads.
 */
export function parseAmountCents(
  input: string,
  currency: string,
): number | null {
  return toStripeAmount(input, currency);
}

/** `12.4 MB` in the viewer's locale; null when the size is unknown. */
export function formatFileSize(
  locale: string,
  bytes: number | null | undefined,
): string | null {
  if (bytes == null) return null;
  const units = [
    ['gigabyte', 1e9],
    ['megabyte', 1e6],
    ['kilobyte', 1e3],
  ] as const;
  for (const [unit, size] of units) {
    if (bytes >= size) {
      const maxDigits = bytes >= size * 10 ? 0 : 1;
      return getNumberFormat(`s:${locale}:${unit}:${maxDigits}`, locale, {
        style: 'unit',
        unit,
        maximumFractionDigits: maxDigits,
      }).format(bytes / size);
    }
  }
  // Under 1 kB still reads as a size people recognise (`0.1 kB`).
  return getNumberFormat(`s:${locale}:kilobyte:1`, locale, {
    style: 'unit',
    unit: 'kilobyte',
    maximumFractionDigits: 1,
  }).format(Math.max(bytes, 100) / 1e3);
}

/**
 * `['pdf', 'csv', 'link']` → `['PDF', 'CSV']`: the file-type chips. Links
 * are counted separately (`facts.linkCount`), so `link` is left out here.
 */
export function fileTypeLabels(fileTypes: readonly string[]): string[] {
  return [
    ...new Set(
      fileTypes
        .filter((fileType) => fileType !== 'link')
        .map((fileType) => fileType.toUpperCase()),
    ),
  ];
}

/** The short badge for a download row from its content type or name. */
export function fileBadge(
  displayName: string,
  contentType: string | null,
): string {
  const extension = /\.([a-z0-9]{1,5})$/i.exec(displayName)?.[1];
  if (extension) return extension.toUpperCase();
  const subtype = contentType?.split('/')[1]?.split(/[+;.-]/)[0];
  return subtype ? subtype.slice(0, 4).toUpperCase() : 'FILE';
}

/** One decimal place, as the stars read ("4.8"). */
export function formatRating(locale: string, average: number): string {
  return getNumberFormat(`r:${locale}`, locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(average);
}

/**
 * One facts-table row: `text` shows its value, `check` is a yes/no row the
 * page shows as a tick or a cross.
 */
export type ProductFactRow = ProductDetailRow;

/**
 * The product page's facts table: the seller's own detail rows, then the
 * computed rows (pages, files) the seller has not already given. A computed
 * row is left out when a seller row of either kind has the same label,
 * compared trimmed and case-insensitively against the computed row's
 * localized label, so a seller's "Pages: 1 or 2 per template" wins over the
 * counted "Pages: 20".
 */
export function productFactRows(
  details: readonly ProductFactRow[],
  computed: readonly ProductFactRow[],
): ProductFactRow[] {
  const key = (label: string) => label.trim().toLocaleLowerCase();
  const sellerLabels = new Set(details.map((row) => key(row.label)));
  return [
    ...details,
    ...computed.filter((row) => !sellerLabels.has(key(row.label))),
  ];
}

/**
 * The signed-in buyer's purchase of this product, from their library (newest
 * first): the newest one that can still be delivered, or null.
 */
export function ownedPurchase(
  purchases: readonly PurchaseSummary[],
  productSlug: string,
): PurchaseSummary | null {
  return (
    purchases.find(
      (purchase) => purchase.product.slug === productSlug && purchase.available,
    ) ?? null
  );
}

/**
 * The email a signed-in visitor can buy with straight away, skipping the
 * "Before you pay" step, or null when the step has something to ask: a
 * guest or an unverified email (where the link goes), a pay-what-you-want
 * amount, or the product's own questions. The step's optional marketing
 * checkbox doesn't hold a buyer back: skipping the step only leaves it
 * unticked.
 */
export function directCheckoutEmail(
  product: Pick<Product, 'price' | 'questions'>,
  user: Pick<BoardUser, 'email' | 'emailVerified'> | null,
): string | null {
  if (!user?.emailVerified || !user.email) return null;
  if (product.questions.length > 0) return null;
  if (product.price.kind === 'pay_what_you_want') return null;
  return user.email;
}

/**
 * The rating histogram's rows, 5 stars first. The API counts reviews per
 * star with 1 star first; each row's share is of all counted reviews,
 * rounded to whole percents that add up to 100 (largest remainder), so the
 * shown percents never total 99 or 102.
 */
export function ratingHistogramRows(
  histogram: readonly number[],
): Array<{ stars: number; count: number; share: number }> {
  const total = histogram.reduce((sum, count) => sum + Math.max(0, count), 0);
  const rows = [5, 4, 3, 2, 1].map((stars) => {
    const count = Math.max(0, histogram[stars - 1] ?? 0);
    const exact = total > 0 ? (count * 100) / total : 0;
    return { stars, count, percent: Math.floor(exact), rest: exact % 1 };
  });
  let missing =
    total > 0 ? 100 - rows.reduce((sum, r) => sum + r.percent, 0) : 0;
  for (const row of [...rows].sort((a, b) => b.rest - a.rest)) {
    if (missing <= 0) break;
    row.percent += 1;
    missing -= 1;
  }
  return rows.map(({ stars, count, percent }) => ({
    stars,
    count,
    share: percent / 100,
  }));
}

/** "71%" in the viewer's locale, in whole percents. */
export function formatShare(locale: string, share: number): string {
  return getNumberFormat(`p:${locale}`, locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(share);
}
