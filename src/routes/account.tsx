/**
 * Account — the candidate Profile tab in the sidebar shell (Paper
 * "Candidate — Sidebar"): profile + avatar + experience + education +
 * skills + languages, each an owned Card section, with a
 * profile-completeness rail (progress + checklist) on the right and the
 * resume import dialog as the page-header action. Saved jobs live at
 * /saved-jobs; notification settings and account deletion live at
 * /settings. An employer-only account has no candidate profile, so (hosted
 * parity) it gets the employer profile view instead: avatar, display name and
 * a link to the employer dashboard. The loader's server function enforces
 * auth and picks the role; the redirects here are UX, not the security
 * boundary.
 */
import { Fragment, lazy, Suspense, type ReactNode } from 'react';

import {
  createFileRoute,
  getRouteApi,
  isRedirect,
  redirect,
} from '@tanstack/react-router';

import { AvatarUpload } from '../components/avatar-upload';
import { EducationSection } from '../components/education-section';
import { ExperienceSection } from '../components/experience-section';
import { LanguagesSection } from '../components/languages-section';
import {
  ProfileForm,
  resolveTalentForm,
  type TalentSectionKey,
} from '../components/profile-form';
import { ResumeImportDialog } from '../components/resume-import-dialog';
import {
  InterestedRolesSection,
  SkillsSection,
} from '../components/skills-section';
import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { getAccount, type AccountData } from '../server/account';
import { getSeoBase } from '../server/queries';
import { EmployerAccountPageView } from './-account-employer-page';
import { useGlobalLocationSuggestions } from './-use-global-location-suggestions';

import { boardForms } from '@/board/form-layout';
import { verificationsByKey } from '@/board/item-verification';
import {
  buildProfileChecklist,
  readProfileCompleteness,
  shouldShowVisibilityHoldBanner,
} from '@/board/talent-profile-completeness';
import {
  CandidateProfilePendingPage,
  CandidateRouteErrorPage,
} from '@/components/candidate-route-state';
import { CandidateShell } from '@/components/candidate-shell';
import {
  ProfileCompletenessCard,
  type ProfileChecklistItem,
} from '@/components/profile-completeness-card';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  incomingAuthSearch,
  mergeAuthConversionSearch,
} from '@/lib/board-datalayer-events';
import { candidateLoaderError } from '@/lib/candidate-loader-error';
import { headTitle } from '@/lib/page-title';

const rootApi = getRouteApi('__root__');

// The collection verification card loads only when a field verifies.
const LazyCollectionVerificationCard = lazy(() =>
  import('@/components/collection-verification-card').then(
    ({ CollectionVerificationCard }) => ({
      default: CollectionVerificationCard,
    }),
  ),
);

// The visibility-hold banner loads only when a visible profile is missing required fields.
const LazyProfileVisibilityHoldBanner = lazy(() =>
  import('@/components/profile-visibility-hold-banner').then(
    ({ ProfileVisibilityHoldBanner }) => ({
      default: ProfileVisibilityHoldBanner,
    }),
  ),
);

const SECTION_KEYS: readonly TalentSectionKey[] = [
  'interestedRoles',
  'experience',
  'education',
  'skills',
  'languages',
];

function AccountPage() {
  const account = Route.useLoaderData();
  if (account.role === 'employer') {
    return (
      <EmployerAccountPageView me={account.me} profile={account.profile} />
    );
  }
  return <CandidateAccountPage account={account} />;
}

