import { useEffect, useRef, useState } from 'react';

import { Link, redirect } from '@tanstack/react-router';
import { Building2, Check, Plus, Search, Upload, XIcon } from 'lucide-react';

import { agencyErrorMessage } from '../lib/agency-error-message';
import { incomingAuthSearch } from '../lib/board-datalayer-events';
import {
  handleEmployerLoaderError,
  isReauthRetry,
} from '../lib/employer-loader-auth';
import { m } from '../paraglide/messages';
import {
  cancelAgencyClientRequest,
  getCompanyWorkspace,
  listAgencyClients,
  requestAgencyClients,
  searchAgencyClients,
  uploadAgencyClientLogo,
} from '../server/employers';
import { getSeoBase } from '../server/queries';

import { EmployerIdentityAvatar } from '@/components/account-shell';
import { Page, PageContent, PageHeader } from '@/components/layout/page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { isCompanyWorkspaceReady } from '@/lib/employer-post-destination';
import type { UrlSearchInput } from '@/lib/pagination';
import { cn } from '@/lib/utils';
import type { AgencyClientAccess, AgencyClientCandidate } from '@cavuno/board';

export type CompanyClientsLoaderDependencies = {
  getCompanyWorkspace: (
    ...args: Parameters<typeof getCompanyWorkspace>
  ) => ReturnType<typeof getCompanyWorkspace>;
  listAgencyClients: (
    ...args: Parameters<typeof listAgencyClients>
  ) => ReturnType<typeof listAgencyClients>;
  getSeoBase: (
    ...args: Parameters<typeof getSeoBase>
  ) => ReturnType<typeof getSeoBase>;
  handleEmployerLoaderError: typeof handleEmployerLoaderError;
};

const companyClientsLoaderDependencies: CompanyClientsLoaderDependencies = {
  getCompanyWorkspace,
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
        loaderDependencies.getCompanyWorkspace({ data: { slug: params.slug } }),
        loaderDependencies.getSeoBase(),
      ]);
      const membership = workspace.membership;
      if (!membership) throw redirect({ to: '/employers/dashboard' });
      if (!isCompanyWorkspaceReady(membership)) {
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
  uploadAgencyClientLogo: (
    ...args: Parameters<typeof uploadAgencyClientLogo>
  ) => ReturnType<typeof uploadAgencyClientLogo>;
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
                            {entry.client.website ? (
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
            actions={actions}
            onClose={() => setDialogOpen(false)}
          />
        ) : null}
      </PageContent>
    </Page>
  );
}

type ProposedClientDraft = {
  id: string;
  name: string;
  website?: string;
  logoUrl?: string;
};

