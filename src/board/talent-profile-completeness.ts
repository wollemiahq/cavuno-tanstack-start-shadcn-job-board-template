/**
 * Candidate talent-profile completeness view model.
 *
 * Reads the server-computed `profileComplete` and `missingRequiredFields`
 * returned by `board.me.profile.retrieve()` / `update()` (degrading cleanly
 * to complete when an older API omits them), and merges required custom and
 * collection fields into the completeness rail checklist.
 */
import { customFieldLabel } from './custom-field-labels';
import {
  formEntryKey,
  requiresBuiltin,
  type ProfileCustomDefinition,
  type ProfileFormEntry,
  type TalentFormBuiltinKey,
} from './form-layout';

import type { ProfileFieldValue } from './profile-field-writes';
import type {
  CandidateProfile,
  MyCandidateProfileFieldValues,
  ProfileObjectReferences,
} from '@cavuno/board';

export type MissingRequiredTalentField = {
  kind: 'builtin' | 'custom' | 'collection';
  key: string;
};

/**
 * CandidateProfile extended with the additive completeness fields returned by
 * `GET`/`PATCH /v1/boards/:identifier/me/profile`.
 */
export type CandidateProfileWithCompleteness = CandidateProfile & {
  profileComplete?: boolean;
  missingRequiredFields?: readonly MissingRequiredTalentField[];
};

export type ProfileCompletenessState = {
  known: boolean;
  profileComplete: boolean;
  missingRequiredFields: readonly MissingRequiredTalentField[];
};

export type ProfileChecklistItemInput = {
  key: string;
  label: string;
  done: boolean;
  href?: string;
  required?: boolean;
};

/**
 * Reads `profileComplete` and `missingRequiredFields` from the profile payload.
 * An older API that predates these fields is treated as complete so no false
 * visibility-hold notice is shown.
 */
export function readProfileCompleteness(
  profile: CandidateProfileWithCompleteness,
): ProfileCompletenessState {
  if (profile.profileComplete === undefined) {
    return { known: false, profileComplete: true, missingRequiredFields: [] };
  }
  return {
    known: true,
    profileComplete: profile.profileComplete,
    missingRequiredFields: profile.missingRequiredFields ?? [],
  };
}

/**
 * Whether `/account` should show the visibility-hold banner: the candidate's
 * visibility is set to appear in the directory (`public` or `logged_in_only`),
 * but required talent fields are still missing.
 */
export function shouldShowVisibilityHoldBanner(
  profile: CandidateProfileWithCompleteness,
): boolean {
  const { profileComplete, missingRequiredFields } =
    readProfileCompleteness(profile);
  return (
    !profileComplete &&
    missingRequiredFields.length > 0 &&
    profile.profileVisibility !== 'hidden'
  );
}

function isStoredCustomValueFilled(
  type: ProfileCustomDefinition['type'],
  value: ProfileFieldValue | undefined,
): boolean {
  if (value === undefined) return false;
  switch (type) {
    case 'boolean':
      return true;
    case 'number':
      return Number.isFinite(value);
    case 'multi_select':
    case 'image_gallery':
      return Array.isArray(value) && value.length > 0;
    default:
      return !Array.isArray(value) && String(value).trim().length > 0;
  }
}

/**
 * Builds the `/account` profile completeness checklist: keeps the standard
 * visible profile items, marks required items, surfaces a missing required
 * name if empty, and appends required owner-editable custom & collection
 * fields (excluding `boolean` custom fields, matching the backend gate).
 */
export function buildProfileChecklist({
  baseItems,
  entries,
  profile,
  nameLabel,
  customFields,
  objectReferences,
}: {
  baseItems: readonly ProfileChecklistItemInput[];
  entries: readonly ProfileFormEntry<TalentFormBuiltinKey>[];
  profile: CandidateProfileWithCompleteness;
  nameLabel: string;
  customFields: MyCandidateProfileFieldValues | null;
  objectReferences: ProfileObjectReferences | null;
}): ProfileChecklistItemInput[] {
  const { known, missingRequiredFields } = readProfileCompleteness(profile);
  const missingIds = new Set(missingRequiredFields.map(formEntryKey));
  const shownBuiltins = new Set<string>(
    entries.flatMap((entry) => (entry.kind === 'builtin' ? [entry.key] : [])),
  );

  const items: ProfileChecklistItemInput[] = [];

  // Surface display name when required and missing (e.g. email-only sign-up).
  if (
    shownBuiltins.has('name') &&
    requiresBuiltin(entries, 'name') &&
    (known ? missingIds.has('builtin:name') : !profile.displayName?.trim())
  ) {
    items.push({
      key: 'builtin:name',
      label: nameLabel,
      done: false,
      href: '#profile-display-name',
      required: true,
    });
  }

  for (const item of baseItems) {
    const layoutKey = item.key === 'photo' ? 'avatar' : item.key;
    if (item.key !== 'resume' && !shownBuiltins.has(layoutKey)) {
      continue;
    }
    const required =
      item.key !== 'resume' && requiresBuiltin(entries, layoutKey);
    const done =
      required && known ? !missingIds.has(`builtin:${layoutKey}`) : item.done;
    const nextItem: ProfileChecklistItemInput = {
      key: item.key,
      label: item.label,
      done,
    };
    if (item.href) nextItem.href = item.href;
    if (required) nextItem.required = true;
    items.push(nextItem);
  }

  const storedCustomValues = customFields?.values ?? {};
  const selectedCollectionKeys = new Set(
    (objectReferences?.selections ?? []).map((selection) => selection.fieldKey),
  );

  for (const entry of entries) {
    if (!entry.required) continue;
    if (entry.kind === 'custom') {
      // Yes/no checkboxes never hold a profile out of the talent directory.
      if (entry.definition.type === 'boolean') continue;
      const id = formEntryKey(entry);
      const done = known
        ? !missingIds.has(id)
        : isStoredCustomValueFilled(
            entry.definition.type,
            storedCustomValues[entry.key],
          );
      items.push({
        key: id,
        label: customFieldLabel(entry.definition),
        done,
        href: `#custom-field-${entry.key}`,
        required: true,
      });
    } else if (entry.kind === 'collection') {
      const id = formEntryKey(entry);
      const done = known
        ? !missingIds.has(id)
        : selectedCollectionKeys.has(entry.key);
      items.push({
        key: id,
        label: customFieldLabel(entry.definition),
        done,
        href: `#collection-field-${entry.key}`,
        required: true,
      });
    }
  }

  return items;
}
