'use client';

/**
 * The shared employer job form — used by both "Post a job" (create) and the
 * per-job "Edit job" page. It owns the role field set plus, when the job can be
 * published (any job that is not live, with credits/plans available), the
 * billing picker and checkout step. Create is two explicit actions: save a
 * draft, or post (checkout/publish). An empty catalog is posting-off — not a
 * draft-only mode. The route decides the mode and passes the workspace
 * data; the form owns the create/update + checkout orchestration so the two
 * surfaces never drift.
 */
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { countryOptions } from '@cavuno/board/format';
import { Link, useRouter } from '@tanstack/react-router';

import { awaitingReview } from '../lib/employer-checkout-outcome';
import {
  DEFAULT_SALARY_TIMEFRAME,
  isRichTextEmpty,
  normalizeApplicationTarget,
  SALARY_TIMEFRAMES,
  type RemotePermitSelection,
  type SalaryTimeframe,
} from '../lib/post-form';
import { salaryCurrencyOptions } from '../lib/salary-currencies';
import { m } from '../paraglide/messages';
import {
  checkoutJob,
  createJob,
  searchAgencyClients,
  updateJob,
} from '../server/employers';
import { getJobCollectionChoices } from '../server/form-fields';

import { customFieldLabel } from '@/board/custom-field-labels';
import {
  employmentTypeChoiceValue,
  employmentTypeChoices,
} from '@/board/employment-type-choices';
import {
  formEntryKey,
  jobFormConstraintsForLayout,
  jobLayoutCollectionFields,
  jobLayoutCustomFields,
  layoutRows,
  resolveJobFormLayout,
  showsBuiltin,
  type CollectionChoice,
  type JobCollectionDefinition,
  type JobFormEntry,
  type JobFormLayoutSource,
} from '@/board/form-layout';
import {
  narrowOptions,
  type JobFormConstraints,
  type JobFormViolation,
} from '@/board/job-form';
import type { LocationSuggestionVM } from '@/board/location-suggestion';
import { customAttributeLines } from '@/board/plan-benefits';
import {
  planFeatureLines,
  planOffersFeaturedChoice,
  type PostPlan,
} from '@/board/plan-view-model';
import {
  BoardContactButton,
  canContactBoard,
  type BoardContact,
} from '@/components/board/board-contact-button';
import { CollectionFieldPicker } from '@/components/collection-field-picker';
import {
  CustomFieldInput,
  isCustomFieldEmpty,
  missingRequiredCustomField,
  type CustomFieldValues,
} from '@/components/custom-fields-group';
import {
  emptyInvoiceBillingDraft,
  InvoiceBillingFields,
  invoiceBillingBody,
  invoiceBillingIncomplete,
  type InvoiceBillingDraft,
} from '@/components/invoice-billing-fields';
import { LazyRichTextEditor } from '@/components/lazy-rich-text-editor';
import type { LocationSuggestionState } from '@/components/location-combobox';
import { PlaceTagsField } from '@/components/place-tags-field';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useJobFieldUploads } from '@/components/use-job-field-uploads';
import { agencyErrorMessage } from '@/lib/agency-error-message';
import { enumLabel, salaryTimeframeLabel } from '@/lib/enum-labels';
import {
  defaultBillingSelection,
  hasJobPostingProduct,
} from '@/lib/job-posting-catalog';
import { isMembershipRequiredCode } from '@/lib/membership-required';
import { RICH_TEXT_MAX_CHARACTERS } from '@/lib/rich-text-limits';
import { fromStripeAmount } from '@/lib/stripe-currency';
import type {
  AgencyClientAccess,
  AgencyClientCandidate,
  CreateEmployerJobBody,
  CustomFieldDefinition,
  EmployerBillingOption,
  EmployerCheckoutBody,
  EmployerJob,
  RemotePermitTaxonomyEntry,
  UpdateEmployerJobBody,
} from '@cavuno/board';

const REMOTE_OPTIONS = ['remote', 'hybrid', 'on_site'] as const;

const SENIORITIES = [
  'entry_level',
  'associate',
  'mid_level',
  'senior',
  'lead',
  'principal',
  'director',
  'executive',
] as const;

/**
 * The board's job-form constraints, checked against the draft. Returns the
 * viewer-locale message for the first violation, or `''` when clean —
 * The platform is the authority and
 * will 400 anything this misses.
 */
function jobFormConstraintError(
  form: {
    salaryMin: string;
    salaryMax: string;
    seniority: string | null;
    officeLocations: OfficeLocationDraft[];
    employmentType: string;
    remoteOption: string;
    currency: string;
  },
  jobForm: JobFormConstraints,
  /** The picker's choice values; `null` when the field is hidden. */
  employmentTypeChoiceValues: readonly string[] | null,
): string {
  // An EDIT opens with the job's stored values, which predate any narrowing
  // the operator has since applied — so a job saved as full_time / hybrid /
  // USD can sit in a form whose pickers now offer none of those. The API
  // rejects such a save too (`jobs_constraint_violation`, mapped below);
  // checking here names the field before the round trip. A hidden
  // employment type has no picker to fix it with, and an edit does not
  // send it. A custom type the board no longer offers is caught the same
  // way as a built-in it no longer allows.
  const disallowed = (
    [
      [employmentTypeChoiceValues, form.employmentType],
      [jobForm.workArrangement.allowedOptions, form.remoteOption],
    ] as const
  ).some(([allowed, value]) => allowed && !allowed.includes(value));
  if (disallowed) return m.jobForm_optionNotAllowedError();
  if (
    jobForm.salary.visible &&
    jobForm.salary.allowedCurrencies &&
    !jobForm.salary.allowedCurrencies.includes(form.currency)
  ) {
    return m.jobForm_currencyNotAllowedError({
      currencies: jobForm.salary.allowedCurrencies.join(', '),
    });
  }
  const allowedCountries = jobForm.location.allowedCountries;
  if (jobForm.location.visible && allowedCountries) {
    // Same rule as the platform collector: only a location that HAS a
    // country code outside the list is a violation. The picker refuses new
    // ones inline; this catches a stored location on a board that narrowed
    // its list after the job was posted.
    const offending = form.officeLocations.some(
      (location) =>
        location.countryCode &&
        !allowedCountries.includes(location.countryCode),
    );
    if (offending) {
      return m.jobForm_officeLocationCountryNotAllowedError({
        countries: allowedCountries.join(', '),
      });
    }
  }
  if (
    jobForm.seniority.visible &&
    jobForm.seniority.required &&
    !form.seniority
  ) {
    return m.jobForm_seniorityRequiredError();
  }
  if (!jobForm.salary.visible) return '';
  const values = [form.salaryMin, form.salaryMax]
    .filter((entry) => entry !== '')
    .map(Number)
    .filter((value) => Number.isFinite(value));
  if (jobForm.salary.required && values.length < 2) {
    return m.jobForm_salaryRequiredError();
  }
  const { minBound, maxBound } = jobForm.salary;
  if (minBound !== null && values.some((value) => value < minBound)) {
    return m.jobForm_salaryBelowMinError({ min: minBound });
  }
  if (maxBound !== null && values.some((value) => value > maxBound)) {
    return m.jobForm_salaryAboveMaxError({ max: maxBound });
  }
  return '';
}

function clientFieldErrorMessage(errors: {
  description: boolean;
  officeLocations: boolean;
  applicationTarget: boolean;
  billing: boolean;
  invoiceBilling: boolean;
}): string | null {
  if (errors.description) return m.postJob_descriptionRequiredError();
  if (errors.officeLocations) return m.postJob_officeLocationsRequiredError();
  if (errors.applicationTarget)
    return m.employerPostJob_applyTargetRequiredError();
  if (errors.billing) return m.employerPostJob_billingRequiredError();
  if (errors.invoiceBilling) return m.invoiceBilling_requiredError();
  return null;
}

/**
 * Localized copy for a Job form rule the Board API refused
 * (`jobs_constraint_violation`), from the first violation this form knows how
 * to phrase. `null` when none is recognised, so the caller falls back to the
 * error's code. Covers what the client checks cannot: a rule changed after
 * the form loaded, or a stored value the board no longer accepts.
 */
function jobFormViolationMessage(
  violations: readonly JobFormViolation[] | undefined,
  definitions: readonly CustomFieldDefinition[],
  jobForm: JobFormConstraints,
  collectionDefinitions: readonly JobCollectionDefinition[] = [],
): string | null {
  for (const violation of violations ?? []) {
    const params = violation.params ?? {};
    switch (violation.code) {
      case 'collection_field_required':
      case 'custom_field_too_many': {
        // `custom_field_too_many` names a collection field past its maximum
        // (or a multi-select custom field); both carry the key at `path[1]`.
        const key = violation.path[1];
        const definition =
          collectionDefinitions.find((candidate) => candidate.key === key) ??
          definitions.find((candidate) => candidate.key === key);
        const field = definition
          ? customFieldLabel(definition)
          : (params.label ?? String(key ?? ''));
        return violation.code === 'collection_field_required'
          ? m.jobForm_customFieldRequiredError({ field })
          : m.jobForm_customFieldInvalidError({ field });
      }
      case 'custom_field_required':
      case 'custom_field_wrong_type':
      case 'custom_field_invalid_format':
      case 'custom_field_option_invalid':
      case 'custom_field_too_long':
      case 'custom_field_out_of_range': {
        const definition = definitions.find(
          (candidate) => candidate.key === violation.path[1],
        );
        const field = definition
          ? customFieldLabel(definition)
          : (params.label ?? String(violation.path[1] ?? ''));
        return violation.code === 'custom_field_required'
          ? m.jobForm_customFieldRequiredError({ field })
          : m.jobForm_customFieldInvalidError({ field });
      }
      case 'salary_required':
        return m.jobForm_salaryRequiredError();
      case 'seniority_required':
        return m.jobForm_seniorityRequiredError();
      case 'salary_below_min':
        if (params.min === undefined) break;
        return m.jobForm_salaryBelowMinError({ min: Number(params.min) });
      case 'salary_above_max':
        if (params.max === undefined) break;
        return m.jobForm_salaryAboveMaxError({ max: Number(params.max) });
      case 'currency_not_allowed':
        return jobForm.salary.allowedCurrencies
          ? m.jobForm_currencyNotAllowedError({
              currencies: jobForm.salary.allowedCurrencies.join(', '),
            })
          : m.jobForm_optionNotAllowedError();
      case 'work_arrangement_not_allowed':
      case 'employment_type_not_allowed':
      case 'seniority_not_allowed':
        return m.jobForm_optionNotAllowedError();
      case 'office_location_not_allowed':
      case 'remote_eligibility_not_allowed':
        if (params.countries === undefined) break;
        return m.jobForm_officeLocationCountryNotAllowedError({
          countries: params.countries,
        });
    }
  }
  return null;
}

