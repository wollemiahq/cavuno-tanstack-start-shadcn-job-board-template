/** Pure 1200×630 salary share card markup for Takumi's HTML renderer. */
import {
  OG_META_SEPARATOR,
  ogStyleValue,
  ogText,
  ogTextDirection,
  ogTextWidthUnits,
  ogUrlAttr,
  truncateOgTitle,
} from './og-text';
import { ogThemeTokens } from './og-theme';

export interface SalaryOgCard {
  boardName: string;
  sectionLabel: string;
  title: string;
  range: string | null;
  detail: string | null;
  hostname: string;
  logo: string | null;
  initials: string;
  fontFamily: string;
}

export function buildSalaryOgHtml({
  boardName,
  sectionLabel,
  title,
  range,
  detail,
  hostname,
  logo,
  initials,
  fontFamily,
}: SalaryOgCard): string {
  const t = ogThemeTokens();
  const headline = truncateOgTitle(title.trim(), 70);
  const headlineWidth = ogTextWidthUnits(headline);
  const eyebrow = `${boardName.trim()} ${OG_META_SEPARATOR} ${sectionLabel.trim()}`;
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
                ? `height:72px;min-width:72px;max-width:220px;padding:10px;border-radius:16px;background:${t['--background']};border:1px solid ${t['--border']};`
                : `width:72px;height:72px;border-radius:16px;background:${t['--primary']};color:${t['--primary-foreground']};font-size:28px;`
            }">${
              logo
                ? `<img src="${ogUrlAttr(logo)}" style="height:52px;max-width:200px;object-fit:contain;border-radius:8px;" />`
                : ogText(initials)
            }</div>
            <div dir="${ogTextDirection(eyebrow)}" style="display:flex;font-size:26px;color:${t['--muted-foreground']};">${ogText(eyebrow)}</div>
          </div>
          <div style="display:flex;flex:1;flex-direction:column;justify-content:center;gap:20px;padding:20px 0;">
            <div dir="${ogTextDirection(headline)}" style="display:flex;font-size:${headlineWidth > 45 ? 48 : 58}px;font-weight:600;color:${t['--card-foreground']};line-height:1.12;letter-spacing:${letterSpacing}px;">${ogText(headline)}</div>
            ${
              range
                ? `<div style="display:flex;align-items:center;flex-wrap:wrap;gap:16px;">
                    <div dir="${ogTextDirection(range)}" style="display:flex;padding:12px 22px;border-radius:14px;background:${t['--background']};border:1px solid ${t['--border']};font-size:40px;color:${t['--primary']};">${ogText(range)}</div>
                    ${
                      detail
                        ? `<div dir="${ogTextDirection(detail)}" style="display:flex;font-size:24px;color:${t['--muted-foreground']};">${ogText(detail)}</div>`
                        : ''
                    }
                  </div>`
                : detail
                  ? `<div dir="${ogTextDirection(detail)}" style="display:flex;font-size:26px;color:${t['--muted-foreground']};">${ogText(detail)}</div>`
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
