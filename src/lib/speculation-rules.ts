import { baseLocale } from '../paraglide/runtime';
import { BOARD_PREVIOUS_URL_WORDS, BOARD_URL_WORDS } from './url-words';

import type { PreviousUrlWords, UrlWords } from './url-words';

/**
 * Canonical first path segments that must never be speculatively prefetched:
 * auth flows, private/account/employer surfaces, transactional/tokenized links,
 * outbound redirects, and machine/RPC endpoints.
 */
export const SPECULATION_EXCLUDED_SEGMENTS: readonly string[] = [
  // Auth & private user surfaces
  'auth',
  'account',
  'me',
  'saved-jobs',
  'matches',
  'messages',
  'settings',
  'email-preferences',
  'memberships',
  'authorize',
  'password',
  'logout',
  // Employer workspace, posting, checkout & tokenized actions
  'employers',
  'employer',
  'post',
  'alerts',
  'subscribe',
  'purchases',
  'tip',
  // Redirects, OAuth, RPCs & machine endpoints
  'go',
  'apply',
  'oauth',
  '_serverFn',
  'api',
  '.well-known',
  'mcp',
  'embed',
  'coming-soon-gate',
  'og',
  'sitemap.xml',
  'sitemap',
];

const EXCLUDED_SELECTOR =
  '[rel~=nofollow], [download], [target="_blank"], [hreflang], [data-no-speculation]';

const jsonCache = new Map<string, string>();

/**
 * Build the inline `<script type="speculationrules">` JSON for `locale`.
 *
 * Uses exact `/${word}` and `/${word}/*` patterns (never loose prefix globs
 * like `/me*` that would collide with public slugs) for both canonical English
 * and the active locale's current + retired translated words, plus prefixed
 * `/${locale}/...` forms when `locale !== baseLocale`. Language-switcher links
 * carry `hreflang` and are excluded by selector so switching locales on a
 * private route cannot prefetch another locale's private URL.
 */
export function buildSpeculationRulesJson(
  locale: string,
  options?: {
    baseLocale?: string;
    words?: UrlWords;
    previousWords?: PreviousUrlWords;
  },
): string {
  const effectiveBase = options?.baseLocale ?? baseLocale;
  const wordsByLocale = options?.words ?? BOARD_URL_WORDS;
  const prevByLocale = options?.previousWords ?? BOARD_PREVIOUS_URL_WORDS;
  const useDefaultCache = options === undefined;

  if (useDefaultCache) {
    const cached = jsonCache.get(locale);
    if (cached !== undefined) return cached;
  }

  const localeWords = wordsByLocale[locale];
  const localePrev = prevByLocale[locale];
  const segmentSet = new Set<string>();

  for (const canonical of SPECULATION_EXCLUDED_SEGMENTS) {
    segmentSet.add(canonical);
    const translated = localeWords?.[canonical];
    if (translated) segmentSet.add(translated);
    const retired = localePrev?.[canonical];
    if (retired) {
      for (const oldWord of retired) {
        if (oldWord) segmentSet.add(oldWord);
      }
    }
  }

  const hrefMatches: string[] = [];
  const prefixed = locale !== effectiveBase;
  for (const seg of segmentSet) {
    hrefMatches.push(`/${seg}`, `/${seg}/*`);
    if (prefixed) {
      hrefMatches.push(`/${locale}/${seg}`, `/${locale}/${seg}/*`);
    }
  }

  const json = JSON.stringify({
    prefetch: [
      {
        where: {
          and: [
            { href_matches: '/*' },
            { not: { href_matches: hrefMatches } },
            { not: { selector_matches: EXCLUDED_SELECTOR } },
          ],
        },
        eagerness: 'moderate',
      },
    ],
  });

  if (useDefaultCache && jsonCache.size < 32) {
    jsonCache.set(locale, json);
  }
  return json;
}
