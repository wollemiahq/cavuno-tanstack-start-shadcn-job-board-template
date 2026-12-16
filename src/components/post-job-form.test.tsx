// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PostJobForm } from './post-job-form';

import type { RichTextEditorProps } from './rich-text-editor';
import type { JobFormLayoutSource } from '@/board/form-layout';
import type { JobFormSource } from '@/board/job-form';
import {
  jobUploadFields,
  truckPhoto,
} from '@/board/job-upload-fixture.test-data';
import type { PostPlan } from '@/board/plan-view-model';
import { m } from '@/paraglide/messages';
import { uploadJobFieldFile } from '@/server/post';

vi.mock('@/server/post', () => ({ uploadJobFieldFile: vi.fn() }));

function DescriptionEditor({
  value,
  onChange,
  ariaLabel,
}: RichTextEditorProps) {
  return (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(`<p>${event.target.value}</p>`)}
    />
  );
}

const plans: PostPlan[] = [
  {
    object: 'job_posting_plan',
    id: 'plan-standard',
    name: 'Standard listing',
    description: 'Published for 30 days',
    kind: 'one_time',
    billingInterval: null,
    purpose: 'job_posting',
    isRecommended: true,
    displayOrder: 1,
    invoiceOnly: false,
    publishTiming: null,
    netTermsDays: null,
    prices: [{ currency: 'AUD', amountCents: 14900, isActive: true }],
    features: [],
  },
  {
    object: 'job_posting_plan',
    id: 'plan-premium',
    name: 'Premium listing',
    description: 'Featured for 30 days',
    kind: 'one_time',
    billingInterval: null,
    purpose: 'job_posting',
    isRecommended: false,
    displayOrder: 2,
    invoiceOnly: false,
    publishTiming: null,
    netTermsDays: null,
    prices: [{ currency: 'AUD', amountCents: 24900, isActive: true }],
    features: [],
  },
];

/** A worldwide location-search result, as the route's hook maps it. */
const berlin = {
  id: 'loc-berlin',
  slug: 'loc-berlin',
  name: 'Berlin',
  fullName: 'Berlin, Germany',
  contextLabel: 'Germany',
  countryCode: 'DE',
  regionCode: null,
};

const officeLocationSuggestions = {
  suggestions: [berlin],
  loading: false,
  onQueryChange: () => {},
};

/** Search the office-location picker and pick the Berlin suggestion. */
function pickBerlin() {
  const officeLocations = screen.getByLabelText(
    m.postJob_officeLocationsLabel(),
  );
  fireEvent.input(officeLocations, {
    target: { value: 'Berl' },
    inputType: 'insertText',
  });
  fireEvent.click(screen.getByRole('option', { name: /Berlin/ }));
}

afterEach(() => {
  // The HTML fallback must keep personal data out of GET URLs.
  for (const input of document.querySelectorAll<HTMLInputElement>(
    'input[type="email"], input[name="name"], textarea[name="coverLetter"]',
  )) {
    expect(input.form?.method).toBe('post');
  }
  cleanup();
});

