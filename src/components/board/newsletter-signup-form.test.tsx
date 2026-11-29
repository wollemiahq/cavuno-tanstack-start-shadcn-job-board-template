// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NewsletterSignupForm } from './newsletter-signup-form';

import { newsletterCopy } from '@/copy-groups/newsletter';

const boardName = 'Northwind Careers';
const copy = newsletterCopy(boardName);
const address = 'reader@example.com';

afterEach(cleanup);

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
const signedUp = () =>
  vi.fn().mockResolvedValue({ status: 'submitted', sendingPaused: true });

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

  it('shows no consent line inline, and still sends a consentText naming the board', () => {
    const onSubscribe = vi.fn(() => new Promise<never>(() => {}));
    renderForm(onSubscribe, { variant: 'inline', source: 'blog-index' });

    expect(screen.queryByText(copy.consentText)).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(copy.indexConsentText).toContain(boardName);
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

  it('turns the whole block, heading included, into a confirmation with the address on its own line', async () => {
    renderForm(signedUp(), { heading: (text) => <h2>{text}</h2> });
    expect(screen.getByRole('heading', { name: copy.title })).toBeVisible();
    submit();

    const heading = await screen.findByRole('heading', {
      name: copy.confirmTitle,
    });
    const status = heading.closest('[role="status"]');
    expect(status).toHaveFocus();
    expect(screen.getByText(copy.confirmText)).toBeVisible();
    expect(screen.getByText(address)).toBeVisible();
    // Paused sending is the board's own state; visitors see the same thing.
    expect(status).toHaveTextContent(
      `${copy.confirmTitle}${copy.confirmText}${address}${copy.resetLabel}`,
    );
    expect(screen.queryByRole('heading', { name: copy.title })).toBeNull();
    expect(screen.queryByRole('textbox', { name: copy.emailLabel })).toBeNull();
    expect(screen.queryByText(copy.consentText)).toBeNull();
  });

  it('confirms inline without a heading, with the address set apart', async () => {
    renderForm(signedUp(), { variant: 'inline' });
    submit();

    const strong = await screen.findByText(address);
    expect(strong.tagName).toBe('STRONG');
    const status = strong.closest('[role="status"]');
    expect(status).toHaveTextContent(copy.indexConfirmText(address));
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('brings the empty form back from "Use a different email"', async () => {
    renderForm(signedUp());
    submit();

    fireEvent.click(
      await screen.findByRole('button', { name: copy.resetLabel }),
    );
    const input = screen.getByRole('textbox', { name: copy.emailLabel });
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('keeps the address and reports a failed request', async () => {
    const { input } = renderForm(vi.fn().mockRejectedValue(new Error('down')));
    submit();

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.error);
    expect(input).toHaveValue(address);
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});
