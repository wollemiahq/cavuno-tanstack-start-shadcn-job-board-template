'use client';

import { useRef, useState, type RefObject } from 'react';

import { Search, X } from 'lucide-react';

import { m } from '../paraglide/messages';

import type { KeywordSuggestionVM } from '@/board/keyword-suggestion';
import { CompanyAvatar } from '@/components/board/company-avatar';
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
  useComboboxSpanAnchor,
} from '@/components/ui/combobox';
import { InputGroupAddon, InputGroupButton } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

export interface KeywordSuggestionState {
  suggestions: KeywordSuggestionVM[];
  loading: boolean;
  onQueryChange: (query: string) => void;
}

interface KeywordComboboxProps extends KeywordSuggestionState {
  value: string;
  placeholder: string;
  onValueChange: (value: string) => void;
  onSelect: (suggestion: KeywordSuggestionVM) => void;
  onClear: () => void;
  className?: string;
  /**
   * The whole search bar this field sits in. The suggestion popup spans its
   * width (still opening under this field) so long names are not clipped.
   */
  popupSpanRef?: RefObject<HTMLElement | null>;
}

/** Jobs keyword autocomplete: companies and canonical terms plus an unrestricted text value. */
export function KeywordCombobox({
  value,
  placeholder,
  suggestions,
  loading,
  onQueryChange,
  onValueChange,
  onSelect,
  onClear,
  className,
  popupSpanRef,
}: KeywordComboboxProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useComboboxAnchor();
  const popupAnchor = useComboboxSpanAnchor(anchorRef, popupSpanRef);
  const inputRef = useRef<HTMLInputElement>(null);

  const clear = () => {
    setOpen(false);
    onQueryChange('');
    onValueChange('');
    onClear();
    inputRef.current?.focus();
  };

  return (
    <Combobox
      items={suggestions}
      filteredItems={suggestions}
      filter={null}
      autoComplete="none"
      // No autoHighlight: the typed text is a valid search on its own, so
      // Enter must submit it. Auto-highlighting the first suggestion made
      // Enter pick that suggestion instead. Arrow keys or hover still
      // highlight one, and Enter then selects it.
      open={open}
      onOpenChange={setOpen}
      inputValue={value}
      itemToStringLabel={(term: KeywordSuggestionVM) => term.name}
      itemToStringValue={(term: KeywordSuggestionVM) => term.id}
      isItemEqualToValue={(term, selected) => term.id === selected.id}
      onInputValueChange={(nextValue, details) => {
        if (details.reason !== 'input-change') return;

        onValueChange(nextValue);
        onQueryChange(nextValue);
        setOpen(Boolean(nextValue.trim()));
      }}
      onValueChange={(term) => {
        if (!term) return;
        setOpen(false);
        onSelect(term);
      }}
    >
      <ComboboxInput
        ref={inputRef}
        anchorRef={anchorRef}
        data-search-field="keyword"
        type="text"
        aria-label={m.searchBar_keywordAriaLabel()}
        placeholder={placeholder}
        showTrigger={false}
        onFocus={() => {
          if (suggestions.length > 0) setOpen(true);
        }}
        className={cn(
          'border-border bg-input/50 h-9 w-full min-w-0 flex-1',
          className,
        )}
      >
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        {value ? (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="button"
              size="icon-xs"
              aria-label={m.searchBar_clearAriaLabel()}
              onClick={clear}
              className="text-muted-foreground"
            >
              <X aria-hidden="true" />
            </InputGroupButton>
          </InputGroupAddon>
        ) : null}
      </ComboboxInput>
      <ComboboxContent anchor={popupAnchor} aria-busy={loading}>
        {loading && suggestions.length === 0 ? (
          <div
            role="status"
            className="text-muted-foreground flex items-center gap-2 px-3 py-2 text-sm"
          >
            <Spinner />
            {m.locationCombobox_searchingText()}
          </div>
        ) : (
          <ComboboxList>
            {(term: KeywordSuggestionVM) => (
              <ComboboxItem key={term.id} value={term}>
                {term.type === 'company' ? (
                  // The row text already names the company; hide the logo's
                  // alt so the option is not announced twice.
                  <span aria-hidden="true" className="contents">
                    <CompanyAvatar
                      name={term.name}
                      logoUrl={term.logoUrl}
                      size="sm"
                    />
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate">{term.name}</span>
                {/* Only the blog scope earns a kind badge, because posts and
                    tags are genuinely different things sitting in one list.
                    The jobs scope drops it: category-vs-skill is an internal
                    taxonomy distinction that means nothing to a visitor, and
                    labelling every row with it was noise. */}
                {term.type === 'post' || term.type === 'tag' ? (
                  <span className="text-muted-foreground text-xs">
                    {term.type === 'post'
                      ? m.searchSuggestion_postBadge()
                      : m.searchSuggestion_tagBadge()}
                  </span>
                ) : null}
              </ComboboxItem>
            )}
          </ComboboxList>
        )}
      </ComboboxContent>
    </Combobox>
  );
}
