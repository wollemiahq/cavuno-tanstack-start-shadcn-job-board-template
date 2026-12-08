import { isBoardApiError, isNotFound } from '@cavuno/board';
/**
 * Route-family-owned server boundary for companies listing + profile pages.
 *
 * Head meta + breadcrumb/salary JSON-LD are computed here so route modules
 * do not import `@cavuno/board/seo` or breadcrumbsCopy for head()/module
 * scope — same pattern as jobs-listing-pages / getJobDetailPage.
 */
import {
  BOARD_PATHS,
  boardUrl,
  companyMarketPath,
  companyPath,
  companySalaryPath,
} from '@cavuno/board/paths';
import {
  buildSalaryFaq,
  companyCategorySalaryJsonLd,
  companySalaryJsonLd,
  createBreadcrumbJsonLd,
  faqJsonLd,
  formatSalaryStatRange,
} from '@cavuno/board/seo';
import { createServerFn } from '@tanstack/react-start';

import { COMPANY_JOBS_PREVIEW_COUNT } from '../board/company-jobs-preview';
import {
  companyCategorySalaryPath,
  indexableSalaryItems,
  salaryCompanyCategoryTitle,
  salaryCompanyMetaDescription,
  salaryCompanyTitle,
} from '../board/salary-view-model';
import { getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import { readBoardContext } from '../lib/board-context-cache';
import { headTitle } from '../lib/page-title';
import { readPublicOrigin } from '../lib/public-origin';
import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { gatedRead } from './board-access';
import {
  isSalaryPageNoindex,
  noindexFollow,
  settled,
} from './place-listing-helpers';
import { profileCustomFilters } from './profile-filter-fields';
import {
  indexableSalaryTitleSlug,
  jobsCategorySlug,
} from './salary-link-verdicts';

import { breadcrumbsCopy } from '@/copy-groups/breadcrumbs';
import type { CustomFieldSearch } from '@/lib/custom-field-filters';
import {
  reachableCountOf,
  readReachablePage,
  searchNumber,
} from '@/lib/pagination';
import { composeSalaryFaqs } from '@/lib/salary-faq';
import { boardLanguageUrl, selfUrl } from '@/lib/self-url';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = { [key: string]: JsonValue };
type CompanySalaryWire = { salarySampleCount?: number | null };
type SalarySummaryEmpty = {
  overallSalary: null;
  byCategory: never[];
  currency: string | null;
};
type OrganizationJsonLd = {
  '@type': 'Organization';
  '@id': string;
  name: string;
  identifier: string;
  description?: string;
  url: string;
  logo?: string;
  sameAs?: string[];
};

function isCompanySearchUnavailable<T>(error: T) {
  return isBoardApiError(error) && error.code === 'search_unavailable';
}

function asJsonObjects<T>(value: T): JsonObject[] {
  // SAFETY: JSON.stringify removes non-JSON values and JSON.parse returns the
  // plain data needed by the route JSON-LD payload.
  return JSON.parse(JSON.stringify(value)) as JsonObject[];
}

/** Public company wire field; treat missing/undefined as 0 (pre-field APIs). */
function companySalarySampleCount<T>(company: T): number {
  if (company === null || company === undefined || Object(company) !== company)
    return 0;
  // SAFETY: Public company payloads are object records here; the optional
  // salarySampleCount field is decoded before it affects behavior.
  const wire = company as CompanySalaryWire;
  const count = searchNumber(wire.salarySampleCount);
  return count && count > 0 ? count : 0;
}

async function seoBase() {
  const [boardContext, origin] = await Promise.all([
    readBoardContext(),
    readPublicOrigin(),
  ]);
  return {
    boardName: boardContext.name,
    language: boardContext.language,
    origin,
  };
}

/** /companies/ index — list/search + markets + head + breadcrumb JSON-LD. */
export const getCompaniesIndexPage = createServerFn({ method: 'GET' })
  .validator(
    (input: {
      query?: string;
      customFields?: CustomFieldSearch;
      offset: number;
      limit: number;
    }) => input,
  )
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      const custom = await profileCustomFilters(
        'company',
        data.customFields,
        headers,
      );
      const searching = Boolean(data.query || custom.clauses);
      const [pageResult, markets, seo, customFilterFields] = await Promise.all([
        (async () => {
          try {
            const page = searching
              ? await board.companies.search(
                  {
                    query: data.query,
                    customFields: custom.clauses,
                    offset: data.offset,
                    limit: data.limit,
                  },
                  undefined,
                  { headers },
                )
              : await board.companies.list(
                  { offset: data.offset, limit: data.limit },
                  { headers },
                );
            return { page, searchUnavailable: false };
          } catch (error) {
            if (searching && isCompanySearchUnavailable(error)) {
              return {
                page: { data: [], count: 0 },
                searchUnavailable: true,
              };
            }
            throw error;
          }
        })(),
        board.companies.markets({ limit: 24 }, { headers }).catch(() => null),
        seoBase(),
        custom.fields,
      ]);
      const head = {
        meta: [
          {
            title: headTitle(seo.boardName, m.companiesIndex_metaTitle()),
          },
          {
            name: 'description',
            content: m.companiesIndex_metaDescription({
              boardName: seo.boardName,
            }),
          },
        ],
        links: [
          {
            rel: 'canonical',
            href: selfUrl(seo.origin, BOARD_PATHS.companies),
          },
        ],
      };
      const c = breadcrumbsCopy();
      const jsonLd = asJsonObjects(
        [
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            { label: c.companies },
          ]),
        ].filter((entry) => entry !== null),
      );
      return {
        page: pageResult.page,
        searchUnavailable: pageResult.searchUnavailable,
        markets: indexableMarkets(markets?.data ?? []),
        seo,
        head,
        jsonLd,
        customFilterFields,
      };
    }),
  );

