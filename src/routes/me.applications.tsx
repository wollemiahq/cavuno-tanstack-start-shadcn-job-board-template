/**
 * `/me/applications` — the signed-in candidate's applications, over
 * `board.me.applications.*` (list / withdraw). Status is the coarse,
 * Himalayas-grounded candidate view (applied → interviewing → … → archived).
 */
import { createFileRoute, useRouter } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { ApplicationsPageView } from './-me.applications';
import { createApplicationsLoader } from './-me.applications-loader';

import {
  CandidateRouteErrorPage,
  CandidateRoutePendingPage,
} from '@/components/candidate-route-state';
import { headTitle } from '@/lib/page-title';

export const Route = createFileRoute('/me/applications')({
  staticData: { ownsMain: true },
  pendingComponent: CandidateRoutePendingPage,
  errorComponent: CandidateRouteErrorPage,
  loader: (ctx) => createApplicationsLoader()(ctx),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: headTitle(loaderData?.seo.boardName, m.meApplications_title()),
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: ApplicationsPage,
});

function ApplicationsPage() {
  const applications = Route.useLoaderData();
  const router = useRouter();
  return (
    <ApplicationsPageView
      applications={applications}
      invalidate={async () => {
        await router.invalidate();
      }}
    />
  );
}
