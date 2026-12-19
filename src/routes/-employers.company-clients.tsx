import { useState } from 'react';

import { Link, redirect } from '@tanstack/react-router';
import { Building2, Plus } from 'lucide-react';

import { agencyErrorMessage } from '../lib/agency-error-message';
import { incomingAuthSearch } from '../lib/board-datalayer-events';
import {
  handleEmployerLoaderError,
  isReauthRetry,
} from '../lib/employer-loader-auth';
import { m } from '../paraglide/messages';
import { getCompanyMembership } from '../server/employer-workspace';
import {
  cancelAgencyClientRequest,
  listAgencyClients,
  requestAgencyClients,
  searchAgencyClients,
} from '../server/employers';
import { getSeoBase } from '../server/queries';
import { RequestClientAccessDialog } from './-employers.company-clients-request';

import { EmployerIdentityAvatar } from '@/components/account-shell';
import { Page, PageContent, PageHeader } from '@/components/layout/page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { Spinner } from '@/components/ui/spinner';
import type { UrlSearchInput } from '@/lib/pagination';
import type { AgencyClientAccess } from '@cavuno/board';

export type CompanyClientsLoaderDependencies = {
  getCompanyMembership: (
    ...args: Parameters<typeof getCompanyMembership>
  ) => ReturnType<typeof getCompanyMembership>;
  listAgencyClients: (
    ...args: Parameters<typeof listAgencyClients>
  ) => ReturnType<typeof listAgencyClients>;
  getSeoBase: (
    ...args: Parameters<typeof getSeoBase>
  ) => ReturnType<typeof getSeoBase>;
  handleEmployerLoaderError: typeof handleEmployerLoaderError;
};

const companyClientsLoaderDependencies: CompanyClientsLoaderDependencies = {
  getCompanyMembership,
  listAgencyClients,
  getSeoBase,
  handleEmployerLoaderError,
};

export function createCompanyClientsLoader(
  dependencies?: CompanyClientsLoaderDependencies,
) {
  return async ({
    params,
    location,
  }: {
    params: { slug: string };
    location: { search?: UrlSearchInput; searchStr?: string };
  }) => {
    const loaderDependencies = dependencies ?? companyClientsLoaderDependencies;
    try {
      const [workspace, seo] = await Promise.all([
        loaderDependencies.getCompanyMembership({
          data: { slug: params.slug },
        }),
        loaderDependencies.getSeoBase(),
      ]);
      const membership = workspace.membership;
      if (!membership) throw redirect({ to: '/employers/dashboard' });
      if (membership.status !== 'approved') {
        throw redirect({
          to: '/employers/onboarding/$slug',
          params: { slug: params.slug },
        });
      }
      if (membership.company.accountType !== 'recruitment_agency') {
        throw redirect({
          to: '/employers/companies/$slug',
          params: { slug: params.slug },
        });
      }
      const clientsResponse = await loaderDependencies.listAgencyClients({
        data: { slug: params.slug },
      });
      return {
        slug: params.slug,
        company: membership.company,
        clients: clientsResponse.data,
        seo,
      };
    } catch (error) {
      return await loaderDependencies.handleEmployerLoaderError(
        error,
        `/employers/companies/${params.slug}/clients`,
        {
          retried: isReauthRetry(location),
          incomingSearch: incomingAuthSearch(location),
        },
      );
    }
  };
}

export type CompanyClientsPageData = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createCompanyClientsLoader>>>
>;

export type CompanyClientsActions = {
  searchAgencyClients: (
    ...args: Parameters<typeof searchAgencyClients>
  ) => ReturnType<typeof searchAgencyClients>;
  requestAgencyClients: (
    ...args: Parameters<typeof requestAgencyClients>
  ) => ReturnType<typeof requestAgencyClients>;
  cancelAgencyClientRequest: (
    ...args: Parameters<typeof cancelAgencyClientRequest>
  ) => ReturnType<typeof cancelAgencyClientRequest>;
  invalidate: () => Promise<void>;
  toastError: (message: string) => void;
  toastSuccess: (message: string) => void;
};

function statusLabel(status: AgencyClientAccess['status']): string {
  switch (status) {
    case 'approved':
      return m.employerClients_statusApproved();
    case 'pending':
      return m.employerClients_statusPending();
    case 'rejected':
      return m.employerClients_statusRejected();
    case 'revoked':
      return m.employerClients_statusRevoked();
  }
}