function CandidateAccountPage({
  account,
}: {
  account: Extract<AccountData, { role: 'candidate' }>;
}) {
  const {
    profile,
    experience,
    education,
    skills,
    languages,
    resume,
    customFields,
    objectReferences,
    verifications: verificationList,
  } = account;
  const { board } = rootApi.useLoaderData();
  const verifications = verificationsByKey(verificationList);
  const profileLocationSuggestions = useGlobalLocationSuggestions();
  const experienceLocationSuggestions = useGlobalLocationSuggestions();

  // The operator's talent form: which fields show, which are required, and
  // the order of the profile sections below the profile card. Without a
  // layout (an older API) the page keeps its pre-layout order.
  const profileFields = { customFields, objectReferences };
  const entries = resolveTalentForm(
    boardForms(board)?.talent ?? null,
    profileFields,
  );
  const shown = new Set<string>(
    entries.flatMap((entry) => (entry.kind === 'builtin' ? [entry.key] : [])),
  );
  const interestedRoles = profile.interestedRoles ?? [];
  const sectionCounts = {
    interestedRoles: interestedRoles.length,
    experience: experience.data.length,
    education: education.data.length,
    skills: skills.data.length,
    languages: languages.data.length,
  } satisfies Record<TalentSectionKey, number>;
  const sections = {
    experience: (
      <ExperienceSection
        items={experience.data}
        language={getLocale()}
        locationSuggestions={experienceLocationSuggestions}
        verifications={board.verification?.experience ? verifications : null}
      />
    ),
    education: (
      <EducationSection
        items={education.data}
        language={getLocale()}
        verifications={board.verification?.education ? verifications : null}
      />
    ),
    interestedRoles: <InterestedRolesSection roles={interestedRoles} />,
    skills: <SkillsSection skills={skills.data.map((skill) => skill.name)} />,
    languages: (
      <LanguagesSection
        languages={languages.data.map((language) => ({
          name: language.name,
          proficiency: language.proficiency,
        }))}
      />
    ),
  } satisfies Record<TalentSectionKey, ReactNode>;
  const sectionOrder = entries.flatMap((entry) =>
    entry.kind === 'builtin'
      ? SECTION_KEYS.filter((key) => key === entry.key)
      : [],
  );

  const allChecklist: ProfileChecklistItem[] = [
    {
      key: 'photo',
      label: m.profileCompleteness_itemPhotoLabel(),
      done: Boolean(profile.avatarUrl),
      href: '#profile',
    },
    {
      key: 'headline',
      label: m.profileForm_headlineLabel(),
      done: Boolean(profile.headline?.trim()),
      href: '#profile-headline',
    },
    {
      key: 'bio',
      label: m.profileForm_bioLabel(),
      done: Boolean(profile.bio?.trim()),
      href: '#profile-bio',
    },
    {
      key: 'location',
      label: m.profileForm_locationLabel(),
      done: Boolean(profile.location?.trim()),
      href: '#profile-location',
    },
    {
      key: 'resume',
      label: m.resumeUpload_heading(),
      done: resume.hasResumeOnFile,
    },
    {
      key: 'interestedRoles',
      label: m.interestedRolesSection_heading(),
      done: interestedRoles.length > 0,
      href: '#interested-roles',
    },
    {
      key: 'experience',
      label: m.experienceSection_heading(),
      done: experience.data.length > 0,
      href: '#experience',
    },
    {
      key: 'education',
      label: m.educationSection_heading(),
      done: education.data.length > 0,
      href: '#education',
    },
    {
      key: 'skills',
      label: m.skillsSection_heading(),
      done: skills.data.length > 0,
      href: '#skills',
    },
    {
      key: 'languages',
      label: m.languagesSection_heading(),
      done: languages.data.length > 0,
      href: '#languages',
    },
  ];
  const { missingRequiredFields } = readProfileCompleteness(profile);
  const missingRequired = {
    missingRequiredFields,
    entries,
    profileFields,
  };
  const showVisibilityHoldBanner = shouldShowVisibilityHoldBanner(profile);
  const checklist = buildProfileChecklist({
    baseItems: allChecklist,
    entries,
    profile,
    nameLabel: m.profileForm_displayNameLabel(),
    customFields,
    objectReferences,
  });

  return (
    <CandidateShell
      title={m.accountHome_title()}
      actions={
        <ResumeImportDialog resume={resume} missingRequired={missingRequired} />
      }
      aside={<ProfileCompletenessCard items={checklist} />}
      asideLabel={m.profileCompleteness_regionLabel()}
    >
      <div className="space-y-6">
        {showVisibilityHoldBanner ? (
          <Suspense fallback={null}>
            <LazyProfileVisibilityHoldBanner {...missingRequired} />
          </Suspense>
        ) : null}
        <Card id="profile">
          <CardHeader>
            <CardTitle>
              <h2>{m.accountHome_profileHeading()}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {shown.has('avatar') ? (
              <AvatarUpload
                avatarUrl={profile.avatarUrl}
                displayName={profile.displayName}
              />
            ) : null}
            <ProfileForm
              profile={profile}
              locationSuggestions={profileLocationSuggestions}
              language={getLocale()}
              entries={entries}
              profileFields={profileFields}
              sectionCounts={sectionCounts}
            />
          </CardContent>
        </Card>

        {objectReferences?.definitions.some(
          (definition) => definition.verification,
        ) ? (
          <Suspense fallback={null}>
            <LazyCollectionVerificationCard
              objectReferences={objectReferences}
              verifications={verifications}
              emailDomain
            />
          </Suspense>
        ) : null}

        {sectionOrder.map((key) => (
          <Fragment key={key}>{sections[key]}</Fragment>
        ))}
      </div>
    </CandidateShell>
  );
}

export const Route = createFileRoute('/account')({
  staticData: { ownsMain: true },
  pendingComponent: CandidateProfilePendingPage,
  errorComponent: CandidateRouteErrorPage,
  loader: async ({ location }) => {
    try {
      const [account, seo] = await Promise.all([getAccount(), getSeoBase()]);
      return { ...account, seo };
    } catch (error) {
      // gatedRead's `/password` wall redirect (or any framework redirect) must
      // pass through — only a genuine load failure falls back to sign-in.
      if (isRedirect(error)) throw error;
      const authFailure = candidateLoaderError(error);
      if (authFailure === 'email-unverified') {
        throw redirect({
          to: '/auth/verify-email-required',
          search: mergeAuthConversionSearch(
            { returnTo: '/account' },
            incomingAuthSearch(location),
          ),
        });
      }
      if (authFailure === 'unauthenticated') {
        throw redirect({
          to: '/auth/sign-in',
          search: { returnTo: '/account' },
        });
      }
      throw error;
    }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: headTitle(loaderData?.seo.boardName, m.accountHome_title()) },
      // Private, signed-in surface — keep it out of the index (hosted
      // parity: the hosted board noindexes account/me/messages/settings
      // via meta, and its robots.txt disallows nothing).
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: AccountPage,
});
