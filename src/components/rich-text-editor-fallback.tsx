import { Skeleton } from '@/components/ui/skeleton';

/**
 * Shape-matched placeholder for `RichTextEditor` while the TipTap chunk loads
 * and during TipTap's initial `immediatelyRender: false` hydration frame.
 * Matches the mounted editor's 36px toolbar pill + 8px gap + ~232px body/footer
 * (`276px` vs `275px`) so loading causes neither a collapse flash nor layout jump.
 */
export function RichTextEditorFallback() {
  return (
    <div
      className="space-y-2"
      aria-hidden="true"
      data-slot="rich-text-editor-fallback"
    >
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-58 w-full" />
    </div>
  );
}
