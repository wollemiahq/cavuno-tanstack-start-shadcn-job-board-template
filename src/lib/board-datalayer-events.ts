/**
 * Standard Cavuno board conversion events for `window.dataLayer` (GTM).
 * Field names match hosted boards so operator GTM containers port unchanged.
 */

import { canonicalPathname, localizePath } from './localized-path';
import { MAGIC_LINK_BROWSER_BINDING_PARAM } from './magic-link-intent';
import { OAUTH_BROWSER_BINDING_PARAM } from './oauth-browser-binding';
import { safeRedirectPath } from './safe-redirect-path';

export const CAVUNO_AUTH_PARAM = 'cavuno_auth';
export const CAVUNO_AUTH_METHOD_PARAM = 'cavuno_auth_method';
/** `sign_up` only: whether the new account is a candidate or an employer. */
export const CAVUNO_AUTH_ACCOUNT_TYPE_PARAM = 'cavuno_auth_account_type';
/** Staged on returnTo during OAuth/magic-link for rollout compatibility only. */
export const CAVUNO_AUTH_INTENT_PARAM = 'cavuno_auth_intent';
/** Staged on returnTo during OAuth so the completion redirect knows the provider. */
export const CAVUNO_OAUTH_PROVIDER_PARAM = 'cavuno_oauth_provider';
/** Every conversion marker a landing page strips once it has read them. */
export const AUTH_CONVERSION_PARAMS = [
  CAVUNO_AUTH_PARAM,
  CAVUNO_AUTH_METHOD_PARAM,
  CAVUNO_AUTH_ACCOUNT_TYPE_PARAM,
  CAVUNO_AUTH_INTENT_PARAM,
  CAVUNO_OAUTH_PROVIDER_PARAM,
] as const;

export type BoardAuthMethod = 'password' | 'google' | 'linkedin' | 'magic_link';
export type BoardAuthEvent = 'sign_up' | 'login';
export type BoardAccountType = 'candidate' | 'employer';

export type BoardConversionEvent =
  | 'sign_up'
  | 'login'
  | 'apply_click'
  | 'apply_submit'
  | 'job_alert_subscribe';

export type BoardApplyType = 'external' | 'native';

export interface SignUpDataLayerEvent {
  event: 'sign_up';
  method: BoardAuthMethod;
  board_slug: string;
  account_type?: BoardAccountType;
}

export interface LoginDataLayerEvent {
  event: 'login';
  method: BoardAuthMethod;
  board_slug: string;
}

export interface ApplyClickDataLayerEvent {
  event: 'apply_click';
  job_id: string;
  job_slug: string;
  company_slug: string;
  apply_type: BoardApplyType;
  board_slug: string;
}

export interface ApplySubmitDataLayerEvent {
  event: 'apply_submit';
  job_id: string;
  application_id: string;
  job_slug: string;
  company_slug: string;
  board_slug: string;
}

export interface JobAlertSubscribeDataLayerEvent {
  event: 'job_alert_subscribe';
  board_slug: string;
  source: string;
  job_id?: string;
  job_slug?: string;
}

export type BoardDataLayerEvent =
  | SignUpDataLayerEvent
  | LoginDataLayerEvent
  | ApplyClickDataLayerEvent
  | ApplySubmitDataLayerEvent
  | JobAlertSubscribeDataLayerEvent;

const BOARD_AUTH_METHODS: ReadonlySet<string> = new Set([
  'password',
  'google',
  'linkedin',
  'magic_link',
]);

function isBoardAuthMethod(value: string): value is BoardAuthMethod {
  return BOARD_AUTH_METHODS.has(value);
}

function isBoardAccountType(
  value: string | null | undefined,
): value is BoardAccountType {
  return value === 'candidate' || value === 'employer';
}

function ensureDataLayer(): unknown[] {
  // SAFETY: GTM attaches an optional dataLayer array to window; we create it
  // when missing and only push typed BoardDataLayerEvent values onto it.
  const layer = window as typeof window & { dataLayer?: unknown[] };
  layer.dataLayer = layer.dataLayer ?? [];
  return layer.dataLayer;
}

/** Push one standard conversion event to `window.dataLayer` (always, even before GTM loads). */
export function pushBoardDataLayerEvent(event: BoardDataLayerEvent): void {
  if (import.meta.env.SSR) return;
  ensureDataLayer().push(event);
}

/**
 * GA4 ecommerce `purchase` for a paid job post. Not part of the Meta /
 * LinkedIn conversion map: GTM routes it to GA4 (and anything else).
 */
