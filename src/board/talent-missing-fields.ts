/**
 * Resolves server-reported `missingRequiredFields` to localized labels and
 * `/account` anchors. Kept separate from `talent-profile-completeness.ts` so
 * it rides only in the lazily loaded visibility-hold / resume-follow-up chunk.
 */
import { customFieldLabel } from './custom-field-labels';
import {
  formEntryKey,
  type ProfileFormEntry,
  type TalentFormBuiltinKey,
} from './form-layout';

import type { MissingRequiredTalentField } from './talent-profile-completeness';
import type {
  MyCandidateProfileFieldValues,
  ProfileObjectReferences,
} from '@cavuno/board';

export type ResolvedMissingRequiredField = {
  /** Stable key (`builtin:location`, `custom:linkedin_url`, `collection:certs`). */
  id: string;
  kind: 'builtin' | 'custom' | 'collection';
  key: string;
  label: string;
  /** Anchor on `/account` for the control or section that fills the field. */
  href: string;
};

export type TalentBuiltinLabels = Record<
  | 'name'
  | 'avatar'
  | 'headline'
  | 'bio'
  | 'location'
  | 'interestedRoles'
  | 'experience'
  | 'education'
  | 'skills'
  | 'languages',
  string
>;

function builtinLabel(key: string, labels: TalentBuiltinLabels): string | null {
  switch (key) {
    case 'name':
      return labels.name;
    case 'avatar':
      return labels.avatar;
    case 'headline':
      return labels.headline;
    case 'bio':
      return labels.bio;
    case 'location':
      return labels.location;
    case 'interestedRoles':
      return labels.interestedRoles;
    case 'experience':
      return labels.experience;
    case 'education':
      return labels.education;
    case 'skills':
      return labels.skills;
    case 'languages':
      return labels.languages;
    default:
      return null;
  }
}

function builtinAnchor(key: string): string {
  switch (key) {
    case 'name':
      return '#profile-display-name';
    case 'avatar':
      return '#profile';
    case 'headline':
      return '#profile-headline';
    case 'bio':
      return '#profile-bio';
    case 'location':
      return '#profile-location';
    case 'interestedRoles':
      return '#interested-roles';
    case 'experience':
      return '#experience';
    case 'education':
      return '#education';
    case 'skills':
      return '#skills';
    case 'languages':
      return '#languages';
    default:
      return '#profile';
  }
}

function fieldAnchor(field: MissingRequiredTalentField): string {
  if (field.kind === 'builtin') {
    return builtinAnchor(field.key);
  }
  if (field.kind === 'custom') {
    return `#custom-field-${field.key}`;
  }
  return `#collection-field-${field.key}`;
}

/**
 * Resolves server-reported missing required fields to localized labels and
 * `/account` anchors, preserving the server's `forms.talent` order.
 */
export function resolveMissingRequiredFields(
  missing: readonly MissingRequiredTalentField[],
  entries: readonly ProfileFormEntry<TalentFormBuiltinKey>[],
  labels: TalentBuiltinLabels,
  fields?: {
    customFields?: MyCandidateProfileFieldValues | null;
    objectReferences?: ProfileObjectReferences | null;
  },
): ResolvedMissingRequiredField[] {
  const customByKey = new Map<string, { key: string; label: string }>();
  const collectionByKey = new Map<string, { key: string; label: string }>();

  for (const definition of fields?.customFields?.definitions ?? []) {
    customByKey.set(definition.key, definition);
  }
  for (const definition of fields?.objectReferences?.definitions ?? []) {
    collectionByKey.set(definition.key, definition);
  }
  for (const entry of entries) {
    if (entry.kind === 'custom') {
      customByKey.set(entry.key, entry.definition);
    } else if (entry.kind === 'collection') {
      collectionByKey.set(entry.key, entry.definition);
    }
  }

  const seen = new Set<string>();
  const resolved: ResolvedMissingRequiredField[] = [];
  for (const field of missing) {
    const id = formEntryKey(field);
    if (seen.has(id)) continue;
    seen.add(id);

    let label: string;
    if (field.kind === 'builtin') {
      label = builtinLabel(field.key, labels) ?? field.key;
    } else if (field.kind === 'custom') {
      const definition = customByKey.get(field.key);
      label = definition ? customFieldLabel(definition) : field.key;
    } else {
      const definition = collectionByKey.get(field.key);
      label = definition ? customFieldLabel(definition) : field.key;
    }

    resolved.push({
      id,
      kind: field.kind,
      key: field.key,
      label,
      href: fieldAnchor(field),
    });
  }

  return resolved;
}
