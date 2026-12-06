import { useEffect, useRef, useState, type ReactElement } from 'react';

import { redirect } from '@tanstack/react-router';
import {
  Building2,
  ChevronRight,
  Plus,
  Search,
  Users,
  XIcon,
} from 'lucide-react';

import { agencyErrorMessage } from '../lib/agency-error-message';
import { incomingAuthSearch } from '../lib/board-datalayer-events';
import {
  handleEmployerLoaderErrorUsing,
  isReauthRetry,
} from '../lib/employer-loader-auth';
import { m } from '../paraglide/messages';
import { refreshSession } from '../server/auth';
import {
  claimCompany,
  createCompany,
  listCompanies,
  searchCompanies,
} from '../server/employers';
import { getSeoBase } from '../server/queries';

import { EmployerIdentityAvatar } from '@/components/account-shell';
import { Page, PageContent, PageHeader } from '@/components/layout/page';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
} from '@/components/ui/combobox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Spinner } from '@/components/ui/spinner';
import { isCompanyWorkspaceReady } from '@/lib/employer-post-destination';
import type { UrlSearchInput } from '@/lib/pagination';
import { cn } from '@/lib/utils';
import type { CompanyMembership } from '@cavuno/board';

type CompanyStatusLabels = Record<CompanyMembership['status'], () => string>;

export type WorkEmailVerificationOutcome = 'approved' | 'pending' | 'invalid';

export type EmployerDashboardLoaderDependencies = {
  listCompanies: typeof listCompanies;
  getSeoBase: typeof getSeoBase;
  refreshSession: typeof refreshSession;
};

const employerDashboardLoaderDependencies: EmployerDashboardLoaderDependencies =
  {
    listCompanies,
    getSeoBase,
    refreshSession,
  };

export function createEmployerDashboardLoader(
  dependencies: EmployerDashboardLoaderDependencies = employerDashboardLoaderDependencies,
) {
  return async ({
    deps = {},
    location,
  }: {
    deps?: EmployerDashboardLoaderDeps;
    location: { search?: UrlSearchInput; searchStr?: string };
  }) => {
    let loaded;
    try {
      loaded = await Promise.all([
        dependencies.listCompanies(),
        dependencies.getSeoBase(),
      ]);
    } catch (error) {
      return await handleEmployerLoaderErrorUsing(
        dependencies.refreshSession,
        error,
        '/employers/dashboard',
        {
          retried: isReauthRetry(location),
          incomingSearch: incomingAuthSearch(location),
        },
      );
    }
    const [companies, seo] = loaded;
    const target = singleCompanyRedirect(companies.data, deps);
    if (target) {
      if (target.kind === 'onboarding') {
        throw redirect({
          to: '/employers/onboarding/$slug',
          params: { slug: target.slug },
        });
      }
      throw redirect({
        to: '/employers/companies/$slug',
        params: { slug: target.slug },
        // A work-email approval greets the new member on their company.
        search: deps.verified === 'approved' ? { joined: '1' } : {},
      });
    }
    return { ...companies, seo };
  };
}

/** The dashboard search values that decide whether the list is skipped. */
export type EmployerDashboardLoaderDeps = {
  add?: boolean;
  verified?: WorkEmailVerificationOutcome;
  returnTo?: string;
  type?: 'agency';
};

/**
 * The single company destination when the list would only offer one company.
 * Approved ready workspaces open directly; an approved member of a pending or
 * rejected recruitment agency lands on `/employers/onboarding/$slug` instead
 * of entering the posting workspace prematurely.
 */
function singleCompanyRedirect(
  memberships: CompanyMembership[],
  { add, returnTo, type }: EmployerDashboardLoaderDeps,
): { kind: 'workspace' | 'onboarding'; slug: string } | undefined {
  if (add || returnTo || type === 'agency' || memberships.length !== 1) {
    return undefined;
  }
  const [only] = memberships;
  const slug = only.company.slug ?? undefined;
  if (!slug || only.status !== 'approved') return undefined;
  if (isCompanyWorkspaceReady(only)) {
    return { kind: 'workspace', slug };
  }
  if (only.company.accountType === 'recruitment_agency') {
    return { kind: 'onboarding', slug };
  }
  return undefined;
}

const STATUS_LABEL = {
  approved: m.employerDashboard_statusApproved,
  pending_work_email: m.employerDashboard_statusPendingWorkEmail,
  awaiting_admin: m.employerDashboard_statusAwaitingAdmin,
  rejected: m.employerDashboard_statusRejected,
} satisfies CompanyStatusLabels;

