'use client';

import { AlertCircle } from 'lucide-react';

import { m } from '../paraglide/messages';

import type {
  ProfileFormEntry,
  TalentFormBuiltinKey,
} from '@/board/form-layout';
import {
  resolveMissingRequiredFields,
  type ResolvedMissingRequiredField,
} from '@/board/talent-missing-fields';
import type { MissingRequiredTalentField } from '@/board/talent-profile-completeness';
import type { TalentProfileFields } from '@/components/profile-form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export type MissingRequiredFieldsInput = {
  missingRequiredFields: readonly MissingRequiredTalentField[];
  entries: readonly ProfileFormEntry<TalentFormBuiltinKey>[];
  profileFields?: TalentProfileFields | null;
};

function resolveFields(
  input: MissingRequiredFieldsInput,
): ResolvedMissingRequiredField[] {
  return resolveMissingRequiredFields(
    input.missingRequiredFields,
    input.entries,
    {
      name: m.profileForm_displayNameLabel(),
      avatar: m.profileCompleteness_itemPhotoLabel(),
      headline: m.profileForm_headlineLabel(),
      bio: m.profileForm_bioLabel(),
      location: m.profileForm_locationLabel(),
      interestedRoles: m.interestedRolesSection_heading(),
      experience: m.experienceSection_heading(),
      education: m.educationSection_heading(),
      skills: m.skillsSection_heading(),
      languages: m.languagesSection_heading(),
    },
    input.profileFields ?? undefined,
  );
}

function MissingFieldLinks({
  missingFields,
  onSelect,
}: {
  missingFields: readonly ResolvedMissingRequiredField[];
  onSelect?: () => void;
}) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1">
      {missingFields.map((field) => (
        <li key={field.id}>
          <a
            href={field.href}
            onClick={onSelect}
            className="text-foreground font-medium underline underline-offset-4"
          >
            {field.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Notice shown at the top of `/account` when a candidate's visibility allows
 * directory listing (`public` or `logged_in_only`), but required talent fields
 * are still missing so the platform is holding the profile out of the
 * directory. Each missing field links directly to its control or section.
 */
export function ProfileVisibilityHoldBanner(props: MissingRequiredFieldsInput) {
  const missingFields = resolveFields(props);
  if (missingFields.length === 0) return null;

  return (
    <Alert variant="default" data-test="profile-visibility-hold-banner">
      <AlertCircle aria-hidden />
      <AlertTitle>{m.profileCompleteness_visibilityHoldTitle()}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{m.profileCompleteness_visibilityHoldDescription()}</p>
        <MissingFieldLinks missingFields={missingFields} />
      </AlertDescription>
    </Alert>
  );
}

/**
 * Post-parse follow-up shown inside `ResumeImportDialog` when the parsed
 * resume still leaves required talent fields empty.
 */
export function ResumeImportMissingRequiredAlert({
  onSelect,
  ...input
}: MissingRequiredFieldsInput & { onSelect: () => void }) {
  const missingFields = resolveFields(input);
  if (missingFields.length === 0) return null;

  return (
    <Alert variant="info" data-test="resume-import-missing-required">
      <AlertCircle aria-hidden />
      <AlertTitle>{m.resumeImport_missingRequiredTitle()}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{m.resumeImport_missingRequiredDescription()}</p>
        <MissingFieldLinks missingFields={missingFields} onSelect={onSelect} />
      </AlertDescription>
    </Alert>
  );
}
