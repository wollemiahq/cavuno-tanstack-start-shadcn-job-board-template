import { useCallback } from 'react';

import {
  Link,
  createFileRoute,
  getRouteApi,
  useRouter,
} from '@tanstack/react-router';

import { useRootSession } from '../components/root-session';
import { employerReturnTo } from '../lib/employer-return-to';
import { m } from '../paraglide/messages';
import {
  claimCompany,
  createCompany,
  searchCompanies,
} from '../server/employers';
import {
  EmployerDashboardView,
  createEmployerDashboardLoader,
  type WorkEmailVerificationOutcome,
} from './-employers.dashboard';

import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';

const rootApi = getRouteApi('__root__');

export interface EmployerDashboardSearch {
  add?: boolean;
  verified?: WorkEmailVerificationOutcome;
  /** Where to continue once a new company is approved, such as `/post`. */
  returnTo?: string;
  /** Pre-select recruitment agency when registering a new organization. */
  type?: 'agency';
}

export function validateEmployerDashboardSearch(
  search: UrlSearchInput,
): EmployerDashboardSearch {
  const result: EmployerDashboardSearch = {};
  if (search.add === true || search.add === 'true') result.add = true;
  if (
    search.verified === 'approved' ||
    search.verified === 'pending' ||
    search.verified === 'invalid'
  ) {
    result.verified = search.verified;
  }
  const returnTo = employerReturnTo(searchString(search.returnTo));
  if (returnTo) result.returnTo = returnTo;
  if (search.type === 'agency') result.type = 'agency';
  return result;
}

export const Route = createFileRoute('/employers/dashboard')({
  validateSearch: validateEmployerDashboardSearch,
  loaderDeps: ({ search: { add, verified, returnTo, type } }) => ({
    add,
    verified,
    returnTo,
    type,
  }),
  loader: createEmployerDashboardLoader(),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(
          loaderData?.seo.boardName,
          m.employerDashboard_metaTitle(),
        ),
      },
    ],
  }),
  staticData: { ownsMain: true },
  component: EmployerDashboard,
});

function EmployerDashboard() {
  const companies = Route.useLoaderData();
  const { board } = rootApi.useLoaderData();
  const { add, verified, returnTo, type } = Route.useSearch();
  const router = useRouter();
  const { refreshSession } = useRootSession();
  const consumeVerificationOutcome = useCallback(() => {
    // Drops only the one-shot outcome; the employer keeps where they go next.
    const search: EmployerDashboardSearch = {};
    if (add) search.add = true;
    if (returnTo) search.returnTo = returnTo;
    if (type) search.type = type;
    void router.navigate({
      to: '/employers/dashboard',
      search,
      replace: true,
      resetScroll: false,
    });
  }, [add, returnTo, router, type]);
  return (
    <EmployerDashboardView
      companies={companies.data}
      add={add}
      verified={verified}
      initialAccountType={type === 'agency' ? 'recruitment_agency' : 'employer'}
      recruitmentAgenciesEnabled={
        board.features.recruitmentAgenciesEnabled === true
      }
      consumeVerificationOutcome={consumeVerificationOutcome}
      dependencies={{
        searchCompanies,
        claimCompany,
        createCompany,
        invalidate: async () => {
          await Promise.all([router.invalidate(), refreshSession()]);
        },
        navigateToOnboarding: (slug) =>
          router.navigate({
            to: '/employers/onboarding/$slug',
            params: { slug },
          }),
        continueWithCompany: returnTo
          ? () => router.navigate({ href: returnTo })
          : undefined,
        companyRouteElement: ({ approved, slug }) => (
          <Link
            to={
              approved
                ? '/employers/companies/$slug'
                : '/employers/onboarding/$slug'
            }
            params={{ slug }}
          />
        ),
      }}
    />
  );
}
