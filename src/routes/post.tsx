import { Navigate, createFileRoute, getRouteApi } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { useMembershipOffer } from './-membership-offer';
import { PostJobPageView, createPostLoader } from './-post-route-support';
import { useGlobalLocationSuggestions } from './-use-global-location-suggestions';

import { resolveJobFormConstraints } from '@/board/job-form';
import {
  MembershipPostGate,
  membershipJoinHeading,
  sellsMemberships,
} from '@/components/board/membership-post-gate';
import { useRootSession } from '@/components/root-session';
import { Spinner } from '@/components/ui/spinner';
import { employerPostDestination } from '@/lib/employer-post-destination';
import { headTitle } from '@/lib/page-title';
import { searchString, type UrlSearchInput } from '@/lib/pagination';
import { selfUrl } from '@/lib/self-url';

const rootApi = getRouteApi('__root__');
type PostSearch = { plan?: string };

export const Route = createFileRoute('/post')({
  staticData: { ownsMain: true },
  validateSearch: (search: UrlSearchInput): PostSearch => ({
    plan: searchString(search.plan)?.trim() || undefined,
  }),
  head: ({ loaderData }) => {
    const title = headTitle(loaderData?.seo.boardName, m.postJob_title());
    const description = m.postJob_subtitle();
    const canonical = loaderData?.seo.origin
      ? selfUrl(loaderData.seo.origin, '/post')
      : null;
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        ...(canonical ? [{ property: 'og:url', content: canonical }] : []),
      ],
      links: canonical ? [{ rel: 'canonical', href: canonical }] : [],
    };
  },
  loader: createPostLoader(),
  component: PostJobPage,
});

function PostJobPage() {
  const { plans, membershipPlans, remotePermits } = Route.useLoaderData();
  const search = Route.useSearch();
  const { board, offerGate, contactEnabled } = rootApi.useLoaderData();
  const { user, ready, employerCompanies } = useRootSession();
  const officeLocationSuggestions = useGlobalLocationSuggestions({
    countries: resolveJobFormConstraints(board).location.allowedCountries,
  });
  const signedIn = ready && user !== null;
  const membershipOffer = useMembershipOffer(membershipPlans);
  const handoff = employerPostDestination(
    signedIn ? user : null,
    employerCompanies,
  );
  if (handoff.kind === 'company') {
    return (
      <Navigate
        to="/employers/companies/$slug/jobs/new"
        params={{ slug: handoff.slug }}
        replace
      />
    );
  }
  if (handoff.kind === 'dashboard') {
    return <Navigate to="/employers/dashboard" replace />;
  }
  // Safe anonymously: the board says up front whether posting is members-only,
  // so the gate stands in for the form instead of the wizard collecting a
  // submission the API will refuse. Signed-in managers with a company never
  // reach this — they post from the employer form above.
  const gate =
    handoff.kind === 'pending' ? (
      <div className="flex justify-center py-12">
        <Spinner className="size-6" />
      </div>
    ) : board.posting?.requiresMembership ? (
      <MembershipPostGate
        boardName={board.name}
        contactEmail={board.footer.contactEmail}
        signedIn={signedIn}
        hasMembershipPage={offerGate.hasMembershipPage}
        offer={membershipOffer}
      />
    ) : undefined;

  const heading =
    handoff.kind !== 'pending' &&
    board.posting?.requiresMembership &&
    sellsMemberships(membershipOffer)
      ? membershipJoinHeading(board.name)
      : undefined;

  return (
    <PostJobPageView
      gate={gate}
      heading={heading}
      plans={plans}
      remotePermits={remotePermits}
      initialPlanId={search.plan}
      customFields={board.customFields.job}
      jobForm={board}
      locale={getLocale()}
      officeLocationSuggestions={officeLocationSuggestions}
      contact={{
        boardName: board.name,
        contactPage: contactEnabled,
        email: board.footer.contactEmail,
      }}
    />
  );
}
