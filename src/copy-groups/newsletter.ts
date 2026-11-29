import { m } from '../paraglide/messages';

/**
 * Newsletter sign-up copy. Both consent texts name the board: one is sent as
 * `consentText`, and the API refuses wording without the board's name.
 * `indexConfirmText` takes the address as a slot so the form can set it
 * apart.
 */
export function newsletterCopy(boardName: string) {
  return {
    title: m.newsletter_title(),
    /** The visible line under a heading, sent as `consentText`. */
    consentText: m.newsletter_consentText({ boardName }),
    /** Sent as `consentText` where the page itself introduces the form. */
    indexConsentText: m.newsletter_indexConsentText({ boardName }),
    emailLabel: m.newsletter_emailLabel(),
    emailPlaceholder: m.newsletter_emailPlaceholder(),
    submitLabel: m.newsletter_submitLabel(),
    subscribingLabel: m.newsletter_subscribingLabel(),
    confirmTitle: m.newsletter_confirmTitle(),
    /** Followed by the address on its own line. */
    confirmText: m.newsletter_confirmText(),
    indexConfirmText: (email: string) =>
      m.newsletter_indexConfirmText({ email }),
    resetLabel: m.newsletter_resetLabel(),
    error: m.newsletter_error(),
  };
}
