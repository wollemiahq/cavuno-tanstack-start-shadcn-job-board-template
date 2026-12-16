'use client';

import { useRef, useState } from 'react';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FileText, Upload, X } from 'lucide-react';

import {
  sizeLabel,
  type DisplayFieldMedia,
} from '@/board/custom-field-display';
import type { ProfileFieldValue } from '@/board/profile-field-writes';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment';
import { Button } from '@/components/ui/button';
import { FieldDescription, FieldError } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { boardErrorMessage } from '@/lib/board-error-message';
import { searchString } from '@/lib/pagination';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import type { ActionResult } from '@/server/employers';

/** The API's cap on one profile field's gallery. */
export const GALLERY_MAX_IMAGES = 10;

const GALLERY_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
const DOCUMENT_ACCEPT = '.pdf,.doc,.docx,.odt,.rtf,.txt';
const FILE_ACCEPT = `${DOCUMENT_ACCEPT},${GALLERY_ACCEPT}`;

/** One upload to an owner-editable gallery or file field. */
export type CustomFieldUploadResult = ActionResult<DisplayFieldMedia>;

/**
 * Each form owns its upload endpoint and saved files. Jobs use public URLs
 * as IDs and accept documents only in a file field.
 */
export type CustomFieldUploads = {
  upload: (fieldKey: string, file: File) => Promise<CustomFieldUploadResult>;
  media: Readonly<Record<string, readonly DisplayFieldMedia[]>>;
  job?: boolean;
};

/** A gallery stores its file IDs in order; a file field stores one. */
function storedIds(value: ProfileFieldValue | undefined): string[] {
  if (Array.isArray(value)) return value;
  const id = searchString(value);
  return id ? [id] : [];
}

function uploadErrorText(
  failure: { code: string; message: string },
  kind: 'image_gallery' | 'file',
  job = false,
): string {
  if (failure.code === 'media_payload_too_large') {
    return m.customFieldUpload_tooLargeError();
  }
  if (failure.code === 'media_unsupported_type') {
    return kind === 'image_gallery'
      ? m.customFieldUpload_galleryTypeError()
      : job
        ? m.customFieldUpload_documentTypeError()
        : m.customFieldUpload_fileTypeError();
  }
  return boardErrorMessage(failure);
}

/**
 * The owner's input for an `image_gallery` or `file` custom field. Each
 * picked file uploads at once. The form saves the ordered IDs (one for a
 * file field) with its other custom fields.
 */
