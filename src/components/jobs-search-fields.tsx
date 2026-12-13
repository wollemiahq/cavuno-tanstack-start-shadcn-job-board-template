'use client';

import {
  useEffect,
  useLayoutEffect,
  useState,
  type Ref,
  type RefObject,
} from 'react';

import type { SearchForm } from './early-jobs-search';
import {
  KeywordCombobox,
  type KeywordSuggestionState,
} from '@/components/keyword-combobox';
import {
  LocationCombobox,
  type LocationComboboxHandle,
  type LocationSearchState,
} from '@/components/location-combobox';
import type {
  HeaderSearchLocation,
  HeaderSearchTerm,
} from '@/lib/header-search';

export interface JobsSearchFieldsProps {
  keywordSuggestions: KeywordSuggestionState;
  locationSuggestions: LocationSearchState;
  /** Lets the host form settle typed-but-unpicked location text on submit. */
  locationRef?: Ref<LocationComboboxHandle>;
  value: string;
  location: HeaderSearchLocation | null;
  placeholder: string;
  locationClassName?: string;
  /** The search bar both suggestion popups span. */
  popupSpanRef?: RefObject<HTMLElement | null>;
  onValueChange: (value: string) => void;
  onLocationChange: (location: HeaderSearchLocation | null) => void;
  onTermChange: (term: HeaderSearchTerm | null) => void;
}

/** Compose the keyword and location controls used to search jobs. */
export function JobsSearchFields({
  keywordSuggestions,
  locationSuggestions,
  locationRef,
  value,
  location,
  placeholder,
  locationClassName,
  popupSpanRef,
  onValueChange,
  onLocationChange,
  onTermChange,
}: JobsSearchFieldsProps) {
  const [pending, setPending] = useState<{
    form: HTMLFormElement;
    state: NonNullable<SearchForm['earlySearch']>;
  } | null>(null);
  useEffect(() => {
    const form = popupSpanRef?.current?.closest<SearchForm>('form');
    const state = form?.earlySearch;
    if (!form || !state) return;
    state.controller?.abort();
    delete form.earlySearch;
    if (state.keyword !== undefined) {
      onValueChange(state.keyword);
      onTermChange(null);
    }
    if (state.submit || state.focus) setPending({ form, state });
  }, [popupSpanRef, onValueChange, onTermChange]);
  useLayoutEffect(() => {
    if (!pending) return;
    const previous = pending.state.focus;
    if (
      !previous?.dataset.searchField ||
      document.activeElement !== document.body
    )
      return;
    const input = pending.form.querySelector<HTMLInputElement>(
      `input[data-search-field="${previous.dataset.searchField}"]`,
    );
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(previous.selectionStart, previous.selectionEnd);
  }, [pending]);
  // Wait for the location field's effect to invalidate its old pick before
  // starting resolution; otherwise that invalidation cancels this search.
  useEffect(() => {
    if (!pending) return;
    setPending(null);
    if (pending.state.submit) pending.form.requestSubmit();
  }, [pending]);
  return (
    <>
      <KeywordCombobox
        {...keywordSuggestions}
        value={value}
        placeholder={placeholder}
        popupSpanRef={popupSpanRef}
        onValueChange={(nextValue) => {
          onValueChange(nextValue);
          onTermChange(null);
        }}
        onSelect={(suggestion) => {
          onValueChange(suggestion.name);
          onTermChange(suggestion);
        }}
        onClear={() => onTermChange(null)}
      />
      <LocationCombobox
        {...locationSuggestions}
        ref={locationRef}
        value={location?.slug}
        valueLabel={location?.name}
        onSelect={onLocationChange}
        onClear={() => onLocationChange(null)}
        className={locationClassName}
        popupSpanRef={popupSpanRef}
      />
    </>
  );
}
