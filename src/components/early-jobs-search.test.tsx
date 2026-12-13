// @vitest-environment jsdom
import { useRef, useState } from 'react';

import { createMemoryHistory } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { m } from '../paraglide/messages';
import capture from './capture-jobs-search.js?raw';
import { LoadingJobsSearch } from './early-jobs-search';
import { JobsSearchFields } from './jobs-search-fields';

import type { HeaderSearchTerm } from '../lib/header-search';

afterEach(cleanup);

const history = createMemoryHistory({ initialEntries: ['/jobs/design'] });
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history }),
}));

const place = { name: 'London', slug: 'london' };
const suggestions = { suggestions: [], loading: false, onQueryChange: vi.fn() };

function Search({
  ready,
  submit,
}: {
  ready: boolean;
  submit: (query: string, term: HeaderSearchTerm | null) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('Design');
  const [location, setLocation] = useState<typeof place | null>(place);
  const [term, setTerm] = useState<HeaderSearchTerm | null>({
    type: 'category',
    slug: 'design',
    name: 'Design',
  });
  return (
    <form
      onSubmit={(event) => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        submit(query, term);
      }}
    >
      <div ref={bar}>
        {ready ? (
          <JobsSearchFields
            popupSpanRef={bar}
            value={query}
            onValueChange={setQuery}
            onTermChange={setTerm}
            placeholder=""
            location={location}
            onLocationChange={setLocation}
            keywordSuggestions={suggestions}
            locationSuggestions={{ ...suggestions, resolve: async () => null }}
          />
        ) : (
          <LoadingJobsSearch
            placeholder=""
            fields={{
              value: query,
              setValue: setQuery,
              location,
              setLocation,
              term,
              setTerm,
              market: null,
              setMarket: vi.fn(),
            }}
          />
        )}
      </div>
    </form>
  );
}

function typeBeforeMount(entry: 'direct' | 'client' = 'direct') {
  const submit = vi.fn();
  const { rerender } = render(<Search ready={false} submit={submit} />);
  const keyword = () =>
    screen.getByLabelText<HTMLInputElement>(m.searchBar_keywordAriaLabel());
  const input = keyword();
  const form = input.form;
  if (!form) throw new Error('Missing search form');
  if (entry === 'direct') {
    const script = document.createElement('script');
    script.textContent = capture;
    form.insertBefore(script, form.firstChild);
  }
  input.focus();
  fireEvent.input(input, { target: { value: 'research' } });
  return {
    form,
    submit,
    keyword,
    mount: () => rerender(<Search ready submit={submit} />),
  };
}

it.each(['direct', 'client'] as const)(
  'submits the edited keyword once without the stale category on %s navigation',
  (entry) => {
    const { form, submit, mount } = typeBeforeMount(entry);
    form.requestSubmit();
    form.requestSubmit();
    expect(submit).not.toHaveBeenCalled();
    mount();
    expect(submit.mock.calls).toEqual([['research', null]]);
    expect(
      screen.getByLabelText<HTMLInputElement>(
        m.locationCombobox_locationAriaLabel(),
      ).value,
    ).toBe(place.name);
    form.requestSubmit();
    expect(submit).toHaveBeenCalledTimes(2);
  },
);

it('does not restore a cleared location when replacing the loading fields', () => {
  const { mount } = typeBeforeMount();
  const location = () =>
    screen.getByLabelText<HTMLInputElement>(
      m.locationCombobox_locationAriaLabel(),
    );
  expect(location().value).toBe(place.name);
  fireEvent.input(location(), { target: { value: '' } });
  mount();
  expect(location().value).toBe('');
});

it.each(['direct', 'client'] as const)(
  'discards the %s draft and submission even after returning to the original page',
  (entry) => {
    const { form, submit, keyword, mount } = typeBeforeMount(entry);
    fireEvent.input(
      screen.getByLabelText(m.locationCombobox_locationAriaLabel()),
      { target: { value: 'Berlin' } },
    );
    form.requestSubmit();
    history.push('/jobs/engineering');
    history.back();
    mount();
    expect(submit).not.toHaveBeenCalled();
    expect(keyword().value).toBe('Design');
    expect(
      screen.getByLabelText<HTMLInputElement>(
        m.locationCombobox_locationAriaLabel(),
      ).value,
    ).toBe(place.name);
  },
);

it.each(['direct', 'client'] as const)(
  'keeps the selection and cancels an earlier submit if typing continues on %s navigation',
  (entry) => {
    const { form, submit, keyword, mount } = typeBeforeMount(entry);
    form.requestSubmit();
    fireEvent.input(keyword(), { target: { value: 'researcher' } });
    keyword().setSelectionRange(1, 4);
    mount();
    expect(submit).not.toHaveBeenCalled();
    expect(keyword().value).toBe('researcher');
    expect(document.activeElement).toBe(keyword());
    expect([keyword().selectionStart, keyword().selectionEnd]).toEqual([1, 4]);
  },
);
