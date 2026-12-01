import { m } from '../paraglide/messages';

/**
 * Newsletter sign-up copy. Both consent texts name the board: one is sent as
 * `consentText`, and the API refuses wording without the board's name.
 */
export function newsletterCopy(boardName: string) {
  return {
    title: m.newsletter_title(),
    /** The visible line under a heading, sent as `consentText`. */
    consentText: m.newsletter_consentText({ boardName }),
    /**
     * Sent as `consentText` from the blog index, which shows no consent line.
     * The record is the page's own words, in order: the board name in the
     * header, the page title and description, and the button pressed.
     */
    indexConsentText: `${boardName} ${m.blogIndex_title()}: ${m.blogIndex_subtitleText()} [${m.newsletter_submitLabel()}]`,
    emailLabel: m.newsletter_emailLabel(),
    emailPlaceholder: m.newsletter_emailPlaceholder(),
    submitLabel: m.newsletter_submitLabel(),
    subscribingLabel: m.newsletter_subscribingLabel(),
    /** The success toast's title and description. */
    submittedToast: m.newsletter_submittedToast(),
    submittedToastDescription: (email: string) =>
      m.newsletter_submittedToastDescription({ email }),
  };
}
