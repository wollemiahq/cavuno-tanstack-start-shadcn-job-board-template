import { useCallback } from 'react';

import { getRouteApi, useNavigate } from '@tanstack/react-router';

import { getCompanySearchLabels } from '@/board/company-search-labels';
import { toCompanyCardVM } from '@/board/company-view-model';
import { profileLayoutFields } from '@/board/custom-field-display';
import { CompanySearchPage } from '@/components/board/company-search-page';
import { breadcrumbsCopy } from '@/copy-groups/breadcrumbs';
import { jobDetailCopy } from '@/copy-groups/job-detail';
import { useDesktopMedia } from '@/hooks/use-desktop-media';
import {
  includeSelectedCompanyMarket,
  type CompaniesSearch,
  type CompanyMarketOption,
} from '@/lib/companies-search';
import {
  resolveCustomFieldFilters,
  withCustomFieldFilters,
  type CustomFieldSearch,
  type CustomFilterField,
} from '@/lib/custom-field-filters';
import { pageSearchValue, type UrlSearchInput } from '@/lib/pagination';
import { getLocale } from '@/paraglide/runtime';
import { SelectedCompanyDetail } from '@/routes/-selected-company-detail';
import {
  prefetchSelectedCompany,
  useSelectedCompany,
} from '@/routes/-use-selected-company';
import type { PublicCompany } from '@cavuno/board';

const rootApi = getRouteApi('__root__');

type LooseNavigate = (options: {
  to?: string;
  params?: Record<string, string>;
  search?: (previous: UrlSearchInput) => UrlSearchInput;
  replace?: boolean;
  resetScroll?: boolean;
}) => void;

export type CompaniesPageData = {
  data: PublicCompany[];
  count?: number;
};

export function ProgrammaticCompaniesView({
  heading,
  page,
  pageSize,
  markets,
  market,
  search,
  searchUnavailable,
  customFilters,
}: {
  heading: string;
  page: CompaniesPageData;
  pageSize: number;
  markets: CompanyMarketOption[];
  market?: CompanyMarketOption;
  search: CompaniesSearch;
  searchUnavailable?: boolean;
  /** Public company profile fields for the sheet, and the URL's `cf.*`. */
  customFilters?: { fields: CustomFilterField[]; search: CustomFieldSearch };
}) {
  const { board } = rootApi.useLoaderData();
  const routeNavigate = useNavigate();
  // SAFETY: This component only uses stable search-object updates supported by
  // TanStack navigate; route-specific typing is erased at this shared view seam.
  const navigate = routeNavigate as LooseNavigate;
  const copy = {
    breadcrumbs: breadcrumbsCopy(),
    jobDetail: jobDetailCopy(),
  };
  const isDesktop = useDesktopMedia();
  const marketOptions = includeSelectedCompanyMarket(markets, market);
  // Mirror useSearchSelection's desktop default (first visible company)
  // immediately so detail RPCs start on the first desktop commit instead of
  // waiting for useSearchSelection's async router replace navigation.
  const selectedCard =
    (search.selectedCompany
      ? page.data.find((company) => company.slug === search.selectedCompany)
      : undefined) ?? (isDesktop ? page.data[0] : undefined);
  const selectedCompany = useSelectedCompany(selectedCard?.slug, undefined, {
    hasSalaries: (selectedCard?.salarySampleCount ?? 0) > 0,
  });
  const onResultPrefetch = useCallback(
    (companySlug: string) => {
      const card = page.data.find((company) => company.slug === companySlug);
      prefetchSelectedCompany({
        companySlug,
        hasSalaries: card ? (card.salarySampleCount ?? 0) > 0 : undefined,
      });
    },
    [page.data],
  );

  const companyLabels = getCompanySearchLabels();

  return (
    <CompanySearchPage
      ads={board.ads}
      companies={page.data.map((company) =>
        toCompanyCardVM(company, companyLabels),
      )}
      count={page.count ?? page.data.length}
      page={search.page ?? 1}
      pageSize={pageSize}
      heading={heading}
      breadcrumb={
        market
          ? {
              ariaLabel: copy.jobDetail.breadcrumbAriaLabel,
              items: [
                { name: copy.breadcrumbs.companies, href: '/companies' },
                { name: heading },
              ],
            }
          : undefined
      }
      query={search.query}
      searchUnavailable={searchUnavailable}
      markets={marketOptions}
      customFilters={
        customFilters
          ? {
              fields: customFilters.fields,
              active: resolveCustomFieldFilters(
                customFilters.fields,
                customFilters.search,
              ),
              onChange: (clauses) =>
                navigate({
                  search: (previous) =>
                    withCustomFieldFilters(
                      {
                        ...previous,
                        page: undefined,
                        selectedCompany: undefined,
                      },
                      clauses,
                    ),
                }),
            }
          : undefined
      }
      onPageChange={(nextPage) =>
        navigate({
          search: (previous) => ({
            ...previous,
            page: pageSearchValue(nextPage),
            selectedCompany: undefined,
          }),
        })
      }
      selectedCompany={search.selectedCompany}
      onSelectedCompanyReplace={(companySlug) =>
        navigate({
          search: (previous) => ({ ...previous, selectedCompany: companySlug }),
          replace: true,
        })
      }
      onSelectedCompanyPush={(companySlug) =>
        navigate({
          search: (previous) => ({ ...previous, selectedCompany: companySlug }),
          resetScroll: false,
        })
      }
      onResultPrefetch={onResultPrefetch}
      detail={
        <SelectedCompanyDetail
          state={selectedCompany}
          language={getLocale()}
          jobForm={board}
          fieldLayout={profileLayoutFields(board.forms?.company)}
        />
      }
    />
  );
}
