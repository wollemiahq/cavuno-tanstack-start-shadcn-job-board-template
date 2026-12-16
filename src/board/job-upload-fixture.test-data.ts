import type { CustomFieldDefinition } from '@cavuno/board';

const fields = [
  {
    key: 'truck',
    label: 'Truck photo',
    type: 'image_gallery',
    required: true,
    max: 1,
  },
  { key: 'brief', label: 'Brief', type: 'file', required: false },
];
// SAFETY: The API matches this shape; SDK 4.88 lacks only the upload literals.
const jobUploadFields = fields as CustomFieldDefinition[];
export { jobUploadFields };
export const truckPhoto =
  'https://files.test/api/job-field-files/image_gallery/truck/123/truck.jpg';
export const jobBrief =
  'https://files.test/api/job-field-files/file/brief/456/Job%20brief.pdf';
