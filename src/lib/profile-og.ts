/** Pure 1200×630 public candidate profile share card markup for Takumi's HTML renderer. */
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

export interface ProfileOgCard {
  displayName: string;
  initials: string;
  headline: string | null;
  location: string | null;
  skills: readonly string[];
  boardName: string;
  hostname: string;
  avatarUrl: string | null;
  fontFamily: string;
}

export function buildProfileOgHtml({
  displayName,
  initials,
  headline,
  location,
  skills,
  boardName,
  hostname,
  avatarUrl,
  fontFamily,
}: ProfileOgCard): string {
  const t = ogThemeTokens();
  const name = truncateOgTitle(displayName.trim(), 55);
  const nameWidth = ogTextWidthUnits(name);
  const roleLine = headline?.trim()
    ? truncateOgTitle(headline.trim(), 120)
    : null;
  const pills = [
    ...(location?.trim() ? [location.trim()] : []),
    ...skills.map((skill) => skill.trim()).filter(Boolean),
  ].slice(0, 4);
  const footer = `${boardName.trim()} ${OG_META_SEPARATOR} ${hostname}`;
  const letterSpacing =
    /[^\p{Script=Latin}\p{Number}\p{Punctuation}\p{Separator}]/u.test(name)
      ? 0
      : -2;

  return `
    <div style="display:flex;width:1200px;height:630px;padding:32px;background:${t['--muted']};font-family:${ogStyleValue(fontFamily)};font-weight:600;">
      <div style="display:flex;flex-direction:column;width:100%;height:100%;border:1px solid ${t['--border']};border-radius:24px;background:${t['--card']};overflow:hidden;">
        <div style="display:flex;width:100%;height:12px;background:${t['--primary']};"></div>
        <div style="display:flex;flex:1;flex-direction:column;justify-content:space-between;padding:44px 52px 40px;">
          <div style="display:flex;align-items:center;gap:24px;">
            <div dir="${ogTextDirection(initials)}" style="display:flex;align-items:center;justify-content:center;flex-shrink:0;width:88px;height:88px;border-radius:50%;background:${avatarUrl ? t['--background'] : t['--primary']};border:1px solid ${t['--border']};color:${t['--primary-foreground']};font-size:32px;overflow:hidden;">${
              avatarUrl
                ? `<img src="${ogUrlAttr(avatarUrl)}" width="88" height="88" style="border-radius:50%;object-fit:cover;" />`
                : ogText(initials)
            }</div>
            <div dir="${ogTextDirection(name)}" style="display:flex;font-size:${nameWidth > 35 ? 46 : 56}px;font-weight:600;color:${t['--card-foreground']};line-height:1.1;letter-spacing:${letterSpacing}px;">${ogText(name)}</div>
          </div>
          <div style="display:flex;flex:1;flex-direction:column;justify-content:center;gap:20px;padding:20px 0;">
            ${
              roleLine
                ? `<div dir="${ogTextDirection(roleLine)}" style="display:flex;font-size:32px;color:${t['--card-foreground']};line-height:1.3;">${ogText(roleLine)}</div>`
                : ''
            }
            ${
              pills.length > 0
                ? `<div style="display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px 12px;">${pills
                    .map(
                      (part) =>
                        `<div dir="${ogTextDirection(part)}" style="display:block;height:46px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;line-height:26px;padding:9px 16px;border-radius:8px;border:1px solid ${t['--border']};background:${t['--background']};font-size:21px;color:${t['--card-foreground']};">${ogText(part)}</div>`,
                    )
                    .join('')}</div>`
                : ''
            }
          </div>
          <div style="display:flex;border-top:1px solid ${t['--border']};padding-top:22px;font-size:22px;color:${t['--muted-foreground']};">
            <div dir="ltr" style="display:flex;">${ogText(footer)}</div>
          </div>
        </div>
      </div>
    </div>`;
}