export type EmployerDashboardViewDependencies = {
  searchCompanies: typeof searchCompanies;
  claimCompany: typeof claimCompany;
  createCompany: typeof createCompany;
  invalidate: () => Promise<void>;
  navigateToOnboarding: (slug: string) => Promise<void>;
  /**
   * Where a newly created, already approved company goes next: back to the
   * page the employer signed up from, such as Post a job. Absent, the
   * dashboard lists the company.
   */
  continueWithCompany?: () => Promise<void>;
  companyRouteElement: (input: {
    approved: boolean;
    slug: string;
  }) => ReactElement;
};

export type OrganizationAccountType = 'employer' | 'recruitment_agency';

export function EmployerDashboardView({
  companies,
  add,
  verified,
  initialAccountType = 'employer',
  recruitmentAgenciesEnabled = false,
  consumeVerificationOutcome,
  dependencies,
}: {
  companies: CompanyMembership[];
  add?: boolean;
  verified?: WorkEmailVerificationOutcome;
  initialAccountType?: OrganizationAccountType;
  recruitmentAgenciesEnabled?: boolean;
  consumeVerificationOutcome?: () => void;
  dependencies: EmployerDashboardViewDependencies;
}) {
  const [adding, setAdding] = useState(
    add === true || initialAccountType === 'recruitment_agency',
  );
  const [verificationOutcome] = useState(verified);

  useEffect(() => {
    if (verified) consumeVerificationOutcome?.();
  }, [consumeVerificationOutcome, verified]);

  if (companies.length === 0 || adding) {
    return (
      <ConnectCompany
        onBack={companies.length > 0 ? () => setAdding(false) : undefined}
        verificationOutcome={verificationOutcome}
        initialAccountType={initialAccountType}
        recruitmentAgenciesEnabled={recruitmentAgenciesEnabled}
        dependencies={dependencies}
      />
    );
  }

  return (
    <YourCompanies
      memberships={companies}
      onAdd={() => setAdding(true)}
      verificationOutcome={verificationOutcome}
      dependencies={dependencies}
    />
  );
}

function YourCompanies({
  memberships,
  onAdd,
  verificationOutcome,
  dependencies,
}: {
  memberships: CompanyMembership[];
  onAdd: () => void;
  verificationOutcome?: WorkEmailVerificationOutcome;
  dependencies: EmployerDashboardViewDependencies;
}) {
  return (
    <Page width="content">
      <PageContent
        header={
          <PageHeader
            title={m.employerOnboarding_yourCompaniesTitle()}
            description={m.employerOnboarding_yourCompaniesSubtitle()}
            actions={
              <Button size="lg" onClick={onAdd}>
                <Plus data-icon="inline-start" aria-hidden />
                {m.employerOnboarding_addCompanyLabel()}
              </Button>
            }
          />
        }
      >
        <VerificationOutcomeAlert outcome={verificationOutcome} />
        <section
          aria-label={m.employerOnboarding_yourCompaniesTitle()}
          className="grid gap-3"
        >
          {memberships.map((membership) => (
            <CompanyRow
              key={membership.id}
              membership={membership}
              dependencies={dependencies}
            />
          ))}
        </section>
      </PageContent>
    </Page>
  );
}

function CompanyRow({
  membership,
  dependencies,
}: {
  membership: CompanyMembership;
  dependencies: EmployerDashboardViewDependencies;
}) {
  const { company } = membership;
  const approved = isCompanyWorkspaceReady(membership);
  const isAgency = company.accountType === 'recruitment_agency';
  const agencyBadge = isAgency
    ? company.agencyApprovalStatus === 'approved'
      ? m.employerOnboarding_agencyBadge()
      : company.agencyApprovalStatus === 'rejected'
        ? m.employerOnboarding_agencyRejectedBadge()
        : m.employerOnboarding_agencyPendingBadge()
    : null;
  const content = (
    <>
      <ItemMedia>
        <EmployerIdentityAvatar name={company.name} logoUrl={company.logoUrl} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle className="flex flex-wrap items-center gap-2">
          <span>{company.name}</span>
          {agencyBadge ? (
            <Badge
              variant={
                company.agencyApprovalStatus === 'approved'
                  ? 'secondary'
                  : 'outline'
              }
            >
              {agencyBadge}
            </Badge>
          ) : null}
        </ItemTitle>
        {company.website ? (
          <ItemDescription>{company.website}</ItemDescription>
        ) : null}
      </ItemContent>
      <ItemActions>
        <Badge variant={approved ? 'default' : 'outline'}>
          {approved
            ? membership.role
            : membership.status === 'approved' && isAgency
              ? company.agencyApprovalStatus === 'rejected'
                ? m.employerDashboard_statusRejected()
                : m.employerDashboard_statusAwaitingAdmin()
              : STATUS_LABEL[membership.status]()}
        </Badge>
        <ChevronRight
          className="text-muted-foreground size-4 shrink-0 rtl:rotate-180"
          aria-hidden
        />
      </ItemActions>
    </>
  );

  return company.slug ? (
    <Item
      render={dependencies.companyRouteElement({
        approved,
        slug: company.slug,
      })}
      variant="outline"
      size="sm"
    >
      {content}
    </Item>
  ) : (
    <Item variant="outline" size="sm">
      {content}
    </Item>
  );
}

