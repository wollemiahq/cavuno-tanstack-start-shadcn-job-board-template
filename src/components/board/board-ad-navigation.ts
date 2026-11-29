/**
 * Derive a policy-safe AdSense navigation key from the committed route.
 *
 * Includes `pathname` plus genuine content-changing query parameters
 * (pagination, search, and filters) so SPA navigations between full views
 * (e.g. job detail → similar job, blog post → next post, page 1 → page 2)
 * mount a fresh ad unit.
 *
 * Explicitly ignores in-page selection state (`selectedJob`, `tab`, etc.) and
 * marketing/tracking parameters (`utm_*`, `fbclid`, `gclid`, …) so clicking
 * between rows in a master–detail split pane never triggers programmatic ad
 * refreshes.
 */
const CONTENT_QUERY_KEYS = [
  'category',
  'employmentType',
  'experienceLevel',
  'location',
  'market',
  'page',
  'place',
  'q',
  'query',
  'remote',
  'skill',
  'sort',
  'tag',
  'workplace',
] as const;

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname || '/';
}

export function toAdNavigationKey(pathname: string, searchStr = ''): string {
  const path = normalizePathname(pathname);
  if (!searchStr) return path;
  const input = new URLSearchParams(searchStr);
  const params = new URLSearchParams();
  for (const key of CONTENT_QUERY_KEYS) {
    const values = input
      .getAll(key)
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
      .sort();
    for (const value of values) {
      params.append(key, value);
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}
