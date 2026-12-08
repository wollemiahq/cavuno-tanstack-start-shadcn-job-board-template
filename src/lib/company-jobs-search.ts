/**
 * Return-trip search on `/employers/companies/$slug` — Stripe success lands
 * with `checkout_success=1&job_id=…&session_id=…`, and the posting form adds `posted=1`
 * after a same-origin save so the list can point at the new row. A board that
 * requires job approval holds the post as a draft instead of publishing it,
 * which arrives as `posted=1&review=1`: the same new row, but awaiting the
 * operator's review rather than live. Accepting a company member invite lands
 * here with `joined=1`, which greets the new member once.
 */
import { searchString, type UrlSearchInput } from './pagination';

export type CompanyJobsSearch = {
  checkout_success?: '1';
  posted?: '1';
  review?: '1';
  job_id?: string;
  /** Stripe's Checkout Session id on a paid return, for the `purchase` event. */
  session_id?: string;
  joined?: '1';
  clientCompanyId?: string;
};

function flagEnabled(value: UrlSearchInput[string]): boolean {
  return value === '1' || value === 1 || value === true;
}

export function parseCompanyJobsSearch(
  search: UrlSearchInput,
): CompanyJobsSearch {
  const jobId = searchString(search.job_id);
  const clientCompanyId = searchString(search.clientCompanyId);
  const result: CompanyJobsSearch = {};
  if (flagEnabled(search.checkout_success)) result.checkout_success = '1';
  if (flagEnabled(search.posted)) result.posted = '1';
  if (flagEnabled(search.review)) result.review = '1';
  if (jobId) result.job_id = jobId;
  const sessionId = searchString(search.session_id);
  if (sessionId) result.session_id = sessionId;
  if (flagEnabled(search.joined)) result.joined = '1';
  if (clientCompanyId) result.clientCompanyId = clientCompanyId;
  return result;
}
