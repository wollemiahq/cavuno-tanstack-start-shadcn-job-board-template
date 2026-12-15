import { useState } from 'react';

import { jobFieldMedia } from '@/board/job-field-media';
import type { CustomFieldUploads } from '@/components/custom-field-files-input';
import type { CustomFieldValues } from '@/components/custom-fields-group';
import { uploadJobFieldFile } from '@/server/post';

export function useJobFieldUploads(values: CustomFieldValues) {
  const [pending, setPending] = useState(0);
  const uploads: CustomFieldUploads = {
    job: true,
    media: jobFieldMedia(values),
    async upload(fieldKey, file) {
      const data = new FormData();
      data.set('fieldKey', fieldKey);
      data.set('file', file);
      setPending((count) => count + 1);
      try {
        const result = await uploadJobFieldFile({ data });
        if (!result.ok) return result;
        const url = result.publicUrl;
        return {
          ok: true,
          data: { id: url, url, name: file.name, sizeBytes: file.size },
        };
      } finally {
        setPending((count) => count - 1);
      }
    },
  };
  return { uploads, uploading: pending > 0 };
}
