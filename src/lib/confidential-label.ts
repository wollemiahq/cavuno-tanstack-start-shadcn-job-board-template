import { m } from '../paraglide/messages';
import { isLocale } from '../paraglide/runtime';

export function confidentialCompanyLabel(
  confidentialAgencyName: string | null | undefined,
  locale?: string,
): string {
  const localeOpt = locale && isLocale(locale) ? { locale } : undefined;
  return confidentialAgencyName
    ? m.jobCard_confidentialVia({ agency: confidentialAgencyName }, localeOpt)
    : m.jobCard_confidential({}, localeOpt);
}
