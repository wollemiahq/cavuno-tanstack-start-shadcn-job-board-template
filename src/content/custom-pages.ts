/**
 * Public pages this site adds beyond the standard board pages, such as
 * `/contact` or `/services/consulting`. The sitemap lists each one in its
 * `marketing` bucket; the platform's published sitemap only knows the
 * standard pages, so a page missing here is missing from search engines'
 * sitemap.
 *
 * Write each path as its file route serves it: a leading slash, no locale
 * prefix, no query string. The sitemap localizes it and adds hreflang
 * alternates like any other page. Leave out pages that should not be
 * indexed, such as thank-you pages or pages behind sign-in.
 */
export const CUSTOM_SITEMAP_PAGES: readonly string[] = [];
