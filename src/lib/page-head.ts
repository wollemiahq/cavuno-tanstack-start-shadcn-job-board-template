export type PageHeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string };

export interface PageHeadOptions {
  title: string;
  description?: string | null;
  canonical: string;
  ogTitle?: string;
  ogType?: 'website' | 'article' | 'profile' | 'product';
  ogImage?: string | null;
  siteName?: string | null;
}

export interface PageHeadResult {
  meta: PageHeadMeta[];
  links: Array<{ rel: 'canonical'; href: string }>;
}

/**
 * Standard document `<head>` metadata for public pages: title, description,
 * canonical link, Open Graph fields, and optional per-page share image
 * (when omitted, pages inherit the root default `/og` image).
 */
export function pageHead({
  title,
  description,
  canonical,
  ogTitle,
  ogType = 'website',
  ogImage,
  siteName,
}: PageHeadOptions): PageHeadResult {
  const shareTitle = ogTitle ?? title;
  const trimmedDescription = description?.trim() || null;
  return {
    meta: [
      { title },
      ...(trimmedDescription
        ? [
            { name: 'description', content: trimmedDescription },
            { property: 'og:description', content: trimmedDescription },
          ]
        : []),
      { property: 'og:title', content: shareTitle },
      { property: 'og:type', content: ogType },
      { property: 'og:url', content: canonical },
      ...(siteName ? [{ property: 'og:site_name', content: siteName }] : []),
      ...(ogImage
        ? [
            { property: 'og:image', content: ogImage },
            { name: 'twitter:card', content: 'summary_large_image' },
            { name: 'twitter:image', content: ogImage },
          ]
        : []),
    ],
    links: [{ rel: 'canonical', href: canonical }],
  };
}
