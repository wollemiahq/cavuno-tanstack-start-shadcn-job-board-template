'use client';

import { lazy, Suspense, type ComponentProps } from 'react';

import { m } from '../paraglide/messages';

import {
  customFieldLabel,
  customFieldOptionLabel,
} from '@/board/custom-field-labels';
import type { ProfileCustomDefinition } from '@/board/form-layout';
import type { CustomFieldUploads } from '@/components/custom-field-files-input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { searchString } from '@/lib/pagination';
import { isRichTextEmpty } from '@/lib/post-form';
import type { PublicBoard } from '@cavuno/board';

// The editor (Tiptap) loads only on a form that has a rich text field.
const LazyRichTextEditor = lazy(() =>
  import('@/components/rich-text-editor').then(({ RichTextEditor }) => ({
    default: RichTextEditor,
  })),
);

// A read-only rich text answer (a board-managed detail) is rare.
const LazyProse = lazy(() =>
  import('@/components/prose').then(({ Prose }) => ({ default: Prose })),
);

// The gallery and file input (with its menu) loads only on a form that has
// such a field: the job forms never do, and most boards' profiles don't.
const LazyCustomFieldFilesInput = lazy(() =>
  import('@/components/custom-field-files-input').then(
    ({ CustomFieldFilesInput }) => ({ default: CustomFieldFilesInput }),
  ),
);

// A profile collection field (its picker, and the detail inputs of each
// chosen entry) loads only on a form that has one.
const LazyProfileCollectionField = lazy(() =>
  import('@/components/profile-collection-field').then(
    ({ ProfileCollectionField }) => ({ default: ProfileCollectionField }),
  ),
);

/** A company or talent collection field, loaded on first use. */
export function ProfileCollectionField(
  props: ComponentProps<typeof LazyProfileCollectionField>,
) {
  return (
    <Suspense fallback={<Skeleton className="h-9 w-full" />}>
      <LazyProfileCollectionField {...props} />
    </Suspense>
  );
}

/**
 * The API caps a rich text custom field answer at 20,000 characters of
 * sanitized HTML, below the 25,000 the editor allows a job description.
 */
const CUSTOM_FIELD_RICH_TEXT_MAX_CHARACTERS = 20_000;

type JobCustomFieldDefinition = PublicBoard['customFields']['job'][number];
/**
 * A job custom field, or a company / talent profile custom field. Profile
 * fields add `date`, `url`, `email` and `phone`, which render as the
 * matching native input. Job and profile fields both support uploads.
 */
type CustomFieldDefinition = JobCustomFieldDefinition | ProfileCustomDefinition;
type CustomFieldValue = string | string[] | boolean | number;

const INPUT_TYPES = {
  short_text: 'text',
  date: 'date',
  url: 'url',
  email: 'email',
  phone: 'tel',
} as const;

export type CustomFieldValues = Record<string, CustomFieldValue>;

function textValue(value: CustomFieldValue | undefined): string {
  return searchString(value) ?? '';
}

function numberValue(value: CustomFieldValue | undefined): number | '' {
  if (!Number.isFinite(value)) return '';
  return Number(value);
}

/**
 * One board-defined custom field as an owned control. Values roll up into one
 * `customFieldValues` record keyed by the definition's immutable `key`;
 * select values store option KEYS, never labels — the same contract
 * `resolveCustomFieldDisplay` reads back on the job page. `required` comes
 * from the form layout when there is one (a hidden field is never required),
 * otherwise from the definition. The same control draws a collection
 * selection's details, which pass their own `id` (a field key repeats across
 * selections) and are `readOnly` when the owner may not edit them.
 */
