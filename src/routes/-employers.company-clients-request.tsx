/**
 * "Request client access": one client per request, picked the way an
 * employer finds their company (search, or add it with the same Name and
 * Website fields as a new company), then one way to confirm it: a contact at
 * the client who confirms by email, or a message to the board team. The
 * contact option needs the client's website, to check their address.
 */
import { useEffect, useRef, useState } from 'react';

import { Plus, Search, XIcon } from 'lucide-react';

import { agencyErrorMessage } from '../lib/agency-error-message';
import { m } from '../paraglide/messages';

import type { CompanyClientsActions } from './-employers.company-clients';
import { EmployerIdentityAvatar } from '@/components/account-shell';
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
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type {
  AgencyClientCandidate,
  RequestAgencyClientsBody,
} from '@cavuno/board';

type NewClient = NonNullable<RequestAgencyClientsBody['newClients']>[number];

/** The client the request is for: one on the board, or a new one. */
type ChosenClient =
  | { kind: 'existing'; company: AgencyClientCandidate }
  | { kind: 'new'; name: string };

type FieldErrors = {
  contact?: string;
  message?: string;
  form?: string;
};

/** `acme.org` from `https://www.acme.org/about`. */
function websiteDomain(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    return new URL(website).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

export function RequestClientAccessDialog({
  slug,
  boardName,
  actions,
  onClose,
}: {
  slug: string;
  boardName: string;
  actions: CompanyClientsActions;
  onClose: () => void;
}) {
  const [client, setClient] = useState<ChosenClient | null>(null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-md">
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
        <DialogHeader>
          <DialogTitle>{m.employerClients_dialogTitle()}</DialogTitle>
          <DialogDescription>
            {client
              ? m.employerClients_detailsDescription()
              : m.employerClients_dialogDescription()}
          </DialogDescription>
        </DialogHeader>
        {client ? (
          <ClientRequestDetails
            slug={slug}
            boardName={boardName}
            client={client}
            actions={actions}
            onChange={() => setClient(null)}
            onClose={onClose}
          />
        ) : (
          <ClientSearch slug={slug} actions={actions} onPick={setClient} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ClientSearch({
  slug,
  actions,
  onPick,
}: {
  slug: string;
  actions: CompanyClientsActions;
  onPick: (client: ChosenClient) => void;
}) {
  const anchorRef = useComboboxAnchor();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AgencyClientCandidate[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const searchSeq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (q.length < 1) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const result = await actions.searchAgencyClients({
          data: { slug, query: { q, limit: 15 } },
        });
        if (seq !== searchSeq.current) return;
        if (result.ok) {
          setResults(result.data.data);
          setError('');
        } else {
          setResults([]);
          setError(agencyErrorMessage(result));
        }
      } catch {
        if (seq !== searchSeq.current) return;
        setResults([]);
        setError(m.employerCompany_genericError());
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [actions, query, slug]);

  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor="agency-client-search" className="sr-only">
        {m.employerClients_searchPlaceholder()}
      </FieldLabel>
      <Combobox
        items={results}
        filteredItems={results}
        filter={null}
        autoComplete="none"
        autoHighlight
        open={open && query.trim().length > 0}
        onOpenChange={(nextOpen) =>
          setOpen(nextOpen && query.trim().length > 0)
        }
        inputValue={query}
        itemToStringLabel={(company: AgencyClientCandidate) => company.name}
        itemToStringValue={(company: AgencyClientCandidate) => company.id}
        isItemEqualToValue={(company, selected) => company.id === selected.id}
        onInputValueChange={(nextQuery, details) => {
          if (details.reason !== 'input-change') return;
          setQuery(nextQuery);
          setOpen(nextQuery.trim().length > 0);
          setError('');
        }}
        onValueChange={(company) => {
          if (company) onPick({ kind: 'existing', company });
        }}
      >
        <ComboboxInput
          id="agency-client-search"
          anchorRef={anchorRef}
          type="text"
          value={query}
          showTrigger={false}
          className="h-10 w-full"
          placeholder={m.employerClients_searchPlaceholder()}
          aria-label={m.employerClients_searchPlaceholder()}
          autoFocus
        >
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
        </ComboboxInput>
        <ComboboxContent anchor={anchorRef}>
          <ComboboxList>
            {(company: AgencyClientCandidate) => {
              const taken =
                company.accessStatus === 'approved' ||
                company.accessStatus === 'pending';
              return (
                <ComboboxItem
                  key={company.id}
                  value={company}
                  disabled={taken}
                  className="min-h-12"
                >
                  <EmployerIdentityAvatar
                    name={company.name}
                    logoUrl={company.logoUrl}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="text-foreground block truncate font-medium">
                      {company.name}
                    </span>
                    {company.website ? (
                      <span className="text-muted-foreground block truncate text-sm">
                        {company.website}
                      </span>
                    ) : null}
                  </span>
                  {taken && company.accessStatus ? (
                    <Badge variant="outline">
                      {company.accessStatus === 'approved'
                        ? m.employerClients_statusApproved()
                        : m.employerClients_statusPending()}
                    </Badge>
                  ) : null}
                </ComboboxItem>
              );
            }}
          </ComboboxList>
          {query.trim() ? (
            <div className="border-border border-t p-1">
              <Button
                variant="ghost"
                className="h-auto w-full justify-start px-2 py-2"
                onClick={() => onPick({ kind: 'new', name: query.trim() })}
              >
                <span className="border-border flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed">
                  <Plus className="size-4" aria-hidden />
                </span>
                {m.employerClients_addAsNewClient({ query: query.trim() })}
              </Button>
            </div>
          ) : null}
        </ComboboxContent>
      </Combobox>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}

type ConfirmVia = 'contact' | 'message';

function ClientRequestDetails({
  slug,
  boardName,
  client,
  actions,
  onChange,
  onClose,
}: {
  slug: string;
  boardName: string;
  client: ChosenClient;
  actions: CompanyClientsActions;
  onChange: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(client.kind === 'new' ? client.name : '');
  const [website, setWebsite] = useState('');
  const [via, setVia] = useState<ConfirmVia>('contact');
  const [contactEmail, setContactEmail] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);

  // A contact vouches for the client, so their address must be on the
  // domain the board already has for it. The board says when that can't
  // work, such as when it approves employers by hand. A new client's
  // website is the agency's own word, so only the board can approve it.
  const contactDomain =
    client.kind === 'existing' && client.company.contactCanConfirm
      ? websiteDomain(client.company.website)
      : null;
  const confirmVia: ConfirmVia = contactDomain ? via : 'message';
  const clientName =
    client.kind === 'existing' ? client.company.name : name.trim();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (client.kind === 'new' && !name.trim()) return;
    const contact = contactEmail.trim();
    if (confirmVia === 'contact') {
      if (
        !contact ||
        contact.slice(contact.lastIndexOf('@') + 1).toLowerCase() !==
          contactDomain
      ) {
        setErrors({
          contact: m.employerClients_contactDomainError({
            domain: contactDomain ?? '',
          }),
        });
        return;
      }
    } else if (!message.trim()) {
      setErrors({ message: m.employerClients_messageRequiredError() });
      return;
    }

    const body: Parameters<
      typeof actions.requestAgencyClients
    >[0]['data']['body'] = {};
    if (client.kind === 'existing') {
      body.clientCompanyIds = [client.company.id];
    } else {
      const newClient: NewClient = { name: name.trim() };
      if (website.trim()) newClient.website = `https://${website.trim()}`;
      body.newClients = [newClient];
    }
    if (confirmVia === 'contact') body.contactEmail = contact;
    else body.note = message.trim();

    setSubmitting(true);
    setErrors({});
    try {
      const result = await actions.requestAgencyClients({
        data: { slug, body },
      });
      if (!result.ok) {
        setErrors({ form: agencyErrorMessage(result) });
        return;
      }
      actions.toastSuccess(
        confirmVia === 'contact'
          ? m.employerClients_requestSentToContact({ email: contact })
          : m.employerClients_requestSubmitted(),
      );
      await actions.invalidate();
      onClose();
    } catch {
      setErrors({ form: m.employerCompany_genericError() });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      {client.kind === 'existing' ? (
        <div className="border-border flex items-center gap-3 rounded-lg border p-3">
          <EmployerIdentityAvatar
            name={clientName}
            logoUrl={client.company.logoUrl}
          />
          <span className="min-w-0 flex-1">
            <span className="text-foreground block truncate text-sm font-medium">
              {clientName}
            </span>
            <span className="text-muted-foreground block truncate text-xs">
              {client.company.website ?? ''}
            </span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={onChange}>
            {m.employerClients_changeClientAction()}
          </Button>
        </div>
      ) : (
        <>
          <Field>
            <FieldLabel htmlFor="propose-client-name">
              {m.employerDashboard_nameLabel()}
            </FieldLabel>
            <Input
              id="propose-client-name"
              value={name}
              required
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="propose-client-website">
              {m.employerDashboard_websiteOptionalLabel()}
            </FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>
                  {m.employerDashboard_websiteProtocolPrefix()}
                </InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id="propose-client-website"
                value={website}
                placeholder={m.employerDashboard_websitePlaceholder()}
                onChange={(event) => {
                  setWebsite(
                    event.currentTarget.value.replace(/^https?:\/\//i, ''),
                  );
                  setErrors({});
                }}
              />
            </InputGroup>
          </Field>
        </>
      )}

      <RadioGroup
        value={confirmVia}
        onValueChange={(value) => {
          setVia(value === 'message' ? 'message' : 'contact');
          setErrors({});
        }}
        aria-label={m.employerClients_confirmViaLabel()}
      >
        <ConfirmViaOption
          value="contact"
          disabled={!contactDomain}
          title={
            clientName
              ? m.employerClients_viaContactTitle({ client: clientName })
              : m.employerClients_viaContactTitleNoName()
          }
          body={
            contactDomain
              ? m.employerClients_viaContactBody()
              : client.kind === 'new'
                ? m.employerClients_viaContactNewClient()
                : client.company.website
                  ? m.employerClients_viaContactUnavailable({
                      client: clientName,
                    })
                  : m.employerClients_viaContactNoWebsite({
                      client: clientName,
                    })
          }
        />
        <ConfirmViaOption
          value="message"
          title={m.employerClients_viaMessageTitle({ board: boardName })}
          body={m.employerClients_viaMessageBody()}
        />
      </RadioGroup>

      {confirmVia === 'contact' ? (
        <Field data-invalid={Boolean(errors.contact)}>
          <FieldLabel htmlFor="client-contact-email">
            {m.employerClients_contactLabel()}
          </FieldLabel>
          <Input
            id="client-contact-email"
            type="email"
            autoComplete="off"
            value={contactEmail}
            aria-invalid={Boolean(errors.contact)}
            placeholder={`name@${contactDomain}`}
            onChange={(event) => {
              setContactEmail(event.currentTarget.value);
              setErrors({});
            }}
          />
          {errors.contact ? <FieldError>{errors.contact}</FieldError> : null}
        </Field>
      ) : (
        <Field data-invalid={Boolean(errors.message)}>
          <FieldLabel htmlFor="client-request-message">
            {m.employerClients_messageLabel({ board: boardName })}
          </FieldLabel>
          <Textarea
            id="client-request-message"
            value={message}
            maxLength={1000}
            rows={3}
            aria-invalid={Boolean(errors.message)}
            placeholder={m.employerClients_messagePlaceholder()}
            onChange={(event) => {
              setMessage(event.currentTarget.value);
              setErrors({});
            }}
          />
          {errors.message ? <FieldError>{errors.message}</FieldError> : null}
        </Field>
      )}

      {errors.form ? <FieldError>{errors.form}</FieldError> : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {m.employerOnboarding_cancelLabel()}
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? <Spinner data-icon="inline-start" /> : null}
          {submitting
            ? m.employerClients_submittingAction()
            : m.employerClients_submitAction()}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** One way to confirm, as a choice card like the sign-up role picker. */
function ConfirmViaOption({
  value,
  title,
  body,
  disabled = false,
}: {
  value: ConfirmVia;
  title: string;
  body: string;
  disabled?: boolean;
}) {
  const id = `confirm-via-${value}`;
  return (
    <FieldLabel
      htmlFor={id}
      className={cn(
        'transition-colors',
        disabled ? 'cursor-not-allowed' : 'hover:bg-muted cursor-pointer',
      )}
    >
      <Field orientation="horizontal" data-disabled={disabled || undefined}>
        <FieldContent>
          <FieldTitle>{title}</FieldTitle>
          <FieldDescription>{body}</FieldDescription>
        </FieldContent>
        <RadioGroupItem id={id} value={value} disabled={disabled} />
      </Field>
    </FieldLabel>
  );
}
