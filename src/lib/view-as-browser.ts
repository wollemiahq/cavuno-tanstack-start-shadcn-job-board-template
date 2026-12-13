import { createIsomorphicFn } from '@tanstack/react-start';

import { sampleFrom } from './view-as';
import { currentSample } from './view-as-request.server';

// Pin all RPCs and navigation to the identity validated for this document,
// including intent preloads before the next URL is committed.
export const documentSample = createIsomorphicFn()
  .server(() => currentSample()?.scenario)
  .client(() => sampleFrom(document.documentElement.dataset.cavunoViewAs));
