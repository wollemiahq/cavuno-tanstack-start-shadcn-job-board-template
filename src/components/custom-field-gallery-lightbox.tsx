import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';

import type { FieldDisplayImage } from '@/board/custom-field-display';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { m } from '@/paraglide/messages';

/** The gallery's larger view: one image at a time, stepping through all. */
export function GalleryLightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: readonly FieldDisplayImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const current = images[index];
  const step = (delta: number) =>
    onIndexChange((index + delta + images.length) % images.length);
  const position = m.customFieldDisplay_galleryImagePosition({
    position: String(index + 1),
    total: String(images.length),
  });

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        className="w-max overflow-hidden rounded-xl bg-transparent p-0 ring-0 sm:max-w-[min(90vw,72rem)]"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') step(-1);
          else if (event.key === 'ArrowRight') step(1);
        }}
      >
        <DialogTitle className="sr-only">{position}</DialogTitle>
        {current ? (
          <img
            src={current.url}
            alt={current.name}
            className="max-h-[85dvh] w-auto max-w-full object-contain"
          />
        ) : null}
        {images.length > 1 ? (
          <div className="bg-popover/95 absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full p-1 shadow-sm">
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => step(-1)}
              aria-label={m.customFieldDisplay_galleryPrevious()}
            >
              <ChevronLeftIcon className="rtl:rotate-180" aria-hidden="true" />
            </Button>
            <span
              className="text-popover-foreground text-sm whitespace-nowrap"
              aria-live="polite"
            >
              {position}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => step(1)}
              aria-label={m.customFieldDisplay_galleryNext()}
            >
              <ChevronRightIcon className="rtl:rotate-180" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