type SearchResult = {
  id: string;
  name: string;
  slug: string;
  website: string | null;
};

type ConnectCompanyState = {
  query: string;
  results: SearchResult[];
  open: boolean;
  message: string;
  modalOpen: boolean;
};

function ConnectCompany({
  onBack,
  verificationOutcome,
  initialAccountType = 'employer',
  recruitmentAgenciesEnabled = false,
  dependencies,
}: {
  onBack?: () => void;
  verificationOutcome?: WorkEmailVerificationOutcome;
  initialAccountType?: OrganizationAccountType;
  recruitmentAgenciesEnabled?: boolean;
  dependencies: EmployerDashboardViewDependencies;
}) {
  const anchorRef = useComboboxAnchor();
  const [accountType, setAccountType] = useState<OrganizationAccountType>(
    recruitmentAgenciesEnabled ? initialAccountType : 'employer',
  );
  const [state, setState] = useState<ConnectCompanyState>({
    query: '',
    results: [],
    open: false,
    message: '',
    modalOpen: false,
  });
  const searchSeq = useRef(0);
  const { query, results, open, message, modalOpen } = state;
  const updateState = (next: Partial<ConnectCompanyState>) => {
    setState((current) => ({ ...current, ...next }));
  };
  const isAgencySelected =
    recruitmentAgenciesEnabled && accountType === 'recruitment_agency';

  useEffect(() => {
    const q = query.trim();
    // Every query transition invalidates older in-flight requests, including
    // clearing the field while a request is already on the wire.
    const seq = ++searchSeq.current;
    // Search from the very first character — a one-letter pause showing
    // nothing while two letters show results reads as broken.
    if (q.length < 1) {
      setState((current) => ({
        ...current,
        results: [],
        open: false,
        message: '',
      }));
      return;
    }
    const timer = setTimeout(async () => {
      let result: Awaited<ReturnType<typeof dependencies.searchCompanies>>;
      try {
        result = await dependencies.searchCompanies({ data: { q } });
      } catch {
        if (seq !== searchSeq.current) return;
        setState((current) => ({
          ...current,
          results: [],
          message: m.employerCompany_genericError(),
          open: true,
        }));
        return;
      }
      if (seq !== searchSeq.current) return;
      if (result.ok) {
        setState((current) => ({
          ...current,
          results: result.data.data,
          message: '',
          open: true,
        }));
      } else {
        // Surface the error below the field WITHOUT slamming the panel shut
        // mid-typing — the "add as a new company" row stays reachable.
        setState((current) => ({
          ...current,
          results: [],
          message: agencyErrorMessage(result),
          open: true,
        }));
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [dependencies, query]);

  async function claim(slug: string) {
    updateState({ message: '', open: false });
    let result: Awaited<ReturnType<typeof dependencies.claimCompany>>;
    try {
      result = await dependencies.claimCompany({ data: { slug } });
    } catch {
      updateState({ message: m.employerCompany_genericError() });
      return;
    }
    if (!result.ok) {
      updateState({ message: agencyErrorMessage(result) });
      return;
    }
    try {
      await dependencies.invalidate();
      await dependencies.navigateToOnboarding(slug);
    } catch {
      updateState({ message: m.employerCompany_reconciliationError() });
    }
  }

  return (
    <Page width="narrow">
      <PageContent
        header={
          <PageHeader
            align="center"
            title={m.employerOnboarding_connectTitle()}
            description={
              isAgencySelected
                ? m.employerOnboarding_agencyConnectSubtitle()
                : m.employerOnboarding_connectSubtitle()
            }
          />
        }
      >
        <VerificationOutcomeAlert outcome={verificationOutcome} />
        <div className="mx-auto flex w-full max-w-md flex-col items-center gap-6">
          {recruitmentAgenciesEnabled ? (
            <fieldset className="w-full space-y-2.5">
              <legend className="text-foreground text-sm font-medium">
                {m.employerOnboarding_accountTypeLabel()}
              </legend>
              <div
                role="radiogroup"
                aria-label={m.employerOnboarding_accountTypeLabel()}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                {(
                  [
                    {
                      value: 'employer' as const,
                      title: m.employerOnboarding_accountTypeEmployerTitle(),
                      description:
                        m.employerOnboarding_accountTypeEmployerDescription(),
                      icon: Building2,
                    },
                    {
                      value: 'recruitment_agency' as const,
                      title: m.employerOnboarding_accountTypeAgencyTitle(),
                      description:
                        m.employerOnboarding_accountTypeAgencyDescription(),
                      icon: Users,
                    },
                  ] as const
                ).map((option) => {
                  const selected = accountType === option.value;
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setAccountType(option.value)}
                      className={cn(
                        'border-border bg-card hover:border-foreground/30 flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-start transition-colors',
                        selected && 'border-primary ring-primary/20 ring-2',
                      )}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <Icon
                          className="text-muted-foreground size-4 shrink-0"
                          aria-hidden
                        />
                        {option.title}
                      </span>
                      <span className="text-muted-foreground text-xs leading-relaxed">
                        {option.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          <Field className="w-full" data-invalid={Boolean(message)}>
            <FieldLabel htmlFor="company-search" className="sr-only">
              {m.employerOnboarding_searchPlaceholder()}
            </FieldLabel>
            <Combobox
              items={results}
              filteredItems={results}
              filter={null}
              autoComplete="none"
              autoHighlight
              open={open && query.trim().length > 0}
              onOpenChange={(nextOpen) =>
                // Never pop an empty-query panel (it would only offer
                // `Add "" as a new company`).
                updateState({ open: nextOpen && query.trim().length > 0 })
              }
              inputValue={query}
              itemToStringLabel={(company: SearchResult) => company.name}
              itemToStringValue={(company: SearchResult) => company.slug}
              isItemEqualToValue={(company, selected) =>
                company.id === selected.id
              }
              onInputValueChange={(nextQuery, details) => {
                if (details.reason !== 'input-change') return;
                // Keep the panel open while typing — it holds the previous
                // results until the debounced search replaces them in place.
                // Closing here (then reopening when results land) is what made
                // the panel flicker on every keystroke. Only an empty query
                // closes it; selection and blur/escape close via onOpenChange.
                updateState({
                  query: nextQuery,
                  open: nextQuery.trim().length > 0,
                  message: '',
                });
              }}
              onValueChange={(company) => {
                if (company) void claim(company.slug);
              }}
            >
              <ComboboxInput
                id="company-search"
                anchorRef={anchorRef}
                type="text"
                value={query}
                showTrigger={false}
                className="h-10 w-full"
                placeholder={m.employerOnboarding_searchPlaceholder()}
                aria-label={m.employerOnboarding_searchPlaceholder()}
                autoFocus
              >
                <InputGroupAddon>
                  <Search aria-hidden />
                </InputGroupAddon>
              </ComboboxInput>
              <ComboboxContent anchor={anchorRef}>
                <ComboboxList>
                  {(company: SearchResult) => (
                    <ComboboxItem
                      key={company.id}
                      value={company}
                      className="min-h-12"
                    >
                      <EmployerIdentityAvatar
                        name={company.name}
                        logoUrl={null}
                        size="default"
                      />
                      <span className="min-w-0">
                        <span className="text-foreground block truncate font-medium">
                          {company.name}
                        </span>
                        {company.website ? (
                          <span className="text-muted-foreground block truncate text-sm">
                            {company.website}
                          </span>
                        ) : null}
                      </span>
                    </ComboboxItem>
                  )}
                </ComboboxList>
                {query.trim() ? (
                  <div className="border-border border-t p-1">
                    <Button
                      variant="ghost"
                      className="h-auto w-full justify-start px-2 py-2"
                      onClick={() =>
                        updateState({ modalOpen: true, open: false })
                      }
                    >
                      <span className="border-border flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed">
                        <Plus className="size-4" aria-hidden />
                      </span>
                      {m.employerOnboarding_addAsNewCompany({
                        query: query.trim(),
                      })}
                    </Button>
                  </div>
                ) : null}
              </ComboboxContent>
            </Combobox>
          </Field>

          {message ? (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          ) : null}
          {onBack ? (
            <Button variant="ghost" onClick={onBack}>
              {m.employerOnboarding_backLabel()}
            </Button>
          ) : null}
        </div>

        {modalOpen ? (
          <CreateCompanyModal
            initialName={query.trim()}
            accountType={isAgencySelected ? 'recruitment_agency' : 'employer'}
            onClose={() => updateState({ modalOpen: false })}
            dependencies={dependencies}
          />
        ) : null}
      </PageContent>
    </Page>
  );
}

function VerificationOutcomeAlert({
  outcome,
}: {
  outcome?: WorkEmailVerificationOutcome;
}) {
  if (!outcome) return null;
  const copy = {
    approved: m.employerDashboard_verifiedApproved,
    pending: m.employerDashboard_verifiedPending,
    invalid: m.employerDashboard_verifiedInvalid,
  }[outcome]();
  return (
    <Alert
      variant={outcome === 'invalid' ? 'destructive' : 'default'}
      className="mx-auto mb-6 max-w-2xl"
    >
      <AlertDescription>{copy}</AlertDescription>
    </Alert>
  );
}

function CreateCompanyModal({
  initialName,
  accountType = 'employer',
  onClose,
  dependencies,
}: {
  initialName: string;
  accountType?: OrganizationAccountType;
  onClose: () => void;
  dependencies: EmployerDashboardViewDependencies;
}) {
  const isAgency = accountType === 'recruitment_agency';
  const [form, setForm] = useState({ name: initialName, website: '' });
  const [status, setStatus] = useState<
    'idle' | 'saving' | 'error' | 'committed'
  >('idle');
  const [message, setMessage] = useState('');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent showCloseButton={false}>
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
          className="space-y-5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (status === 'saving' || status === 'committed') return;
            setStatus('saving');
            const website = form.website.trim();
            let result: Awaited<ReturnType<typeof dependencies.createCompany>>;
            try {
              const body: Parameters<
                typeof dependencies.createCompany
              >[0]['data'] = { name: form.name.trim() };
              if (website) body.website = `https://${website}`;
              if (isAgency) body.accountType = 'recruitment_agency';
              result = await dependencies.createCompany({ data: body });
            } catch {
              setStatus('error');
              setMessage(m.employerCompany_genericError());
              return;
            }
            if (!result.ok) {
              setStatus('error');
              setMessage(agencyErrorMessage(result));
              return;
            }
            setStatus('committed');
            try {
              await dependencies.invalidate();
              const slug = result.data.company.slug;
              if (slug && !isCompanyWorkspaceReady(result.data)) {
                await dependencies.navigateToOnboarding(slug);
              } else if (dependencies.continueWithCompany) {
                await dependencies.continueWithCompany();
              } else {
                onClose();
              }
            } catch {
              setMessage(m.employerCompany_reconciliationError());
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {isAgency
                ? m.employerOnboarding_agencyModalTitle()
                : m.employerOnboarding_modalTitle()}
            </DialogTitle>
            <DialogDescription>
              {m.employerOnboarding_modalSubtitle()}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <Field>
              <FieldLabel htmlFor="company-name">
                {isAgency
                  ? m.employerOnboarding_agencyNameLabel()
                  : m.employerDashboard_nameLabel()}
              </FieldLabel>
              <Input
                id="company-name"
                value={form.name}
                autoFocus={!initialName}
                onChange={(event) =>
                  setForm({ ...form, name: event.currentTarget.value })
                }
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="company-website">
                {m.employerDashboard_websiteOptionalLabel()}
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>
                    {m.employerDashboard_websiteProtocolPrefix()}
                  </InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  id="company-website"
                  value={form.website}
                  placeholder={m.employerDashboard_websitePlaceholder()}
                  // The name is usually pre-filled from the search query, so
                  // the website is the first thing left to type.
                  autoFocus={Boolean(initialName)}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      // Pasted full URLs collapse into the fixed prefix.
                      website: event.currentTarget.value.replace(
                        /^https?:\/\//i,
                        '',
                      ),
                    })
                  }
                />
              </InputGroup>
            </Field>
            {status === 'error' || (status === 'committed' && message) ? (
              <FieldError>{message}</FieldError>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {m.employerOnboarding_cancelLabel()}
            </Button>
            <Button
              type="submit"
              disabled={status === 'saving' || status === 'committed'}
            >
              {status === 'saving' ? (
                <Spinner data-icon="inline-start" />
              ) : null}
              {status === 'saving'
                ? m.employerDashboard_creatingLabel()
                : m.employerDashboard_createCompanyLabel()}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
