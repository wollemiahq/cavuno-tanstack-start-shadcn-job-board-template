/** 1200×630 help article share card rendered in the Cloudflare Worker via Takumi WASM. */
import { formatDate } from '@cavuno/board/format';
import { createFileRoute } from '@tanstack/react-router';

import { buildBlogOgHtml, truncate } from '../lib/blog-og';
import { getBoard } from '../lib/board';
import { rethrowBoardApiShed } from '../lib/board-api-shed.server';
import { readBoardContext } from '../lib/board-context-cache';
import { loadOgFont, ogFontStack } from '../lib/og-font';
import {
  ogRetrieveFailureResponse,
  ogUnavailableResponse,
} from '../lib/og-http';
import { OG_META_SEPARATOR, ogSubsetText } from '../lib/og-text';
import { ogThemeTokens } from '../lib/og-theme';
import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

export const Route = createFileRoute('/help/articles/$helpArticleSlug/og')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        let article;
        try {
          article = await getBoard().help.articles.retrieve(
            params.helpArticleSlug,
          );
        } catch (error) {
          rethrowBoardApiShed(error);
          return ogRetrieveFailureResponse(
            error instanceof Error ? error : new Error(String(error)),
          );
        }

        try {
          return await renderHelpArticleOg(article);
        } catch (error) {
          rethrowBoardApiShed(error);
          console.error('[og] help article card render failed', error);
          return ogUnavailableResponse();
        }
      },
    },
  },
});

type HelpArticle = Awaited<
  ReturnType<ReturnType<typeof getBoard>['help']['articles']['retrieve']>
>;

async function renderHelpArticleOg(article: HelpArticle): Promise<Response> {
  const { name: boardName, language } = await readBoardContext();
  const localeOpt = isLocale(language) ? { locale: language } : undefined;
  const dateSource = article.updatedAt ?? article.publishedAt;
  const card = {
    boardName,
    blogLabel: article.category.title || m.help_title({}, localeOpt),
    themeColor: ogThemeTokens()['--primary'],
    title: article.title,
    excerpt: article.summary,
    authorName: null,
    authorAvatarUrl: null,
    dateLabel: dateSource ? formatDate(language, dateSource) : null,
  };

  const text = ogSubsetText(
    [
      card.boardName,
      card.blogLabel,
      truncate(card.title, 70),
      card.excerpt ? truncate(card.excerpt, 140) : '',
      card.dateLabel ?? '',
    ],
    [OG_META_SEPARATOR, '…'],
  );
  const font = await loadOgFont(text, undefined, language);

  const { renderOgPng } = await import('../lib/og-render');
  return renderOgPng(
    buildBlogOgHtml({
      ...card,
      fontFamily: ogFontStack(font),
    }),
    font,
  );
}
