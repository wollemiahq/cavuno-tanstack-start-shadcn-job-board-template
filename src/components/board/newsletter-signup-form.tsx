'use client';

/**
 * Newsletter sign-up for the board's own email (`board.subscribe`), with
 * double opt-in: a pill-shaped email field with the Subscribe button inside
 * it. Pressing Subscribe is the consent.
 *
 * Two layouts:
 * - `stacked` (article sidebar card, footer): the placement's heading, one
 *   muted line saying what the person gets (sent as `consentText`, so it
 *   names the board), then the field.
 * - `inline` (blog index hero): just the field; the page introduces it, so
 *   `consentText` records the words the page shows (board name, title,
 *   description and the button).
 *
 * Feedback follows docs/patterns/form-feedback.md: while submitting, the
 * button is disabled with a Spinner; the outcome is a toast
 * (`toastActionSuccess` / `toastActionError`), and the form stays in place
 * with the field cleared, so nothing on the page moves. A refused domain is
 * field validation and shows under the input with its correction.
 *
 * Each placement passes its own `source` (such as `blog-index`), which shows
 * as the person's Source in the board's dashboard. The form also sends the
 * browser's time zone, the page language and URL, and a hidden `website`
 * honeypot people leave empty.
 *
 * Wiring: `onSubscribe` forwards the input to `board.subscribe` (the
 * `subscribeNewsletter` server function) and resolves with `submitted`, or
 * with `email_domain_undeliverable` and the API's correction. The toast reads
 * the same whatever the address's state; `sendingPaused` is the board's
 * operational state and is not shown to visitors.
 */
import { useId, useState, type ReactNode } from 'react';

import {
  EmailSuggestionHint,
  useEmailSuggestion,
} from '@/components/email-suggestion-hint';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { newsletterCopy } from '@/copy-groups/newsletter';
import { toastActionError, toastActionSuccess } from '@/lib/action-toast';
import { cn } from '@/lib/utils';
import type { BoardSubscribeInput } from '@cavuno/board';

type Status = 'idle' | 'pending' | 'undeliverable';

export type NewsletterSubscribeResult =
  | { status: 'submitted'; sendingPaused: boolean }
  | { status: 'email_domain_undeliverable'; suggestion?: string | null };

function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function NewsletterSignupForm({
  boardName,
  source,
  locale,
  onSubscribe,
  variant = 'stacked',
  heading,
  className,
}: {
  /** The board's name from `board.context()`; the consent text names it. */
  boardName: string;
  /** Form label, lowercase letters, digits and hyphens (e.g. `blog-index`). */
  source: string;
  /** The page language, such as `de`. */
  locale: string;
  onSubscribe: (
    input: BoardSubscribeInput,
  ) => Promise<NewsletterSubscribeResult>;
  /** `stacked` in a card or footer column; `inline` in a page's top section. */
  variant?: 'stacked' | 'inline';
  /**
   * `stacked` only. Renders the placement's heading for the form's title.
   * Without it a plain heading is used.
   */
  heading?: (text: string) => ReactNode;
  className?: string;
}) {
  const emailInputId = useId();
  const consentId = useId();
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const emailSuggestion = useEmailSuggestion();
  const copy = newsletterCopy(boardName);
  const inline = variant === 'inline';
  const pending = status === 'pending';
  const emailInvalid = status === 'undeliverable';
  const renderHeading =
    heading ??
    ((text: string) => (
      <h2 className="text-foreground font-semibold">{text}</h2>
    ));

  return (
    <div className={cn('flex w-full max-w-md flex-col gap-3', className)}>
      {inline ? null : (
        <div className="flex flex-col gap-1">
          {renderHeading(copy.title)}
          <p id={consentId} className="text-muted-foreground text-sm">
            {copy.consentText}
          </p>
        </div>
      )}
      <form
        className="flex w-full flex-col text-start"
        onSubmit={async (event) => {
          event.preventDefault();
          setStatus('pending');
          try {
            const result = await onSubscribe({
              email,
              consent: true,
              consentText: inline ? copy.indexConsentText : copy.consentText,
              source,
              website,
              timeZone: browserTimeZone(),
              locale,
              pageUrl: window.location.href,
            });
            if (result.status === 'email_domain_undeliverable') {
              emailSuggestion.refuse(email, result.suggestion);
              setStatus('undeliverable');
              return;
            }
            setEmail('');
            emailSuggestion.clear();
            setStatus('idle');
            void toastActionSuccess(copy.submittedToast, {
              description: copy.submittedToastDescription(email),
            });
          } catch {
            setStatus('idle');
            void toastActionError();
          }
        }}
      >
        {/* Honeypot: people never see or fill it; bots do. */}
        <div aria-hidden="true" className="sr-only">
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>

        <Field data-invalid={emailInvalid}>
          <FieldLabel className="sr-only" htmlFor={emailInputId}>
            {copy.emailLabel}
          </FieldLabel>
          <InputGroup className="h-11 rounded-full ps-2">
            <InputGroupInput
              id={emailInputId}
              type="email"
              name="email"
              inputMode="email"
              autoComplete="email"
              placeholder={copy.emailPlaceholder}
              required
              aria-invalid={emailInvalid}
              aria-describedby={inline ? undefined : consentId}
              value={email}
              disabled={pending}
              onChange={(event) => {
                setEmail(event.target.value);
                emailSuggestion.clear();
                if (status === 'undeliverable') setStatus('idle');
              }}
              onBlur={(event) => emailSuggestion.check(event.target.value)}
            />
            <InputGroupAddon align="inline-end" className="pe-1.5">
              <InputGroupButton
                type="submit"
                variant="default"
                size="sm"
                className="h-8 rounded-full px-4"
                disabled={pending}
              >
                {pending ? <Spinner data-icon="inline-start" /> : null}
                {pending ? copy.subscribingLabel : copy.submitLabel}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {/* Field validation: a refused domain, with its correction. */}
          <EmailSuggestionHint
            suggestion={emailSuggestion.suggestion}
            refusedEmail={
              status === 'undeliverable' ? emailSuggestion.refusedEmail : null
            }
            disabled={pending}
            onAccept={(suggested) => {
              setEmail(suggested);
              emailSuggestion.clear();
              setStatus('idle');
            }}
          />
        </Field>
      </form>
    </div>
  );
}
