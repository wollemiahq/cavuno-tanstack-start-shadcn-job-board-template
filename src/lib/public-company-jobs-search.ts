import {
  pageSearchValue,
  parsePageParam,
  searchString,
  type UrlSearchInput,
} from './pagination';

export interface CompanyJobsSearch {
  q?: string;
  location?: string;
  locationName?: string;
  page?: number;
}

export const COMPANY_JOBS_PAGE_SIZE = 20;

/** The company jobs page's search params, as the route validates them. */
export function parseCompanyJobsSearch(
  search: UrlSearchInput,
): CompanyJobsSearch {
  return {
    q: searchString(search.q),
    location: searchString(search.location),
    locationName: searchString(search.locationName),
    page: pageSearchValue(parsePageParam(search.page)),
  };
}
