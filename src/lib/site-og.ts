/** Pure 1200×630 default board share card markup for Takumi's HTML renderer. */
import {
  ogStyleValue,
  ogText,
  ogTextDirection,
  ogTextWidthUnits,
  ogUrlAttr,
  truncateOgTitle,
} from './og-text';
import { ogThemeTokens } from './og-theme';

export interface SiteOgCard {
  boardName: string;
  initials: string;
  title: string;
  description: string | null;
  hostname: string;
  logo: string | null;
  fontFamily: string;
}

export function buildSiteOgHtml({
  boardName,
  initials,
  title,
  description,
  hostname,
  logo,
  fontFamily,
}: SiteOgCard): string {
  const t = ogThemeTokens();
  const normalizedBoard = boardName.trim();
  const normalizedTitle = title.trim();
  const hasDistinctTitle =
    normalizedTitle.length > 0 &&
    normalizedTitle.toLowerCase() !== normalizedBoard.toLowerCase();
  const headlineSource = hasDistinctTitle ? normalizedTitle : normalizedBoard;
  const headline = truncateOgTitle(headlineSource, 70);
  const headlineWidth = ogTextWidthUnits(headline);
  const subtitle = description?.trim()
    ? truncateOgTitle(description.trim(), 150)
    : null;
  const letterSpacing =
    /[^\p{Script=Latin}\p{Number}\p{Punctuation}\p{Separator}]/u.test(headline)
      ? 0
      : -2;

  return `
    <div style="display:flex;width:1200px;height:630px;padding:32px;background:${t['--muted']};font-family:${ogStyleValue(fontFamily)};font-weight:600;">
      <div style="display:flex;flex-direction:column;width:100%;height:100%;border:1px solid ${t['--border']};border-radius:24px;background:${t['--card']};overflow:hidden;">
        <div style="display:flex;width:100%;height:12px;background:${t['--primary']};"></div>
        <div style="display:flex;flex:1;flex-direction:column;justify-content:space-between;padding:44px 52px 40px;">
          <div style="display:flex;align-items:center;gap:20px;">
            <div dir="${ogTextDirection(initials)}" style="display:flex;align-items:center;justify-content:center;flex-shrink:0;${
              logo
                ? `height:76px;min-width:76px;max-width:240px;padding:10px;border-radius:16px;background:${t['--background']};border:1px solid ${t['--border']};`
                : `width:76px;height:76px;border-radius:16px;background:${t['--primary']};color:${t['--primary-foreground']};font-size:30px;`
            }">${
              logo
                ? `<img src="${ogUrlAttr(logo)}" style="height:56px;max-width:220px;object-fit:contain;border-radius:8px;" />`
                : ogText(initials)
            }</div>
            ${
              hasDistinctTitle
                ? `<div dir="${ogTextDirection(normalizedBoard)}" style="display:flex;font-size:30px;color:${t['--card-foreground']};">${ogText(normalizedBoard)}</div>`
                : ''
            }
          </div>
          <div style="display:flex;flex:1;flex-direction:column;justify-content:center;gap:20px;padding:24px 0;">
            <div dir="${ogTextDirection(headline)}" style="display:flex;font-size:${headlineWidth > 45 ? 52 : 64}px;font-weight:600;color:${t['--card-foreground']};line-height:1.12;letter-spacing:${letterSpacing}px;">${ogText(headline)}</div>
            ${
              subtitle
                ? `<div dir="${ogTextDirection(subtitle)}" style="display:flex;font-size:28px;color:${t['--muted-foreground']};line-height:1.35;">${ogText(subtitle)}</div>`
                : ''
            }
          </div>
          <div style="display:flex;border-top:1px solid ${t['--border']};padding-top:22px;font-size:22px;color:${t['--muted-foreground']};">
            <div dir="ltr" style="display:flex;">${ogText(hostname)}</div>
          </div>
        </div>
      </div>
    </div>`;
}