describe('PostJobForm', () => {
  it('submits the complete public posting contract through the selected plan', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: true,
      result: {
        object: 'job_posting_result',
        status: 'published',
        jobId: 'job-1',
        jobSlug: 'staff-product-designer',
      },
    });

    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={onSubmit}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(m.postJob_companyNameLabel()), {
      target: { value: 'Acme Studio' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_companyWebsiteLabel()), {
      target: { value: 'acme.example' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_contactNameLabel()), {
      target: { value: 'Ada Lovelace' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_contactEmailLabel()), {
      target: { value: 'ada@acme.example' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_jobTitleLabel()), {
      target: { value: 'Staff Product Designer' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_descriptionLabel()), {
      target: { value: 'Lead product design across the company.' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_applicationUrlLabel()), {
      target: { value: 'acme.example/careers/staff-designer' },
    });
    // Hybrid (the default) requires somewhere to be on-site at — pick an
    // office location from the worldwide search.
    pickBerlin();
    fireEvent.change(screen.getByLabelText(m.postJob_salaryMinLabel()), {
      target: { value: '140000' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_salaryMaxLabel()), {
      target: { value: '180000' },
    });

    // Select the submit control structurally — its label now tracks the chosen
    // plan (free → publish, paid → checkout), so pinning the copy would be brittle.
    const submitButton = screen
      .getAllByRole('button')
      .find((button) => button.getAttribute('type') === 'submit');
    if (!submitButton) throw new Error('The post form needs a submit button');
    fireEvent.click(submitButton);

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        companyName: 'Acme Studio',
        companyWebsite: 'https://acme.example',
        contactName: 'Ada Lovelace',
        contactEmail: 'ada@acme.example',
        title: 'Staff Product Designer',
        description: '<p>Lead product design across the company.</p>',
        employmentType: 'full_time',
        remoteOption: 'hybrid',
        officeLocations: [
          { locationId: 'loc-berlin', displayName: 'Berlin, Germany' },
        ],
        applicationUrl: 'https://acme.example/careers/staff-designer',
        salaryMin: 140000,
        salaryMax: 180000,
        salaryCurrency: 'USD',
        salaryTimeframe: 'per_year',
        selectedPlan: 'plan-standard',
        logoUrl: undefined,
      }),
    );

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: m.postJob_publishedTitle(),
      }),
    ).toBeInTheDocument();
  });

  it('allows decimal salary inputs for hourly rates', () => {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    const minInput = screen.getByLabelText(m.postJob_salaryMinLabel());
    const maxInput = screen.getByLabelText(m.postJob_salaryMaxLabel());
    expect(minInput).toHaveAttribute('step', 'any');
    expect(minInput).toHaveAttribute('inputmode', 'decimal');
    expect(maxInput).toHaveAttribute('step', 'any');
    expect(maxInput).toHaveAttribute('inputmode', 'decimal');
  });

  it('waits for a required photo and submits its URL without the optional document', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: true,
      result: { status: 'published', jobSlug: 'driver' },
    });
    const { container } = render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={jobUploadFields}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={onSubmit}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );
    for (const [label, value] of [
      [m.postJob_companyNameLabel(), 'Acme'],
      [m.postJob_companyWebsiteLabel(), 'acme.example'],
      [m.postJob_contactNameLabel(), 'Ada'],
      [m.postJob_contactEmailLabel(), 'ada@acme.example'],
      [m.postJob_jobTitleLabel(), 'Driver'],
      [m.postJob_descriptionLabel(), 'Drive trucks.'],
      [m.postJob_applicationUrlLabel(), 'acme.example/jobs'],
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    pickBerlin();
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    expect(
      await screen.findByText(
        m.jobForm_customFieldRequiredError({ field: 'Truck photo' }),
      ),
    ).toBeInTheDocument();
    const picker = await screen.findByLabelText('Truck photo');
    expect(picker).not.toHaveAttribute('multiple');
    const pending = Promise.withResolvers<{ ok: true; publicUrl: string }>();
    vi.mocked(uploadJobFieldFile).mockReturnValueOnce(pending.promise);
    fireEvent.change(picker, {
      target: {
        files: [new File(['photo'], 'truck.jpg', { type: 'image/jpeg' })],
      },
    });
    expect(
      vi.mocked(uploadJobFieldFile).mock.calls[0]![0].data.get('fieldKey'),
    ).toBe('truck');
    fireEvent.submit(form);
    expect(onSubmit).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ ok: true, publicUrl: truckPhoto }));
    expect(picker).toBeDisabled();
    vi.mocked(uploadJobFieldFile).mockResolvedValueOnce({
      ok: false,
      code: 'media_unsupported_type',
      message: 'Unsupported document',
    });
    fireEvent.change(screen.getByLabelText('Brief'), {
      target: {
        files: [new File(['photo'], 'truck.jpg', { type: 'image/jpeg' })],
      },
    });
    expect(
      await screen.findByText(m.customFieldUpload_documentTypeError()),
    ).toBeVisible();
    fireEvent.submit(form);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ customFieldValues: { truck: [truckPhoto] } }),
      ),
    );
  });

  it('sends an untouched required Yes/No field as No, and leaves an optional one unanswered', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: true,
      result: {
        object: 'job_posting_result',
        status: 'published',
        jobId: 'job-1',
        jobSlug: 'staff-product-designer',
      },
    });

    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[
          {
            key: 'visa',
            label: 'Visa sponsorship',
            type: 'boolean',
            required: true,
          },
          {
            key: 'relocation',
            label: 'Relocation assistance',
            type: 'boolean',
            required: false,
          },
        ]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={onSubmit}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    for (const [label, value] of [
      [m.postJob_companyNameLabel(), 'Acme Studio'],
      [m.postJob_companyWebsiteLabel(), 'acme.example'],
      [m.postJob_contactNameLabel(), 'Ada Lovelace'],
      [m.postJob_contactEmailLabel(), 'ada@acme.example'],
      [m.postJob_jobTitleLabel(), 'Staff Product Designer'],
      [m.postJob_descriptionLabel(), 'Lead product design.'],
      [m.postJob_applicationUrlLabel(), 'acme.example/careers'],
    ]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    pickBerlin();

    const submitButton = screen
      .getAllByRole('button')
      .find((button) => button.getAttribute('type') === 'submit');
    if (!submitButton) throw new Error('The post form needs a submit button');
    fireEvent.click(submitButton);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ customFieldValues: { visa: false } }),
    );
  });

  it('explains when posting is unavailable instead of rendering an unusable form', () => {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={[]}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
        contact={{
          boardName: 'Acme Jobs',
          contactPage: false,
          email: 'jobs@acme.test',
        }}
      />,
    );

    expect(
      screen.getByText(m.postJob_notTakingPostsText()),
    ).toBeInTheDocument();
    expect(screen.queryByText(m.postJob_noPlansBody())).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: m.postJob_contactBoardLabel({ board: 'Acme Jobs' }),
      }),
    ).toHaveAttribute('href', 'mailto:jobs@acme.test');
    expect(
      screen.queryByRole('button', { name: m.postJob_submitButtonLabel() }),
    ).not.toBeInTheDocument();
  });

  it('uses the owned Field and InputGroup anatomy for every labelled control', () => {
    const { container } = render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    expect(
      screen
        .getByLabelText(m.postJob_companyNameLabel())
        .closest('[data-slot="field"]'),
    ).not.toBeNull();
    expect(
      screen
        .getByLabelText(m.postJob_companyWebsiteLabel())
        .closest('[data-slot="input-group"]'),
    ).not.toBeNull();
    expect(
      container.querySelectorAll('[data-slot="field"]').length,
    ).toBeGreaterThan(8);
  });

  it('keeps a deep-linked posting plan selected when the form opens', () => {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        initialPlanId="plan-premium"
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('radio', { name: /Premium listing/ }),
    ).toBeChecked();
  });

  it('uploads a dropped logo through the same owned file flow', async () => {
    const onLogoUpload = vi.fn().mockResolvedValue({
      ok: true,
      publicUrl: 'https://cdn.example/acme.webp',
    });
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={onLogoUpload}
        onCheckout={vi.fn()}
      />,
    );
    const file = new File(['logo'], 'acme.png', { type: 'image/png' });
    const dropzone = screen.getByTestId('company-logo-dropzone');
    expect(dropzone).toHaveAttribute('data-slot', 'attachment');
    expect(dropzone).toHaveAttribute('data-state', 'idle');

    fireEvent.drop(dropzone, {
      dataTransfer: { files: [file] },
    });

    await waitFor(() => expect(onLogoUpload).toHaveBeenCalledTimes(1));
    const uploadedData = onLogoUpload.mock.calls[0]?.[0];
    expect(uploadedData).toBeInstanceOf(FormData);
    if (!(uploadedData instanceof FormData)) {
      throw new Error('Logo upload must receive FormData');
    }
    expect(uploadedData.get('file')).toBe(file);
  });

  it('uses owned shadcn loading and field feedback for the logo workflow', async () => {
    let resolveUpload!: (value: {
      ok: false;
      code: string;
      message: string;
    }) => void;
    const onLogoUpload = vi.fn(
      () =>
        new Promise<{ ok: false; code: string; message: string }>((resolve) => {
          resolveUpload = resolve;
        }),
    );
    const { container } = render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={onLogoUpload}
        onCheckout={vi.fn()}
      />,
    );
    const file = new File(['logo'], 'acme.png', { type: 'image/png' });

    fireEvent.drop(screen.getByTestId('company-logo-dropzone'), {
      dataTransfer: { files: [file] },
    });

    const dropzone = screen.getByTestId('company-logo-dropzone');
    expect(dropzone).toHaveAttribute('data-slot', 'attachment');
    expect(dropzone).toHaveAttribute('data-state', 'uploading');
    expect(container.querySelector('[data-slot="spinner"]')).toBeVisible();

    await act(async () =>
      resolveUpload({
        ok: false,
        code: 'unknown',
        message: 'Logo upload failed',
      }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveAttribute('data-slot', 'field-error');
    // Unknown code resolves to the generic viewer-locale line, never
    // the wire sentence.
    expect(alert).toHaveTextContent(m.boardError_genericText());
  });

  it('never presents an inactive paid plan as free', () => {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en-AU"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={[
          {
            ...plans[0]!,
            id: 'plan-inactive-price',
            kind: 'one_time',
            prices: [{ currency: 'AUD', amountCents: 19900, isActive: false }],
          },
        ]}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    expect(screen.getByText(/199/)).toBeVisible();
    expect(screen.queryByText(m.postJob_freeLabel())).toBeNull();
  });

  it("lists the plan's custom attributes from the plan catalogue", () => {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={[
          {
            ...plans[0]!,
            namedFeatures: {
              'custom.newsletter_feature': {
                value: 'true',
                name: 'Newsletter feature',
                dataType: 'boolean',
              },
              'jobs.duration_days': {
                value: '30',
                name: 'Duration days',
                dataType: 'integer',
              },
            },
          },
        ]}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    expect(screen.getByText('Newsletter feature')).toBeVisible();
    // Built-in features keep their own wording; the catalogue adds only the
    // operator's attributes.
    expect(screen.queryByText(/Duration days/)).toBeNull();
  });

  it('hides salary, seniority, and office location when the job form says so', () => {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        jobForm={{
          salary: { visible: false },
          seniority: { visible: false },
          location: { visible: false },
          sponsorship: { visible: true },
        }}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={vi.fn()}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText(m.postJob_salaryMinLabel())).toBeNull();
    expect(screen.queryByLabelText(m.postJob_seniorityLabel())).toBeNull();
    expect(
      screen.queryByLabelText(m.postJob_officeLocationsLabel()),
    ).toBeNull();
  });
});

