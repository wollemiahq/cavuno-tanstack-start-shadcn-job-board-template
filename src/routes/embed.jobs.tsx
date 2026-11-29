/**
 * Embeddable jobs widget — the headless equivalent of the hosted board's
 * `/embed/jobs`. A compact, **noindex** card list a board owner drops into a
 * third-party site via an iframe. Reads `board.embed.jobs()` (UNGATED — the
 * candidate paywall never applies here) and shows the "Powered by Cavuno" badge
 * unless the board has whitelabelled it off (`context.showCavunoBranding`).
 *
 * View chrome lives in `./-embed-jobs-view` so this route file exports only
 * `Route` and stays cleanly code-split out of the shared shell.
 */
import { createFileRoute, redirect } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { baseLocale, getLocale } from '../paraglide/runtime';
import { embedJobs, getBoardContext } from '../server/queries';
import { EmbedJobsView, type EmbedSearch } from './-embed-jobs-view';

import { parseCustomEmploymentType } from '@/lib/jobs-search';
import { headTitle } from '@/lib/page-title';
import {
  searchNumber,
  searchString,
  type UrlSearchInput,
} from '@/lib/pagination';
import type {
  EmploymentType,
  PublicJobCard,
  RemoteOption,
  Seniority,
} from '@cavuno/board';

const REMOTE_OPTIONS: readonly RemoteOption[] = ['on_site', 'hybrid', 'remote'];
const EMPLOYMENT_TYPES: readonly EmploymentType[] = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'temporary',
  'volunteer',
  'other',
];
const SENIORITIES: readonly Seniority[] = [
  'entry_level',
  'associate',
  'mid_level',
  'senior',
  'lead',
  'principal',
  'director',
  'executive',
];

function embedRemoteOption(value: UrlSearchInput[string]) {
  const option = searchString(value);
  return REMOTE_OPTIONS.find((candidate) => candidate === option);
}

function embedEmploymentType(value: UrlSearchInput[string]) {
  const type = searchString(value);
  return EMPLOYMENT_TYPES.find((candidate) => candidate === type);
}

function embedSeniority(value: UrlSearchInput[string]) {
  const seniority = searchString(value);
  return SENIORITIES.find((candidate) => candidate === seniority);
}

export const Route = createFileRoute('/embed/jobs')({
  // The embed is a third-party iframe fragment with no locale identity —
  // /fr/embed/jobs would leak the visiting operator's chrome locale into
  // someone else's site. Canonical URL only.
  beforeLoad: () => {
    if (getLocale() !== baseLocale) {
      throw redirect({ href: '/embed/jobs', replace: true });
    }
  },
  validateSearch: (search: UrlSearchInput): EmbedSearch => ({
    // The hosted embed widget's keyword URL param is `query` (it maps to the
    // API's `q`); accept it so an existing `<iframe …?query=…>` is a faithful
    // drop-in, falling back to the starter's own `q`.
    q: searchString(search.query) ?? searchString(search.q),
    remoteOption: embedRemoteOption(search.remoteOption),
    employmentType: embedEmploymentType(search.employmentType),
    customEmploymentType: parseCustomEmploymentType(
      search.customEmploymentType,
    ),
    seniority: embedSeniority(search.seniority),
    location: searchString(search.location),
    limit: searchNumber(search.limit),
    cursor: searchString(search.cursor),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [page, context] = await Promise.all([
      embedJobs({
        data: {
          q: deps.q,
          remoteOption: deps.remoteOption ? [deps.remoteOption] : undefined,
          employmentType: deps.employmentType
            ? [deps.employmentType]
            : undefined,
          customEmploymentType: deps.customEmploymentType
            ? [deps.customEmploymentType]
            : undefined,
          seniority: deps.seniority ? [deps.seniority] : undefined,
          location: deps.location,
          limit: deps.limit,
          cursor: deps.cursor,
        },
      }),
      getBoardContext(),
    ]);
    return {
      page,
      showCavunoBranding: context.showCavunoBranding,
      boardName: context.name,
      logoUrl: context.logoUrl ?? null,
      jobForm: context,
    };
  },
  // The embed widget is a fragment meant to be iframed — never indexed (parity
  // with the hosted `(embed)` layout's `robots: { index: false }`).
  head: ({ loaderData }) => ({
    meta: [
      // One key, both cases: the seam drops the suffix by itself when the
      // board name is unresolvable, so the old `…_metaTitleFallback` twin
      // is gone.
      { title: headTitle(loaderData?.boardName, m.embedJobs_metaTitle()) },
      ...(loaderData
        ? [
            {
              name: 'description',
              content: m.embedJobs_metaDescription({
                boardName: loaderData.boardName,
              }),
            },
          ]
        : []),
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: EmbedJobsPage,
});

function EmbedJobsPage() {
  const { page, showCavunoBranding, boardName, logoUrl, jobForm } =
    Route.useLoaderData();
  const search = Route.useSearch();
  return (
    <EmbedJobsView
      // SAFETY: `embedJobs` returns the public list endpoint payload used by
      // this view; the view reads only `data` cards and optional `count`.
      page={page as { data: PublicJobCard[]; count?: number }}
      showCavunoBranding={showCavunoBranding}
      boardName={boardName}
      logoUrl={logoUrl}
      search={search}
      jobForm={jobForm}
    />
  );
}
