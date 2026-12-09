'use client';

import { lazy, Suspense, useState } from 'react';

import { Upload } from 'lucide-react';

import { m } from '../paraglide/messages';

import type { MissingRequiredFieldsInput } from '@/components/profile-visibility-hold-banner';
import { ResumeUpload } from '@/components/resume-upload';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { Resume } from '@cavuno/board';

const LazyResumeImportMissingRequiredAlert = lazy(() =>
  import('@/components/profile-visibility-hold-banner').then(
    ({ ResumeImportMissingRequiredAlert }) => ({
      default: ResumeImportMissingRequiredAlert,
    }),
  ),
);

/**
 * "Import resume" page-header action: the resume pipeline (upload → parse →
 * keep-on-file) lives in a dialog instead of a page section — mirroring the
 * hosted board's resume upload modal.
 */
export function ResumeImportDialog({
  resume,
  triggerLabel,
  missingRequired,
}: {
  resume: Resume;
  triggerLabel?: string;
  /**
   * Required talent fields still empty on the profile. Shown once a resume
   * finishes parsing so the candidate knows what parsing could not fill in.
   */
  missingRequired?: MissingRequiredFieldsInput;
}) {
  const [open, setOpen] = useState(false);
  const showMissingRequired =
    resume.parseStatus === 'parsed' &&
    Boolean(missingRequired?.missingRequiredFields.length);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <Upload aria-hidden data-icon="inline-start" />
        {triggerLabel ?? m.resumeImport_triggerLabel()}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{m.resumeImport_title()}</DialogTitle>
          <DialogDescription>{m.resumeImport_description()}</DialogDescription>
        </DialogHeader>
        <ResumeUpload resume={resume} variant="embedded" />
        {showMissingRequired && missingRequired ? (
          <Suspense fallback={null}>
            <LazyResumeImportMissingRequiredAlert
              {...missingRequired}
              onSelect={() => setOpen(false)}
            />
          </Suspense>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