/**
 * Markets whose pages the Board API marks indexable, so link lists point only
 * at market pages that can be indexed (the others render `noindex, follow`).
 */
function indexableMarkets<T extends { readonly indexable: boolean }>(
  markets: readonly T[],
): T[] {
  return markets.filter((market) => market.indexable);
}

/**
 * /companies/markets/$market — market resolve + listing + head in ONE server fn.
 *
 * Trade-off: resolve joins the same Promise.all as the listing query, so an
 * alias slug that 308-redirects still fetches a listing that is then discarded.
 * That path is rare; the common path saves a full serial round-trip wave.
 */
export const getCompaniesMarketPage = createServerFn({ method: 'GET' })
  .validator(
    (input: {
      marketSlug: string;
      query?: string;
      offset: number;
      limit: number;
    }) => input,
  )
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      // Market resolve used to be a separate `await` in the route loader,
      // serializing an extra upstream round trip (and an extra /_serverFn hop
      // on client-side navigation) in front of the listing + markets + SEO batch.
      // The listing outcome is CAPTURED rather than awaited directly: the
      // companies listing rejects (400/404) on an unknown market slug, so
      // once it shares this batch with the resolve, an unrecognised slug
      // would reject the batch before the resolve's verdict could be read —
      // a 404 page turning into a 500. The resolve decides; on a market that
      // really exists the listing error is re-thrown unchanged below.
      const [market, pageResult, markets, seo] = await Promise.all([
        (async () => {
          try {
            return await board.companies.markets.resolve(data.marketSlug, {
              headers,
            });
          } catch (error) {
            if (isNotFound(error)) return null;
            throw error;
          }
        })(),
        (async () => {
          try {
            return {
              ok: true as const,
              value: await (data.query
                ? board.companies.search(
                    {
                      query: data.query,
                      marketSlug: data.marketSlug,
                      offset: data.offset,
                      limit: data.limit,
                    },
                    undefined,
                    { headers },
                  )
                : board.companies.list(
                    {
                      marketSlug: data.marketSlug,
                      offset: data.offset,
                      limit: data.limit,
                    },
                    { headers },
                  )),
            };
          } catch (error) {
            return { ok: false as const, error };
          }
        })(),
        board.companies.markets({ limit: 24 }, { headers }).catch(() => null),
        seoBase(),
      ]);
      if (!market) return { kind: 'not_found' as const };
      if (market.redirectTo) {
        return { kind: 'redirect' as const, to: market.redirectTo };
      }
      const searchUnavailable =
        !pageResult.ok &&
        Boolean(data.query) &&
        isCompanySearchUnavailable(pageResult.error);
      if (!pageResult.ok && !searchUnavailable) throw pageResult.error;
      const page = pageResult.ok ? pageResult.value : { data: [], count: 0 };
      const head = noindexFollow(
        {
          meta: [
            {
              title: headTitle(
                seo.boardName,
                m.marketPage_metaTitle({ market: market.displayName }),
              ),
            },
            {
              name: 'description',
              content: m.marketPage_metaDescription({
                market: market.displayName,
                boardName: seo.boardName,
              }),
            },
          ],
          links: [
            {
              rel: 'canonical',
              href: selfUrl(seo.origin, companyMarketPath(data.marketSlug)),
            },
          ],
        },
        // A search view canonicalizes to the plain page and is left alone; an
        // absent verdict (an older API) stays indexable.
        !data.query && market.indexable === false,
      );
      const c = breadcrumbsCopy();
      const jsonLd = asJsonObjects(
        [
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            {
              label: c.companies,
              href: selfUrl(seo.origin, BOARD_PATHS.companies),
            },
            { label: market.displayName },
          ]),
        ].filter((entry) => entry !== null),
      );
      return {
        kind: 'ok' as const,
        market,
        page,
        searchUnavailable,
        markets: indexableMarkets(markets?.data ?? []),
        seo,
        head,
        jsonLd,
      };
    }),
  );

