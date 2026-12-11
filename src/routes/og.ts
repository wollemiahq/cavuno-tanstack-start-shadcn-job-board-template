/** 1200×630 default site share card rendered in the Cloudflare Worker via Takumi WASM. */
import { createFileRoute } from '@tanstack/react-router';

import homeCopyTemplates from '../content/migration-home.json';
import { rethrowBoardApiShed } from '../lib/board-api-shed.server';
import { readBoardContext } from '../lib/board-context-cache';
import { loadOgFont, ogFontStack } from '../lib/og-font';
import { ogUnavailableResponse } from '../lib/og-http';
import { ogImageSrc } from '../lib/og-image';
import { ogSubsetText, truncateOgTitle } from '../lib/og-text';
import { readPublicOrigin } from '../lib/public-origin';
import { resolveText } from '../lib/resolve-text';
import { buildSiteOgHtml } from '../lib/site-og';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

import { initialsOf } from '@/lib/initials';

export const Route = createFileRoute('/og')({
  server: {
    handlers: {
      GET: async () => {
        try {
          return await renderSiteOg();
        } catch (error) {
          rethrowBoardApiShed(error);
          // Tenant Workers log to Cloudflare observability; without this line
          // a renderer fault is invisible (see og-render.ts).
          console.error('[og] site card render failed', error);
          return ogUnavailableResponse();
        }
      },
    },
  },
});

async function renderSiteOg(): Promise<Response> {
  const [{ language, name, logoUrl }, origin] = await Promise.all([
    readBoardContext(),
    readPublicOrigin(),
  ]);
  const logoSrc = ogImageSrc(logoUrl);
  const hostname = new URL(origin).hostname;
  const localeOpt = isLocale(language) ? { locale: language } : undefined;
  const values = { board_name: name };
  const title = resolveText(
    homeCopyTemplates.metaTitle,
    values,
    m.home_heroHeadline({}, localeOpt),
  );
  const description = resolveText(
    homeCopyTemplates.metaDescription ?? m.home_heroSupporting({}, localeOpt),
    values,
    '',
  );
  const initials = initialsOf(name) ?? '';

  const text = ogSubsetText(
    [
      name,
      initials,
      truncateOgTitle(title, 70),
      description ? truncateOgTitle(description, 150) : '',
      hostname,
    ],
    ['…'],
  );
  const [font, logo] = await Promise.all([
    loadOgFont(text, undefined, language),
    logoSrc,
  ]);

  const html = buildSiteOgHtml({
    boardName: name,
    initials,
    title,
    description: description || null,
    hostname,
    logo,
    fontFamily: ogFontStack(font),
  });

  const { renderOgPng } = await import('../lib/og-render');
  return renderOgPng(html, font);
}
