import { useRouter } from '@tanstack/react-router';
import { MapPin, Search } from 'lucide-react';

import { m } from '../paraglide/messages';
import { InputGroup, InputGroupAddon, InputGroupInput } from './ui/input-group';

import type { HeaderSearchFields } from './Header';

export const fieldClassName = 'border-border bg-input/50 h-9 min-w-0 flex-1';

export type SearchForm = HTMLFormElement & {
  earlySearch?: {
    controller?: AbortController;
    keyword?: string;
    place?: string;
    focus?: HTMLInputElement;
    restore?: (input: HTMLInputElement) => void;
    submit?: boolean;
  };
};

// Keep both controls editable while the autocomplete chunk downloads.
export function LoadingJobsSearch({
  fields,
  placeholder,
}: {
  fields: HeaderSearchFields;
  placeholder: string;
}) {
  const { history } = useRouter();
  return (['keyword', 'place'] as const).map((name) => {
    const keyword = name === 'keyword';
    return (
      <InputGroup key={name} className={fieldClassName}>
        <InputGroupInput
          data-search-field={name}
          autoComplete="off"
          aria-label={
            keyword
              ? m.searchBar_keywordAriaLabel()
              : m.locationCombobox_locationAriaLabel()
          }
          placeholder={
            keyword ? placeholder : m.locationCombobox_placeholderText()
          }
          defaultValue={
            keyword
              ? fields.value
              : (fields.location?.name ?? fields.location?.slug ?? '')
          }
          ref={(input) => {
            if (!input?.form) return;
            const form: SearchForm = input.form;
            const state: NonNullable<SearchForm['earlySearch']> =
              (form.earlySearch ??= {});
            input.value = state[name] ?? input.defaultValue;
            // Take over from the parser script once the fallback is interactive.
            state.controller?.abort();
            state.restore?.(input);
            input.oninput = () => {
              state[name] = input.value;
              state.submit = false;
            };
            if (keyword) {
              form.onsubmit = (event) => {
                event.preventDefault();
                state.submit = true;
              };
            }
            // A push or history traversal supersedes this draft immediately,
            // even while the next loader is pending. Desktop auto-selection
            // replaces the current entry without leaving the listing.
            const path = history.location.pathname;
            const stop =
              keyword &&
              history.subscribe(({ action, location }) => {
                if (action.type === 'REPLACE' && path === location.pathname)
                  return;
                form.reset();
                const draft = form.earlySearch;
                if (!draft) return;
                delete draft.submit;
                delete draft.keyword;
                delete draft.place;
                delete draft.focus;
              });
            return () => {
              if (stop) {
                stop();
                form.onsubmit = null;
              }
              if (document.activeElement === input) state.focus = input;
              else if (state.focus === input) state.focus = undefined;
            };
          }}
        />
        <InputGroupAddon>{keyword ? <Search /> : <MapPin />}</InputGroupAddon>
      </InputGroup>
    );
  });
}