/** Company profile head + breadcrumb JSON-LD (data still loaded in route). */
/**
 * /companies/$slug — the whole profile in ONE server fn.
 *
 * Company body, its jobs, the salary gate and the SEO base all resolve in a
 * SINGLE parallel batch; head + JSON-LD are then assembled synchronously.
 * This used to be a route-level `Promise.all` of three reads followed by a
 * separate awaited SEO call, which serialized a second upstream wave (and a
 * second /_serverFn hop on client-side navigation) purely to build head tags
 * out of data already in hand.
 */
/** Categories shown in the profile's salary teaser (matches queries.ts). */
const COMPANY_SALARY_SUMMARY_CATEGORIES = 5;

const EMPTY_SALARY_SUMMARY: SalarySummaryEmpty = {
  overallSalary: null,
  byCategory: [],
  currency: null,
};

export const getCompanyProfilePage = createServerFn({ method: 'GET' })
  .validator((input: { companySlug: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      // Start company, jobs preview slice (6 cards), SEO, and salary summary
      // in ONE parallel wave so a company with salaries never waits for a
      // second serial upstream round trip. The salary summary outcome is
      // captured via `settled` so a failure on a company without salaries is
      // ignored, while a non-404 failure on a company WITH salaries still throws.
      const [company, jobs, seo, salaryResult] = await Promise.all([
        board.companies.retrieve(data.companySlug, undefined, { headers }),
        board.companies.listJobs(data.companySlug, { limit: 6 }, { headers }),
        seoBase(),
        settled(
          board.companies.salaries.summary(data.companySlug, { headers }),
        ),
      ]);
      const hasSalaries = companySalarySampleCount(company) > 0;
      const salarySummary = (() => {
        if (!hasSalaries) return EMPTY_SALARY_SUMMARY;
        if (!salaryResult.ok) {
          if (isNotFound(salaryResult.error)) return EMPTY_SALARY_SUMMARY;
          throw salaryResult.error;
        }
        const salary = salaryResult.value;
        return {
          overallSalary: salary.overallSalary,
          // Only the profile's link rail reads these, so drop noindexed
          // categories before the cut: a top-N of hidden rows would
          // leave the teaser empty while indexable categories exist.
          byCategory: indexableSalaryItems(salary.topCategories).slice(
            0,
            COMPANY_SALARY_SUMMARY_CATEGORIES,
          ),
          currency: salary.currency,
        };
      })();
      // Meta is summary + open-role count — never strip full HTML description.
      const openCount = company.publishedJobCount ?? jobs.count ?? 0;
      const countLabel = new Intl.NumberFormat(getLocale()).format(openCount);
      const summary = company.summary?.trim() || null;
      const description = summary
        ? m.companyDetail_metaDescriptionWithSummary({
            summary,
            count: countLabel,
            boardName: seo.boardName,
          })
        : openCount > 0
          ? m.companyDetail_metaDescriptionWithCount({
              name: company.name,
              boardName: seo.boardName,
              count: countLabel,
            })
          : m.companyDetail_metaDescriptionFallback({
              name: company.name,
              board: seo.boardName,
            });
      const canonical = company.links.public
        ? boardLanguageUrl(company.links.public, seo.origin)
        : selfUrl(seo.origin, companyPath(company.slug));
      const head = {
        meta: [
          { title: headTitle(seo.boardName, company.name) },
          { name: 'description', content: description },
        ],
        links: [{ rel: 'canonical', href: canonical }],
      };
      const website = company.website
        ? /^https?:\/\//i.test(company.website)
          ? company.website
          : `https://${company.website}`
        : null;
      const c = breadcrumbsCopy();
      // Organization JSON-LD uses plain-text summary (schema text field).
      // Full HTML body stays on the page via Prose — not duplicated as stripped text.
      const mainEntity: OrganizationJsonLd = {
        '@type': 'Organization',
        '@id': `${canonical}#organization`,
        name: company.name,
        identifier: company.id,
        url: website ?? canonical,
      };
      if (summary) mainEntity.description = summary;
      if (company.logoUrl) mainEntity.logo = company.logoUrl;
      if (website) mainEntity.sameAs = [website];

      const jsonLd = asJsonObjects(
        [
          {
            '@context': 'https://schema.org',
            '@type': 'ProfilePage',
            url: canonical,
            mainEntity,
          },
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            { label: c.companies, href: selfUrl(seo.origin, '/companies') },
            { label: company.name },
          ]),
        ].filter((entry) => entry !== null),
      );
      return {
        company,
        jobs,
        salarySummary,
        hasSalaries,
        seo,
        head,
        jsonLd,
      };
    }),
  );