/**
 * The wire bag for the board's custom fields. Only defined keys travel. A
 * create sends the answered fields (an empty answer is "unanswered", not a
 * value — the same filter the public form applies). An edit sends EVERY
 * defined key, with `null` where the employer cleared the answer: the update
 * is an additive merge, so an omitted key would silently keep the old value.
 */
function customFieldValuesBody(
  definitions: readonly CustomFieldDefinition[],
  values: CustomFieldValues,
  intent: 'create' | 'edit',
) {
  const body: NonNullable<UpdateEmployerJobBody['customFieldValues']> = {};
  for (const definition of definitions) {
    // A required Yes/No field left untouched means "No": sending `false`
    // keeps it from being rejected as unanswered. An optional one stays
    // unanswered, so an edit never writes a "No" nobody chose.
    if (
      definition.type === 'boolean' &&
      definition.required &&
      values[definition.key] === undefined
    ) {
      body[definition.key] = false;
      continue;
    }
    const value = values[definition.key];
    if (value === undefined || isCustomFieldEmpty(value)) {
      if (intent === 'edit') body[definition.key] = null;
      continue;
    }
    body[definition.key] = value;
  }
  return body;
}

/** The chosen entries per collection field key, in selection order. */
type CollectionSelections = Record<string, CollectionChoice[]>;

/**
 * The first required collection field with nothing selected, as the
 * localized message the other required fields use. The platform rejects the
 * save with `collection_field_required` either way; catching it here names
 * the field before the round trip.
 */
function missingRequiredCollection(
  definitions: readonly JobCollectionDefinition[],
  values: CollectionSelections,
): { key: string; message: string } | null {
  const missing = definitions.find(
    (definition) =>
      definition.required && (values[definition.key]?.length ?? 0) === 0,
  );
  return missing
    ? {
        key: missing.key,
        message: m.jobForm_customFieldRequiredError({
          field: customFieldLabel(missing),
        }),
      }
    : null;
}

/**
 * The `collectionValues` bag. A create sends every field the form shows
 * (`[]` for none), so the board's required check runs on it. An edit sends
 * only the fields the employer changed: an omitted key keeps what is
 * stored, so an untouched field (or an entry archived since) is left alone.
 * `undefined` when there is nothing to send.
 */
function collectionValuesBody(
  definitions: readonly JobCollectionDefinition[],
  values: CollectionSelections,
  stored: Readonly<Record<string, readonly string[]>>,
  intent: 'create' | 'edit',
): Record<string, string[]> | undefined {
  const body: Record<string, string[]> = {};
  for (const definition of definitions) {
    const ids = (values[definition.key] ?? []).map((choice) => choice.id);
    const before = stored[definition.key] ?? [];
    const changed =
      ids.length !== before.length ||
      ids.some((id, index) => id !== before[index]);
    if (intent === 'create' || changed) body[definition.key] = ids;
  }
  return Object.keys(body).length > 0 ? body : undefined;
}

/**
 * Keep the form's own default when the board still allows it, and only fall
 * back to the first allowed value when it does not. Taking `allowed[0]`
 * unconditionally would silently change the default on the ~165 boards that
 * configure no restriction at all.
 */
function preferredDefault<T extends string>(
  preferred: T,
  allowed: readonly T[],
): T {
  return allowed.includes(preferred) ? preferred : (allowed[0] ?? preferred);
}

type RemoteOptionChoice = (typeof REMOTE_OPTIONS)[number];
type SeniorityOption = (typeof SENIORITIES)[number];

type PermitType = NonNullable<
  CreateEmployerJobBody['remotePermits']
>[number]['type'];

type OfficeLocationDraft = {
  key: string;
  displayName: string;
  /**
   * The picked location-search result's id. Absent on a location the job
   * already stored (it carries no id), which is resent by its display text.
   */
  locationId?: string;
  /**
   * ISO country code, `null` when a stored location was never resolved;
   * the board's country lock treats an unknown country the way the
   * platform does: it passes.
   */
  countryCode: string | null;
};
type JobPermitSelection = RemotePermitSelection & { type: PermitType };
type ApplyMethod = 'external' | 'native';

function isPermitType(value: string): value is PermitType {
  return value !== 'worldwide';
}

type EmployerJobFormState = {
  title: string;
  /** Picker value: a built-in, or `custom:<key>` for a custom type. */
  employmentType: string;
  seniority: SeniorityOption | null;
  remoteOption: RemoteOptionChoice;
  officeLocations: OfficeLocationDraft[];
  permitSelections: JobPermitSelection[];
  description: string;
  currency: string;
  salaryTimeframe: SalaryTimeframe;
  salaryMin: string;
  salaryMax: string;
  applyMethod: ApplyMethod;
  applicationTarget: string;
  /** Board-defined custom fields, keyed by definition `key` (option KEYS for selects). */
  customFieldValues: CustomFieldValues;
  /** Collection field selections, keyed by field `key`. */
  collectionValues: CollectionSelections;
  /** Recruitment agency: selected hiring organization id, or `null` when unlinked confidential. */
  hiringCompanyId: string | null;
  /** Trusted (`any_client`) agency inline new client creation. */
  addingNewClient: boolean;
  newClientName: string;
  newClientWebsite: string;
  /** Confidential listing flag and attribution mode. */
  isConfidential: boolean;
  confidentialDisplayMode: 'anonymous' | 'via_agency';
};

export type EmployerJobFormMode =
  | { kind: 'create' }
  | { kind: 'edit'; jobId: string; status: EmployerJob['status'] };

export type EmployerJobFormProps = {
  slug: string;
  locale: string;
  remotePermits: RemotePermitTaxonomyEntry[] | null;
  plans: PostPlan[];
  billingOptions: EmployerBillingOption[];
  officeLocationSuggestions: LocationSuggestionState;
  mode: EmployerJobFormMode;
  /**
   * The board context as far as the job form: `jobForm` (allow-lists,
   * bounds) and `forms.job`, the operator's field order with visibility and
   * required flags. Without `forms` (an older API) the form keeps its
   * pre-layout order.
   */
  jobForm?: JobFormLayoutSource | null;
  /**
   * Board-defined custom fields (`board.customFields.job`) — the same
   * definitions, in the same operator-config order, the public `/post` form
   * renders, so the two forms collect the same answers.
   */
  customFields?: CustomFieldDefinition[];
  /**
   * Board flag `features.nativeApplications` (default-on). `false` makes the
   * board external-applications-only: the platform rejects a job without an
   * application URL, so the form offers no on-board option.
   */
  nativeApplications?: boolean;
  /** The active company workspace (used to enable agency hiring-org & confidential controls). */
  company?: {
    id: string;
    name: string;
    accountType?: 'employer' | 'recruitment_agency';
    agencyClientPolicy?: 'approved_clients_only' | 'any_client' | null;
  } | null;
  /** Authorized clients for a recruitment agency. */
  agencyClients?: AgencyClientAccess[];
  /** Board confidential posting policy (`off` | `agencies_only` | `all`). */
  confidentialPostingPolicy?: 'off' | 'agencies_only' | 'all';
  /** Pre-selected client company ID when navigating from the Clients tab. */
  initialHiringCompanyId?: string;
  /** Prefill for edit mode. */
  job?: EmployerJob;
  /**
   * Stands in for the whole form when the company cannot post here until it
   * holds a membership — up front when `canPost` is false, or once the board
   * answers `membership_required` — so there is nothing useful to fill in.
   */
  membershipGate?: ReactNode;
  /**
   * The company's `capabilities.canPost` from its billing options. `false`
   * shows `membershipGate` before anything is written.
   */
  canPost?: boolean;
  /** The plan catalog could not be read, so posting may come back. */
  plansUnavailable?: boolean;
  /** How to reach the board when it takes no job posts. */
  contact?: BoardContact | null;
  dependencies?: EmployerJobFormDependencies;
};

export interface EmployerJobFormDependencies {
  createJob: (
    input: Parameters<typeof createJob>[0],
  ) => ReturnType<typeof createJob>;
  updateJob: (
    input: Parameters<typeof updateJob>[0],
  ) => ReturnType<typeof updateJob>;
  checkoutJob: (
    input: Parameters<typeof checkoutJob>[0],
  ) => ReturnType<typeof checkoutJob>;
  searchAgencyClients?: (
    input: Parameters<typeof searchAgencyClients>[0],
  ) => ReturnType<typeof searchAgencyClients>;
  invalidate: () => Promise<void>;
  navigate: (options: {
    to: '/employers/companies/$slug';
    params: { slug: string };
    search?: { posted?: '1'; job_id?: string };
    reloadDocument?: boolean;
  }) => Promise<void>;
  /** Active choices of a job collection field; the public choices read by default. */
  loadCollectionChoices?: (
    fieldKey: string,
    search: string,
  ) => Promise<CollectionChoice[]>;
}

