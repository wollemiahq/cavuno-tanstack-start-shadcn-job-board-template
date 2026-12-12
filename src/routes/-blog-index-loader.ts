import { loadIfBlogEnabled } from './-blog-enabled';

import { getBlogIndexPage } from '@/server/blog-pages';

export interface BlogSearch {
  cursor?: string;
  q?: string;
}

export type BlogIndexPageLoader = (options: {
  data: { cursor?: string; q?: string };
}) => ReturnType<typeof getBlogIndexPage>;

export function createBlogIndexLoader(
  loadPage: BlogIndexPageLoader = getBlogIndexPage,
  isBlogEnabled?: () => Promise<boolean>,
) {
  return async ({ deps }: { deps: BlogSearch }) => {
    const read = () => loadPage({ data: { cursor: deps.cursor, q: deps.q } });
    return isBlogEnabled ? loadIfBlogEnabled(isBlogEnabled, read) : read();
  };
}
