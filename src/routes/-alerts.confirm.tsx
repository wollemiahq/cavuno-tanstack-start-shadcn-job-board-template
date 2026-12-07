/**
 * The double-opt-in landing a confirmation email links to: a job alert's,
 * or a newsletter sign-up's from the footer form. The loader confirms the
 * token server-side; the page words the outcome by what the link confirmed
 * (`subscription`), so a newsletter link never promises job alerts.
 */
import { BOARD_PATHS } from '@cavuno/board/paths';

import { breadcrumbsCopy } from '../copy-groups/breadcrumbs';
import { m } from '../paraglide/messages';
import { getSeoBase, confirmJobAlert } from '../server/queries';

import { Page, PageContent } from '@/components/layout/page';
import type { JobAlertConfirmation } from '@cavuno/board';

export type ConfirmSearch = { token?: string };

export type ConfirmData = Pick<
  JobAlertConfirmation,
  'status' | 'subscription'
> & {
  seo: Awaited<ReturnType<typeof getSeoBase>>;
};

type ConfirmLoaderData = ConfirmData & {
  breadcrumbTrail: { name: string; href?: string }[];
};

type ConfirmCopy = { heading: string; body: string };

export async function loadConfirm({
  deps,
}: {
  deps: ConfirmSearch;
}): Promise<ConfirmLoaderData> {
  const data = await confirm(deps.token);
  // The path-derived footer trail would say "Job alerts" for every link.
  const breadcrumbTrail = [
    { name: breadcrumbsCopy().home, href: BOARD_PATHS.home },
    {
      name:
        data.subscription === 'job_alerts'
          ? m.accountShell_jobAlertsNav()
          : m.alertsConfirm_subscriptionTitle(),
    },
  ];
  return { ...data, breadcrumbTrail };
}

async function confirm(token: string | undefined): Promise<ConfirmData> {
  // Started before the token branch so it overlaps the confirm call.
  const seoPromise = getSeoBase();
  if (!token) return { status: 'not_found', seo: await seoPromise };
  // A malformed/garbage token must render the not-found state, not 500 —
  // this page is reached from email links, where mangled tokens happen.
  try {
    const [result, seo] = await Promise.all([
      confirmJobAlert({ data: { token } }),
      seoPromise,
    ]);
    return { status: result.status, subscription: result.subscription, seo };
  } catch {
    return { status: 'not_found', seo: await seoPromise };
  }
}

/** Only a job alert link gets the job alert title; any other, a subscription one. */
export function confirmTitle(data: ConfirmData | undefined): string {
  return data?.subscription === 'job_alerts'
    ? m.alertsConfirm_title()
    : m.alertsConfirm_subscriptionTitle();
}

function confirmCopy({ status, subscription, seo }: ConfirmData): ConfirmCopy {
  const boardName = seo.boardName;
  // A newsletter link confirms emails from the board, never job alerts. Its
  // refusals (expired, not found) read the same for both.
  if (subscription === 'marketing' && status === 'confirmed') {
    return {
      heading: m.alertsConfirm_newsletterConfirmedHeading(),
      body: m.alertsConfirm_newsletterConfirmedBody({ boardName }),
    };
  }
  if (subscription === 'marketing' && status === 'already_confirmed') {
    return {
      heading: m.alertsConfirm_newsletterAlreadyConfirmedHeading(),
      body: m.alertsConfirm_newsletterAlreadyConfirmedBody({ boardName }),
    };
  }
  switch (status) {
    case 'confirmed':
      return {
        heading: m.alertsConfirm_confirmedHeading(),
        body: m.alertsConfirm_confirmedBody(),
      };
    case 'already_confirmed':
      return {
        heading: m.alertsConfirm_alreadyConfirmedHeading(),
        body: m.alertsConfirm_alreadyConfirmedBody(),
      };
    case 'waitlisted':
      return {
        heading: m.alertsConfirm_waitlistedHeading(),
        body: m.alertsConfirm_waitlistedBody(),
      };
    case 'expired':
      return {
        heading: m.alertsConfirm_expiredHeading(),
        body: m.alertsConfirm_expiredBody(),
      };
    case 'not_found':
      return {
        heading: m.alertsConfirm_notFoundHeading(),
        body: m.alertsConfirm_notFoundBody(),
      };
    case 'unsubscribed':
      return {
        heading: m.alertsConfirm_unsubscribedHeading(),
        body: m.alertsConfirm_unsubscribedBody(),
      };
  }
}

export function ConfirmPageView({ data }: { data: ConfirmData }) {
  const copy = confirmCopy(data);
  return (
    <Page width="narrow">
      <PageContent>
        <div className="space-y-3 py-8 text-center">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            {copy.heading}
          </h1>
          <p className="text-muted-foreground">{copy.body}</p>
        </div>
      </PageContent>
    </Page>
  );
}