export function CustomFieldInput({
  definition,
  value,
  required = definition.required,
  uploads,
  id = `custom-field-${definition.key}`,
  readOnly = false,
  error,
  onChange,
}: {
  definition: CustomFieldDefinition;
  value: CustomFieldValue | undefined;
  required?: boolean;
  /** The owner's upload and saved files; gallery and file fields need it. */
  uploads?: CustomFieldUploads;
  id?: string;
  /** Shown but not editable: the board manages this answer. */
  readOnly?: boolean;
  /** A validation message to show under the field. */
  error?: string | null;
  onChange: (value: CustomFieldValue) => void;
}) {
  const label = customFieldLabel(definition);
  const invalid = error ? true : undefined;
  // Help text, the private note and the error, under every type's control.
  const notes = (
    <>
      {'helpText' in definition && definition.helpText ? (
        <FieldDescription>{definition.helpText}</FieldDescription>
      ) : null}
      {'visibility' in definition && definition.visibility === 'private' ? (
        <FieldDescription>{m.customField_privateNote()}</FieldDescription>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </>
  );

  switch (definition.type) {
    case 'short_text':
    case 'date':
    case 'url':
    case 'email':
    case 'phone':
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Input
            id={id}
            type={INPUT_TYPES[definition.type]}
            required={required}
            readOnly={readOnly}
            aria-invalid={invalid}
            value={textValue(value)}
            onChange={(event) => onChange(event.target.value)}
          />
          {notes}
        </Field>
      );
    case 'long_text':
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Textarea
            id={id}
            rows={3}
            required={required}
            readOnly={readOnly}
            aria-invalid={invalid}
            value={textValue(value)}
            onChange={(event) => onChange(event.target.value)}
          />
          {notes}
        </Field>
      );
    case 'number':
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            required={required}
            readOnly={readOnly}
            aria-invalid={invalid}
            min={definition.min}
            max={definition.max}
            value={numberValue(value)}
            onChange={(event) => {
              const next = Number(event.target.value);
              onChange(
                event.target.value === '' || Number.isNaN(next) ? '' : next,
              );
            }}
          />
          {notes}
        </Field>
      );
    case 'boolean':
      return (
        <Field data-invalid={invalid} className="w-fit">
          <FieldLabel className="cursor-pointer">
            <Checkbox
              id={id}
              checked={value === true}
              disabled={readOnly}
              onCheckedChange={(checked) => onChange(checked === true)}
            />
            {label}
          </FieldLabel>
          {notes}
        </Field>
      );
    case 'single_select':
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Select
            items={(definition.options ?? []).map((option) => ({
              value: option.key,
              label: customFieldOptionLabel(definition.key, option),
            }))}
            required={required}
            disabled={readOnly}
            value={textValue(value) || null}
            onValueChange={(next) => onChange(searchString(next) ?? '')}
          >
            <SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(definition.options ?? []).map((option) => (
                <SelectItem key={option.key} value={option.key}>
                  {customFieldOptionLabel(definition.key, option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {notes}
        </Field>
      );
    case 'multi_select': {
      const selected = Array.isArray(value) ? value : [];
      return (
        <FieldSet id={id} data-invalid={invalid}>
          <FieldLegend variant="label">{label}</FieldLegend>
          <FieldGroup className="flex-row flex-wrap gap-4">
            {(definition.options ?? []).map((option) => {
              const optionId = `${id}-${option.key}`;
              return (
                <Field
                  key={option.key}
                  orientation="horizontal"
                  className="w-auto"
                >
                  <Checkbox
                    id={optionId}
                    checked={selected.includes(option.key)}
                    disabled={readOnly}
                    onCheckedChange={(checked) =>
                      onChange(
                        checked
                          ? [...selected, option.key]
                          : selected.filter((entry) => entry !== option.key),
                      )
                    }
                  />
                  <FieldLabel htmlFor={optionId} className="font-normal">
                    {customFieldOptionLabel(definition.key, option)}
                  </FieldLabel>
                </Field>
              );
            })}
          </FieldGroup>
          {notes}
        </FieldSet>
      );
    }
    case 'rich_text':
      return (
        <Field id={id} data-invalid={invalid}>
          <FieldLabel>{label}</FieldLabel>
          {readOnly ? (
            // Sanitized by the Board API, like every stored rich text answer.
            <Suspense fallback={null}>
              <LazyProse html={textValue(value)} />
            </Suspense>
          ) : (
            <Suspense fallback={<Skeleton className="h-32 w-full" />}>
              <LazyRichTextEditor
                value={textValue(value)}
                onChange={(html) => onChange(isRichTextEmpty(html) ? '' : html)}
                ariaLabel={label}
                maxCharacters={CUSTOM_FIELD_RICH_TEXT_MAX_CHARACTERS}
              />
            </Suspense>
          )}
          {notes}
        </Field>
      );
    case 'image_gallery':
    case 'file':
      if (!uploads) return null;
      return (
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Suspense fallback={<Skeleton className="h-9 w-32" />}>
            <LazyCustomFieldFilesInput
              id={id}
              fieldKey={definition.key}
              label={label}
              type={definition.type}
              value={value}
              uploads={uploads}
              max={
                uploads.job && 'max' in definition ? definition.max : undefined
              }
              onChange={onChange}
            />
          </Suspense>
          {uploads.job && (
            <FieldDescription>
              {m.customFieldUpload_jobPublic()}
            </FieldDescription>
          )}
          {notes}
        </Field>
      );
    default:
      return null;
  }
}

/**
 * Whether `CustomFieldInput` draws an input for this field type. Gallery
 * and file fields need an upload for their owner.
 */
export function hasCustomFieldInput(
  definition: { type: CustomFieldDefinition['type'] },
  options: { uploads?: boolean } = {},
): boolean {
  if (definition.type === 'image_gallery' || definition.type === 'file') {
    return options.uploads === true;
  }
  return true;
}

/** An unanswered custom field: nothing typed, nothing ticked, nothing picked. */
export function isCustomFieldEmpty(
  value: CustomFieldValue | undefined | null,
): boolean {
  if (value === undefined || value === null || value === '') return true;
  return Array.isArray(value) && value.length === 0;
}

/**
 * The first required custom field left empty, as a localized message. The
 * platform rejects the write either way; catching it here names the field
 * before the round trip, and covers the pickers (multi-select) that carry no
 * native `required`. A required Yes/No field is never "missing": an
 * untouched one is sent as No.
 */
export function missingRequiredCustomField(
  definitions: readonly CustomFieldDefinition[],
  values: CustomFieldValues,
): string | null {
  const missing = definitions.find(
    (definition) =>
      definition.required &&
      definition.type !== 'boolean' &&
      isCustomFieldEmpty(values[definition.key]),
  );
  return missing
    ? m.jobForm_customFieldRequiredError({ field: customFieldLabel(missing) })
    : null;
}
