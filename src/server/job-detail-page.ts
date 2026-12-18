/**
 * One server boundary for the job-detail page's data and SEO payload.
 *
 * TanStack route loaders/head are isomorphic and remain in the universal
 * client entry. Importing `@cavuno/board/seo` (JobPosting JSON-LD +
 * breadcrumbs) into the route module pulls ~40 KiB of SEO builders into the
 * shared shell. Computing head meta + JSON-LD inside this handler keeps the
 * client on the server-function stub only — same pattern as getSalaryHubPage.
 *
 * Replaces the route's getJob + getSeoBase pair with a single RPC so client
 * navigation does not grow a second head-only round trip.
 */
import { isBoardApiError, isNotFound, type BoardUser } from '@cavuno/board';
import {
  confidentialCompanySlug,
  isConfidentialCompanySlug,
  jobDetailPath,
} from '@cavuno/board/paths';
import { createJobPostingJsonLd, listingJsonLd } from '@cavuno/board/seo';
import { isRedirect, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { resolveRuntimeFeatureFlags } from '../board/board-feature-flags';
import { APPLY_GATEWAY_QUERY, getBoard } from '../lib/board';
import { boardAccessMiddleware } from '../lib/board-access-middleware';
import { readBoardContext } from '../lib/board-context-cache';
import { confidentialCompanyLabel } from '../lib/confidential-label';
import {
  compactJobPostingJsonLd,
  type JsonObject,
} from '../lib/job-posting-jsonld-compact';
import { headTitle, jobTitleAtCompany } from '../lib/page-title';
import { readPublicOrigin } from '../lib/public-origin';
import { boardLanguageUrl } from '../lib/self-url';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';
import { gatedRead } from './board-access';
import { jobLocationLinks } from './job-location-scope';

import { jobBreadcrumbItems, jobBreadcrumbJsonLd } from '@/lib/job-breadcrumbs';
import { readPlacesTree } from '@/lib/places-tree-cache';

/**
 * JSON-LD is schema.org-shaped nested objects. TanStack Start's server-fn
 * serializer rejects `Record<string, unknown>` (`unknown` is not serializable),
 * so we reify the builders' output as a plain JSON value tree.
 */
function asJsonObjects<T>(value: T): JsonObject[] {
  // SAFETY: Structured data is composed from literal schema.org objects and
  // SDK SEO builders, then JSON round-tripped to erase readonly helper types.
  return JSON.parse(JSON.stringify(value)) as JsonObject[];
}

export type JobDetailApplicationState =
  | 'applied'
  | 'not-applied'
  | 'not-requested'
  | 'unknown';

/**
 * Resolve the signed-in viewer and prior application state in the same server
 * call as the public job detail read, avoiding separate `/_serverFn` RPCs and
 * eliminating the duplicate `me.retrieve` round trip.
 */
export async function readJobDetailViewerState<TApplication>(options: {
  hasSession: boolean;
  jobSlug: string;
  readNativeApplicationsEnabled: () => Promise<boolean>;
  retrieveMe: () => Promise<BoardUser>;
  retrieveMyApplication: (jobSlug: string) => Promise<TApplication | null>;
}): Promise<{
  user: BoardUser | null;
  applicationState: JobDetailApplicationState;
}> {
  if (!options.hasSession) {
    return { user: null, applicationState: 'not-requested' };
  }
  let user: BoardUser;
  try {
    user = await options.retrieveMe();
  } catch (error) {
    if (isRedirect(error)) throw error;
    return { user: null, applicationState: 'not-requested' };
  }
  if (!user.emailVerified) {
    return { user, applicationState: 'not-requested' };
  }
  if (!(await options.readNativeApplicationsEnabled())) {
    return { user, applicationState: 'not-applied' };
  }
  try {
    const application = await options.retrieveMyApplication(options.jobSlug);
    return {
      user,
      applicationState: application === null ? 'not-applied' : 'applied',
    };
  } catch (error) {
    if (isNotFound(error)) {
      return { user, applicationState: 'not-applied' };
    }
    if (
      isBoardApiError(error) &&
      error.code === 'applications_native_disabled'
    ) {
      return { user, applicationState: 'not-applied' };
    }
    return { user, applicationState: 'unknown' };
  }
}

export const getJobDetailPage = createServerFn({ method: 'GET' })
  .validator((input: { jobSlug: string; companySlug?: string }) => input)
  .middleware([boardAccessMiddleware])
  .handler(({ data, context }) =>
    gatedRead(context, async (headers) => {
      const board = getBoard();
      const skipCompanyLookup =
        !data.companySlug || isConfidentialCompanySlug(data.companySlug);
      const boardContextRead = readBoardContext();
      // On geographically scoped boards, start the places directory lookup as
      // soon as board context resolves (0ms on warm isolates) so it overlaps
      // `jobs.retrieve` and `companies.retrieve` instead of adding a Wave-2
      // serial round trip after `Promise.all`.
      const placesTreeRead = boardContextRead
        .then((contextData) =>
          contextData.jobLocationScope
            ? readPlacesTree(headers).catch(() => null)
            : null,
        )
        .catch(() => null);
      const viewerRead = readJobDetailViewerState({
        hasSession: context.session !== null,
        jobSlug: data.jobSlug,
        readNativeApplicationsEnabled: async () =>
          resolveRuntimeFeatureFlags((await boardContextRead).features)
            .nativeApplications,
        retrieveMe: () => board.me.retrieve(undefined, { headers }),
        retrieveMyApplication: (jobSlug) =>
          board.jobs.myApplication(jobSlug, { headers }),
      });
      viewerRead.catch(() => undefined);
      const [
        job,
        boardContext,
        origin,
        fetchedCompany,
        viewer,
        prefetchedTree,
      ] = await Promise.all([
        board.jobs.retrieve(data.jobSlug, APPLY_GATEWAY_QUERY, { headers }),
        boardContextRead,
        readPublicOrigin(),
        skipCompanyLookup
          ? Promise.resolve(null)
          : board.companies
              .retrieve(data.companySlug!, undefined, { headers })
              .catch(() => null),
        viewerRead,
        placesTreeRead,
      ]);
      const isConfidential = job.isConfidential === true;
      if (
        isConfidential &&
        data.companySlug &&
        !isConfidentialCompanySlug(data.companySlug)
      ) {
        throw notFound();
      }
      const company = isConfidential ? null : fetchedCompany;
      const seo = {
        boardName: boardContext.name,
        language: boardContext.language,
        origin,
      };

      const localeOpt = isLocale(boardContext.language)
        ? { locale: boardContext.language }
        : undefined;
      const confidentialSlug = confidentialCompanySlug(boardContext.language);
      const displayCompanyName = isConfidential
        ? confidentialCompanyLabel(
            job.confidentialAgencyName,
            boardContext.language,
          )
        : job.company?.name?.trim() || null;

      const title = jobTitleAtCompany(
        boardContext.language,
        job.title,
        displayCompanyName,
      );
      // Meta/OG description is composed copy — not stripped job HTML.
      // JobPosting JSON-LD still uses the full sanitized description below.
      const description = isConfidential
        ? job.confidentialAgencyName
          ? job.remoteOption === 'remote'
            ? m.jobDetail_metaDescriptionConfidentialViaRemote(
                {
                  agency: job.confidentialAgencyName,
                  title: job.title,
                  boardName: boardContext.name,
                },
                localeOpt,
              )
            : m.jobDetail_metaDescriptionConfidentialVia(
                {
                  agency: job.confidentialAgencyName,
                  title: job.title,
                  boardName: boardContext.name,
                },
                localeOpt,
              )
          : job.remoteOption === 'remote'
            ? m.jobDetail_metaDescriptionConfidentialRemote(
                {
                  title: job.title,
                  boardName: boardContext.name,
                },
                localeOpt,
              )
            : m.jobDetail_metaDescriptionConfidential(
                {
                  title: job.title,
                  boardName: boardContext.name,
                },
                localeOpt,
              )
        : displayCompanyName
          ? job.remoteOption === 'remote'
            ? m.jobDetail_metaDescriptionRemote(
                {
                  company: displayCompanyName,
                  title: job.title,
                  boardName: boardContext.name,
                },
                localeOpt,
              )
            : m.jobDetail_metaDescription(
                {
                  company: displayCompanyName,
                  title: job.title,
                  boardName: boardContext.name,
                },
                localeOpt,
              )
          : m.jobDetail_metaDescriptionNoCompany(
              {
                title: job.title,
                boardName: boardContext.name,
              },
              localeOpt,
            );
      // Canonical points at the hosted board (the source of truth for SEO);
      // og:image is the STARTER's own /og route (self-sufficient render).
      // An on-origin links.public uses canonical route words; name the
      // board language's localized URL so the canonical never redirects.
      const canonical = job.links.public
        ? boardLanguageUrl(job.links.public, origin)
        : isConfidential && job.slug
          ? boardLanguageUrl(
              `${origin}${jobDetailPath(confidentialSlug, job.slug)}`,
              origin,
            )
          : null;
      const ogCompanySlug = isConfidential
        ? confidentialSlug
        : job.company?.slug;
      const ogImage =
        ogCompanySlug && job.slug
          ? `${origin}${jobDetailPath(ogCompanySlug, job.slug)}/og`
          : null;

      const head = {
        meta: [
          { title: headTitle(boardContext.name, title) },
          { name: 'description', content: description },
          { property: 'og:title', content: title },
          { property: 'og:description', content: description },
          { property: 'og:type', content: 'website' },
          ...(canonical ? [{ property: 'og:url', content: canonical }] : []),
          ...(ogImage
            ? [
                { property: 'og:image', content: ogImage },
                { name: 'twitter:card', content: 'summary_large_image' },
                { name: 'twitter:image', content: ogImage },
              ]
            : []),
        ],
        links: canonical ? [{ rel: 'canonical', href: canonical }] : [],
      };

      // Job hierarchy entries have slugs, not country/subdivision codes.
      // Only scoped boards need the directory to verify those links.
      const tree =
        boardContext.jobLocationScope && job.placeHierarchy.length
          ? prefetchedTree
          : null;
      const { consolidation, allowed } = jobLocationLinks(
        boardContext,
        tree?.data ?? [],
      );
      const breadcrumbJob = allowed
        ? {
            ...job,
            placeHierarchy: job.placeHierarchy.filter((place) =>
              allowed.has(place.canonicalSlug),
            ),
          }
        : job;
      const breadcrumbTrail = jobBreadcrumbItems(breadcrumbJob, consolidation);
      const jsonLd = compactJobPostingJsonLd(
        asJsonObjects(
          [
            // links.public is null when the job lacks a company slug — then
            // there is no canonical URL, and a JobPosting without a real url
            // is a structured-data error. Omit the block, like canonical and
            // og:url above.
            (canonical ?? job.links.public)
              ? createJobPostingJsonLd({
                  job,
                  board: {
                    name: boardContext.name,
                    logoUrl: boardContext.logoUrl,
                  },
                  shareUrl: (canonical ?? job.links.public)!,
                })
              : null,
            ...listingJsonLd({
              origin,
              breadcrumbs: jobBreadcrumbJsonLd(breadcrumbJob, consolidation),
            }),
          ].filter((entry) => entry !== null),
        ),
        job.description,
      );

      return {
        job,
        user: viewer.user,
        applicationState: viewer.applicationState,
        companySummary: company?.summary ?? null,
        companyMembershipPlanName: company?.membership?.planName ?? null,
        // A company salaries page is indexable whenever it exists, which the
        // salary sample count already on the company read tells us.
        companySalariesIndexable: (company?.salarySampleCount ?? 0) > 0,
        seo,
        head,
        jsonLd,
        breadcrumbTrail,
      };
    }),
  );
