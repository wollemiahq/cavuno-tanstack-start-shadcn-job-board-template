import { useEffect, useState } from 'react';

import { m } from '../paraglide/messages';

import type { TocEntry } from '@/lib/article-toc';
import { cn } from '@/lib/utils';

/**
 * Observe the document's `<h2>` sections once and track whichever heading is
 * topmost in the upper viewport band. Pages that render both a desktop rail
 * and a mobile panel can call this hook once and pass `activeId` to both
 * `ArticleToc` instances instead of mounting two duplicate observers.
 */
export function useActiveTocHeading(
  headings: readonly TocEntry[],
  enabled = true,
): string | undefined {
  const [activeId, setActiveId] = useState<string>();

  useEffect(() => {
    if (!enabled || headings.length === 0) return;
    const targets = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => element !== null);
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        if (visible.length === 0) return;
        const topMost = visible.reduce((first, second) =>
          first.boundingClientRect.top < second.boundingClientRect.top
            ? first
            : second,
        );
        setActiveId(topMost.target.id);
      },
      { rootMargin: '0px 0px -70% 0px' },
    );

    targets.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [enabled, headings]);

  return activeId;
}

/**
 * The "In this article" rail of a long-form page: one link per `<h2>`, with
 * the section in view marked current. Blog posts and help articles share it.
 */
export function ArticleToc({
  headings,
  activeId: controlledActiveId,
  className,
}: {
  headings: TocEntry[];
  /** Pass a shared value from `useActiveTocHeading` to avoid duplicate observers. */
  activeId?: string | null;
  className?: string;
}) {
  const isControlled = controlledActiveId !== undefined;
  const observedActiveId = useActiveTocHeading(headings, !isControlled);
  const activeId = isControlled
    ? (controlledActiveId ?? undefined)
    : observedActiveId;

  return (
    <nav aria-label={m.blogPost_inThisArticleHeading()} className={className}>
      <p className="text-foreground mb-3 text-sm font-medium">
        {m.blogPost_inThisArticleHeading()}
      </p>
      <ul className="border-border flex flex-col border-s">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a
              href={`#${heading.id}`}
              aria-current={activeId === heading.id ? 'true' : undefined}
              className={cn(
                'focus-visible:ring-ring/30 -ms-px block border-s-2 py-1.5 ps-4 text-sm transition-colors outline-none focus-visible:ring-3',
                activeId === heading.id
                  ? 'border-foreground text-foreground font-medium'
                  : // Avoid text-muted-foreground on the mobile panel's
                    // bg-muted — that pairing fails WCAG AA (~3.x:1).
                    // secondary-foreground is solid body ink and stays ≥4.5:1
                    // on both muted and background surfaces.
                    'text-secondary-foreground hover:text-foreground border-transparent',
              )}
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
