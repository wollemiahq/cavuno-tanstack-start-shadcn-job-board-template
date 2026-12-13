'use client';

import { lazy, Suspense, useRef } from 'react';

import { createIsomorphicFn } from '@tanstack/react-start';
import { Search, X } from 'lucide-react';

import { m } from '../paraglide/messages';
import earlySearch from './capture-jobs-search.js?raw';
import { fieldClassName, LoadingJobsSearch } from './early-jobs-search';

import type { HeaderSearchProps } from '@/components/Header';
import { HeaderSearchBlogField } from '@/components/header-search-blog-field';
import { HeaderSearchCompanyField } from '@/components/header-search-company-field';
import { JobsSearchFields } from '@/components/jobs-search-fields';
import {
  LocationCombobox,
  type LocationComboboxHandle,
} from '@/components/location-combobox';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';

const captureSearch = createIsomorphicFn()
  .server(() => `<script>${earlySearch}</script>`)
  .client(() => '');

// Server: static components. Client: lazy chunks. A server-side React.lazy
// caches its import() promise in module scope; if the request that started
// it ends first (a HEAD, a dropped connection), workerd never settles it and
// every later render in the isolate suspends forever. The Start compiler
// strips the .server() branch and its imports from the client build, so the
// shared shell is unchanged. Keep the <Suspense> wrappers: hydration matches.
const LazyJobsSearchFields = createIsomorphicFn()
  .server(() => JobsSearchFields)
  .client(() =>
    lazy(() =>
      import('@/components/jobs-search-fields').then(
        ({ JobsSearchFields }) => ({
          default: JobsSearchFields,
        }),
      ),
    ),
  )();

const LazyHeaderSearchBlogField = createIsomorphicFn()
  .server(() => HeaderSearchBlogField)
  .client(() =>
    lazy(() =>
      import('@/components/header-search-blog-field').then(
        ({ HeaderSearchBlogField }) => ({
          default: HeaderSearchBlogField,
        }),
      ),
    ),
  )();

const LazyHeaderSearchCompanyField = createIsomorphicFn()
  .server(() => HeaderSearchCompanyField)
  .client(() =>
    lazy(() =>
      import('@/components/header-search-company-field').then(
        ({ HeaderSearchCompanyField }) => ({
          default: HeaderSearchCompanyField,
        }),
      ),
    ),
  )();

const LazyLocationCombobox = createIsomorphicFn()
  .server(() => LocationCombobox)
  .client(() =>
    lazy(() =>
      import('@/components/location-combobox').then(({ LocationCombobox }) => ({
        default: LocationCombobox,
      })),
    ),
  )();

const fieldFallback = (
  <span
    aria-hidden="true"
    // data-slot opts the placeholder into ButtonGroup's segmented-corner
    // rules, so its shape matches the real field it stands in for (right
    // edge flattened against the search button, not a free-floating pill).
    data-slot="header-search-fallback"
    className={`${fieldClassName} rounded-2xl border`}
  />
);

