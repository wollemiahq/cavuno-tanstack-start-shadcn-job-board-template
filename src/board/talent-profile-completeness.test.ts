import { describe, expect, it } from 'vitest';

import {
  resolveMissingRequiredFields,
  type TalentBuiltinLabels,
} from './talent-missing-fields';
import {
  buildProfileChecklist,
  readProfileCompleteness,
  shouldShowVisibilityHoldBanner,
  type CandidateProfileWithCompleteness,
} from './talent-profile-completeness';

import { resolveTalentForm } from '@/components/profile-form';
import type {
  MyCandidateProfileFieldValues,
  ProfileObjectReferences,
} from '@cavuno/board';

const LABELS: TalentBuiltinLabels = {
  name: 'Name',
  avatar: 'Photo',
  headline: 'Headline',
  bio: 'Bio',
  location: 'Location',
  interestedRoles: 'Interested roles',
  experience: 'Experience',
  education: 'Education',
  skills: 'Skills',
  languages: 'Languages',
};

function makeProfile(
  overrides: Partial<CandidateProfileWithCompleteness> = {},
): CandidateProfileWithCompleteness {
  return {
    id: 'profile_1',
    object: 'candidate_profile',
    displayName: 'Jane Doe',
    bio: null,
    avatarUrl: null,
    handle: 'jane',
    headline: 'Account Executive',
    location: null,
    countryCode: null,
    profileVisibility: 'logged_in_only',
    jobSearchStatus: 'actively_looking',
    jobSearchStatusVisibleTo: 'everyone',
    openToRelocate: false,
    locationPlace: null,
    commuteRadiusKm: null,
    commuteRadiusDefaultKm: 50,
    interestedRoles: [],
    ...overrides,
  };
}

const CUSTOM_FIELDS: MyCandidateProfileFieldValues = {
  definitions: [
    {
      key: 'linkedin_url',
      label: 'LinkedIn URL',
      type: 'url',
      required: true,
      visibility: 'public',
      editableByOwner: true,
    },
    {
      key: 'outside_au',
      label: 'Located outside Australia',
      type: 'boolean',
      required: true,
      visibility: 'public',
      editableByOwner: true,
    },
    {
      key: 'work_auth_note',
      label: 'Work authorization note',
      type: 'short_text',
      required: true,
      visibility: 'private',
      editableByOwner: true,
    },
  ],
  values: {},
  customFieldMedia: {},
};

const OBJECT_REFERENCES: ProfileObjectReferences = {
  definitions: [
    {
      key: 'certifications',
      label: 'Certifications',
      typeId: 'type_certs',
      multiple: true,
      required: true,
      visibility: 'public',
      editableByOwner: true,
      allowOverrides: false,
    },
  ],
  selections: [],
};

