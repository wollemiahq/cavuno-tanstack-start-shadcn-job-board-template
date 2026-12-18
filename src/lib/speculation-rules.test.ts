import { describe, expect, it } from 'vitest';

import URL_WORDS from '../url-words.json';
import { buildSpeculationRulesJson } from './speculation-rules';

interface ParsedSpeculationRules {
  prefetch: Array<{
    eagerness: string;
    where: {
      and: Array<{
        href_matches?: string;
        not?: {
          href_matches?: string[];
          selector_matches?: string;
        };
      }>;
    };
  }>;
}

function parseRules(
  locale: string,
  options?: Parameters<typeof buildSpeculationRulesJson>[1],
) {
  // SAFETY: `buildSpeculationRulesJson` always serializes `{ prefetch: [...] }`.
  const parsed = JSON.parse(
    buildSpeculationRulesJson(locale, options),
  ) as ParsedSpeculationRules;
  expect(parsed.prefetch).toHaveLength(1);
  expect(parsed.prefetch[0]?.eagerness).toBe('moderate');
  const clauses = parsed.prefetch[0]!.where.and;
  const hrefMatches =
    clauses.find((c) => c.not?.href_matches)?.not?.href_matches ?? [];
  const selectorMatches =
    clauses.find((c) => c.not?.selector_matches)?.not?.selector_matches ?? '';
  return { hrefMatches, selectorMatches };
}

describe('buildSpeculationRulesJson', () => {
  it('excludes all English private, auth, employer, tokenized, and machine routes without loose prefix globs', () => {
    const { hrefMatches, selectorMatches } = parseRules('en', {
      baseLocale: 'en',
    });

    for (const required of [
      '/auth',
      '/auth/*',
      '/account',
      '/account/*',
      '/me',
      '/me/*',
      '/employers',
      '/employers/*',
      '/employer',
      '/employer/*',
      '/messages',
      '/messages/*',
      '/settings',
      '/settings/*',
      '/email-preferences',
      '/matches',
      '/saved-jobs',
      '/authorize',
      '/oauth',
      '/oauth/*',
      '/alerts',
      '/alerts/*',
      '/subscribe',
      '/subscribe/*',
      '/purchases',
      '/purchases/*',
      '/password',
      '/post',
      '/post/*',
      '/go',
      '/go/*',
      '/_serverFn',
      '/_serverFn/*',
      '/api',
      '/api/*',
      '/.well-known',
      '/.well-known/*',
      '/sitemap.xml',
    ]) {
      expect(hrefMatches).toContain(required);
    }

    // Never emit loose globs like `/me*` that collide with `/media-kit`.
    expect(hrefMatches.some((p) => p.endsWith('*') && !p.endsWith('/*'))).toBe(
      false,
    );
    expect(selectorMatches).toContain('[rel~=nofollow]');
    expect(selectorMatches).toContain('[hreflang]');
    expect(selectorMatches).toContain('[data-no-speculation]');
  });

  it('includes localized and prefixed private URL words for non-English locales', () => {
    const { hrefMatches } = parseRules('de', {
      baseLocale: 'en',
      words: URL_WORDS,
    });

    for (const required of [
      '/konto',
      '/konto/*',
      '/de/konto',
      '/de/konto/*',
      '/arbeitgeber',
      '/arbeitgeber/*',
      '/de/arbeitgeber',
      '/de/arbeitgeber/*',
      '/mein-bereich',
      '/de/mein-bereich/*',
      '/gespeicherte-jobs',
      '/de/gespeicherte-jobs',
      '/stellenanzeige-schalten',
      '/de/stellenanzeige-schalten/*',
      '/nachrichten',
      '/de/nachrichten/*',
      '/einstellungen',
      '/de/einstellungen/*',
      '/jobalarm',
      '/de/jobalarm/*',
    ]) {
      expect(hrefMatches).toContain(required);
    }

    // Every non-English locale in url-words.json translates its private routes.
    for (const [locale, words] of Object.entries(URL_WORDS)) {
      const result = parseRules(locale, { baseLocale: 'en', words: URL_WORDS });
      if (words.account) {
        expect(result.hrefMatches).toContain(`/${locale}/${words.account}`);
      }
      if (words.employers) {
        expect(result.hrefMatches).toContain(`/${locale}/${words.employers}`);
        expect(result.hrefMatches).toContain(`/${locale}/${words.employers}/*`);
      }
      if (words.messages) {
        expect(result.hrefMatches).toContain(`/${locale}/${words.messages}`);
      }
    }
  });

  it('includes retired URL words when present', () => {
    const { hrefMatches } = parseRules('nl', {
      baseLocale: 'nl',
      words: URL_WORDS,
      previousWords: { nl: { messages: ['oud-berichten'] } },
    });

    expect(hrefMatches).toContain('/berichten');
    expect(hrefMatches).toContain('/oud-berichten');
    expect(hrefMatches).toContain('/oud-berichten/*');
  });
});
