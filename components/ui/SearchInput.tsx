'use client';

/**
 * Shared search input.
 *
 * Five places hand-rolled the same markup — a relative wrapper, a `Search`
 * icon pinned to the left with `-translate-y-1/2`, an `pl-9`/`pl-10` offset,
 * and the input's own focus ring — each with slightly different padding. One
 * component removes the drift and, because the icon is `aria-hidden`, keeps
 * the input the only thing in the tab order and the only thing announced.
 *
 * Callers provide the accessible label and placeholder through standard input
 * attributes, so this component does not add copy to the i18n catalogue.
 * `controlsId` preserves the relationship between a filter and its results.
 */

import { useId } from 'react';
import { Search } from 'lucide-react';
import { TextInput } from './TextInput';

export type SearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name for the search field. */
  'aria-label': string;
  placeholder?: string;
  /** Width class for the wrapper. Defaults to a compact, filter-friendly width. */
  className?: string;
  /** Accessible control id (useful for `aria-controls` wiring). */
  id?: string;
  /** Id of the results region this input filters. */
  controlsId?: string;
  compact?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
};

export function SearchInput({
  value,
  onChange,
  placeholder,
  'aria-label': ariaLabel,
  className = '',
  id,
  controlsId,
  compact = false,
  disabled = false,
  autoFocus = false,
}: SearchInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <div className={`relative ${className}`}>
      <Search
        size={15}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-500"
        aria-hidden="true"
      />
      <TextInput
        id={inputId}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-controls={controlsId}
        compact={compact}
        disabled={disabled}
        autoFocus={autoFocus}
        className="pl-9"
      />
    </div>
  );
}
