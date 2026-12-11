/** 1200×630 company share card rendered in the Cloudflare Worker via Takumi WASM. */
import { createFileRoute } from '@tanstack/react-router';

import { getBoard } from '../lib/board';
import { rethrowBoardApiShed } from '../lib/board-api-shed.server';
import { readBoardContext } from '../lib/board-context-cache';
import { buildCompanyOgHtml } from '../lib/company-og';
import { loadOgFont, ogFontStack } from '../lib/og-font';
import {
  ogRetrieveFailureResponse,
  ogUnavailableResponse,
} from '../lib/og-http';
import { ogImageSrc } from '../lib/og-image';
import { ogSubsetText, truncateOgTitle } from '../lib/og-text';
import { readPublicOrigin } from '../lib/public-origin';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

import { initialsOf } from '@/lib/initials';

export const Route = createFileRoute('/companies/$companySlug/og')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        let company;
        try {
          company = await getBoard().companies.retrieve(params.companySlug);
        } catch (error) {
          rethrowBoardApiShed(error);
          return ogRetrieveFailureResponse(
            error instanceof Error ? error : new Error(String(error)),
          );
        }

        try {
          return await renderCompanyOg(company);
        } catch (error) {
          rethrowBoardApiShed(error);
          console.error('[og] company card render failed', error);
          return ogUnavailableResponse();
        }
      },
    },
  },
});

type Company = Awaited<
  ReturnType<ReturnType<typeof getBoard>['companies']['retrieve']>
>;

async function renderCompanyOg(company: Company): Promise<Response> {
  const logoSrc = ogImageSrc(company.logoUrl);
  const [{ language, name: boardName }, origin] = await Promise.all([
    readBoardContext(),
    readPublicOrigin(),
  ]);
  const hostname = new URL(origin).hostname;
  const localeOpt = isLocale(language) ? { locale: language } : undefined;
  const initials = initialsOf(company.name) ?? initialsOf(boardName) ?? '';
  const openCount = company.publishedJobCount ?? 0;
  const metaParts: string[] = [];
  if (openCount > 0) {
    metaParts.push(
      m.companyDetail_openJobsCount(
        {
          count: openCount,
          countLabel: new Intl.NumberFormat(language).format(openCount),
        },
        localeOpt,
      ),
    );
  }
  for (const market of company.markets.slice(0, 2)) {
    if (market.displayName) metaParts.push(market.displayName);
  }

  const text = ogSubsetText(
    [
      truncateOgTitle(company.name, 70),
      company.summary ? truncateOgTitle(company.summary, 130) : '',
      initials,
      boardName,
      hostname,
      ...metaParts,
    ],
    ['…'],
  );
  const [font, logo] = await Promise.all([
    loadOgFont(text, undefined, language),
    logoSrc,
  ]);

  const html = buildCompanyOgHtml({
    companyName: company.name,
    initials,
    summary: company.summary,
    metaParts,
    boardName,
    hostname,
    logo,
    fontFamily: ogFontStack(font),
  });

  const { renderOgPng } = await import('../lib/og-render');
  return renderOgPng(html, font);
}
