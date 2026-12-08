import { isNotFound, type PublicJobCard } from '@cavuno/board';
import {
  confidentialCompanySlug,
  isConfidentialCompanySlug,
} from '@cavuno/board/paths';
import { notFound, redirect } from '@tanstack/react-router';

import { followManagedRedirect, requestedPath } from './-catch-all-loader';

import { getSessionUser } from '@/server/account';
import { myApplicationForJob } from '@/server/applications';
import { getJobDetailPage } from '@/server/job-detail-page';
import { getSimilarJobs, resolveRedirect } from '@/server/queries';

type SimilarJobsResult = { jobs: PublicJobCard[] };

export type JobDetailLoaderDependencies = {
  getJobDetailPage: typeof getJobDetailPage;
  getSessionUser: typeof getSessionUser;
  getSimilarJobs: typeof getSimilarJobs;
  myApplicationForJob: typeof myApplicationForJob;
  resolveRedirect: typeof resolveRedirect;
};

const defaultDependencies: JobDetailLoaderDependencies = {
  getJobDetailPage,
  getSessionUser,
  getSimilarJobs,
  myApplicationForJob,
  resolveRedirect,
};

export function createJobDetailLoader(
  dependencies: JobDetailLoaderDependencies = defaultDependencies,
) {
  return async ({
    params,
    location,
  }: {
    params: { companySlug: string; jobSlug: string };
    location: { publicHref: string };
  }) => {
    const noSimilarJobs = (): SimilarJobsResult => ({ jobs: [] });
    try {
      const similar = dependencies
        .getSimilarJobs({ data: { jobSlug: params.jobSlug } })
        .then((result) => ({ jobs: result.data }))
        .catch(noSimilarJobs);
      const [page, session] = await Promise.all([
        dependencies.getJobDetailPage({
          data: { jobSlug: params.jobSlug, companySlug: params.companySlug },
        }),
        dependencies.getSessionUser().then(async (user) => ({
          user,
          applicationState: user?.emailVerified
            ? await dependencies
                .myApplicationForJob({ data: { jobSlug: params.jobSlug } })
                .then((application) =>
                  application === null
                    ? ('not-applied' as const)
                    : ('applied' as const),
                )
                .catch(() => 'unknown' as const)
            : ('not-requested' as const),
        })),
      ]);
      if (page.job.isConfidential === true) {
        if (!isConfidentialCompanySlug(params.companySlug)) {
          throw notFound();
        }
        const canonicalConfidentialSlug = confidentialCompanySlug(
          page.seo.language,
        );
        if (page.job.slug && params.companySlug !== canonicalConfidentialSlug) {
          throw redirect({
            to: '/companies/$companySlug/jobs/$jobSlug',
            params: {
              companySlug: canonicalConfidentialSlug,
              jobSlug: page.job.slug,
            },
            statusCode: 308,
          });
        }
      } else {
        const actualCompanySlug = page.job.company?.slug;
        if (
          actualCompanySlug &&
          page.job.slug &&
          actualCompanySlug !== params.companySlug
        )
          // `to` + params, not `href`: the router localizes it (an `href` skips
          // the rewrite, so a translated board took a second hop).
          throw redirect({
            to: '/companies/$companySlug/jobs/$jobSlug',
            params: { companySlug: actualCompanySlug, jobSlug: page.job.slug },
            statusCode: 301,
          });
      }
      const { user, applicationState } = session;
      return {
        job: page.job,
        user,
        similar,
        companySummary: page.companySummary,
        companyMembershipPlanName: page.companyMembershipPlanName,
        seo: page.seo,
        head: page.head,
        jsonLd: page.jsonLd,
        breadcrumbTrail: page.breadcrumbTrail,
        companySalariesIndexable: page.companySalariesIndexable,
        applicationState,
      };
    } catch (error) {
      if (isNotFound(error))
        return followManagedRedirect(
          dependencies.resolveRedirect,
          requestedPath(location),
        );
      throw error;
    }
  };
}