describe('talent-profile-completeness', () => {
  it('treats profiles from an older API without profileComplete as complete', () => {
    const profile = makeProfile();
    expect(readProfileCompleteness(profile)).toEqual({
      known: false,
      profileComplete: true,
      missingRequiredFields: [],
    });
    expect(shouldShowVisibilityHoldBanner(profile)).toBe(false);
  });

  it('shows the visibility-hold banner only when visible and missing required fields', () => {
    const missing = [{ kind: 'custom' as const, key: 'linkedin_url' }];
    expect(
      shouldShowVisibilityHoldBanner(
        makeProfile({
          profileVisibility: 'logged_in_only',
          profileComplete: false,
          missingRequiredFields: missing,
        }),
      ),
    ).toBe(true);
    expect(
      shouldShowVisibilityHoldBanner(
        makeProfile({
          profileVisibility: 'public',
          profileComplete: false,
          missingRequiredFields: missing,
        }),
      ),
    ).toBe(true);
    expect(
      shouldShowVisibilityHoldBanner(
        makeProfile({
          profileVisibility: 'hidden',
          profileComplete: false,
          missingRequiredFields: missing,
        }),
      ),
    ).toBe(false);
    expect(
      shouldShowVisibilityHoldBanner(
        makeProfile({
          profileVisibility: 'public',
          profileComplete: true,
          missingRequiredFields: [],
        }),
      ),
    ).toBe(false);
  });

  it('resolves missing built-in, custom (public and private), and collection fields in order', () => {
    const entries = resolveTalentForm(null, {
      customFields: CUSTOM_FIELDS,
      objectReferences: OBJECT_REFERENCES,
    });
    const resolved = resolveMissingRequiredFields(
      [
        { kind: 'builtin', key: 'location' },
        { kind: 'custom', key: 'linkedin_url' },
        { kind: 'custom', key: 'work_auth_note' },
        { kind: 'collection', key: 'certifications' },
        { kind: 'builtin', key: 'experience' },
      ],
      entries,
      LABELS,
      {
        customFields: CUSTOM_FIELDS,
        objectReferences: OBJECT_REFERENCES,
      },
    );

    expect(resolved).toEqual([
      {
        id: 'builtin:location',
        kind: 'builtin',
        key: 'location',
        label: 'Location',
        href: '#profile-location',
      },
      {
        id: 'custom:linkedin_url',
        kind: 'custom',
        key: 'linkedin_url',
        label: 'LinkedIn URL',
        href: '#custom-field-linkedin_url',
      },
      {
        id: 'custom:work_auth_note',
        kind: 'custom',
        key: 'work_auth_note',
        label: 'Work authorization note',
        href: '#custom-field-work_auth_note',
      },
      {
        id: 'collection:certifications',
        kind: 'collection',
        key: 'certifications',
        label: 'Certifications',
        href: '#collection-field-certifications',
      },
      {
        id: 'builtin:experience',
        kind: 'builtin',
        key: 'experience',
        label: 'Experience',
        href: '#experience',
      },
    ]);
  });

  it('includes required custom and collection fields in the checklist while excluding required booleans', () => {
    const entries = resolveTalentForm(
      [
        {
          kind: 'builtin',
          key: 'name',
          visible: true,
          required: true,
          locked: true,
          lockReason: 'identity',
        },
        {
          kind: 'builtin',
          key: 'location',
          visible: true,
          required: true,
          locked: false,
          lockReason: null,
        },
        {
          kind: 'custom',
          key: 'linkedin_url',
          visible: true,
          required: true,
          definition: CUSTOM_FIELDS.definitions[0]!,
        },
        {
          kind: 'custom',
          key: 'outside_au',
          visible: true,
          required: true,
          definition: CUSTOM_FIELDS.definitions[1]!,
        },
        {
          kind: 'collection',
          key: 'certifications',
          visible: true,
          required: true,
          definition: OBJECT_REFERENCES.definitions[0]!,
        },
      ],
      {
        customFields: CUSTOM_FIELDS,
        objectReferences: OBJECT_REFERENCES,
      },
    );

    const profile = makeProfile({
      displayName: '',
      profileComplete: false,
      missingRequiredFields: [
        { kind: 'builtin', key: 'name' },
        { kind: 'builtin', key: 'location' },
        { kind: 'custom', key: 'linkedin_url' },
      ],
    });

    const checklist = buildProfileChecklist({
      baseItems: [
        {
          key: 'location',
          label: LABELS.location,
          done: false,
          href: '#profile-location',
        },
        { key: 'resume', label: 'Resume', done: true },
      ],
      entries,
      profile,
      nameLabel: LABELS.name,
      customFields: CUSTOM_FIELDS,
      objectReferences: OBJECT_REFERENCES,
    });

    expect(checklist).toEqual([
      {
        key: 'builtin:name',
        label: 'Name',
        done: false,
        href: '#profile-display-name',
        required: true,
      },
      {
        key: 'location',
        label: 'Location',
        done: false,
        href: '#profile-location',
        required: true,
      },
      { key: 'resume', label: 'Resume', done: true },
      {
        key: 'custom:linkedin_url',
        label: 'LinkedIn URL',
        done: false,
        href: '#custom-field-linkedin_url',
        required: true,
      },
      {
        key: 'collection:certifications',
        label: 'Certifications',
        done: true,
        href: '#collection-field-certifications',
        required: true,
      },
      {
        key: 'custom:work_auth_note',
        label: 'Work authorization note',
        done: true,
        href: '#custom-field-work_auth_note',
        required: true,
      },
    ]);
  });
});