export function CompanyClientsPageView({
  data,
  actions,
}: {
  data: CompanyClientsPageData;
  actions: CompanyClientsActions;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);

  const isAnyClient = data.company.agencyClientPolicy === 'any_client';
  const approvedClients = data.clients.filter((c) => c.status === 'approved');
  const pendingClients = data.clients.filter((c) => c.status === 'pending');
  const otherClients = data.clients.filter(
    (c) => c.status === 'rejected' || c.status === 'revoked',
  );

  async function handleCancel(accessId: string) {
    setCancelingId(accessId);
    try {
      const result = await actions.cancelAgencyClientRequest({
        data: { slug: data.slug, accessId },
      });
      if (!result.ok) {
        actions.toastError(agencyErrorMessage(result));
        return;
      }
      actions.toastSuccess(m.employerClients_cancelSuccess());
      await actions.invalidate();
    } catch {
      actions.toastError(m.employerCompany_genericError());
    } finally {
      setCancelingId(null);
    }
  }

  return (
    <Page width="content">
      <PageContent
        header={
          <PageHeader
            title={m.employerClients_title()}
            description={m.employerClients_subtitle()}
            actions={
              <Button onClick={() => setDialogOpen(true)}>
                <Plus data-icon="inline-start" aria-hidden />
                {m.employerClients_requestButton()}
              </Button>
            }
          />
        }
      >
        <div className="space-y-8">
          {isAnyClient ? (
            <Alert>
              <AlertTitle>
                {m.employerClients_anyClientBannerTitle()}
              </AlertTitle>
              <AlertDescription>
                {m.employerClients_anyClientBannerBody()}
              </AlertDescription>
            </Alert>
          ) : null}

          {data.clients.length === 0 ? (
            <Empty className="border-border bg-card border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Building2 aria-hidden />
                </EmptyMedia>
                <EmptyTitle>{m.employerClients_emptyTitle()}</EmptyTitle>
                <EmptyDescription>
                  {m.employerClients_emptyBody()}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={() => setDialogOpen(true)}>
                  <Plus data-icon="inline-start" aria-hidden />
                  {m.employerClients_requestButton()}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="space-y-8">
              {approvedClients.length > 0 ? (
                <section
                  aria-label={m.employerClients_approvedHeading()}
                  className="space-y-3"
                >
                  <h2 className="text-foreground text-sm font-medium">
                    {m.employerClients_approvedHeading()}
                  </h2>
                  <div className="grid gap-3">
                    {approvedClients.map((entry) => (
                      <Item key={entry.id} variant="outline" size="sm">
                        <ItemMedia>
                          <EmployerIdentityAvatar
                            name={entry.client.name}
                            logoUrl={entry.client.logoUrl}
                          />
                        </ItemMedia>
                        <ItemContent>
                          <ItemTitle>{entry.client.name}</ItemTitle>
                          {entry.client.website ? (
                            <ItemDescription>
                              {entry.client.website}
                            </ItemDescription>
                          ) : null}
                        </ItemContent>
                        <ItemActions>
                          <Badge variant="default">
                            {statusLabel(entry.status)}
                          </Badge>
                          <Link
                            to="/employers/companies/$slug/jobs/new"
                            params={{ slug: data.slug }}
                            search={{ clientCompanyId: entry.client.id }}
                            className={buttonVariants({
                              variant: 'outline',
                              size: 'sm',
                            })}
                          >
                            {m.employerClients_postJobAction()}
                          </Link>
                        </ItemActions>
                      </Item>
                    ))}
                  </div>
                </section>
              ) : null}

              {pendingClients.length > 0 ? (
                <section
                  aria-label={m.employerClients_pendingHeading()}
                  className="space-y-3"
                >
                  <h2 className="text-foreground text-sm font-medium">
                    {m.employerClients_pendingHeading()}
                  </h2>
                  <div className="grid gap-3">
                    {pendingClients.map((entry) => {
                      const canceling = cancelingId === entry.id;
                      return (
                        <Item key={entry.id} variant="outline" size="sm">
                          <ItemMedia>
                            <EmployerIdentityAvatar
                              name={entry.client.name}
                              logoUrl={entry.client.logoUrl}
                            />
                          </ItemMedia>
                          <ItemContent>
                            <ItemTitle>{entry.client.name}</ItemTitle>
                            {entry.awaitingContact && entry.contactEmail ? (
                              <ItemDescription>
                                {m.employerClients_awaitingContact({
                                  email: entry.contactEmail,
                                })}
                              </ItemDescription>
                            ) : entry.client.website ? (
                              <ItemDescription>
                                {entry.client.website}
                              </ItemDescription>
                            ) : null}
                          </ItemContent>
                          <ItemActions>
                            <Badge variant="outline">
                              {statusLabel(entry.status)}
                            </Badge>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={canceling}
                              onClick={() => void handleCancel(entry.id)}
                            >
                              {canceling ? (
                                <Spinner data-icon="inline-start" />
                              ) : null}
                              {canceling
                                ? m.employerClients_cancelingAction()
                                : m.employerClients_cancelRequestAction()}
                            </Button>
                          </ItemActions>
                        </Item>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {otherClients.length > 0 ? (
                <section
                  aria-label={m.employerClients_otherHeading()}
                  className="space-y-3"
                >
                  <h2 className="text-foreground text-sm font-medium">
                    {m.employerClients_otherHeading()}
                  </h2>
                  <div className="grid gap-3">
                    {otherClients.map((entry) => (
                      <Item key={entry.id} variant="outline" size="sm">
                        <ItemMedia>
                          <EmployerIdentityAvatar
                            name={entry.client.name}
                            logoUrl={entry.client.logoUrl}
                          />
                        </ItemMedia>
                        <ItemContent>
                          <ItemTitle>{entry.client.name}</ItemTitle>
                          {entry.client.website ? (
                            <ItemDescription>
                              {entry.client.website}
                            </ItemDescription>
                          ) : null}
                        </ItemContent>
                        <ItemActions>
                          <Badge variant="secondary">
                            {statusLabel(entry.status)}
                          </Badge>
                        </ItemActions>
                      </Item>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          )}
        </div>

        {dialogOpen ? (
          <RequestClientAccessDialog
            slug={data.slug}
            boardName={data.seo.boardName}
            actions={actions}
            onClose={() => setDialogOpen(false)}
          />
        ) : null}
      </PageContent>
    </Page>
  );
}
