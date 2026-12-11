/** Pure 1200×630 company share card markup for Takumi's HTML renderer. */
import {
  ogStyleValue,
  ogText,
  ogTextDirection,
  ogTextWidthUnits,
  ogUrlAttr,
  truncateOgTitle,
} from './og-text';
import { ogThemeTokens } from './og-theme';

export interface CompanyOgCard {
  companyName: string;
  initials: string;
  summary: string | null;
  metaParts: readonly string[];
  boardName: string;
  hostname: string;
  logo: string | null;
  fontFamily: string;
}

export function buildCompanyOgHtml({
  companyName,
  initials,
  summary,
  metaParts,
  boardName,
  hostname,
  logo,
  fontFamily,
}: CompanyOgCard): string {
  const t = ogThemeTokens();
  const title = truncateOgTitle(companyName.trim(), 70);
  const titleWidth = ogTextWidthUnits(title);
  const subtitle = summary?.trim()
    ? truncateOgTitle(summary.trim(), 130)
    : null;
  const pills = metaParts
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 3);
  const letterSpacing =
    /[^\p{Script=Latin}\p{Number}\p{Punctuation}\p{Separator}]/u.test(title)
      ? 0
      : -2;

  return `
    <div style="display:flex;width:1200px;height:630px;padding:32px;background:${t['--muted']};font-family:${ogStyleValue(fontFamily)};font-weight:600;">
      <div style="display:flex;flex-direction:column;width:100%;height:100%;border:1px solid ${t['--border']};border-radius:24px;background:${t['--card']};overflow:hidden;">
        <div style="display:flex;width:100%;height:12px;background:${t['--primary']};"></div>
        <div style="display:flex;flex:1;flex-direction:column;justify-content:space-between;padding:44px 52px 40px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:20px;">
            <div dir="${ogTextDirection(initials)}" style="display:flex;align-items:center;justify-content:center;flex-shrink:0;width:80px;height:80px;border-radius:16px;background:${logo ? t['--background'] : t['--primary']};border:1px solid ${t['--border']};color:${t['--primary-foreground']};font-size:30px;">${
              logo
                ? `<img src="${ogUrlAttr(logo)}" width="62" height="62" style="border-radius:10px;object-fit:contain;" />`
                : ogText(initials)
            }</div>
            <div dir="${ogTextDirection(boardName)}" style="display:flex;font-size:24px;color:${t['--muted-foreground']};">${ogText(boardName)}</div>
          </div>
          <div style="display:flex;flex:1;flex-direction:column;justify-content:center;gap:18px;padding:20px 0;">
            <div dir="${ogTextDirection(title)}" style="display:flex;font-size:${titleWidth > 45 ? 52 : 64}px;font-weight:600;color:${t['--card-foreground']};line-height:1.12;letter-spacing:${letterSpacing}px;">${ogText(title)}</div>
            ${
              subtitle
                ? `<div dir="${ogTextDirection(subtitle)}" style="display:flex;font-size:26px;color:${t['--muted-foreground']};line-height:1.35;">${ogText(subtitle)}</div>`
                : ''
            }
            ${
              pills.length > 0
                ? `<div style="display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px 12px;padding-top:4px;">${pills
                    .map(
                      (part) =>
                        `<div dir="${ogTextDirection(part)}" style="display:block;height:46px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;line-height:26px;padding:9px 16px;border-radius:8px;border:1px solid ${t['--border']};background:${t['--background']};font-size:21px;color:${t['--card-foreground']};">${ogText(part)}</div>`,
                    )
                    .join('')}</div>`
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
