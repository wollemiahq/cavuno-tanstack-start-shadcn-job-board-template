/**
 * `/me/alerts` — authenticated job-alert management. Distinct from
 * the anonymous `/alerts/manage` (token-based) flow: this is the signed-in
 * candidate's own alerts over `board.me.alerts.*` (list / create / update /
 * remove). The loader also pulls the board places directory once so stored
 * `placeIds` render as names (the alert payload carries ids only).
 */
import { createFileRoute } from '@tanstack/react-router';

import { AlertManager } from '../components/alert-manager';
import { m } from '../paraglide/messages';
import { createAlertsLoader } from './-me.alerts-loader';

import { CandidatePaywallLock } from '@/components/board/candidate-paywall-lock';
import {
  CandidateRouteErrorPage,
  CandidateRoutePendingPage,
} from '@/components/candidate-route-state';
import { CandidateShell } from '@/components/candidate-shell';
import { headTitle } from '@/lib/page-title';

export const Route = createFileRoute('/me/alerts')({
  staticData: { ownsMain: true },
  pendingComponent: CandidateRoutePendingPage,
  errorComponent: CandidateRouteErrorPage,
  loader: (ctx) => createAlertsLoader()(ctx),
  head: ({ loaderData }) => ({
    meta: [
      { title: headTitle(loaderData?.seo.boardName, m.meAlerts_title()) },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: AlertsPage,
});

function AlertsPage() {
  const data = Route.useLoaderData();
  if (data.locked) {
    return (
      <CandidateShell>
        <CandidatePaywallLock
          title={m.candidatePaywallLock_alertsTitle()}
          offers={data.offers}
          returnTo="/me/alerts"
        />
      </CandidateShell>
    );
  }
  const { alerts, places, anchorJobPaths } = data;
  // With no alerts the Empty composition IS the page — repeating the page
  // header above it reads the same thing twice.
  const hasAlerts = alerts.data.length > 0;

  return (
    <CandidateShell
      title={hasAlerts ? m.meAlerts_title() : undefined}
      description={hasAlerts ? m.meAlerts_subtitleText() : undefined}
    >
      <AlertManager
        alerts={alerts.data}
        places={places.data}
        anchorJobPaths={anchorJobPaths}
      />
    </CandidateShell>
  );
}
