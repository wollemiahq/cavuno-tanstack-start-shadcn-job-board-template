/**
 * Whether a jobs or salary page may link a related page. Only public reads
 * are kept settled per isolate (see `settled-cache.ts`: each request awaits
 * its own read before storing it), so a page never makes a per-row call.
 *
 * - A role's salary page is linked only when its own read says `indexable`.
 * - A role's jobs page is linked only when its category resolves (some
 *   salary titles have no jobs category, and `/jobs/{slug}` 404s).
 *
 * A not-found answer is cached like any other. A failed read gets no link
 * and is remembered for a short while, so an outage costs one read per slug
 * every few seconds instead of one per page.
 */
import { isNotFound } from '@cavuno/board';

import { getBoard } from '../lib/board';
import { hasPersonalizedHeaders } from '../lib/personalized-headers';
import { createSettledCache } from '../lib/settled-cache';
import { getLocale } from '../paraglide/runtime';
import { listingCacheKey } from './listing-place-cache';

const verdictCache = createSettledCache<string, string | null>({
  ttlMs: 5 * 60_000,
  maxEntries: 2_000,
});
const failedCache = createSettledCache<string, true>({
  ttlMs: 30_000,
  maxEntries: 2_000,
});

/** Long enough for a normal cold read (p90 about 1 s), short of a stall. */
const VERDICT_DEADLINE_MS = 1_500;

/**
 * The cached answer for `key`, or `read`'s. `read` resolves the slug to
 * link (or `null`); a not-found error means `null`, any other error means
 * no link for now.
 */
async function cachedVerdict(
  key: string,
  headers: Record<string, string>,
  read: () => Promise<string | null>,
): Promise<string | null> {
  const cacheable = !hasPersonalizedHeaders(headers);
  if (cacheable) {
    const cached = verdictCache.get(key);
    if (cached !== undefined) return cached;
    if (failedCache.get(key)) return null;
  }
  // The link is optional, so the page never waits long for it: past the
  // deadline the page renders without it, and the read, still owned by
  // this request, can still cache a public answer if it settles in time.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      if (cacheable) failedCache.set(key, true);
      resolve(null);
    }, VERDICT_DEADLINE_MS);
  });
  try {
    return await Promise.race([readVerdict(key, cacheable, read), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function readVerdict(
  key: string,
  cacheable: boolean,
  read: () => Promise<string | null>,
): Promise<string | null> {
  const readAt = Date.now();
  try {
    const value = await read();
    if (cacheable) verdictCache.set(key, value, readAt);
    return value;
  } catch (error) {
    if (isNotFound(error)) {
      if (cacheable) verdictCache.set(key, null, readAt);
      return null;
    }
    // Stamped when the failure lands, so a slow failure still gets the
    // full back-off instead of expiring on arrival.
    if (cacheable) failedCache.set(key, true);
    console.warn(
      JSON.stringify({
        message: 'cross-link verdict read failed',
        key: key.split('\u0000').slice(1).join(':'),
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return null;
  }
}

/**
 * The slug of the role's `/salaries/titles/{slug}` page when that page is
 * indexable, else `null`.
 */
export function indexableSalaryTitleSlug(
  slug: string,
  headers: Record<string, string>,
): Promise<string | null> {
  const locale = getLocale();
  return cachedVerdict(
    listingCacheKey('salary-title', locale, slug),
    headers,
    async () => {
      const title = await getBoard().salaries.titles.retrieve(
        slug,
        { locale },
        { headers },
      );
      return title.indexable ? title.canonicalSlug : null;
    },
  );
}

/**
 * The canonical slug of the role's `/jobs/{slug}` category page, or `null`
 * when the category does not exist.
 */
export function jobsCategorySlug(
  slug: string,
  headers: Record<string, string>,
): Promise<string | null> {
  return cachedVerdict(
    listingCacheKey('jobs-category', getLocale(), slug),
    headers,
    async () => {
      const category = await getBoard().taxonomy.categories.resolve(slug, {
        headers,
      });
      return category.redirectTo ?? category.canonicalSlug;
    },
  );
}
