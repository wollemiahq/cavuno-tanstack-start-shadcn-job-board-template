/**
 * Salary hub — data + head + breadcrumb JSON-LD come from getSalaryHubPage so
 * `@cavuno/board/seo` stays out of the universal client entry.
 */
import {
  BOARD_PATHS,
  companySalaryPath,
  salaryLocationPath,
  salaryTitlePath,
} from '@cavuno/board/paths';
import { Link, createFileRoute } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { getLocale } from '../paraglide/runtime';
import { getSalaryHubPage } from '../server/salary-pages';
import { SalaryPageLayout } from './-salary-page-layout';
import { SalaryPendingPage } from './-salary-pending-page';

import {
  formatSalaryRange,
  indexableSalaryItems,
  salarySkillLinkPath,
  toSalaryBreadcrumbVM,
  toSalaryRailVM,
} from '@/board/salary-view-model';
import { BoardAdSlot } from '@/components/board/board-ad-slot';
import {
  SalaryEmptyState,
  SalaryRail,
  type RailItem,
} from '@/components/board/salary-sections';
import { jsonLdHeadScripts } from '@/components/json-ld';
import { PageSection } from '@/components/layout/page';
import { buttonVariants } from '@/components/ui/button';
import { breadcrumbsCopy } from '@/copy-groups/breadcrumbs';

const PREVIEW = 9;

export const Route = createFileRoute('/salaries/')({
  staticData: { fullBleed: true, ownsMain: true },
  loader: () => getSalaryHubPage(),
  head: ({ loaderData }) =>
    loaderData
      ? { ...loaderData.head, scripts: jsonLdHeadScripts(loaderData.jsonLd) }
      : {},
  component: SalariesHub,
  pendingComponent: SalaryPendingPage,
});

function SalariesHub() {
  const { companies, titles, skills, locations, skillsIndexIndexable } =
    Route.useLoaderData();
  const crumbs = breadcrumbsCopy();
  const locale = getLocale();

  const companyItems: RailItem[] = indexableSalaryItems(companies)
    .slice(0, PREVIEW)
    .map((x) => ({
      name: x.companyName,
      href: companySalaryPath(x.companySlug),
      range:
        formatSalaryRange(locale, x.avgSalaryMin, x.avgSalaryMax, x.currency) ??
        '',
      jobCount: x.jobCount,
      logoPath: x.logoPath,
    }));
  const titleItems: RailItem[] = indexableSalaryItems(titles)
    .slice(0, PREVIEW)
    .map((x) => ({
      name: x.name,
      href: salaryTitlePath(x.slug),
      range:
        formatSalaryRange(locale, x.avgSalaryMin, x.avgSalaryMax, x.currency) ??
        '',
      jobCount: x.jobCount,
    }));
  const skillItems: RailItem[] = skills.slice(0, PREVIEW).map((x) => ({
    name: x.name,
    href: salarySkillLinkPath(x.slug),
    range:
      formatSalaryRange(locale, x.avgSalaryMin, x.avgSalaryMax, x.currency) ??
      '',
    jobCount: x.jobCount,
  }));
  const locationItems: RailItem[] = indexableSalaryItems(locations)
    .slice(0, PREVIEW)
    .map((x) => ({
      name: x.placeName,
      href: salaryLocationPath(x.placeSlug),
      // Location index items carry no currency — never invent one.
      range:
        formatSalaryRange(locale, x.avgSalaryMin, x.avgSalaryMax, null) ?? '',
      jobCount: x.jobCount,
    }));
  const hasSalaryData =
    companyItems.length +
      titleItems.length +
      skillItems.length +
      locationItems.length >
    0;

  return (
    <SalaryPageLayout
      breadcrumb={toSalaryBreadcrumbVM(
        [
          { name: crumbs.home, href: BOARD_PATHS.home },
          { name: crumbs.salaries },
        ],
        getLocale(),
      )}
      title={crumbs.salaries}
      description={m.salaryHub_subheading()}
    >
      {hasSalaryData ? (
        <>
          <HubSection
            title={crumbs.companies}
            seeAll={BOARD_PATHS.salaryCompanies}
            seeAllLabel={m.salaryHub_seeAllCompaniesLabel()}
            items={companyItems}
          />
          <HubSection
            title={crumbs.titles}
            seeAll={BOARD_PATHS.salaryTitles}
            seeAllLabel={m.salaryHub_seeAllTitlesLabel()}
            items={titleItems}
          />
          {titleItems.length > 0 &&
          (skillItems.length > 0 || locationItems.length > 0) ? (
            <BoardAdSlot
              placement="salaries:hub.mid"
              layout="rectangle"
              media="(min-width: 332px)"
              reserveClassName="hidden min-[332px]:block"
              className="mx-auto"
              lazy
            />
          ) : null}
          <HubSection
            title={crumbs.skills}
            // The skills index is noindexed when no skill page can be
            // indexed (skill salary pages never are), so link it only when
            // it is indexable.
            seeAll={skillsIndexIndexable ? BOARD_PATHS.salarySkills : null}
            seeAllLabel={m.salaryHub_seeAllSkillsLabel()}
            items={skillItems}
          />
          <HubSection
            title={crumbs.locations}
            seeAll={BOARD_PATHS.salaryLocations}
            seeAllLabel={m.salaryHub_seeAllLocationsLabel()}
            items={locationItems}
          />
        </>
      ) : (
        <SalaryEmptyState
          title={crumbs.salaries}
          description={m.salaryHub_emptyDescription()}
        />
      )}
    </SalaryPageLayout>
  );
}

function HubSection({
  title,
  seeAll,
  seeAllLabel,
  items,
}: {
  title: string;
  /** The full list's path; `null` when that page is noindexed, so no link. */
  seeAll: string | null;
  /** Names the list it opens: a bare "See all" tells crawlers nothing. */
  seeAllLabel: string;
  items: RailItem[];
}) {
  if (items.length === 0) return null;
  return (
    <PageSection
      title={title}
      actions={
        seeAll ? (
          <Link
            to={seeAll}
            className={buttonVariants({ variant: 'link', size: 'sm' })}
          >
            {seeAllLabel}
          </Link>
        ) : undefined
      }
    >
      <SalaryRail vm={toSalaryRailVM('', items, getLocale())} />
    </PageSection>
  );
}