/** /companies/$slug/jobs — list/search jobs + head + breadcrumb JSON-LD. */
export const getCompanyJobsPage = createServerFn({ method: 'GET' })
  .validator(
    (input: {
      companySlug: string;
      q?: string;
      location?: string;
      offset: number;
      limit: number;
    }) => input,
  )
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      // Company + jobs + SEO in one wave. Salaries tab visibility uses
      // `company.salarySampleCount` on the public company wire (not a full
      // companies.salaries document) — that field is the job-count of the
      // salary sample and is free with retrieve.
      const [company, page, seo] = await Promise.all([
        board.companies.retrieve(data.companySlug, undefined, { headers }),
        readReachablePage(data.offset, data.limit, (offset) =>
          data.q
            ? board.jobs.search(
                {
                  query: data.q,
                  filters: data.location
                    ? {
                        companySlug: [data.companySlug],
                        location: data.location,
                      }
                    : { companySlug: [data.companySlug] },
                  offset,
                  limit: data.limit,
                },
                undefined,
                { headers },
              )
            : board.jobs.list(
                data.location
                  ? {
                      companySlug: [data.companySlug],
                      location: data.location,
                      offset,
                      limit: data.limit,
                    }
                  : {
                      companySlug: [data.companySlug],
                      offset,
                      limit: data.limit,
                    },
                { headers },
              ),
        ),
        seoBase(),
      ]);
      const openCount = company.publishedJobCount ?? page.count ?? 0;
      const isFiltered = Boolean(data.q || data.location);
      // Companies with <= COMPANY_JOBS_PREVIEW_COUNT open jobs already render
      // every job in full on the overview page and are omitted from the
      // sitemap. Redirect unfiltered hits temporarily so search engines
      // consolidate onto the overview page while staying reversible if the
      // company opens more roles later.
      if (!isFiltered && openCount <= COMPANY_JOBS_PREVIEW_COUNT) {
        return {
          kind: 'redirect' as const,
          companySlug: company.slug,
        };
      }
      // Prefer the dedicated sample count (API field). Fall back for older
      // APIs: never pull the full salary document just to gate a tab.
      const hasSalaries = companySalarySampleCount(company) > 0;
      const thinCompanyJobs = openCount <= COMPANY_JOBS_PREVIEW_COUNT;
      const head = noindexFollow(
        {
          meta: [
            {
              title: headTitle(
                seo.boardName,
                m.companyJobs_metaTitle({ company: company.name }),
              ),
            },
            {
              name: 'description',
              content: m.companyJobs_metaDescription({
                company: company.name,
                boardName: seo.boardName,
              }),
            },
          ],
          links: [
            {
              rel: 'canonical',
              href: selfUrl(
                seo.origin,
                thinCompanyJobs
                  ? companyPath(company.slug)
                  : `${companyPath(data.companySlug)}/jobs`,
              ),
            },
          ],
        },
        thinCompanyJobs,
      );
      // Home → Companies → {Company} — entity trail only (tab row marks Jobs).
      const c = breadcrumbsCopy();
      const jsonLd = asJsonObjects(
        [
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            {
              label: c.companies,
              href: selfUrl(seo.origin, BOARD_PATHS.companies),
            },
            { label: company.name },
          ]),
        ].filter((entry) => entry !== null),
      );
      return {
        kind: 'ok' as const,
        company,
        page,
        seo,
        hasSalaries,
        head,
        jsonLd,
        reachableCount: reachableCountOf(page),
      };
    }),
  );

