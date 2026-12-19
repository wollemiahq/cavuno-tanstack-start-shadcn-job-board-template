// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ProfileCompletenessCard } from './profile-completeness-card';
import { resolveTalentForm } from './profile-form';
import {
  ProfileVisibilityHoldBanner,
  type MissingRequiredFieldsInput,
} from './profile-visibility-hold-banner';
import { ResumeImportDialog } from './resume-import-dialog';

import { m } from '@/paraglide/messages';
import type { MyCandidateProfileFieldValues, Resume } from '@cavuno/board';

async function renderWithRouter(node: React.ReactNode) {
  const rootRoute = createRootRoute();
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <>{node}</>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return render(<RouterProvider router={router} />);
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
  ],
  values: {},
  customFieldMedia: {},
};

const MISSING_INPUT: MissingRequiredFieldsInput = {
  missingRequiredFields: [
    { kind: 'builtin', key: 'location' },
    { kind: 'custom', key: 'linkedin_url' },
  ],
  entries: resolveTalentForm(null, {
    customFields: CUSTOM_FIELDS,
    objectReferences: null,
  }),
  profileFields: {
    customFields: CUSTOM_FIELDS,
    objectReferences: null,
  },
};

const PARSED_RESUME: Resume = {
  object: 'resume',
  parseStatus: 'parsed',
  parseFailureReason: null,
  parsedAt: '2026-12-09T00:00:00.000Z',
  keepResumeOnFile: true,
  hasResumeOnFile: true,
  shareWithEmployers: false,
  file: {
    url: 'https://example.test/resume.pdf',
    contentType: 'application/pdf',
    sizeBytes: 2048,
  },
};

afterEach(() => {
  cleanup();
});

describe('ProfileVisibilityHoldBanner', () => {
  it('renders the notice and direct links to each missing required field', () => {
    render(<ProfileVisibilityHoldBanner {...MISSING_INPUT} />);

    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent(
      m.profileCompleteness_visibilityHoldTitle(),
    );
    expect(banner).toHaveTextContent(
      m.profileCompleteness_visibilityHoldDescription(),
    );
    expect(
      screen.getByRole('link', { name: m.profileForm_locationLabel() }),
    ).toHaveAttribute('href', '#profile-location');
    expect(screen.getByRole('link', { name: 'LinkedIn URL' })).toHaveAttribute(
      'href',
      '#custom-field-linkedin_url',
    );
  });

  it('renders nothing when no required fields are missing', () => {
    const { container } = render(
      <ProfileVisibilityHoldBanner
        {...MISSING_INPUT}
        missingRequiredFields={[]}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ProfileCompletenessCard', () => {
  it('marks incomplete required items with the required badge and drops the badge when complete', () => {
    render(
      <ProfileCompletenessCard
        items={[
          {
            key: 'custom:linkedin_url',
            label: 'LinkedIn URL',
            done: false,
            href: '#custom-field-linkedin_url',
            required: true,
          },
          {
            key: 'location',
            label: m.profileForm_locationLabel(),
            done: true,
            href: '#profile-location',
            required: true,
          },
          {
            key: 'bio',
            label: m.profileForm_bioLabel(),
            done: false,
            href: '#profile-bio',
          },
        ]}
      />,
    );

    expect(screen.getAllByText(m.profileCompleteness_requiredBadge())).toEqual([
      expect.any(HTMLElement),
    ]);
    expect(screen.getByRole('link', { name: 'LinkedIn URL' })).toHaveAttribute(
      'href',
      '#custom-field-linkedin_url',
    );
  });
});

describe('ResumeImportDialog missing required follow-up', () => {
  it('prompts for missing required fields after parsing and closes when a field link is clicked', async () => {
    await renderWithRouter(
      <ResumeImportDialog
        resume={PARSED_RESUME}
        missingRequired={MISSING_INPUT}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: m.resumeImport_triggerLabel() }),
    );

    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent(m.resumeImport_missingRequiredTitle());
    expect(notice).toHaveTextContent(
      m.resumeImport_missingRequiredDescription(),
    );

    const link = screen.getByRole('link', { name: 'LinkedIn URL' });
    expect(link).toHaveAttribute('href', '#custom-field-linkedin_url');

    fireEvent.click(link);
    expect(
      screen.queryByText(m.resumeImport_missingRequiredTitle()),
    ).toBeNull();
  });

  it('does not show the follow-up alert while parsing or when no required fields are missing', async () => {
    await renderWithRouter(
      <ResumeImportDialog
        resume={{ ...PARSED_RESUME, parseStatus: 'parsing' }}
        missingRequired={MISSING_INPUT}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: m.resumeImport_triggerLabel() }),
    );
    expect(
      screen.queryByText(m.resumeImport_missingRequiredTitle()),
    ).toBeNull();
  });
});