/**
 * Board job-form constraints. The platform ENFORCES these on create
 * (the API rejects a violating job with a 400), so an un-narrowed picker or a
 * skipped check means the employer fills the whole form and then eats an
 * opaque failure.
 */
describe('PostJobForm — board job-form constraints', () => {
  function renderConstrained(jobForm: JobFormSource['jobForm']) {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: true,
      result: {
        object: 'job_posting_result',
        status: 'published',
        jobId: 'job-1',
        jobSlug: 'staff-product-designer',
      },
    });
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[]}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        jobForm={{ object: 'public_board', jobForm }}
        onSubmit={onSubmit}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );
    return onSubmit;
  }

  function fillRequiredFields() {
    for (const [label, value] of [
      [m.postJob_companyNameLabel(), 'Acme Studio'],
      [m.postJob_contactNameLabel(), 'Ada Lovelace'],
      [m.postJob_contactEmailLabel(), 'ada@acme.example'],
      [m.postJob_jobTitleLabel(), 'Staff Product Designer'],
      [m.postJob_descriptionLabel(), 'Lead product design.'],
      [m.postJob_applicationUrlLabel(), 'acme.example/careers/x'],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    pickBerlin();
  }

  function submit() {
    const button = screen
      .getAllByRole('button')
      .find((entry) => entry.getAttribute('type') === 'submit');
    if (!button) throw new Error('The post form needs a submit button');
    fireEvent.click(button);
  }

  // The pickers are listbox widgets, not native <select>: their options
  // only exist in the DOM while open. The trigger's rendered value is the
  // observable proof that the allow-list reached the picker — a narrowed
  // list changes which option is selected when the form opens.
  function triggerText(label: string) {
    // The trigger appends a chevron glyph after the selected label.
    return screen.getByLabelText(label).textContent?.replace(/\u25bc$/, '');
  }

  it('narrows the employment-type picker so the default is a value the board accepts', () => {
    renderConstrained({
      employmentType: { allowedOptions: ['contract', 'temporary'] },
    });
    expect(triggerText(m.postJob_employmentTypeLabel())).toBe(
      m.label_employmentContract(),
    );
  });

  const casual = {
    key: 'casual',
    label: 'Casual',
    employmentType: 'part_time',
    offered: true,
  };

  it('posts a board custom employment type with its built-in equivalent', async () => {
    const onSubmit = renderConstrained({
      employmentType: {
        allowedOptions: ['full_time'],
        customTypes: [casual],
        order: ['full_time', 'casual'],
      },
    });
    fillRequiredFields();
    fireEvent.click(screen.getByLabelText(m.postJob_employmentTypeLabel()));
    const option = screen.getByRole('option', { name: 'Casual' });
    fireEvent.pointerDown(option, { pointerType: 'mouse' });
    fireEvent.click(option);
    submit();

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          employmentType: 'part_time',
          customEmploymentType: 'casual',
        }),
      ),
    );
  });

  it('collapses a single employment type and pins every posting to it', async () => {
    const onSubmit = renderConstrained({
      employmentType: { allowedOptions: [], customTypes: [casual], order: [] },
    });
    expect(screen.queryByLabelText(m.postJob_employmentTypeLabel())).toBeNull();
    fillRequiredFields();
    submit();

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          employmentType: 'part_time',
          customEmploymentType: 'casual',
        }),
      ),
    );
  });

  it('narrows the currency picker to the board allow-list', () => {
    renderConstrained({ salary: { allowedCurrencies: ['EUR', 'GBP'] } });
    expect(triggerText(m.postJob_currencyLabel())).toBe('EUR');
  });

  it('defaults the work arrangement to a value the board accepts', () => {
    renderConstrained({ workArrangement: { allowedOptions: ['remote'] } });
    expect(triggerText(m.postJob_remoteOptionLabel())).toBe(
      m.label_remoteRemote(),
    );
  });

  it('keeps the form defaults when the board sets no restriction', () => {
    // Taking allowed[0] unconditionally would flip every unconstrained
    // board's work arrangement from hybrid to remote and its currency off
    // USD.
    renderConstrained({});
    expect(triggerText(m.postJob_remoteOptionLabel())).toBe(
      m.label_remoteHybrid(),
    );
    expect(triggerText(m.postJob_currencyLabel())).toBe('USD');
  });

  it('blocks submit with a localized message when a required salary is missing', async () => {
    const onSubmit = renderConstrained({ salary: { required: true } });
    fillRequiredFields();
    submit();

    expect(
      await screen.findByText(m.jobForm_salaryRequiredError()),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('blocks a salary under the board floor', async () => {
    const onSubmit = renderConstrained({
      salary: { required: true, minBound: 100000 },
    });
    fillRequiredFields();
    fireEvent.change(screen.getByLabelText(m.postJob_salaryMinLabel()), {
      target: { value: '50000' },
    });
    fireEvent.change(screen.getByLabelText(m.postJob_salaryMaxLabel()), {
      target: { value: '90000' },
    });
    submit();

    expect(
      await screen.findByText(m.jobForm_salaryBelowMinError({ min: 100000 })),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('blocks submit when the board requires a seniority level', async () => {
    const onSubmit = renderConstrained({ seniority: { required: true } });
    fillRequiredFields();
    submit();

    expect(
      await screen.findByText(m.jobForm_seniorityRequiredError()),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('PostJobForm — operator form layout', () => {
  const perks = {
    key: 'perks',
    label: 'Perks',
    type: 'multi_select' as const,
    required: true,
    options: [{ key: 'remote_budget', label: 'Remote budget' }],
  };
  function builtin(key: string, visible = true) {
    return {
      kind: 'builtin' as const,
      key,
      visible,
      required: false,
      locked: false,
      lockReason: null,
    };
  }
  const layout: JobFormLayoutSource = {
    forms: {
      job: [
        builtin('company'),
        builtin('salary'),
        builtin('title'),
        builtin('seniority', false),
        {
          kind: 'custom',
          key: 'perks',
          visible: true,
          required: true,
          definition: perks,
        },
        builtin('workArrangement'),
        builtin('description'),
        builtin('applyMethod'),
        {
          kind: 'collection',
          key: 'benefits',
          visible: true,
          required: false,
          definition: {
            key: 'benefits',
            label: 'Benefits',
            typeId: 'type-benefits',
            multiple: true,
            required: false,
          },
        },
      ],
    },
  };

  function renderLayout(onSubmit = vi.fn()) {
    render(
      <PostJobForm
        DescriptionEditor={DescriptionEditor}
        customFields={[perks]}
        jobForm={layout}
        remotePermits={null}
        locale="en"
        officeLocationSuggestions={officeLocationSuggestions}
        plans={plans}
        onSubmit={onSubmit}
        onLogoFetch={vi.fn()}
        onLogoUpload={vi.fn()}
        onCheckout={vi.fn()}
      />,
    );
    return onSubmit;
  }

  it('renders the role fields in layout order and leaves hidden ones out', () => {
    renderLayout();

    const salary = screen.getByLabelText(m.postJob_salaryMinLabel());
    const title = screen.getByLabelText(m.postJob_jobTitleLabel());
    expect(
      salary.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByLabelText(m.postJob_seniorityLabel())).toBeNull();
    // Not in the layout: no employment type picker, no office locations.
    expect(screen.queryByLabelText(m.postJob_employmentTypeLabel())).toBeNull();
    expect(
      screen.queryByLabelText(m.postJob_officeLocationsLabel()),
    ).toBeNull();
    // Collection fields belong to the signed-in employer form.
    expect(screen.queryByLabelText('Benefits')).toBeNull();
  });

  it('blocks submit while a required custom field is unanswered', async () => {
    const onSubmit = renderLayout();

    fireEvent.change(screen.getByLabelText(m.postJob_descriptionLabel()), {
      target: { value: 'Build things.' },
    });
    fireEvent.submit(
      screen.getByRole('button', { name: m.postJob_checkoutButtonLabel() }),
    );

    expect(
      await screen.findByText(
        m.jobForm_customFieldRequiredError({ field: 'Perks' }),
      ),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

it('keeps submission disabled until a picked office finishes resolving', () => {
  const props = {
    DescriptionEditor,
    customFields: [],
    remotePermits: null,
    locale: 'en',
    plans,
    onSubmit: vi.fn(),
    onLogoFetch: vi.fn(),
    onLogoUpload: vi.fn(),
    onCheckout: vi.fn(),
  };
  const { container, rerender } = render(
    <PostJobForm
      {...props}
      officeLocationSuggestions={{
        ...officeLocationSuggestions,
        resolving: true,
      }}
    />,
  );
  expect(container.querySelector('button[type="submit"]')).toBeDisabled();
  rerender(
    <PostJobForm
      {...props}
      officeLocationSuggestions={{
        ...officeLocationSuggestions,
        resolving: false,
      }}
    />,
  );
  expect(container.querySelector('button[type="submit"]')).not.toBeDisabled();
});
