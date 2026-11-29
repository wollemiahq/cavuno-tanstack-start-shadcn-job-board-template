'use client';

/**
 * Newsletter sign-up for the board's own email (`board.subscribe`), with
 * double opt-in: a pill-shaped email field with the Subscribe button inside
 * it. Pressing Subscribe is the consent.
 *
 * Two layouts:
 * - `stacked` (article sidebar card, footer): the placement's heading, one
 *   muted line saying what the person gets (sent as `consentText`, so it
 *   names the board), then the field. After a sign-up the whole block,
 *   heading included, becomes the confirmation, with the address on its own
 *   line.
 * - `inline` (blog index hero): just the field; the page introduces it, so
 *   `consentText` is a plain record of what happened that still names the
 *   board. After a sign-up a one-line confirmation takes the field's place
 *   at about the same height, so the content under it doesn't jump.
 *
 * Both confirmations offer "Use a different email", which brings the empty
 * form back. Each placement passes its own `source` (such as `blog-index`),
 * which shows as the person's Source in the board's dashboard. The form also
 * sends the browser's time zone, the page language and URL, and a hidden
 * `website` honeypot people leave empty.
 *
 * Wiring: `onSubscribe` forwards the input to `board.subscribe` (the
 * `subscribeNewsletter` server function) and resolves with `submitted`, or
 * with `email_domain_undeliverable` and the API's correction. The
 * confirmation reads the same whatever the address's state; `sendingPaused`
 * is the board's operational state and is not shown to visitors.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { CircleCheckIcon } from 'lucide-react';

import {
  EmailSuggestionHint,
  useEmailSuggestion,
} from '@/components/email-suggestion-hint';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { newsletterCopy } from '@/copy-groups/newsletter';
import { cn } from '@/lib/utils';
import type { BoardSubscribeInput } from '@cavuno/board';

type Status = 'idle' | 'pending' | 'submitted' | 'error' | 'undeliverable';

export type NewsletterSubscribeResult =
  | { status: 'submitted'; sendingPaused: boolean }
  | { status: 'email_domain_undeliverable'; suggestion?: string | null };

const EMAIL_SLOT = '\u0000';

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
   * `stacked` only. Renders the placement's heading for the given text: the
   * form's title before a sign-up, "Check your inbox" after. Without it a
   * plain heading is used.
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
  const emailInvalid = status === 'error' || status === 'undeliverable';
  const done = status === 'submitted';
  const renderHeading =
    heading ??
    ((text: string) => (
      <h2 className="text-foreground font-semibold">{text}</h2>
    ));

  // The form and the confirmation replace each other, so focus follows:
  // to the confirmation after a sign-up, back to the field after "Use a
  // different email".
  const confirmationRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (done) confirmationRef.current?.focus();
    else if (returning.current) {
      returning.current = false;
      inputRef.current?.focus();
    }
  }, [done]);

  const reset = (
    <Button
      type="button"
      variant="link"
      size="inline"
      onClick={() => {
        returning.current = true;
        setEmail('');
        emailSuggestion.clear();
        setStatus('idle');
      }}
    >
      {copy.resetLabel}
    </Button>
  );

  if (done && inline) {
    const [before, after] = copy.indexConfirmText(EMAIL_SLOT).split(EMAIL_SLOT);
    return (
      <div
        ref={confirmationRef}
        role="status"
        tabIndex={-1}
        className={cn(
          'flex min-h-11 w-full max-w-2xl items-center gap-2.5 text-sm outline-none',
          className,
        )}
      >
        <CircleCheckIcon
          aria-hidden="true"
          className="text-primary size-5 shrink-0"
        />
        <p className="text-foreground min-w-0 break-words">
          {before}
          <strong className="font-semibold">{email}</strong>
          {after} {reset}
        </p>
      </div>
    );
  }

  if (done) {
    return (
      <div
        ref={confirmationRef}
        role="status"
        tabIndex={-1}
        className={cn(
          'flex w-full max-w-md flex-col items-start gap-1 outline-none',
          className,
        )}
      >
        {renderHeading(copy.confirmTitle)}
        <p className="text-muted-foreground text-sm">{copy.confirmText}</p>
        <p className="text-foreground w-full text-sm font-medium break-words">
          {email}
        </p>
        <div className="-ms-1 pt-1">{reset}</div>
      </div>
    );
  }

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
            setStatus('submitted');
          } catch {
            setStatus('error');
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
              ref={inputRef}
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
                if (!pending && status !== 'idle') setStatus('idle');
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
          {status === 'error' ? <FieldError>{copy.error}</FieldError> : null}
        </Field>
      </form>
    </div>
  );
}