export interface PurchaseDataLayerEvent {
  event: 'purchase';
  board_slug: string;
  ecommerce: {
    /** The Stripe Checkout Session id, so GA4 drops a repeat. */
    transaction_id: string;
    /** In the currency's normal units (49 for $49), not Stripe's minor units. */
    value: number;
    /** Uppercase ISO 4217, as GA4 expects. */
    currency: string;
    items: Array<{
      item_id: string;
      item_name: string;
      item_category: 'job_post';
      price: number;
      quantity: 1;
    }>;
  };
}

const PURCHASE_SENT_PREFIX = 'cavuno_purchase_sent:';

/**
 * Push a `purchase` once per transaction in this browser. GA4 already
 * dedupes on `transaction_id`, but tags GTM fans out to (Meta, Ads) do not,
 * and a reload or a revisited confirmation page would push it again.
 * Returns whether it pushed.
 */
export function pushPurchaseDataLayerEvent(
  event: PurchaseDataLayerEvent,
): boolean {
  if (import.meta.env.SSR) return false;
  const key = `${PURCHASE_SENT_PREFIX}${event.ecommerce.transaction_id}`;
  try {
    if (window.localStorage.getItem(key)) return false;
    window.localStorage.setItem(key, '1');
  } catch {
    // Storage blocked: GA4's own transaction_id dedupe still applies.
  }
  const layer = ensureDataLayer();
  // Google's guidance: clear the previous ecommerce object before a new one,
  // or GTM merges stale items into this event.
  layer.push({ ecommerce: null });
  layer.push(event);
  return true;
}