export function HeaderSearchEnhanced({
  search,
  fields,
  placeholder,
}: HeaderSearchProps) {
  // Field state lives in Header (`fields`), NOT here: the same search form
  // renders twice while the mobile nav sheet is open (page header + sheet
  // header), and two independent useState copies made the sheet's input
  // appear as a fresh empty duplicate of the one the user just typed in.
  const {
    value,
    setValue,
    location,
    setLocation,
    term,
    setTerm,
    market,
    setMarket,
  } = fields;
  const keywordInputRef = useRef<HTMLInputElement>(null);
  const locationRef = useRef<LocationComboboxHandle>(null);
  // Suggestion popups span the whole bar, not just their own field.
  const barRef = useRef<HTMLDivElement>(null);

  return (
    <form
      key={search.scope === 'jobs' ? 'jobs' : 'other'}
      role="search"
      data-search-scope={search.scope}
      onSubmit={(event) => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        const submission = {
          scope: search.scope,
          query: value.trim() || undefined,
          location,
          term,
          market,
        };
        const field = locationRef.current;
        if (!field?.hasPendingText()) {
          search.onSubmit(submission);
          return;
        }
        // Typed location text nobody picked: search with its top place, or
        // stay put while the field says nothing matches.
        void field.resolvePending().then((pending) => {
          if (pending.kind === 'unmatched' || pending.kind === 'cancelled')
            return;
          if (pending.kind === 'resolved') setLocation(pending.place);
          search.onSubmit({
            ...submission,
            location:
              pending.kind === 'resolved' ? pending.place : submission.location,
          });
        });
      }}
      className="col-span-2 row-start-2 w-full min-w-0 py-2 xl:col-auto xl:row-auto xl:flex-1 xl:py-0"
    >
      {search.scope === 'jobs' && (
        <span
          hidden
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: captureSearch() }}
        />
      )}
      <ButtonGroup
        ref={barRef}
        aria-label={m.searchBar_searchAriaLabel()}
        className="w-full min-w-0"
      >
        {search.scope === 'jobs' ? (
          // The scope key remounts the boundary on switch: without it the
          // same Suspense fiber keeps the PREVIOUS scope's fields hidden at
          // 0x0 while the fallback shows, and those ghost [data-slot]
          // siblings still match ButtonGroup's `~` corner rules — flattening
          // the first placeholder's start radius and start border.
          <Suspense
            key={search.scope}
            fallback={
              <LoadingJobsSearch fields={fields} placeholder={placeholder} />
            }
          >
            <LazyJobsSearchFields
              keywordSuggestions={search.keywordSuggestions}
              locationSuggestions={search.locationSuggestions}
              locationRef={locationRef}
              value={value}
              location={location}
              placeholder={placeholder}
              locationClassName={fieldClassName}
              popupSpanRef={barRef}
              onValueChange={setValue}
              onLocationChange={setLocation}
              onTermChange={setTerm}
            />
          </Suspense>
        ) : search.scope === 'companies' ? (
          <Suspense key={search.scope} fallback={fieldFallback}>
            <LazyHeaderSearchCompanyField
              search={search}
              value={value}
              placeholder={placeholder}
              onValueChange={setValue}
              onMarketChange={setMarket}
            />
          </Suspense>
        ) : search.scope === 'blog' ? (
          <Suspense key={search.scope} fallback={fieldFallback}>
            <LazyHeaderSearchBlogField
              search={search}
              value={value}
              placeholder={placeholder}
              onValueChange={setValue}
              onTermChange={setTerm}
            />
          </Suspense>
        ) : (
          <>
            <InputGroup className={fieldClassName}>
              <InputGroupInput
                ref={keywordInputRef}
                type="search"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                aria-label={m.searchBar_keywordAriaLabel()}
                placeholder={placeholder}
                className="min-w-0"
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              {value ? (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    type="button"
                    size="icon-xs"
                    aria-label={m.searchBar_clearAriaLabel()}
                    onClick={() => {
                      setValue('');
                      keywordInputRef.current?.focus();
                    }}
                    className="text-muted-foreground"
                  >
                    <X aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
              ) : null}
            </InputGroup>
            {/* Talent pairs the keyword with a place; products and help search by keyword alone. */}
            {search.scope === 'talent' ? (
              <Suspense fallback={fieldFallback}>
                <LazyLocationCombobox
                  {...search.locationSuggestions}
                  ref={locationRef}
                  value={location?.slug}
                  valueLabel={location?.name}
                  onSelect={setLocation}
                  onClear={() => setLocation(null)}
                  className={fieldClassName}
                  popupSpanRef={barRef}
                />
              </Suspense>
            ) : null}
          </>
        )}
        <Button
          type="submit"
          variant="outline"
          size="icon-lg"
          aria-label={m.searchBar_searchAriaLabel()}
          className="size-9 shrink-0"
        >
          <Search aria-hidden="true" />
        </Button>
      </ButtonGroup>
    </form>
  );
}