export function CustomFieldFilesInput({
  id,
  fieldKey,
  label,
  type,
  max = GALLERY_MAX_IMAGES,
  value,
  uploads,
  onChange,
}: {
  id: string;
  fieldKey: string;
  label: string;
  type: 'image_gallery' | 'file';
  max?: number;
  value: ProfileFieldValue | undefined;
  uploads: CustomFieldUploads;
  onChange: (ids: string[] | string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<DisplayFieldMedia[]>([]);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const ids = storedIds(value);
  // Uploads in flight append to the latest list, not the render's.
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const files = new Map(
    [...(uploads.media[fieldKey] ?? []), ...drafts].map((file) => [
      file.id,
      file,
    ]),
  );
  const shown = ids.flatMap((fileId) => {
    const file = files.get(fileId);
    return file ? [file] : [];
  });
  const isGallery = type === 'image_gallery';
  const remaining = isGallery ? max - ids.length : 1;

  function commit(next: string[]) {
    idsRef.current = next;
    onChange(isGallery ? next : (next[0] ?? ''));
  }

  async function uploadAll(picked: File[]) {
    setError(null);
    const accepted = isGallery
      ? picked.slice(0, Math.max(remaining, 0))
      : picked.slice(0, 1);
    if (isGallery && picked.length > accepted.length) {
      setError(m.customFieldUpload_galleryLimitError({ max }));
    }
    for (const file of accepted) {
      setPending((count) => count + 1);
      let result: CustomFieldUploadResult;
      try {
        result = await uploads.upload(fieldKey, file);
      } catch {
        // A dropped connection or an expired session throws instead of
        // returning a failure; the field must not stay stuck uploading.
        result = { ok: false, code: 'unknown', message: '' };
      } finally {
        setPending((count) => count - 1);
      }
      if (!result.ok) {
        setError(uploadErrorText(result, type, uploads.job));
        continue;
      }
      setDrafts((current) => [...current, result.data]);
      commit(
        isGallery ? [...idsRef.current, result.data.id] : [result.data.id],
      );
    }
  }

  // By ID, not by the shown position: a saved ID whose file the owner read
  // no longer returns is kept in `ids` but not shown.
  function reorder({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    commit(
      arrayMove(
        ids,
        ids.indexOf(String(active.id)),
        ids.indexOf(String(over.id)),
      ),
    );
  }

  const sensors = useSensors(
    // A few pixels of travel before a drag starts, so a click on the remove
    // button stays a click; a long press on touch, so the page still scrolls.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const position = (id: UniqueIdentifier) =>
    shown.findIndex((file) => file.id === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      m.customFieldUpload_reorderPickedUp({
        position: position(active.id),
        total: shown.length,
      }),
    onDragOver: ({ over }) =>
      over
        ? m.customFieldUpload_reorderMoved({
            position: position(over.id),
            total: shown.length,
          })
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? m.customFieldUpload_reorderDropped({
            position: position(over.id),
            total: shown.length,
          })
        : m.customFieldUpload_reorderCancelled({
            position: position(active.id),
          }),
    onDragCancel: ({ active }) =>
      m.customFieldUpload_reorderCancelled({ position: position(active.id) }),
  };

  const busy = pending > 0;
  const picker = (
    <input
      ref={inputRef}
      id={id}
      type="file"
      className="sr-only"
      tabIndex={-1}
      // The field label opens this picker too, so it locks with the buttons.
      disabled={busy || remaining <= 0}
      accept={
        isGallery ? GALLERY_ACCEPT : uploads.job ? DOCUMENT_ACCEPT : FILE_ACCEPT
      }
      multiple={isGallery && max > 1}
      aria-label={label}
      onChange={async (event) => {
        const picked = Array.from(event.target.files ?? []);
        event.target.value = '';
        if (picked.length > 0) await uploadAll(picked);
      }}
    />
  );

  if (!isGallery) {
    const file = shown[0];
    return (
      <div className="space-y-2">
        {picker}
        {file ? (
          <Attachment className="w-full">
            <AttachmentMedia>
              <FileText aria-hidden />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{file.name}</AttachmentTitle>
              {file.sizeBytes !== undefined && (
                <AttachmentDescription>
                  {sizeLabel(file.sizeBytes, getLocale())}
                </AttachmentDescription>
              )}
            </AttachmentContent>
            <AttachmentActions>
              <AttachmentAction size="sm" onClick={() => commit([])}>
                {m.customFieldUpload_removeLabel()}
              </AttachmentAction>
            </AttachmentActions>
            <AttachmentTrigger
              render={
                <a href={file.url} target="_blank" rel="noopener noreferrer">
                  <span className="sr-only">{file.name}</span>
                </a>
              }
            />
          </Attachment>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? <Spinner /> : <Upload aria-hidden />}
            {busy
              ? m.customFieldUpload_uploadingLabel()
              : m.customFieldUpload_fileAddLabel()}
          </Button>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {picker}
      {shown.length > 0 || busy ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={reorder}
          accessibility={{
            announcements,
            screenReaderInstructions: {
              draggable: m.customFieldUpload_reorderInstructions(),
            },
          }}
        >
          <SortableContext
            items={shown.map((file) => file.id)}
            strategy={rectSortingStrategy}
          >
            <ul className="flex flex-wrap gap-2" aria-label={label}>
              {shown.map((file, index) => (
                <SortableImage
                  key={file.id}
                  file={file}
                  position={index + 1}
                  total={shown.length}
                  onRemove={() =>
                    commit(ids.filter((fileId) => fileId !== file.id))
                  }
                />
              ))}
              {busy ? (
                <li>
                  <Attachment orientation="vertical" state="uploading">
                    <AttachmentMedia>
                      <Spinner />
                    </AttachmentMedia>
                  </Attachment>
                </li>
              ) : null}
            </ul>
          </SortableContext>
        </DndContext>
      ) : null}
      {(max > 1 || remaining > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || remaining <= 0}
            onClick={() => inputRef.current?.click()}
          >
            <Upload aria-hidden />
            {max === 1
              ? m.customFieldUpload_addImage()
              : m.customFieldUpload_galleryAddLabel()}
          </Button>
          {max > 1 && (
            <FieldDescription>
              {m.customFieldUpload_galleryCount({
                count: ids.length,
                max,
              })}
            </FieldDescription>
          )}
        </div>
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}

/**
 * One gallery image. The image is the drag handle (mouse, long press, or
 * focus and space then the arrow keys); the remove button sits beside it,
 * not inside it, so it is never a button within a button.
 */
function SortableImage({
  file,
  position,
  total,
  onRemove,
}: {
  file: DisplayFieldMedia;
  position: number;
  total: number;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: file.id,
    attributes: {
      roleDescription: m.customFieldUpload_reorderRoleDescription(),
    },
  });
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        zIndex: isDragging ? 1 : undefined,
        position: 'relative',
      }}
    >
      <Attachment orientation="vertical">
        <AttachmentMedia
          ref={setActivatorNodeRef}
          variant="image"
          className="focus-visible:ring-ring/30 cursor-grab touch-manipulation outline-none focus-visible:ring-3 active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <img
            src={file.url}
            alt={m.customFieldDisplay_galleryImagePosition({ position, total })}
            loading="lazy"
            draggable={false}
          />
        </AttachmentMedia>
        <AttachmentActions>
          <AttachmentAction
            variant="secondary"
            aria-label={m.customFieldUpload_removeImageLabel({
              position,
              total,
            })}
            onClick={onRemove}
          >
            <X aria-hidden />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
    </li>
  );
}