function RequestClientAccessDialog({
  slug,
  actions,
  onClose,
}: {
  slug: string;
  actions: CompanyClientsActions;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<AgencyClientCandidate[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<
    AgencyClientCandidate[]
  >([]);
  const [proposedList, setProposedList] = useState<ProposedClientDraft[]>([]);
  const [proposalName, setProposalName] = useState('');
  const [proposalWebsite, setProposalWebsite] = useState('');
  const [proposalLogoUrl, setProposalLogoUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const searchSeq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (q.length < 1) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const result = await actions.searchAgencyClients({
          data: { slug, query: { q, limit: 15 } },
        });
        if (seq !== searchSeq.current) return;
        if (result.ok) {
          setResults(result.data.data);
        } else {
          setResults([]);
          setError(agencyErrorMessage(result));
        }
      } catch {
        if (seq !== searchSeq.current) return;
        setResults([]);
        setError(m.employerCompany_genericError());
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [actions, query, slug]);

  function toggleExisting(candidate: AgencyClientCandidate) {
    setError('');
    setSelectedExisting((prev) =>
      prev.some((item) => item.id === candidate.id)
        ? prev.filter((item) => item.id !== candidate.id)
        : [...prev, candidate],
    );
  }

  function addProposalToList(): ProposedClientDraft | null {
    const name = proposalName.trim();
    if (!name) return null;
    const website = proposalWebsite.trim();
    const draft: ProposedClientDraft = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name,
    };
    if (website) draft.website = `https://${website}`;
    if (proposalLogoUrl) draft.logoUrl = proposalLogoUrl;
    setProposedList((prev) => [...prev, draft]);
    setProposalName('');
    setProposalWebsite('');
    setProposalLogoUrl(null);
    setError('');
    return draft;
  }

  async function handleLogoChange(file: File | undefined) {
    if (!file) return;
    setError('');
    setUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.set('slug', slug);
      formData.set('file', file);
      const result = await actions.uploadAgencyClientLogo({ data: formData });
      if (!result.ok) {
        setError(agencyErrorMessage(result));
        return;
      }
      setProposalLogoUrl(result.data.publicUrl);
    } catch {
      setError(m.employerCompany_genericError());
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError('');

    type ProposedClientPayload = {
      name: string;
      website?: string;
      logoUrl?: string;
    };
    const newClients: ProposedClientPayload[] = proposedList.map(
      ({ name, website, logoUrl }) => {
        const entry: ProposedClientPayload = { name };
        if (website) entry.website = website;
        if (logoUrl) entry.logoUrl = logoUrl;
        return entry;
      },
    );
    const trimmedProposalName = proposalName.trim();
    if (trimmedProposalName) {
      const pendingProposal: ProposedClientPayload = {
        name: trimmedProposalName,
      };
      const trimmedProposalWebsite = proposalWebsite.trim();
      if (trimmedProposalWebsite) {
        pendingProposal.website = `https://${trimmedProposalWebsite}`;
      }
      if (proposalLogoUrl) pendingProposal.logoUrl = proposalLogoUrl;
      newClients.push(pendingProposal);
    }
    const clientCompanyIds = selectedExisting.map((item) => item.id);

    if (clientCompanyIds.length === 0 && newClients.length === 0) {
      setError(m.employerClients_requestEmptyError());
      return;
    }

    setSubmitting(true);
    try {
      const body: Parameters<
        typeof actions.requestAgencyClients
      >[0]['data']['body'] = {};
      if (clientCompanyIds.length > 0) body.clientCompanyIds = clientCompanyIds;
      if (newClients.length > 0) body.newClients = newClients;
      const result = await actions.requestAgencyClients({
        data: { slug, body },
      });
      if (!result.ok) {
        setError(agencyErrorMessage(result));
        return;
      }
      actions.toastSuccess(m.employerClients_requestSubmitted());
      await actions.invalidate();
      onClose();
    } catch {
      setError(m.employerCompany_genericError());
    } finally {
      setSubmitting(false);
    }
  }

  const totalSelected =
    selectedExisting.length +
    proposedList.length +
    (proposalName.trim() ? 1 : 0);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
      >
        <DialogClose
          render={
            <Button
              variant="ghost"
              className="bg-secondary absolute end-4 top-4"
              size="icon-sm"
            />
          }
        >
          <XIcon aria-hidden="true" />
          <span className="sr-only">{m.employerOnboarding_cancelLabel()}</span>
        </DialogClose>
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="space-y-5"
        >
          <DialogHeader>
            <DialogTitle>{m.employerClients_dialogTitle()}</DialogTitle>
            <DialogDescription>
              {m.employerClients_dialogDescription()}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <Field>
              <FieldLabel htmlFor="agency-client-search">
                {m.employerClients_searchLabel()}
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <Search aria-hidden />
                </InputGroupAddon>
                <InputGroupInput
                  id="agency-client-search"
                  value={query}
                  placeholder={m.employerClients_searchPlaceholder()}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                />
              </InputGroup>
            </Field>

            {query.trim().length > 0 ? (
              <div className="border-border max-h-48 space-y-1 overflow-y-auto rounded-lg border p-1.5">
                {searching ? (
                  <div className="text-muted-foreground flex items-center gap-2 px-2 py-3 text-sm">
                    <Spinner className="size-4" />
                    {m.employerClients_searchingLabel()}
                  </div>
                ) : results.length === 0 ? (
                  <p className="text-muted-foreground px-2 py-3 text-sm">
                    {m.employerClients_noSearchResults()}
                  </p>
                ) : (
                  results.map((candidate) => {
                    const alreadyActive =
                      candidate.accessStatus === 'approved' ||
                      candidate.accessStatus === 'pending';
                    const isSelected = selectedExisting.some(
                      (item) => item.id === candidate.id,
                    );
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        disabled={alreadyActive}
                        onClick={() => toggleExisting(candidate)}
                        className={cn(
                          'hover:bg-accent flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-start text-sm transition-colors disabled:opacity-60',
                          isSelected && 'bg-accent',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <EmployerIdentityAvatar
                            name={candidate.name}
                            logoUrl={candidate.logoUrl}
                          />
                          <span className="min-w-0">
                            <span className="text-foreground block truncate font-medium">
                              {candidate.name}
                            </span>
                            {candidate.website ? (
                              <span className="text-muted-foreground block truncate text-xs">
                                {candidate.website}
                              </span>
                            ) : null}
                          </span>
                        </span>
                        {alreadyActive && candidate.accessStatus ? (
                          <Badge variant="outline">
                            {m.employerClients_alreadyStatusLabel({
                              status: statusLabel(candidate.accessStatus),
                            })}
                          </Badge>
                        ) : isSelected ? (
                          <Check
                            className="text-primary size-4 shrink-0"
                            aria-hidden
                          />
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            ) : null}

            {selectedExisting.length > 0 || proposedList.length > 0 ? (
              <div className="space-y-2">
                <p className="text-muted-foreground text-xs font-medium">
                  {m.employerClients_selectedCount({
                    count: selectedExisting.length + proposedList.length,
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectedExisting.map((item) => (
                    <Badge key={item.id} variant="secondary" className="gap-1">
                      <span>{item.name}</span>
                      <button
                        type="button"
                        aria-label={m.employerClients_removeSelectionLabel({
                          name: item.name,
                        })}
                        onClick={() => toggleExisting(item)}
                        className="hover:text-foreground ms-0.5 rounded-full"
                      >
                        <XIcon className="size-3" aria-hidden />
                      </button>
                    </Badge>
                  ))}
                  {proposedList.map((item) => (
                    <Badge key={item.id} variant="outline" className="gap-1">
                      <span>{item.name}</span>
                      <button
                        type="button"
                        aria-label={m.employerClients_removeSelectionLabel({
                          name: item.name,
                        })}
                        onClick={() =>
                          setProposedList((prev) =>
                            prev.filter((draft) => draft.id !== item.id),
                          )
                        }
                        className="hover:text-foreground ms-0.5 rounded-full"
                      >
                        <XIcon className="size-3" aria-hidden />
                      </button>
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            <Separator />

            <div className="space-y-3">
              <h3 className="text-foreground text-sm font-medium">
                {m.employerClients_proposeSectionTitle()}
              </h3>
              <Field>
                <FieldLabel htmlFor="propose-client-name">
                  {m.employerClients_proposeNameLabel()}
                </FieldLabel>
                <Input
                  id="propose-client-name"
                  value={proposalName}
                  placeholder={m.employerClients_proposeNamePlaceholder()}
                  onChange={(event) =>
                    setProposalName(event.currentTarget.value)
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="propose-client-website">
                  {m.employerClients_proposeWebsiteLabel()}
                </FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <InputGroupText>
                      {m.employerDashboard_websiteProtocolPrefix()}
                    </InputGroupText>
                  </InputGroupAddon>
                  <InputGroupInput
                    id="propose-client-website"
                    value={proposalWebsite}
                    placeholder={m.employerClients_proposeWebsitePlaceholder()}
                    onChange={(event) =>
                      setProposalWebsite(
                        event.currentTarget.value.replace(/^https?:\/\//i, ''),
                      )
                    }
                  />
                </InputGroup>
              </Field>
              <Field>
                <FieldLabel htmlFor="propose-client-logo">
                  {m.employerClients_proposeLogoLabel()}
                </FieldLabel>
                <div className="flex items-center gap-3">
                  {proposalLogoUrl ? (
                    <img
                      src={proposalLogoUrl}
                      alt=""
                      className="border-border size-10 rounded-lg border object-contain"
                    />
                  ) : null}
                  <label
                    htmlFor="propose-client-logo"
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'cursor-pointer',
                    )}
                  >
                    {uploadingLogo ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <Upload data-icon="inline-start" aria-hidden />
                    )}
                    {uploadingLogo
                      ? m.employerClients_proposeLogoUploadingLabel()
                      : m.employerClients_proposeLogoUploadLabel()}
                    <input
                      id="propose-client-logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      disabled={uploadingLogo}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        void handleLogoChange(file);
                      }}
                    />
                  </label>
                  {proposalLogoUrl ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setProposalLogoUrl(null)}
                    >
                      {m.employerClients_proposeLogoRemoveLabel()}
                    </Button>
                  ) : null}
                </div>
              </Field>
              {proposalName.trim() ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addProposalToList()}
                >
                  <Plus data-icon="inline-start" aria-hidden />
                  {m.employerClients_proposeAddAction()}
                </Button>
              ) : null}
            </div>

            {error ? <FieldError>{error}</FieldError> : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {m.employerOnboarding_cancelLabel()}
            </Button>
            <Button
              type="submit"
              disabled={submitting || uploadingLogo || totalSelected === 0}
            >
              {submitting ? <Spinner data-icon="inline-start" /> : null}
              {submitting
                ? m.employerClients_submittingAction()
                : m.employerClients_submitAction()}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
