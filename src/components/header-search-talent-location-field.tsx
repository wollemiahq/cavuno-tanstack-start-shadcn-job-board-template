'use client';

import type { Ref, RefObject } from 'react';

import { useLocationSuggestions } from '../routes/-use-location-suggestions';

import {
  LocationCombobox,
  type LocationComboboxHandle,
  type LocationSearchState,
} from '@/components/location-combobox';
import type { HeaderSearchLocation } from '@/lib/header-search';

export function HeaderSearchTalentLocationField({
  locationSuggestions,
  language,
  placeSuggestions,
  locationRef,
  location,
  onLocationChange,
  popupSpanRef,
}: {
  locationSuggestions?: LocationSearchState;
  language?: string;
  placeSuggestions?: boolean;
  locationRef?: Ref<LocationComboboxHandle>;
  location: HeaderSearchLocation | null;
  onLocationChange: (location: HeaderSearchLocation | null) => void;
  popupSpanRef?: RefObject<HTMLElement | null>;
}) {
  const internalSuggestions = useLocationSuggestions(
    language ?? 'en',
    'talent',
    { placeSuggestions },
  );
  const resolvedSuggestions = locationSuggestions ?? internalSuggestions;

  return (
    <LocationCombobox
      {...resolvedSuggestions}
      ref={locationRef}
      value={location?.slug}
      valueLabel={location?.name}
      onSelect={onLocationChange}
      onClear={() => onLocationChange(null)}
      className="border-border bg-input/50 h-9 min-w-0 flex-1"
      popupSpanRef={popupSpanRef}
    />
  );
}
