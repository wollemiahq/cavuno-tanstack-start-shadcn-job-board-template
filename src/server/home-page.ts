/**
 * Route-owned server boundary for the home landing `/`.
 *
 * Head meta + ItemList JSON-LD live here so the route module never imports
 * `@cavuno/board/seo` into the universal client entry (and so React 19
 * streaming SSR reliably emits ld+json via head scripts — body `<JsonLd>`
 * was non-deterministic on `/`).
 *
 * Folds the home loader's multi-RPC fan-out (board context, jobs rail,
 * taxonomy category tiles, companies, optional blog/talent) into a single
 * getHomePage call so client navigation does not grow.
 */
import { listingJsonLd } from '@cavuno/board/seo';
import { createServerFn } from '@tanstack/react-start';

import { getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import { readBoardContext } from '../lib/board-context-cache';
import { lcpImagePreloadLinks } from '../lib/image-preload-links';
import { headTitle } from '../lib/page-title';
import { readPublicOrigin } from '../lib/public-origin';
import { backgroundImageUrl } from '../lib/site-branding';
import { gatedRead } from './board-access';
import { resolveHomeCopy } from './home-copy';
import { readTalentDirectory } from './talent-directory-read';

import { homeJsonLd } from '@/board/home-json-ld';
import { catalogJobCount } from '@/board/job-catalog-count';
import { topCategoriesFromTaxonomy } from '@/board/top-categories';
import { breadcrumbsCopy } from '@/copy-groups/breadcrumbs';
import { selfUrl } from '@/lib/self-url';
import {
  slimCompanyCardForClient,
  slimJobListPageForClient,
} from '@/lib/slim-card-wire';
import type { RelatedSearch } from '@cavuno/board';

/**
 * JSON-LD is schema.org-shaped nested objects. TanStack Start's server-fn
 * serializer rejects `Record<string, unknown>` (`unknown` is not serializable),
 * so we reify the builders' output as a plain JSON value tree.
 */
type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = { [key: string]: JsonValue };

function asJsonObjects<T>(value: T): JsonObject[] {
  // SAFETY: Structured data is composed from literal schema.org objects and
  // SDK SEO builders, then JSON round-tripped to erase readonly helper types.
  return JSON.parse(JSON.stringify(value)) as JsonObject[];
}

/** Job cards on the landing rail. Category tiles come from the taxonomy
 * collection (live `jobCount`), not from `relatedSearches` on this page. */
const HOME_JOB_RAIL_LIMIT = 8;
const HOME_CATEGORY_LIMIT = 8;
const HOME_POST_LIMIT = 3;

export const getHomePage = createServerFn({ method: 'GET' })
  .middleware([boardAccessMiddleware])
  .handler(({ context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      // Board context is an OPEN read (password wall does not gate it),
      // matching getSeoBase / getJobDetailPage. Content reads use headers.
      const boardContextP = readBoardContext();
      const jobsListP = board.jobs.list(
        { limit: HOME_JOB_RAIL_LIMIT },
        { headers },
      );
      // Top-level categories ranked by every live job under them, so a parent
      // whose jobs all sit in subcategories still gets a tile. An older Board
      // API that rejects `sort=totalJobCount` fails soft to the page-window
      // relatedSearches facets rather than 500ing `/`.
      const categoriesP = board.taxonomy.categories
        .list(
          { limit: HOME_CATEGORY_LIMIT, topLevel: true, sort: 'totalJobCount' },
          { headers },
        )
        .catch(() => null);
      // Additive companies strip — fail soft so a rejecting preview never
      // faults the whole landing.
      const companiesP = board.companies
        .list({ limit: 6 }, { headers })
        .catch(() => null);
      // Blog/talent need feature flags from context, but must not wait for
      // jobs/companies. Chain them off boardContextP so they start as soon as
      // context resolves and overlap the rest of the fan-out.
      // Featured posts lead the strip, then the newest others.
      const blogP = boardContextP.then((boardContext) =>
        boardContext.features.blog
          ? board.blog.posts
              .list({ limit: HOME_POST_LIMIT, sort: 'featured' }, { headers })
              .catch(() => null)
          : null,
      );
      const talentP = boardContextP.then((boardContext) =>
        boardContext.features.talentDirectory !== 'off'
          ? readTalentDirectory(() =>
              board.talent.list({ limit: 6 }, { headers }),
            ).catch(() => null)
          : null,
      );

      const [
        boardContext,
        jobsEnvelope,
        companies,
        blog,
        talent,
        categories,
        origin,
      ] = await Promise.all([
        boardContextP,
        jobsListP,
        companiesP,
        blogP,
        talentP,
        categoriesP,
        readPublicOrigin(),
      ]);

      const page = {
        ...jobsEnvelope,
        data: jobsEnvelope.data.slice(0, HOME_JOB_RAIL_LIMIT),
      };
      const topCategories =
        topCategoriesFromTaxonomy(categories?.data) ??
        (jobsEnvelope.relatedSearches ?? []).filter(
          (related): related is RelatedSearch => related.type === 'category',
        );

      const seo = {
        boardName: boardContext.name,
        language: boardContext.language,
        origin,
      };

      const talentPage = talent?.status === 'available' ? talent.page : null;
      const copy = resolveHomeCopy({
        boardName: boardContext.name,
        jobsCount: catalogJobCount(page.count, page.gatedCount),
        companiesCount: companies?.count,
        postsCount: blog?.count,
        talentCount: talentPage?.count,
      });
      const title = headTitle(seo.boardName, copy.metaTitle);
      const description = copy.metaDescription;
      const canonical = selfUrl(seo.origin, '/');
      const head = {
        meta: [
          { title },
          { name: 'description', content: description },
          { property: 'og:title', content: title },
          { property: 'og:description', content: description },
          { property: 'og:type', content: 'website' },
          { property: 'og:url', content: canonical },
        ],
        links: [
          { rel: 'canonical', href: canonical },
          ...lcpImagePreloadLinks(backgroundImageUrl(), seo.origin),
        ],
      };

      // WebSite + Organization for the board itself, then the same ItemList
      // + single jobs-breadcrumb shape the body <JsonLd> built (not the
      // multi-crumb /jobs listing shape).
      const jsonLd = asJsonObjects([
        ...homeJsonLd({
          boardName: seo.boardName,
          homeUrl: canonical,
          jobsUrl: selfUrl(seo.origin, '/jobs'),
          logoUrl: boardContext.logoUrl,
        }),
        ...listingJsonLd({
          origin: seo.origin,
          breadcrumbs: [{ name: breadcrumbsCopy().jobs }],
          jobs: page.data,
        }),
      ]);

      return {
        copy,
        page: slimJobListPageForClient(page, { includeTags: true }),
        companies: (companies?.data ?? []).map(slimCompanyCardForClient),
        companiesCount: companies?.count ?? null,
        topCategories,
        seo,
        posts: blog?.data ?? null,
        postsCount: blog?.count ?? null,
        talent: talentPage?.data ?? null,
        talentCount: talentPage?.count ?? null,
        head,
        jsonLd,
      };
    }),
  );
