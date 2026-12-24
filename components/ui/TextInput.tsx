'use client';

/**
 * Shared text input.
 *
 * Until R32 every console page declared its own `inputClass` — twenty-three
 * copies across six subtly different variants, which meant six different
 * focus rings, six different border treatments and six different touch-target
 * heights on the same kind of control. A shopkeeper cannot tell those apart,
 * but a screen reader and a finger both feel every one of them. This is the
 * single source of truth: one ring, one border, one tap height, everywhere.
 *
 * The focus indicator is the paint's own `--c-focus` token (validated against
 * WCAG 1.4.11 by `verify:theme`), not a hand-picked brand colour, so it stays
 * visible on every paint and every surface. `outline-hidden` removes the
 * browser default outline and hands control to that ring.
 *
 * All copy is passed in by the caller, so this component adds no strings to
 * the i18n catalogue and every label stays where the feature that owns it is.
 */

import type { InputHTMLAttributes } from 'react';

export type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  /** Visually compact variant for dense filter rows and table inline edits. */
  compact?: boolean;
};

export function TextInput({ compact = false, className = '', ...props }: TextInputProps) {
  const density = compact ? 'min-h-11 px-3 py-2 text-sm' : 'min-h-11 px-3 py-2.5 text-sm';
  return (
    <input
      {...props}
      className={`w-full min-w-0 rounded-xl border border-stone-200 bg-stone-50 text-stone-900 placeholder-stone-500 outline-hidden transition focus:border-brand-500 focus:ring-2 focus:ring-focus ${density} ${className}`}
    />
  );
}
