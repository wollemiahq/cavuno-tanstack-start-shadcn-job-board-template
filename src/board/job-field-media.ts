import type { DisplayFieldRecord } from './custom-field-display';
import { searchString } from '@/lib/pagination';

/** Job uploads store public URLs, whereas profile uploads store opaque IDs. */
export function jobFieldMedia(values: DisplayFieldRecord['values']) {
  const media: Record<string, { id: string; name: string; url: string }[]> =
    Object.create(null);
  for (const [key, value] of Object.entries(values)) {
    const gallery = Array.isArray(value);
    const prefix = `/api/job-field-files/${gallery ? 'image_gallery' : 'file'}/${key}/`;
    for (const url of gallery ? value : [searchString(value)]) {
      if (!url?.includes(prefix)) continue;
      try {
        const { protocol, pathname } = new URL(url);
        if (
          !['https:', 'http:'].includes(protocol) ||
          !pathname.startsWith(prefix)
        )
          continue;
        const [id, filename, extra] = pathname.slice(prefix.length).split('/');
        if (!id || !filename || extra !== undefined) continue;
        const name = decodeURIComponent(filename);
        (media[key] ??= []).push({ id: url, name, url });
      } catch {
        // Ignore malformed stored answers rather than breaking the job page.
      }
    }
  }
  return media;
}
