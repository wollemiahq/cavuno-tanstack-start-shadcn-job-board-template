/** Shared server renderer for salary OG image routes (company, title, skill, location). */
import { formatSalaryStatRange } from '@cavuno/board/seo';

import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';
import { rethrowBoardApiShed } from './board-api-shed.server';
import { readBoardContext } from './board-context-cache';
import { initialsOf } from './initials';
import { loadOgFont, ogFontStack } from './og-font';
import { ogRetrieveFailureResponse, ogUnavailableResponse } from './og-http';
import { ogImageSrc } from './og-image';
import { OG_META_SEPARATOR, ogSubsetText, truncateOgTitle } from './og-text';
import { readPublicOrigin } from './public-origin';
import { buildSalaryOgHtml } from './salary-og';

export interface SalaryOgInput {
  title: string;
  overallSalary: {
    avgMin: number;
    avgMax: number;
    jobCount: number;
  } | null;
  currency: string | null;
  logoUrl?: string | null;
  logoFallbackName?: string;
}

export async function serveSalaryOg(
  load: (language: string) => Promise<SalaryOgInput>,
): Promise<Response> {
  let context: Awaited<ReturnType<typeof readBoardContext>>;
  let origin: string;
  let data: SalaryOgInput;
  try {
    [context, origin] = await Promise.all([
      readBoardContext(),
      readPublicOrigin(),
    ]);
    data = await load(context.language);
  } catch (error) {
    rethrowBoardApiShed(error);
    return ogRetrieveFailureResponse(
      error instanceof Error ? error : new Error(String(error)),
    );
  }

  try {
    const localeOpt = isLocale(context.language)
      ? { locale: context.language }
      : undefined;
    const hostname = new URL(origin).hostname;
    const sectionLabel = m.breadcrumbs_salaries({}, localeOpt);
    const range = data.overallSalary
      ? formatSalaryStatRange(
          context.language,
          data.overallSalary.avgMin,
          data.overallSalary.avgMax,
          data.currency,
        )
      : null;
    const detail =
      data.overallSalary && data.overallSalary.jobCount > 0
        ? m.salaryFaq_jobCount(
            {
              jobCount: data.overallSalary.jobCount,
              jobCountLabel: new Intl.NumberFormat(context.language).format(
                data.overallSalary.jobCount,
              ),
            },
            localeOpt,
          )
        : null;
    const rawLogo = data.logoUrl !== undefined ? data.logoUrl : context.logoUrl;
    const logoSrc = ogImageSrc(rawLogo);
    const initials =
      initialsOf(data.logoFallbackName ?? context.name) ??
      initialsOf(context.name) ??
      '';

    const text = ogSubsetText(
      [
        context.name,
        sectionLabel,
        truncateOgTitle(data.title, 70),
        range,
        detail,
        initials,
        hostname,
      ],
      [OG_META_SEPARATOR, '…'],
    );
    const [font, logo] = await Promise.all([
      loadOgFont(text, undefined, context.language),
      logoSrc,
    ]);

    const html = buildSalaryOgHtml({
      boardName: context.name,
      sectionLabel,
      title: data.title,
      range,
      detail,
      hostname,
      logo,
      initials,
      fontFamily: ogFontStack(font),
    });

    const { renderOgPng } = await import('./og-render');
    return renderOgPng(html, font);
  } catch (error) {
    rethrowBoardApiShed(error);
    console.error('[og] salary card render failed', error);
    return ogUnavailableResponse();
  }
}
