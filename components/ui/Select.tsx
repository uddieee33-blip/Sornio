'use client';

/**
 * Shared select control.
 *
 * The same consolidation as `TextInput`: selects were carrying their own
 * border/focus classes, sometimes borrowing the page's `inputClass`, sometimes
 * not, so a category filter and a form field did not look or behave as one
 * control. One implementation keeps the focus ring and tap height consistent
 * with text inputs, which is what makes a form feel like one form.
 */

import type { SelectHTMLAttributes } from 'react';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  compact?: boolean;
};

export function Select({ compact = false, className = '', ...props }: SelectProps) {
  const density = compact ? 'min-h-11 px-3 py-2 text-sm' : 'min-h-11 px-3 py-2.5 text-sm';
  return (
    <select
      {...props}
      className={`w-full min-w-0 rounded-xl border border-stone-200 bg-stone-50 text-stone-900 outline-hidden transition focus:border-brand-500 focus:ring-2 focus:ring-focus ${density} ${className}`}
    />
  );
}
