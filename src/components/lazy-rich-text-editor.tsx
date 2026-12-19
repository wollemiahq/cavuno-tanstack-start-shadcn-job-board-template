'use client';

import { lazy, Suspense } from 'react';

import type { RichTextEditorProps } from './rich-text-editor';
import { Skeleton } from '@/components/ui/skeleton';

const LazyEditor = lazy(() =>
  import('./rich-text-editor').then(({ RichTextEditor }) => ({
    default: RichTextEditor,
  })),
);

/**
 * Code-split wrapper around `RichTextEditor` so routes authoring HTML bodies
 * (`/post`, company profile, new/edit job) do not block initial route parse
 * and hydration on TipTap.
 */
export function LazyRichTextEditor(props: RichTextEditorProps) {
  return (
    <Suspense fallback={<Skeleton className="min-h-40 w-full rounded-md" />}>
      <LazyEditor {...props} />
    </Suspense>
  );
}
