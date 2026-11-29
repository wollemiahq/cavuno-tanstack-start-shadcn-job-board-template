export type HeadLink =
  | { rel: 'canonical'; href: string }
  | { rel: 'preconnect'; href: string }
  | { rel: 'preload'; as: 'image'; href: string; fetchPriority: 'high' };

/**
 * Build `<link rel="preload" as="image" fetchPriority="high">` (plus a
 * cross-origin `<link rel="preconnect">` when the image sits on another origin)
 * for an above-the-fold LCP image.
 */
export function lcpImagePreloadLinks(
  imageUrl: string | null | undefined,
  pageOrigin: string,
): HeadLink[] {
  const trimmed = imageUrl?.trim();
  if (!trimmed) return [];
  const links: HeadLink[] = [];
  try {
    const parsed = new URL(trimmed, pageOrigin || 'https://localhost');
    if (
      parsed.origin !== pageOrigin &&
      (parsed.protocol === 'https:' || parsed.protocol === 'http:')
    ) {
      links.push({ rel: 'preconnect', href: parsed.origin });
    }
  } catch {
    // Malformed URL — skip preconnect while keeping the preload hint.
  }
  links.push({
    rel: 'preload',
    as: 'image',
    href: trimmed,
    fetchPriority: 'high',
  });
  return links;
}