/** /companies/$slug/salaries — salary aggregate + head + JSON-LD. */
export const getCompanySalariesPage = createServerFn({ method: 'GET' })
  .validator((input: { companySlug: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      const [salary, company, seo] = await Promise.all([
        board.companies.salaries(
          data.companySlug,
          { locale: getLocale() },
          { headers },
        ),
        board.companies.retrieve(data.companySlug, undefined, { headers }),
        seoBase(),
      ]);
      const locale = seo.language;
      const range = salary.overallSalary
        ? formatSalaryStatRange(
            locale,
            salary.overallSalary.avgMin,
            salary.overallSalary.avgMax,
            salary.currency,
          )
        : null;
      const head = noindexFollow(
        {
          meta: [
            {
              title: headTitle(
                seo.boardName,
                salaryCompanyTitle(locale, salary.companyName, range),
              ),
            },
            {
              name: 'description',
              content: salaryCompanyMetaDescription(locale, {
                company: salary.companyName,
                range,
                jobCount: salary.overallSalary?.jobCount ?? null,
                categoryCount: salary.byCategory.length,
                year: new Date().getFullYear(),
              }),
            },
          ],
          links: [
            {
              rel: 'canonical',
              href: selfUrl(seo.origin, companySalaryPath(salary.companySlug)),
            },
          ],
        },
        isSalaryPageNoindex(salary),
      );
      const c = breadcrumbsCopy();
      const faqEntries = buildSalaryFaq(
        locale,
        salary.companyName,
        salary.overallSalary,
        salary.currency,
      );
      const faqs = composeSalaryFaqs(faqEntries);
      const jsonLd = asJsonObjects(
        [
          companySalaryJsonLd(
            { ...salary, byCategory: indexableSalaryItems(salary.byCategory) },
            {
              occupationUrl: ({ categorySlug }) =>
                boardUrl(
                  seo.origin,
                  companyCategorySalaryPath(salary.companySlug, categorySlug),
                ),
            },
          ),
          faqJsonLd(faqs),
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            {
              label: c.companies,
              href: selfUrl(seo.origin, BOARD_PATHS.companies),
            },
            {
              label: salary.companyName,
              href: selfUrl(seo.origin, companyPath(salary.companySlug)),
            },
            { label: c.salaries },
          ]),
        ].filter((entry) => entry !== null),
      );
      // faqs ride the loader for SalaryFaq UI (same payload as JSON-LD FAQPage).
      return { salary, company, seo, head, jsonLd, faqs };
    }),
  );

