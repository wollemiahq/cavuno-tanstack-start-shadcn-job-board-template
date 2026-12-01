// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NewsletterSignupForm } from './newsletter-signup-form';

import { newsletterCopy } from '@/copy-groups/newsletter';
import { toastActionError, toastActionSuccess } from '@/lib/action-toast';
import { m } from '@/paraglide/messages';

vi.mock('@/lib/action-toast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/action-toast')>()),
  toastActionSuccess: vi.fn(),
  toastActionError: vi.fn(),
}));

const boardName = 'Northwind Careers';
const copy = newsletterCopy(boardName);
const address = 'reader@example.com';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Props = React.ComponentProps<typeof NewsletterSignupForm>;

function renderForm(
  onSubscribe: Props['onSubscribe'],
  props: Partial<Props> = {},
) {
  const view = render(
    <NewsletterSignupForm
      boardName={boardName}
      source="footer"
      locale="de"
      onSubscribe={onSubscribe}
      {...props}
    />,
  );
  const input = screen.getByRole('textbox', { name: copy.emailLabel });
  fireEvent.change(input, { target: { value: address } });
  return { input, container: view.container };
}

const submit = () =>
  fireEvent.click(screen.getByRole('button', { name: copy.submitLabel }));

describe('NewsletterSignupForm', () => {
  it('puts the line naming the board under the heading, above the field, and sends it as consentText', () => {
    const onSubscribe = vi.fn(() => new Promise<never>(() => {}));
    const { input } = renderForm(onSubscribe);

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(copy.consentText).toContain(boardName);
    const line = screen.getByText(copy.consentText);
    expect(
      line.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(input).toHaveAccessibleDescription(copy.consentText);
    submit();

    expect(onSubscribe).toHaveBeenCalledWith({
      email: address,
      consent: true,
      consentText: copy.consentText,
      source: 'footer',
      website: '',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: 'de',
      pageUrl: window.location.href,
    });
    expect(screen.getByRole('button')).toBeDisabled();
    expect(screen.getByRole('button')).toHaveTextContent(copy.subscribingLabel);
  });

  it('shows no consent line inline, and records only words the index shows', () => {
    const onSubscribe = vi.fn(() => new Promise<never>(() => {}));
    renderForm(onSubscribe, { variant: 'inline', source: 'blog-index' });

    expect(screen.queryByText(copy.consentText)).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
    // The board name (header), the page's title and description, and the
    // button's own label; nothing the visitor didn't see.
    const button = screen.getByRole('button').textContent!;
    let rest = copy.indexConsentText;
    for (const shown of [
      boardName,
      m.blogIndex_title(),
      m.blogIndex_subtitleText(),
      button,
    ]) {
      expect(rest).toContain(shown);
      rest = rest.replace(shown, '');
    }
    expect(rest.replace(/[\s:[\]]/g, '')).toBe('');
    submit();

    expect(onSubscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        consentText: copy.indexConsentText,
        source: 'blog-index',
      }),
    );
  });

  it('forwards a filled-in honeypot so the API can ignore the bot', () => {
    const onSubscribe = vi.fn(() => new Promise<never>(() => {}));
    const { container } = renderForm(onSubscribe);
    fireEvent.change(container.querySelector('input[name="website"]')!, {
      target: { value: 'https://spam.example' },
    });
    submit();

    expect(onSubscribe).toHaveBeenCalledWith(
      expect.objectContaining({ website: 'https://spam.example' }),
    );
  });

  it('confirms in a toast and keeps the form in place with the field cleared', async () => {
    const { input } = renderForm(
      vi.fn().mockResolvedValue({ status: 'submitted', sendingPaused: true }),
      { heading: (text) => <h2>{text}</h2> },
    );
    submit();

    await waitFor(() =>
      expect(toastActionSuccess).toHaveBeenCalledWith(copy.submittedToast, {
        description: copy.submittedToastDescription(address),
      }),
    );
    expect(copy.submittedToastDescription(address)).toContain(address);
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(input).toBeEnabled();
    // Paused sending is the board's own state; the toast is the same.
    expect(screen.getByRole('heading', { name: copy.title })).toBeVisible();
    expect(
      screen.getByRole('button', { name: copy.submitLabel }),
    ).toBeEnabled();
    expect(toastActionError).not.toHaveBeenCalled();
  });

  it('reports a failed request in a toast and keeps the address', async () => {
    const { input } = renderForm(vi.fn().mockRejectedValue(new Error('down')));
    submit();

    await waitFor(() => expect(toastActionError).toHaveBeenCalled());
    expect(toastActionSuccess).not.toHaveBeenCalled();
    expect(input).toHaveValue(address);
    expect(input).toBeEnabled();
  });

  it('keeps a refused domain under the field, not in a toast', async () => {
    const { input } = renderForm(
      vi.fn().mockResolvedValue({
        status: 'email_domain_undeliverable',
        suggestion: null,
      }),
    );
    submit();

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveValue(address);
    expect(toastActionSuccess).not.toHaveBeenCalled();
    expect(toastActionError).not.toHaveBeenCalled();
  });
});