async function loadJobCollectionChoices(
  fieldKey: string,
  search: string,
): Promise<CollectionChoice[]> {
  const result = await getJobCollectionChoices({
    data: { fieldKey, search: search || undefined, limit: 25 },
  });
  return result.data.map(({ id, name }) => ({ id, name }));
}

function formatPrice(
  language: string,
  currency: string | undefined,
  amountCents: number | undefined,
) {
  if (currency === undefined || amountCents === undefined) return '';
  if (amountCents === 0) return m.employerCompany_freeLabel();
  const amount = fromStripeAmount(amountCents, currency);
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency: currency.toUpperCase(),
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

function initialCollections(job: EmployerJob | undefined) {
  // Names come from the job's resolved entries; an id without one (an
  // entry the read no longer resolves) shows as unavailable.
  const names = Object.fromEntries(
    (job?.resolvedCollectionFields ?? []).map((field) => [
      field.key,
      Object.fromEntries(field.entries.map((entry) => [entry.id, entry.name])),
    ]),
  );
  // An API that predates collection fields omits the bag.
  return Object.fromEntries(
    Object.entries(job?.collectionValues ?? {}).map(([key, ids]) => [
      key,
      ids.map((id): CollectionChoice => ({
        id,
        name: names[key]?.[id] ?? m.collectionField_unavailableEntryLabel(),
      })),
    ]),
  );
}

function initialForm(
  job: EmployerJob | undefined,
  countryName: (code: string) => string,
  // A board narrowed to e.g. remote-only, contract-only or EUR-only would
  // otherwise open the form pre-filled with a value it rejects, and the
  // employer would never think to change it.
  defaults: {
    employmentType: string;
    remoteOption: RemoteOptionChoice;
    currency: string;
    hiringCompanyId: string | null;
  },
): EmployerJobFormState {
  if (!job) {
    return {
      title: '',
      employmentType: defaults.employmentType,
      seniority: null,
      remoteOption: defaults.remoteOption,
      officeLocations: [],
      permitSelections: [],
      description: '',
      currency: defaults.currency,
      salaryTimeframe: DEFAULT_SALARY_TIMEFRAME,
      salaryMin: '',
      salaryMax: '',
      applyMethod: 'external',
      applicationTarget: '',
      customFieldValues: {},
      collectionValues: {},
      hiringCompanyId: defaults.hiringCompanyId,
      addingNewClient: false,
      newClientName: '',
      newClientWebsite: '',
      isConfidential: false,
      confidentialDisplayMode: 'anonymous',
    };
  }

  const officeLocations: OfficeLocationDraft[] = job.officeLocations
    .map((location, index) => ({
      key: `existing:${index}`,
      displayName:
        location.displayName ??
        [location.city, location.region, location.country]
          .filter(Boolean)
          .join(', '),
      // Carried so an EDIT is checked too: an operator can narrow
      // `allowedCountries` after a job was posted, and hosted's employer
      // form (whose picker has always kept the country) blocks the save.
      countryCode: location.countryCode,
    }))
    .filter((location) => location.displayName.length > 0);

  // A stored `worldwide` permit is the form's "no selection" default, so it
  // never becomes an editable tag.
  const permitSelections: JobPermitSelection[] = job.remotePermits
    .filter((permit) => permit.type !== 'worldwide')
    .filter((permit): permit is RemotePermitSelection & { type: PermitType } =>
      isPermitType(permit.type),
    )
    .map((permit) => ({
      type: permit.type,
      value: permit.value,
      label:
        permit.type === 'country' ? countryName(permit.value) : permit.value,
    }));

  const applicationTarget = job.applicationUrl
    ? job.applicationUrl.replace(/^mailto:/i, '')
    : '';
  const seniority =
    SENIORITIES.find((value) => value === job.seniority) ?? null;

  return {
    title: job.title,
    employmentType: employmentTypeChoiceValue(job) ?? defaults.employmentType,
    seniority,
    remoteOption:
      REMOTE_OPTIONS.find((value) => value === job.remoteOption) ??
      defaults.remoteOption,
    officeLocations,
    permitSelections,
    description: job.description ?? '',
    currency: job.salaryCurrency ?? 'USD',
    salaryTimeframe:
      SALARY_TIMEFRAMES.find((value) => value === job.salaryTimeframe) ??
      DEFAULT_SALARY_TIMEFRAME,
    salaryMin: job.salaryMin != null ? String(job.salaryMin) : '',
    salaryMax: job.salaryMax != null ? String(job.salaryMax) : '',
    applyMethod: job.applicationUrl ? 'external' : 'native',
    applicationTarget,
    customFieldValues: { ...job.customFieldValues },
    collectionValues: {},
    hiringCompanyId: job.hiringCompany?.id ?? null,
    addingNewClient: false,
    newClientName: '',
    newClientWebsite: '',
    isConfidential: job.isConfidential === true,
    confidentialDisplayMode:
      job.confidentialDisplayMode === 'via_agency' ? 'via_agency' : 'anonymous',
  };
}

export function EmployerJobForm(props: EmployerJobFormProps) {
  // Gate before the form mounts. The form seeds its billing choice from
  // `billingOptions` once, so a company that joins and comes back must get a
  // fresh form, not the one set up while it could not post.
  if (props.canPost === false && props.membershipGate) {
    return props.membershipGate;
  }
  return <JobFormFields {...props} />;
}

function JobFormFields({
  slug,
  locale,
  remotePermits,
  plans,
  billingOptions,
  officeLocationSuggestions,
  mode: initialMode,
  job: initialJob,
  jobForm: jobFormSource,
  customFields = [],
  nativeApplications = true,
  company = null,
  agencyClients = [],
  confidentialPostingPolicy = 'off',
  initialHiringCompanyId,
  membershipGate,
  plansUnavailable = false,
  contact = null,
  dependencies,
}: EmployerJobFormProps) {
  // Posting saves the job as a draft before checkout. If checkout then fails,
  // the form carries on as an edit of that draft, so trying again updates and
  // publishes it instead of creating a second job.
  const [savedDraft, setSavedDraft] = useState<EmployerJob | null>(null);
  const job = savedDraft ?? initialJob;
  const mode: EmployerJobFormProps['mode'] = savedDraft
    ? { kind: 'edit', jobId: savedDraft.id, status: savedDraft.status }
    : initialMode;
  const isAgency = company?.accountType === 'recruitment_agency';
  const isAnyClientAgency =
    isAgency && company?.agencyClientPolicy === 'any_client';
  const approvedClients = useMemo(
    () => agencyClients.filter((entry) => entry.status === 'approved'),
    [agencyClients],
  );
  const canPostConfidential =
    confidentialPostingPolicy === 'all' ||
    (confidentialPostingPolicy === 'agencies_only' && isAgency);
  // The operator's field order (or the pre-layout order on an older API).
  // Visibility and required state for salary, seniority and location come
  // from it; allow-lists and bounds still come from `jobForm`.
  const layout = resolveJobFormLayout(jobFormSource, customFields);
  const jobForm = jobFormConstraintsForLayout(jobFormSource, layout);
  const layoutCustomFields = jobLayoutCustomFields(layout);
  const layoutCollectionFields = jobLayoutCollectionFields(layout);
  const shows = (key: JobFormEntry['key']) => showsBuiltin(layout, key);
  // Narrow every picker to what the board accepts. The platform 400s a job
  // carrying a disallowed value (`JOBS_CONSTRAINT_VIOLATION`), so an
  // un-narrowed picker offers options the save will reject.
  // Offered built-ins and the board's offered custom types, in its order.
  // A single choice collapses the field: every submission is pinned to it.
  // An edit whose stored type is not that choice keeps the picker instead,
  // so the save is blocked with the field in view, exactly like a stored
  // type the board no longer allows, rather than silently retyping the job.
  const { choices: employmentChoices, pinned: boardPinnedEmploymentType } =
    employmentTypeChoices(jobForm.employmentType);
  const pinnedEmploymentType =
    boardPinnedEmploymentType &&
    (!job || employmentTypeChoiceValue(job) === boardPinnedEmploymentType.value)
      ? boardPinnedEmploymentType
      : null;
  const allowedRemoteOptions = narrowOptions(
    REMOTE_OPTIONS,
    jobForm.workArrangement.allowedOptions,
  );
  const allowedSeniorities = narrowOptions(
    SENIORITIES,
    jobForm.seniority.allowedOptions,
  );
  const currencyOptions = salaryCurrencyOptions(
    jobForm.salary.allowedCurrencies,
  );
  const router = useRouter();
  const actions: EmployerJobFormDependencies = dependencies ?? {
    createJob,
    updateJob,
    checkoutJob,
    searchAgencyClients,
    invalidate: () => router.invalidate(),
    navigate: (options) => router.navigate(options),
  };
  const searchClientsAction =
    actions.searchAgencyClients ?? searchAgencyClients;
  const countryChoices = useMemo(() => countryOptions(locale), [locale]);
  const countryName = useMemo(() => {
    const byCode = new Map<string, string>(
      countryChoices.map((country) => [country.code, country.name]),
    );
    return (code: string) => byCode.get(code) ?? code;
  }, [countryChoices]);

  // The billing step shows on create, and on an edit of any job that is not
  // live: a held draft, an expired or archived job. The route passes
  // `expired` for a published job whose expiry has already passed, mirroring
  // the jobs list, whose "Republish" routes here after the board answers 402
  // — so this is the only place a renewal can be paid for, and hiding the
  // picker made renewal a dead end. A live published job edits its details
  // only.
  const needsPublishing = mode.kind === 'edit' && mode.status !== 'published';
  const showBilling = mode.kind === 'create' || needsPublishing;
  const canPublish = hasJobPostingProduct({ plans, billingOptions });

  const defaultHiringCompanyId = useMemo(() => {
    if (!isAgency || !company) return null;
    if (
      initialHiringCompanyId &&
      (initialHiringCompanyId === company.id ||
        isAnyClientAgency ||
        approvedClients.some((c) => c.client.id === initialHiringCompanyId))
    ) {
      return initialHiringCompanyId;
    }
    return approvedClients[0]?.client.id ?? company.id;
  }, [
    approvedClients,
    company,
    initialHiringCompanyId,
    isAnyClientAgency,
    isAgency,
  ]);

  const [form, setForm] = useState(() => ({
    ...initialForm(job, countryName, {
      employmentType: preferredDefault(
        'full_time',
        employmentChoices.map(({ value }) => value),
      ),
      remoteOption: preferredDefault('hybrid', allowedRemoteOptions),
      currency: preferredDefault(
        'USD',
        currencyOptions.map(({ value }) => value),
      ),
      hiringCompanyId: defaultHiringCompanyId,
    }),
    collectionValues: initialCollections(job),
  }));
  const [anyClientQuery, setAnyClientQuery] = useState('');
  const [anyClientResults, setAnyClientResults] = useState<
    AgencyClientCandidate[]
  >([]);
  const [selectedExtraClient, setSelectedExtraClient] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const anyClientSearchSeq = useRef(0);

  useEffect(() => {
    if (!isAnyClientAgency) return;
    const q = anyClientQuery.trim();
    const seq = ++anyClientSearchSeq.current;
    if (q.length < 1) {
      setAnyClientResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const result = await searchClientsAction({
          data: { slug, query: { q, limit: 10 } },
        });
        if (seq !== anyClientSearchSeq.current) return;
        setAnyClientResults(result.ok ? result.data.data : []);
      } catch {
        if (seq !== anyClientSearchSeq.current) return;
        setAnyClientResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [anyClientQuery, isAnyClientAgency, searchClientsAction, slug]);

  const hiringOrgItems = useMemo(() => {
    if (!isAgency || !company) return [];
    const map = new Map<string, string>();
    if (form.isConfidential) {
      map.set('__none__', m.postJob_hiringOrgNoneOption());
    }
    for (const entry of approvedClients) {
      map.set(entry.client.id, entry.client.name);
    }
    if (job?.hiringCompany && !map.has(job.hiringCompany.id)) {
      map.set(job.hiringCompany.id, job.hiringCompany.name);
    }
    if (selectedExtraClient && !map.has(selectedExtraClient.id)) {
      map.set(selectedExtraClient.id, selectedExtraClient.name);
    }
    map.set(
      company.id,
      m.postJob_hiringOrgSelfOption({ agency: company.name }),
    );
    return Array.from(map.entries()).map(([value, label]) => ({
      value,
      label,
    }));
  }, [
    approvedClients,
    company,
    form.isConfidential,
    isAgency,
    job?.hiringCompany,
    selectedExtraClient,
  ]);
  const loadCollectionChoices =
    actions.loadCollectionChoices ?? loadJobCollectionChoices;
  /** `option:{id}` (existing credit) or `plan:{planId}` (new purchase). */
  const [selectedBilling, setSelectedBilling] = useState<string | null>(() =>
    defaultBillingSelection(billingOptions),
  );
  const [invoiceBilling, setInvoiceBilling] = useState<InvoiceBillingDraft>(
    () => emptyInvoiceBillingDraft(),
  );
  // Featured slots are sold by a plan or held on a reusable credit, but the
  // platform only features a post when the checkout body says `isFeatured`
  // (unless the board auto-features). Until this choice existed a buyer on a
  // manual-selection board paid the featured price and got a standard listing.
  const [featureListing, setFeatureListing] = useState(() => {
    const selected = defaultBillingSelection(billingOptions);
    if (!selected) return false;
    const option = billingOptions.find(
      (candidate) => `option:${candidate.id}` === selected,
    );
    if (!option || option.featuredUnlimited) return false;
    return (
      option.featuredRemaining > 0 &&
      option.planKind === 'one_time' &&
      option.featuredRemaining >= option.jobsRemaining
    );
  });

  /**
   * The featured choice the current billing selection offers, or `null`
   * when there is nothing to choose (no slots, or the board auto-features).
   * `hint` tells a credit holder how many slots remain (the plan card
   * already says what a new purchase includes). `defaultOn` pre-ticks a
   * single-post purchase that includes a featured slot — that slot is being
   * bought for THIS job, so leaving it unticked would forfeit what was paid
   * for.
   */
  function featuredChoiceFor(
    value: string | null,
  ): { hint: string | null; defaultOn: boolean } | null {
    if (!value) return null;
    if (value.startsWith('option:')) {
      const option = billingOptions.find(
        (candidate) => `option:${candidate.id}` === value,
      );
      if (!option) return null;
      // The credit's selection mode comes from its purchase snapshot, which
      // the wire does not carry — the live plan may differ — so a credit
      // with slots always offers the choice (ticking on an auto-featuring
      // credit is harmless; hiding it could forfeit a paid slot).
      if (option.featuredUnlimited) {
        return {
          hint: m.employerCompany_featuredUnlimitedText(),
          defaultOn: false,
        };
      }
      return option.featuredRemaining > 0
        ? {
            hint: m.employerCompany_featuredSlotsRemaining({
              count: option.featuredRemaining,
              countLabel: option.featuredRemaining.toLocaleString(locale),
            }),
            // A single-post purchase left as a draft comes back as a credit;
            // pre-tick it like the plan itself when every remaining post on
            // the credit can be featured, so no later post loses a slot.
            defaultOn:
              option.planKind === 'one_time' &&
              option.featuredRemaining >= option.jobsRemaining,
          }
        : null;
    }
    const plan = plans.find((candidate) => `plan:${candidate.id}` === value);
    if (!plan || !planOffersFeaturedChoice(plan)) return null;
    return { hint: null, defaultOn: plan.kind === 'one_time' };
  }
  const featuredChoice = featuredChoiceFor(selectedBilling);
  // An invoice-collected plan cannot be raised without company name and a
  // street/city/country — the platform validator refuses it and the checkout
  // 422s with nothing on screen to fix. Only `new` plan selections can be
  // invoice plans; a stored billing option is an existing paid arrangement.
  const selectedInvoicePlan =
    plans.find((candidate) => `plan:${candidate.id}` === selectedBilling) ??
    null;
  const invoiceBillingRequired = selectedInvoicePlan?.invoiceOnly === true;
  const [status, setStatus] = useState<
    'idle' | 'saving' | 'error' | 'committed'
  >('idle');
  const [submitIntent, setSubmitIntent] = useState<'publish' | 'draft'>(
    'publish',
  );
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');
  // The board refuses the write on a members-only board. `canPost` (above)
  // catches that up front; this catches a membership that lapsed after the
  // page loaded.
  const [membershipRequired, setMembershipRequired] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    description?: boolean;
    officeLocations?: boolean;
    /** A picked location outside the board's country list (distinct from
     *  `officeLocations`, which means "none added"). */
    officeLocationCountry?: boolean;
    applicationTarget?: boolean;
    billing?: boolean;
    invoiceBilling?: boolean;
    /** The collection field whose required selection is missing. */
    collection?: { key: string; message: string } | null;
  }>({});

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // An external-only board takes an application URL on every job. An edit of
  // a job that already applies on-board may leave the field empty: the save
  // then omits `applicationUrl`, which the platform accepts so the flag does
  // not lock existing jobs out of edits.
  const applyMethod: ApplyMethod = nativeApplications
    ? form.applyMethod
    : 'external';
  const keepsNativeDestination =
    !nativeApplications && mode.kind === 'edit' && !job?.applicationUrl;

  const employmentItems = employmentChoices.map(({ value, label }) => ({
    value,
    label,
  }));
  // The value a save sends: the pinned choice on a collapsed field.
  const employmentTypeValue =
    pinnedEmploymentType?.value ?? form.employmentType;
  const employmentChoice = employmentChoices.find(
    (choice) => choice.value === employmentTypeValue,
  );
  const remoteItems = allowedRemoteOptions.map((value) => ({
    value,
    label: enumLabel(value) ?? value,
  }));
  const seniorityItems = allowedSeniorities.map((value) => ({
    value,
    label: enumLabel(value) ?? value,
  }));
  const currencyItems = currencyOptions.map(({ value, label }) => ({
    value,
    label,
  }));
  const timeframeLabel = (value: string) =>
    salaryTimeframeLabel(value) ?? value;
  const timeframeItems = SALARY_TIMEFRAMES.map((value) => ({
    value,
    label: timeframeLabel(value),
  }));

  const [permitQuery, setPermitQuery] = useState('');
  const permitChoices = useMemo(() => {
    const groups = (remotePermits ?? [])
      .filter(
        (permit) => permit.type === 'world_region' || permit.type === 'custom',
      )
      .map((permit) => ({
        id: `${permit.type}:${permit.value}`,
        slug: `${permit.type}:${permit.value}`,
        name: permit.label,
        contextLabel: null,
        countryCode: null,
        regionCode: null,
      }));
    const countries = countryChoices.map((country) => ({
      id: `country:${country.code}`,
      slug: `country:${country.code}`,
      name: country.name,
      contextLabel: null,
      countryCode: country.code,
      regionCode: null,
    }));
    return [...groups, ...countries];
  }, [remotePermits, countryChoices]);
  const permitSuggestions = useMemo(() => {
    const query = permitQuery.trim().toLowerCase();
    if (!query) return permitChoices;
    return permitChoices.filter((choice) =>
      choice.name.toLowerCase().includes(query),
    );
  }, [permitChoices, permitQuery]);

  function buildBody() {
    const salaryMin = form.salaryMin ? Number(form.salaryMin) : undefined;
    const salaryMax = form.salaryMax ? Number(form.salaryMax) : undefined;
    const salaryRange =
      salaryMin !== undefined &&
      salaryMax !== undefined &&
      Number.isFinite(salaryMin) &&
      Number.isFinite(salaryMax);

    const body: CreateEmployerJobBody = {
      title: form.title.trim(),
      description: form.description,
      // The constraint check has already refused a value the board does not
      // offer, so the choice is found; a custom type sends its built-in.
      // SAFETY: choices carry built-in wire values (the board's allow-list or
      // a custom type's Google equivalent); the server validates either way.
      employmentType: (employmentChoice?.employmentType ??
        employmentTypeValue) as CreateEmployerJobBody['employmentType'],
      remoteOption: form.remoteOption,
    };
    if (employmentChoice?.customEmploymentType) {
      body.customEmploymentType = employmentChoice.customEmploymentType;
    }
    // Only a board that shows custom fields sends the bag at all. A field
    // the layout hides is not sent, so an edit keeps its stored answer.
    if (layoutCustomFields.length > 0) {
      body.customFieldValues = customFieldValuesBody(
        layoutCustomFields,
        form.customFieldValues,
        mode.kind,
      );
    }
    const collectionValues = collectionValuesBody(
      layoutCollectionFields,
      form.collectionValues,
      job?.collectionValues ?? {},
      mode.kind,
    );
    if (collectionValues) body.collectionValues = collectionValues;
    if (jobForm.seniority.visible && form.seniority)
      body.seniority = form.seniority;
    if (
      jobForm.location.visible &&
      (mode.kind === 'edit' || form.officeLocations.length > 0)
    ) {
      body.officeLocations = form.officeLocations.map((location) =>
        location.locationId
          ? {
              locationId: location.locationId,
              displayName: location.displayName,
            }
          : { query: location.displayName },
      );
    }
    if (form.remoteOption === 'remote' && shows('remoteEligibility')) {
      body.remotePermits =
        form.permitSelections.length > 0
          ? form.permitSelections.map(({ type, value }) => ({ type, value }))
          : [{ type: 'worldwide', value: 'worldwide' }];
    }
    if (jobForm.salary.visible && salaryRange) {
      body.salaryMin = salaryMin;
      body.salaryMax = salaryMax;
      body.salaryCurrency = form.currency;
      body.salaryTimeframe = form.salaryTimeframe;
    }
    if (isAgency) {
      const trimmedNewName = form.newClientName.trim();
      if (isAnyClientAgency && form.addingNewClient && trimmedNewName) {
        const trimmedWebsite = form.newClientWebsite.trim();
        const newHiringCompany: NonNullable<
          CreateEmployerJobBody['newHiringCompany']
        > = {
          name: trimmedNewName,
        };
        if (trimmedWebsite) {
          newHiringCompany.website = `https://${trimmedWebsite}`;
        }
        body.newHiringCompany = newHiringCompany;
      } else if (
        mode.kind === 'create' ||
        form.hiringCompanyId !== (job?.hiringCompany?.id ?? null)
      ) {
        // An edit sends the client only when it changed: the board refuses
        // the field on a job the agency posted for itself.
        body.hiringCompanyId = form.hiringCompanyId;
      }
    }
    if (canPostConfidential) {
      body.isConfidential = form.isConfidential;
      body.confidentialDisplayMode =
        form.isConfidential && isAgency
          ? form.confidentialDisplayMode
          : 'anonymous';
    }
    return body;
  }

  /**
   * Edit-only: both bounds deliberately emptied on a job that HAS a salary
   * means "withdraw it" (4.1.0 PATCH null-clears — omitting would silently
   * keep the old figures forever). One bound emptied is ambiguous and stays
   * merge-patch. Lives outside `buildBody` so the CREATE body type never
   * carries the null variant.
   */
  function salaryClear() {
    if (!jobForm.salary.visible) return {};
    if (mode.kind !== 'edit') return {};
    if (form.salaryMin || form.salaryMax) return {};
    if (job?.salaryMin == null && job?.salaryMax == null) return {};
    return {
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryTimeframe: null,
    };
  }

  async function runCheckout(jobId: string) {
    setStatus('saving');
    setMessage('');
    const option = billingOptions.find(
      (candidate) => `option:${candidate.id}` === selectedBilling,
    );
    const billing = option
      ? { type: option.type, planId: option.planId, id: option.id }
      : {
          type: 'new' as const,
          planId: (selectedBilling ?? '').replace(/^plan:/, ''),
        };

    const body: EmployerCheckoutBody = { billing };
    if (featuredChoice && featureListing) body.isFeatured = true;
    if (invoiceBillingRequired) {
      body.invoiceBilling = invoiceBillingBody(invoiceBilling);
    }

    let checkout: Awaited<ReturnType<typeof actions.checkoutJob>>;
    try {
      checkout = await actions.checkoutJob({
        data: { slug, id: jobId, body },
      });
    } catch {
      setStatus('error');
      setMessage(m.employerCompany_genericError());
      return;
    }
    if (!checkout.ok) {
      if (isMembershipRequiredCode(checkout.code)) {
        setMembershipRequired(true);
        setStatus('error');
        setMessage(agencyErrorMessage({ code: 'membership_required' }));
        return;
      }
      setStatus('error');
      setMessage(agencyErrorMessage(checkout));
      return;
    }
    const outcome = checkout.data;
    if (outcome.status === 'checkout' && outcome.checkoutUrl) {
      window.location.assign(outcome.checkoutUrl);
      return;
    }
    if (outcome.status === 'invoice_sent') {
      setStatus('committed');
      setNotice(m.employerCompany_invoiceSentText());
      try {
        await actions.invalidate();
      } catch {
        setNotice(
          `${m.employerCompany_invoiceSentText()} ${m.employerCompany_reconciliationError()}`,
        );
      }
      return;
    }
    // A board that requires job approval holds the post as a draft for the
    // operator to publish, so the list must say "awaiting review", not
    // "posted". HTTP 200 does not mean the job is live.
    await goToList(jobId, { review: awaitingReview(outcome.status) });
  }

  async function goToList(jobId?: string, options?: { review?: boolean }) {
    setStatus('committed');
    const posted = { posted: '1' as const };
    const review = options?.review ? { review: '1' as const } : {};
    try {
      // Soft client nav reused the list loader, so the URL changed
      // while the post/edit form stayed on screen. A document reload
      // re-runs the list; invalidate is not required and would skip
      // this navigate if it rejected.
      await actions.navigate({
        to: '/employers/companies/$slug',
        params: { slug },
        search: jobId
          ? { ...posted, ...review, job_id: jobId }
          : { ...posted, ...review },
        reloadDocument: true,
      });
    } catch {
      setNotice(m.employerCompany_reconciliationError());
    }
  }

  const { uploads, uploading } = useJobFieldUploads(form.customFieldValues);

  async function submit(intent: 'publish' | 'draft' = 'publish') {
    if (uploading || officeLocationSuggestions.resolving) return;
    if (status === 'saving' || status === 'committed') return;
    const applyExternal =
      shows('applyMethod') &&
      applyMethod === 'external' &&
      !keepsNativeDestination &&
      normalizeApplicationTarget(form.applicationTarget) === undefined;
    const publishing = intent === 'publish';
    const errors = {
      description: shows('description') && isRichTextEmpty(form.description),
      officeLocations:
        jobForm.location.visible &&
        form.remoteOption !== 'remote' &&
        form.officeLocations.length === 0,
      applicationTarget: applyExternal,
      billing:
        publishing &&
        mode.kind === 'create' &&
        canPublish &&
        selectedBilling === null,
      invoiceBilling:
        publishing &&
        invoiceBillingRequired &&
        invoiceBillingIncomplete(invoiceBilling),
    };
    setFieldErrors(errors);
    const fieldMessage = clientFieldErrorMessage(errors);
    if (fieldMessage) {
      // Field flags alone leave status idle, so a below-the-fold office
      // miss looks like a dead Post job button (live CJJ hybrid no-op).
      setStatus('error');
      setMessage(fieldMessage);
      return;
    }

    if (mode.kind === 'create' && publishing && !selectedBilling) {
      setStatus('error');
      setMessage(m.employerCompany_noPlansText());
      return;
    }

    // Board-configured requirements. The platform enforces these on save
    // (the API rejects it with a 400) with an English wire
    // sentence; catching them here gives the employer a localized message
    // before the round trip.
    const missingCollection = missingRequiredCollection(
      layoutCollectionFields,
      form.collectionValues,
    );
    setFieldErrors((prev) => ({ ...prev, collection: missingCollection }));
    const constraintError =
      jobFormConstraintError(
        { ...form, employmentType: employmentTypeValue },
        jobForm,
        shows('employmentType')
          ? employmentChoices.map(({ value }) => value)
          : null,
      ) ||
      missingRequiredCustomField(layoutCustomFields, form.customFieldValues) ||
      missingCollection?.message;
    if (constraintError) {
      // `message` only renders under `status === 'error'` — setting it alone
      // leaves the employer with a silently dead submit button.
      setStatus('error');
      setMessage(constraintError);
      return;
    }

    // Native apply clears the stored URL (create omits it; edit must send null
    // to switch a previously-external job back to on-board applications).
    const applicationUrl =
      shows('applyMethod') && applyMethod === 'external'
        ? normalizeApplicationTarget(form.applicationTarget)
        : undefined;

    setSubmitIntent(intent);
    setStatus('saving');
    setMessage('');
    setNotice('');

    if (mode.kind === 'create') {
      const body = buildBody();
      if (applicationUrl) body.applicationUrl = applicationUrl;
      let result: Awaited<ReturnType<typeof actions.createJob>>;
      try {
        result = await actions.createJob({ data: { slug, body } });
      } catch {
        setStatus('error');
        setMessage(m.employerCompany_genericError());
        return;
      }
      if (!result.ok) {
        if (isMembershipRequiredCode(result.code)) {
          setMembershipRequired(true);
          return;
        }
        setStatus('error');
        setMessage(
          jobFormViolationMessage(
            result.violations,
            layoutCustomFields,
            jobForm,
            layoutCollectionFields,
          ) ?? agencyErrorMessage(result),
        );
        return;
      }
      if (intent === 'draft') {
        await goToList(result.data.id);
        return;
      }
      if (!selectedBilling) {
        setStatus('error');
        setMessage(m.employerCompany_noPlansText());
        return;
      }
      const draft = result.data;
      setSavedDraft(draft);
      // A new client now exists as a company, so the draft refers to it by id.
      setForm((prev) => ({
        ...prev,
        hiringCompanyId: draft.hiringCompany?.id ?? prev.hiringCompanyId,
        confidentialDisplayMode: draft.confidentialDisplayMode,
        addingNewClient: false,
        newClientName: '',
        newClientWebsite: '',
      }));
      await runCheckout(draft.id);
      return;
    }

    // Edit. A hidden employment type is left out so the job keeps its
    // stored one; create still sends the default the body requires. A
    // built-in choice clears any custom type the job had.
    const { employmentType, customEmploymentType, ...built } = buildBody();
    const body: UpdateEmployerJobBody = { ...built, ...salaryClear() };
    if (applicationUrl || !keepsNativeDestination) {
      body.applicationUrl = applicationUrl ?? null;
    }
    if (shows('employmentType')) {
      body.employmentType = employmentType;
      body.customEmploymentType = customEmploymentType ?? null;
    }
    let result: Awaited<ReturnType<typeof actions.updateJob>>;
    try {
      result = await actions.updateJob({
        data: { slug, id: mode.jobId, body },
      });
    } catch {
      setStatus('error');
      setMessage(m.employerCompany_genericError());
      return;
    }
    if (!result.ok) {
      if (isMembershipRequiredCode(result.code)) {
        setMembershipRequired(true);
        setStatus('error');
        setMessage(agencyErrorMessage({ code: 'membership_required' }));
        return;
      }
      setStatus('error');
      setMessage(
        jobFormViolationMessage(
          result.violations,
          layoutCustomFields,
          jobForm,
          layoutCollectionFields,
        ) ?? agencyErrorMessage(result),
      );
      return;
    }
    if (publishing && needsPublishing && selectedBilling) {
      // Another retry must compare against what was just stored, or a cleared
      // salary looks unchanged. The response reports an expired job as
      // published, so keep the status that says it needs publishing.
      setSavedDraft({ ...result.data, status: mode.status });
      await runCheckout(mode.jobId);
      return;
    }
    await goToList(mode.jobId);
  }

  function renderBuiltin(key: JobFormEntry['key']): ReactNode {
    switch (key) {
      case 'employmentType':
        return (
          <Field>
            <FieldLabel htmlFor="job-employment-type">
              {m.postJob_employmentTypeLabel()}
            </FieldLabel>
            <Select
              items={employmentItems}
              value={form.employmentType}
              onValueChange={(value: string | null) =>
                set('employmentType', value ?? form.employmentType)
              }
            >
              <SelectTrigger id="job-employment-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {employmentItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      case 'seniority':
        return (
          <Field>
            <FieldLabel htmlFor="job-seniority">
              {m.postJob_seniorityLabel()}
            </FieldLabel>
            <Select
              items={seniorityItems}
              value={form.seniority}
              onValueChange={(value: SeniorityOption | null) =>
                set('seniority', value ?? null)
              }
            >
              <SelectTrigger id="job-seniority" className="w-full">
                <SelectValue placeholder={m.postJob_seniorityPlaceholder()} />
              </SelectTrigger>
              <SelectContent>
                {seniorityItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      case 'title':
        return (
          <Field>
            <FieldLabel htmlFor="job-title">
              {m.postJob_jobTitleLabel()}
            </FieldLabel>
            <Input
              id="job-title"
              required
              value={form.title}
              onChange={(event) => set('title', event.target.value)}
            />
          </Field>
        );
      case 'workArrangement':
        return (
          <Field>
            <FieldLabel htmlFor="job-remote-option">
              {m.postJob_remoteOptionLabel()}
            </FieldLabel>
            <Select
              items={remoteItems}
              value={form.remoteOption}
              onValueChange={(value: RemoteOptionChoice | null) =>
                setForm((prev) => ({
                  ...prev,
                  remoteOption: value ?? 'hybrid',
                }))
              }
            >
              <SelectTrigger id="job-remote-option" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {remoteItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      case 'location':
        return (
          <Field data-invalid={fieldErrors.officeLocations || undefined}>
            <FieldLabel htmlFor="job-office-locations">
              {m.postJob_officeLocationsLabel()}
            </FieldLabel>
            <PlaceTagsField
              id="job-office-locations"
              tags={form.officeLocations.map((location) => ({
                key: location.key,
                label: location.displayName,
              }))}
              onAddSuggestion={(place: LocationSuggestionVM) => {
                // Suggestions are narrowed to the board's allowed
                // countries; reject a pick outside them here too, as the
                // platform does on save.
                const allowed = jobForm.location.allowedCountries;
                if (
                  allowed &&
                  place.countryCode &&
                  !allowed.includes(place.countryCode)
                ) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    officeLocationCountry: true,
                  }));
                  return;
                }
                setFieldErrors((prev) => ({
                  ...prev,
                  officeLocationCountry: false,
                }));
                setForm((prev) =>
                  prev.officeLocations.some(
                    (location) => location.key === place.id,
                  )
                    ? prev
                    : {
                        ...prev,
                        officeLocations: [
                          ...prev.officeLocations,
                          {
                            key: place.id,
                            locationId: place.id,
                            displayName: place.fullName ?? place.name,
                            countryCode: place.countryCode,
                          },
                        ],
                      },
                );
              }}
              onRemove={(key) =>
                setForm((prev) => ({
                  ...prev,
                  officeLocations: prev.officeLocations.filter(
                    (location) => location.key !== key,
                  ),
                }))
              }
              placeholder={m.postJob_officeLocationsPlaceholder()}
              searchingText={m.locationCombobox_searchingText()}
              removeAriaLabel={(name) => m.placeTags_removeAriaLabel({ name })}
              {...officeLocationSuggestions}
            />
            {form.remoteOption === 'remote' ? (
              <FieldDescription>
                {m.postJob_officeLocationsRemoteHelperText()}
              </FieldDescription>
            ) : null}
            {fieldErrors.officeLocationCountry &&
            jobForm.location.allowedCountries ? (
              <FieldError>
                {m.jobForm_officeLocationCountryNotAllowedError({
                  countries: jobForm.location.allowedCountries.join(', '),
                })}
              </FieldError>
            ) : null}
            {fieldErrors.officeLocations ? (
              <FieldError>
                {m.postJob_officeLocationsRequiredError()}
              </FieldError>
            ) : null}
          </Field>
        );
      case 'remoteEligibility':
        return form.remoteOption === 'remote' ? (
          <Field>
            <FieldLabel htmlFor="job-remote-permits">
              {m.postJob_remoteRestrictionLabel()}
            </FieldLabel>
            <PlaceTagsField
              id="job-remote-permits"
              tags={form.permitSelections.map((selection) => ({
                key: `${selection.type}:${selection.value}`,
                label: selection.label,
              }))}
              onAddSuggestion={(choice: LocationSuggestionVM) => {
                const separator = choice.id.indexOf(':');
                if (separator < 0) return;
                const type = choice.id.slice(0, separator);
                if (!isPermitType(type)) return;
                const selection: JobPermitSelection = {
                  type,
                  value: choice.id.slice(separator + 1),
                  label: choice.name,
                };
                setForm((prev) =>
                  prev.permitSelections.some(
                    (entry) =>
                      entry.type === selection.type &&
                      entry.value === selection.value,
                  )
                    ? prev
                    : {
                        ...prev,
                        permitSelections: [...prev.permitSelections, selection],
                      },
                );
              }}
              onRemove={(key) =>
                setForm((prev) => ({
                  ...prev,
                  permitSelections: prev.permitSelections.filter(
                    (selection) =>
                      `${selection.type}:${selection.value}` !== key,
                  ),
                }))
              }
              suggestions={permitSuggestions}
              loading={false}
              onQueryChange={setPermitQuery}
              placeholder={m.postJob_remoteRestrictionPlaceholder()}
              searchingText={m.locationCombobox_searchingText()}
              removeAriaLabel={(name) => m.placeTags_removeAriaLabel({ name })}
            />
            <FieldDescription>
              {m.postJob_remoteRestrictionHelperText()}
            </FieldDescription>
          </Field>
        ) : null;
      case 'description':
        return (
          <Field data-invalid={fieldErrors.description || undefined}>
            <FieldLabel>{m.postJob_descriptionLabel()}</FieldLabel>
            <LazyRichTextEditor
              value={form.description}
              onChange={(value) => set('description', value)}
              ariaLabel={m.postJob_descriptionLabel()}
              maxCharacters={RICH_TEXT_MAX_CHARACTERS}
            />
            {fieldErrors.description ? (
              <FieldError>{m.postJob_descriptionRequiredError()}</FieldError>
            ) : null}
          </Field>
        );
      case 'salary':
        return (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="job-currency">
                {m.postJob_currencyLabel()}
              </FieldLabel>
              <Select
                items={currencyItems}
                value={form.currency}
                onValueChange={(value: string | null) =>
                  set('currency', value ?? 'USD')
                }
              >
                <SelectTrigger id="job-currency" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencyItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="job-salary-timeframe">
                {m.postJob_salaryTimeframeLabel()}
              </FieldLabel>
              <Select
                items={timeframeItems}
                value={form.salaryTimeframe}
                onValueChange={(value: SalaryTimeframe | null) =>
                  set('salaryTimeframe', value ?? DEFAULT_SALARY_TIMEFRAME)
                }
              >
                <SelectTrigger id="job-salary-timeframe" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {timeframeItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="job-salary-min">
                {m.postJob_salaryMinLabel()}
              </FieldLabel>
              <Input
                id="job-salary-min"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={form.salaryMin}
                onChange={(event) => set('salaryMin', event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="job-salary-max">
                {m.postJob_salaryMaxLabel()}
              </FieldLabel>
              <Input
                id="job-salary-max"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={form.salaryMax}
                onChange={(event) => set('salaryMax', event.target.value)}
              />
            </Field>
          </div>
        );
      case 'applyMethod':
        return (
          <>
            {nativeApplications ? (
              <Field>
                <FieldLabel>{m.employerPostJob_applyMethodLabel()}</FieldLabel>
                <RadioGroup
                  value={form.applyMethod}
                  onValueChange={(value) =>
                    set(
                      'applyMethod',
                      value === 'native' ? 'native' : 'external',
                    )
                  }
                  className="gap-2"
                >
                  <Label className="flex items-start gap-2 font-normal">
                    <RadioGroupItem value="native" className="mt-0.5" />
                    <span className="grid gap-0.5">
                      <span className="font-medium">
                        {m.employerPostJob_applyNativeLabel()}
                      </span>
                      <span className="text-muted-foreground text-sm">
                        {m.employerPostJob_applyNativeHint()}
                      </span>
                    </span>
                  </Label>
                  <Label className="flex items-start gap-2 font-normal">
                    <RadioGroupItem value="external" className="mt-0.5" />
                    <span className="font-medium">
                      {m.employerPostJob_applyExternalLabel()}
                    </span>
                  </Label>
                </RadioGroup>
              </Field>
            ) : null}
            {applyMethod === 'external' ? (
              <Field data-invalid={fieldErrors.applicationTarget || undefined}>
                <FieldLabel htmlFor="job-application-target">
                  {m.employerCompany_applyUrlLabel()}
                </FieldLabel>
                <Input
                  id="job-application-target"
                  value={form.applicationTarget}
                  placeholder={m.employerCompany_applyUrlPlaceholder()}
                  onChange={(event) =>
                    set('applicationTarget', event.target.value)
                  }
                />
                {form.isConfidential ? (
                  <FieldDescription>
                    {m.postJob_confidentialExternalUrlHint()}
                  </FieldDescription>
                ) : null}
                {fieldErrors.applicationTarget ? (
                  <FieldError>
                    {m.employerPostJob_applyTargetRequiredError()}
                  </FieldError>
                ) : null}
              </Field>
            ) : null}
          </>
        );
      default:
        // `company`: the employer posts for its own company, so the form has
        // no company input.
        return null;
    }
  }

  function renderEntry(entry: JobFormEntry): ReactNode {
    if (entry.kind === 'builtin') return renderBuiltin(entry.key);
    if (entry.kind === 'custom') {
      return (
        <CustomFieldInput
          definition={entry.definition}
          required={entry.required}
          value={form.customFieldValues[entry.key]}
          uploads={uploads}
          onChange={(value) =>
            setForm((prev) => ({
              ...prev,
              customFieldValues: {
                ...prev.customFieldValues,
                [entry.key]: value,
              },
            }))
          }
        />
      );
    }
    return (
      <CollectionFieldPicker
        definition={entry.definition}
        value={form.collectionValues[entry.key] ?? []}
        onChange={(value) => {
          setForm((prev) => ({
            ...prev,
            collectionValues: { ...prev.collectionValues, [entry.key]: value },
          }));
          if (fieldErrors.collection?.key === entry.key) {
            setFieldErrors((prev) => ({ ...prev, collection: null }));
          }
        }}
        loadChoices={(search) => loadCollectionChoices(entry.key, search)}
        error={
          fieldErrors.collection?.key === entry.key
            ? fieldErrors.collection.message
            : null
        }
      />
    );
  }

  // Employment type and seniority keep sitting side by side wherever the
  // layout places them next to each other.
  // A collapsed employment type (one choice) renders nothing.
  const rows = layoutRows(
    layout.filter(
      (entry) =>
        !(
          pinnedEmploymentType &&
          entry.kind === 'builtin' &&
          entry.key === 'employmentType'
        ),
    ),
    (entry) =>
      entry.kind === 'builtin' &&
      (entry.key === 'employmentType' || entry.key === 'seniority')
        ? 'roleType'
        : null,
  );

  // Saving without publishing only differs from the main action when that
  // action publishes.
  const offersDraft =
    mode.kind === 'create' || (needsPublishing && selectedBilling !== null);
  const savingLabel =
    mode.kind === 'create'
      ? m.postJob_submittingLabel()
      : m.employerEditJob_savingLabel();
  const submitLabel =
    status === 'saving' && submitIntent === 'publish'
      ? savingLabel
      : mode.kind === 'create'
        ? m.postJob_submitButtonLabel()
        : needsPublishing && selectedBilling
          ? m.employerEditJob_publishSaveLabel()
          : m.employerEditJob_saveLabel();
  const draftLabel =
    status === 'saving' && submitIntent === 'draft'
      ? savingLabel
      : mode.kind === 'create'
        ? m.employerCompany_createDraftLabel()
        : m.employerEditJob_saveLabel();
  const actionsBusy =
    uploading ||
    status === 'saving' ||
    status === 'committed' ||
    officeLocationSuggestions.resolving;

  if (membershipRequired && membershipGate) return membershipGate;

  if (mode.kind === 'create' && !canPublish) {
    // Only a failed plan read is worth retrying; a board with no plans can
    // only be changed by its operator.
    if (plansUnavailable) {
      return (
        <Empty className="border-border min-h-64 border">
          <EmptyHeader>
            <EmptyTitle>{m.postJob_noPlansTitle()}</EmptyTitle>
            <EmptyDescription>{m.postJob_noPlansBody()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }
    return (
      <Empty className="border-border min-h-64 border">
        <EmptyHeader>
          <EmptyTitle>{m.postJob_notTakingPostsText()}</EmptyTitle>
        </EmptyHeader>
        {canContactBoard(contact) ? (
          <EmptyContent>
            <BoardContactButton contact={contact} />
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit('publish');
      }}
    >
      <Card>
        <CardContent className="grid gap-5">
          {isAgency && company ? (
            <div className="border-border bg-muted/20 grid gap-4 rounded-xl border p-4">
              {!isAnyClientAgency && approvedClients.length === 0 ? (
                <Alert>
                  <AlertTitle>
                    {m.postJob_hiringOrgEmptyClientsTitle()}
                  </AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>{m.postJob_hiringOrgEmptyClientsBody()}</span>
                    <Link
                      to="/employers/companies/$slug/clients"
                      params={{ slug }}
                      className={buttonVariants({
                        variant: 'outline',
                        size: 'sm',
                      })}
                    >
                      {m.postJob_hiringOrgManageClientsLink()}
                    </Link>
                  </AlertDescription>
                </Alert>
              ) : null}

              <Field>
                <FieldLabel htmlFor="job-hiring-org">
                  {form.isConfidential
                    ? m.postJob_hiringOrgOptionalLabel()
                    : m.postJob_hiringOrgLabel()}
                </FieldLabel>
                {!form.addingNewClient ? (
                  <Select
                    items={hiringOrgItems}
                    value={form.hiringCompanyId ?? '__none__'}
                    onValueChange={(value) => {
                      set(
                        'hiringCompanyId',
                        !value || value === '__none__' ? null : value,
                      );
                    }}
                  >
                    <SelectTrigger id="job-hiring-org" className="w-full">
                      <SelectValue
                        placeholder={m.postJob_hiringOrgPlaceholder()}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {hiringOrgItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
              </Field>

              {isAnyClientAgency && !form.addingNewClient ? (
                <div className="space-y-2">
                  <Input
                    value={anyClientQuery}
                    placeholder={m.postJob_hiringOrgSearchPlaceholder()}
                    aria-label={m.postJob_hiringOrgSearchPlaceholder()}
                    onChange={(event) =>
                      setAnyClientQuery(event.currentTarget.value)
                    }
                  />
                  {anyClientResults.length > 0 ? (
                    <div className="border-border bg-background max-h-40 space-y-1 overflow-y-auto rounded-lg border p-1">
                      {anyClientResults.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() => {
                            setSelectedExtraClient({
                              id: candidate.id,
                              name: candidate.name,
                            });
                            set('hiringCompanyId', candidate.id);
                            setAnyClientQuery('');
                            setAnyClientResults([]);
                          }}
                          className="hover:bg-accent flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-start text-sm"
                        >
                          <span className="font-medium">{candidate.name}</span>
                          {candidate.website ? (
                            <span className="text-muted-foreground text-xs">
                              {candidate.website}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* The board creates a client only with a new job. */}
              {isAnyClientAgency && mode.kind === 'create' ? (
                <div className="space-y-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      set('addingNewClient', !form.addingNewClient)
                    }
                  >
                    {form.addingNewClient
                      ? m.employerOnboarding_cancelLabel()
                      : m.postJob_hiringOrgAddNewToggle()}
                  </Button>
                  {form.addingNewClient ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="job-new-client-name">
                          {m.postJob_hiringOrgNewNameLabel()}
                        </FieldLabel>
                        <Input
                          id="job-new-client-name"
                          value={form.newClientName}
                          onChange={(event) =>
                            set('newClientName', event.currentTarget.value)
                          }
                          required={form.addingNewClient}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="job-new-client-website">
                          {m.postJob_hiringOrgNewWebsiteLabel()}
                        </FieldLabel>
                        <InputGroup>
                          <InputGroupAddon>
                            <InputGroupText>
                              {m.employerDashboard_websiteProtocolPrefix()}
                            </InputGroupText>
                          </InputGroupAddon>
                          <InputGroupInput
                            id="job-new-client-website"
                            value={form.newClientWebsite}
                            placeholder={m.employerDashboard_websitePlaceholder()}
                            onChange={(event) =>
                              set(
                                'newClientWebsite',
                                event.currentTarget.value.replace(
                                  /^https?:\/\//i,
                                  '',
                                ),
                              )
                            }
                          />
                        </InputGroup>
                      </Field>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {canPostConfidential ? (
            <div className="border-border bg-muted/20 grid gap-4 rounded-xl border p-4">
              <Field orientation="horizontal">
                <Checkbox
                  id="job-confidential"
                  checked={form.isConfidential}
                  onCheckedChange={(checked) => {
                    const nextConfidential = checked === true;
                    setForm((prev) => ({
                      ...prev,
                      isConfidential: nextConfidential,
                      hiringCompanyId:
                        !nextConfidential &&
                        isAgency &&
                        prev.hiringCompanyId === null
                          ? defaultHiringCompanyId
                          : prev.hiringCompanyId,
                    }));
                  }}
                />
                <FieldContent>
                  <FieldLabel htmlFor="job-confidential">
                    {m.postJob_confidentialLabel()}
                  </FieldLabel>
                  <FieldDescription>
                    {isAgency
                      ? m.postJob_confidentialAgencyHint()
                      : m.postJob_confidentialEmployerHint()}
                  </FieldDescription>
                </FieldContent>
              </Field>

              {form.isConfidential && isAgency && company ? (
                <Field>
                  <FieldLabel>
                    {m.postJob_confidentialDisplayModeLabel()}
                  </FieldLabel>
                  <RadioGroup
                    value={form.confidentialDisplayMode}
                    onValueChange={(value) =>
                      set(
                        'confidentialDisplayMode',
                        value === 'via_agency' ? 'via_agency' : 'anonymous',
                      )
                    }
                    className="gap-2"
                  >
                    <Label className="flex items-center gap-2 font-normal">
                      <RadioGroupItem value="anonymous" />
                      <span>{m.postJob_confidentialDisplayAnonymous()}</span>
                    </Label>
                    <Label className="flex items-center gap-2 font-normal">
                      <RadioGroupItem value="via_agency" />
                      <span>
                        {m.postJob_confidentialDisplayViaAgency({
                          agency: company.name,
                        })}
                      </span>
                    </Label>
                  </RadioGroup>
                </Field>
              ) : null}
            </div>
          ) : null}

          {/* The operator's field order: built-ins, custom fields and
              collection fields each at their own position. Hidden fields are
              not rendered. */}
          {rows.map((row) =>
            row.entries.length > 1 ? (
              <div
                key={row.entries.map(formEntryKey).join('|')}
                className="grid gap-5 sm:grid-cols-2"
              >
                {row.entries.map((entry) => (
                  <Fragment key={formEntryKey(entry)}>
                    {renderEntry(entry)}
                  </Fragment>
                ))}
              </div>
            ) : (
              row.entries.map((entry) => (
                <Fragment key={formEntryKey(entry)}>
                  {renderEntry(entry)}
                </Fragment>
              ))
            ),
          )}
        </CardContent>
      </Card>

      {showBilling ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{m.employerCompany_choosePlanHeading()}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {canPublish ? (
              <Field data-invalid={fieldErrors.billing || undefined}>
                <RadioGroup
                  value={selectedBilling}
                  onValueChange={(value: string | null) => {
                    setSelectedBilling(value ?? null);
                    setFeatureListing(
                      featuredChoiceFor(value ?? null)?.defaultOn ?? false,
                    );
                  }}
                  className="gap-4"
                  aria-label={m.employerCompany_choosePlanHeading()}
                >
                  {billingOptions.length > 0 ? (
                    <div className="grid gap-2">
                      <p className="text-muted-foreground text-xs font-medium">
                        {m.employerCompany_reusableCreditsLabel()}
                      </p>
                      {billingOptions.map((option) => (
                        <FieldLabel
                          key={option.id}
                          htmlFor={`billing-option-${option.id}`}
                          className="hover:bg-muted cursor-pointer transition-colors"
                        >
                          <Field orientation="horizontal">
                            <RadioGroupItem
                              id={`billing-option-${option.id}`}
                              value={`option:${option.id}`}
                              aria-label={option.planName}
                            />
                            <FieldContent>
                              <FieldTitle>{option.planName}</FieldTitle>
                            </FieldContent>
                            <span className="text-muted-foreground text-sm">
                              {option.jobsUnlimited
                                ? m.membershipCapacity_postsUnlimited()
                                : m.employerCompany_creditsRemaining({
                                    count: option.jobsRemaining,
                                  })}
                            </span>
                          </Field>
                        </FieldLabel>
                      ))}
                    </div>
                  ) : null}
                  {plans.length > 0 ? (
                    <div className="grid gap-2">
                      <p className="text-muted-foreground text-xs font-medium">
                        {m.employerCompany_buyPlanLabel()}
                      </p>
                      {plans.map((plan) => {
                        const price =
                          plan.prices.find((candidate) => candidate.isActive) ??
                          plan.prices[0];
                        const features = [
                          ...planFeatureLines(plan),
                          ...customAttributeLines({
                            features: plan.namedFeatures ?? {},
                          }),
                        ];
                        return (
                          <FieldLabel
                            key={plan.id}
                            htmlFor={`billing-plan-${plan.id}`}
                            className="hover:bg-muted cursor-pointer transition-colors"
                          >
                            <Field orientation="horizontal">
                              <RadioGroupItem
                                id={`billing-plan-${plan.id}`}
                                value={`plan:${plan.id}`}
                                aria-label={plan.name}
                              />
                              <FieldContent>
                                <FieldTitle>
                                  <span className="flex flex-wrap items-center gap-2">
                                    {plan.name}
                                    {plan.isRecommended ? (
                                      <Badge variant="secondary">
                                        {m.postJob_recommendedLabel()}
                                      </Badge>
                                    ) : null}
                                  </span>
                                </FieldTitle>
                                {plan.description ? (
                                  <FieldDescription>
                                    {plan.description}
                                  </FieldDescription>
                                ) : null}
                                {features.length > 0 ? (
                                  <FieldDescription>
                                    {features.join(' · ')}
                                  </FieldDescription>
                                ) : null}
                              </FieldContent>
                              <span className="text-foreground font-medium">
                                {formatPrice(
                                  locale,
                                  price?.currency,
                                  price?.amountCents,
                                )}
                              </span>
                            </Field>
                          </FieldLabel>
                        );
                      })}
                    </div>
                  ) : null}
                </RadioGroup>
                {featuredChoice ? (
                  <FieldLabel
                    htmlFor="billing-feature-listing"
                    className="flex cursor-pointer items-start gap-3 font-normal"
                  >
                    <Checkbox
                      id="billing-feature-listing"
                      className="mt-0.5 shrink-0"
                      checked={featureListing}
                      onCheckedChange={(checked) =>
                        setFeatureListing(checked === true)
                      }
                    />
                    <span className="grid gap-0.5">
                      <span className="text-sm font-medium">
                        {m.employerCompany_featureListingLabel()}
                      </span>
                      {featuredChoice.hint ? (
                        <span className="text-muted-foreground text-xs">
                          {featuredChoice.hint}
                        </span>
                      ) : null}
                    </span>
                  </FieldLabel>
                ) : null}
                {fieldErrors.billing ? (
                  <FieldError>
                    {m.employerPostJob_billingRequiredError()}
                  </FieldError>
                ) : null}
                {invoiceBillingRequired ? (
                  <div className="grid gap-3 pt-2">
                    <div className="grid gap-1">
                      <span className="text-sm font-medium">
                        {m.invoiceBilling_heading()}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {m.invoiceBilling_description()}
                      </span>
                    </div>
                    <InvoiceBillingFields
                      value={invoiceBilling}
                      onChange={setInvoiceBilling}
                      invalid={fieldErrors.invoiceBilling}
                      idPrefix="employer-invoice-billing"
                    />
                  </div>
                ) : null}
              </Field>
            ) : (
              <p className="text-muted-foreground text-sm">
                {m.employerCompany_noPlansText()}
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* In-page form: primary action left-aligned, Cancel a ghost beside it —
          a single inline row, not a stacked pair. */}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={actionsBusy}>
          {submitLabel}
        </Button>
        {offersDraft ? (
          <Button
            type="button"
            variant="outline"
            disabled={actionsBusy}
            onClick={() => void submit('draft')}
          >
            {draftLabel}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={actionsBusy}
          onClick={() =>
            void router.navigate({
              to: '/employers/companies/$slug',
              params: { slug },
              // The cached list was read before this draft was saved.
              reloadDocument: savedDraft !== null,
            })
          }
        >
          {m.employerOnboarding_cancelLabel()}
        </Button>
        {status === 'error' ? <FieldError>{message}</FieldError> : null}
        {notice ? (
          <p role="status" className="text-sm">
            {notice}
          </p>
        ) : null}
      </div>
    </form>
  );
}