/** /companies/$slug/salaries/$category — category salary + head + JSON-LD. */
export const getCompanyCategorySalaryPage = createServerFn({ method: 'GET' })
  .validator((input: { companySlug: string; categorySlug: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      // The role's board-wide salary page (only when indexable) and its jobs
      // page (only when the category exists) are linked from this page.
      const [salary, seo, roleSalarySlug, roleJobsSlug] = await Promise.all([
        board.companies.salaries.category(
          data.companySlug,
          data.categorySlug,
          { locale: getLocale() },
          { headers },
        ),
        seoBase(),
        indexableSalaryTitleSlug(data.categorySlug, headers),
        jobsCategorySlug(data.categorySlug, headers),
      ]);
      const locale = seo.language;
      const range = salary.overallSalary
        ? formatSalaryStatRange(
            locale,
            salary.overallSalary.avgMin,
            salary.overallSalary.avgMax,
            salary.currency,
          )
        : null;
      const head = noindexFollow(
        {
          meta: [
            {
              title: headTitle(
                seo.boardName,
                salaryCompanyCategoryTitle(
                  locale,
                  salary.companyName,
                  salary.categoryName,
                  range,
                ),
              ),
            },
            {
              name: 'description',
              content: salary.overallSalary
                ? m.companySalaries_categoryMetaDescriptionWithData({
                    category: salary.categoryName,
                    company: salary.companyName,
                    range: range!,
                    jobCount: salary.overallSalary.jobCount,
                  })
                : m.companySalaries_categoryMetaDescriptionEmpty({
                    category: salary.categoryName,
                    company: salary.companyName,
                  }),
            },
          ],
          links: [
            {
              rel: 'canonical',
              href: selfUrl(
                seo.origin,
                companyCategorySalaryPath(
                  salary.companySlug,
                  salary.categoryCanonicalSlug,
                ),
              ),
            },
          ],
        },
        isSalaryPageNoindex(salary),
      );
      const c = breadcrumbsCopy();
      const label = m.companySalaries_categoryAtCompanyLabel({
        category: salary.categoryName,
        company: salary.companyName,
      });
      const faqEntries = buildSalaryFaq(
        locale,
        label,
        salary.overallSalary,
        salary.currency,
      );
      const faqs = composeSalaryFaqs(faqEntries);
      const jsonLd = asJsonObjects(
        [
          companyCategorySalaryJsonLd(salary),
          faqJsonLd(faqs),
          createBreadcrumbJsonLd([
            { label: c.home, href: selfUrl(seo.origin, '/') },
            {
              label: c.companies,
              href: selfUrl(seo.origin, BOARD_PATHS.companies),
            },
            {
              label: salary.companyName,
              href: selfUrl(seo.origin, companyPath(salary.companySlug)),
            },
            {
              label: c.salaries,
              href: selfUrl(seo.origin, companySalaryPath(salary.companySlug)),
            },
            { label: salary.categoryName },
          ]),
        ].filter((entry) => entry !== null),
      );
      return {
        salary,
        seo,
        head,
        jsonLd,
        faqs,
        roleSalarySlug,
        roleJobsSlug,
      };
    }),
  );