export function appendAuthConversionQuery(
  href: string,
  event: BoardAuthEvent,
  method: BoardAuthMethod,
  accountType?: BoardAccountType | null,
): string {
  const url = new URL(safeRedirectPath(href), 'https://example.com');
  url.searchParams.set(CAVUNO_AUTH_PARAM, event);
  url.searchParams.set(CAVUNO_AUTH_METHOD_PARAM, method);
  // A login can be into an account that is both; only sign_up says which.
  if (event === 'sign_up' && accountType) {
    url.searchParams.set(CAVUNO_AUTH_ACCOUNT_TYPE_PARAM, accountType);
  } else {
    url.searchParams.delete(CAVUNO_AUTH_ACCOUNT_TYPE_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function appendAuthIntentQuery(
  href: string,
  intent: BoardAuthEvent,
): string {
  const url = new URL(safeRedirectPath(href), 'https://example.com');
  url.searchParams.set(CAVUNO_AUTH_INTENT_PARAM, intent);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function appendOAuthProviderHint(
  href: string,
  provider: 'google' | 'linkedin',
): string {
  const url = new URL(safeRedirectPath(href), 'https://example.com');
  url.searchParams.set(CAVUNO_OAUTH_PROVIDER_PARAM, provider);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function parseAuthConversionSearchParams(search: URLSearchParams): {
  event: BoardAuthEvent;
  method: BoardAuthMethod;
  accountType?: BoardAccountType;
} | null {
  const event = search.get(CAVUNO_AUTH_PARAM);
  const method = search.get(CAVUNO_AUTH_METHOD_PARAM);
  if (event !== 'sign_up' && event !== 'login') return null;
  if (!method || !isBoardAuthMethod(method)) return null;
  // An unknown account type is dropped, not a reason to lose the conversion.
  const accountType = search.get(CAVUNO_AUTH_ACCOUNT_TYPE_PARAM);
  return event === 'sign_up' && isBoardAccountType(accountType)
    ? { event, method, accountType }
    : { event, method };
}

export type AuthConversionSearch = {
  cavuno_auth: BoardAuthEvent;
  cavuno_auth_method: BoardAuthMethod;
  cavuno_auth_account_type?: BoardAccountType;
};

export type AuthConversionSearchInput =
  | URLSearchParams
  | AuthConversionSearch
  | Partial<AuthConversionSearch>
  | string
  | undefined;

function toAuthConversionSearchParams(
  search: AuthConversionSearchInput,
): URLSearchParams {
  if (!search) return new URLSearchParams();
  if (search instanceof URLSearchParams) return search;
  if (search.constructor === Object) {
    const params = new URLSearchParams();
    // SAFETY: Object constructor selects the auth-object union members.
    const auth = search as AuthConversionSearch | Partial<AuthConversionSearch>;
    if ('cavuno_auth' in auth && auth.cavuno_auth) {
      params.set(CAVUNO_AUTH_PARAM, auth.cavuno_auth);
    }
    if ('cavuno_auth_method' in auth && auth.cavuno_auth_method) {
      params.set(CAVUNO_AUTH_METHOD_PARAM, auth.cavuno_auth_method);
    }
    if ('cavuno_auth_account_type' in auth && auth.cavuno_auth_account_type) {
      params.set(CAVUNO_AUTH_ACCOUNT_TYPE_PARAM, auth.cavuno_auth_account_type);
    }
    return params;
  }
  // SAFETY: remaining union members are string query/href values after
  // URLSearchParams and auth-object narrowing.
  const raw = search as string;
  if (raw.includes('://') || raw.startsWith('/') || raw.startsWith('?')) {
    try {
      return new URL(raw, 'https://example.com').searchParams;
    } catch {
      return new URLSearchParams();
    }
  }
  return new URLSearchParams(raw);
}

/** Both conversion keys, or neither. Partial pairs are dropped. */
export function pickAuthConversionSearch(
  search: AuthConversionSearchInput,
): AuthConversionSearch | Record<string, never> {
  const parsed = parseAuthConversionSearchParams(
    toAuthConversionSearchParams(search),
  );
  if (!parsed) return {};
  const picked: AuthConversionSearch = {
    cavuno_auth: parsed.event,
    cavuno_auth_method: parsed.method,
  };
  if (parsed.accountType) picked.cavuno_auth_account_type = parsed.accountType;
  return picked;
}

export function mergeAuthConversionSearch(
  base: { returnTo: string },
  incoming: AuthConversionSearchInput,
): { returnTo: string } & Partial<AuthConversionSearch> {
  return { returnTo: base.returnTo, ...pickAuthConversionSearch(incoming) };
}

export type LocationAuthSearch = {
  searchStr?: string;
  href?: string;
};

export function incomingAuthSearch(
  location?: LocationAuthSearch | null,
): string | undefined {
  if (!location) return undefined;
  return location.searchStr ?? location.href;
}

function isEmployerReturnPath(pathname: string) {
  const canonical = canonicalPathname(pathname);
  return (
    canonical.startsWith('/employers') ||
    canonical.startsWith('/account/connect')
  );
}

/** Resolve OAuth/magic-link completion into a destination with conversion params. */
export function resolvePostAuthConversionRedirect(
  returnTo: string,
  input: {
    isNewUser: boolean;
    fallbackMethod: BoardAuthMethod;
    /** The account's role from the exchange; inferred from `returnTo` when absent. */
    accountType?: BoardAccountType | null;
  },
): string {
  const url = new URL(safeRedirectPath(returnTo), 'https://example.com');
  const provider = url.searchParams.get(CAVUNO_OAUTH_PROVIDER_PARAM);
  url.searchParams.delete(CAVUNO_AUTH_INTENT_PARAM);
  url.searchParams.delete(CAVUNO_OAUTH_PROVIDER_PARAM);
  url.searchParams.delete(OAUTH_BROWSER_BINDING_PARAM);
  url.searchParams.delete(MAGIC_LINK_BROWSER_BINDING_PARAM);
  const event: BoardAuthEvent = input.isNewUser ? 'sign_up' : 'login';
  const method: BoardAuthMethod =
    input.fallbackMethod === 'magic_link'
      ? 'magic_link'
      : provider === 'linkedin'
        ? 'linkedin'
        : provider === 'google'
          ? 'google'
          : input.fallbackMethod;
  const destination = `${url.pathname}${url.search}${url.hash}`;
  const employerReturn = isEmployerReturnPath(url.pathname);
  const accountType: BoardAccountType =
    input.accountType ?? (employerReturn ? 'employer' : 'candidate');
  if (event === 'sign_up' && !employerReturn) {
    const search = new URLSearchParams({
      returnTo: localizePath(destination),
    });
    return appendAuthConversionQuery(
      `${localizePath('/auth/verify-email-required')}?${search}`,
      'sign_up',
      method,
      accountType,
    );
  }
  return appendAuthConversionQuery(destination, event, method, accountType);
}

export function stripAuthConversionSearchParams(
  search: URLSearchParams,
): string {
  const next = new URLSearchParams(search);
  for (const key of AUTH_CONVERSION_PARAMS) next.delete(key);
  const serialized = next.toString();
  return serialized ? `?${serialized}` : '';
}
