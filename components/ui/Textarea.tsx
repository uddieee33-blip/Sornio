'use client';

/**
 * Shared textarea.
 *
 * Business settings and onboarding use multi-line free text; the console had
 * each one hand-rolling its own border and focus ring. This keeps that
 * consistent with `TextInput` so a form with one field and a form with
 * several read as the same form.
 */

import type { TextareaHTMLAttributes } from 'react';

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  compact?: boolean;
};

export function Textarea({ compact = false, className = '', ...props }: TextareaProps) {
  const density = compact ? 'min-h-11 px-3 py-2 text-sm' : 'min-h-11 px-3 py-2.5 text-sm';
  return (
    <textarea
      {...props}
      className={`min-h-11 w-full min-w-0 rounded-xl border border-stone-200 bg-stone-50 text-stone-900 placeholder-stone-500 outline-hidden transition focus:border-brand-500 focus:ring-2 focus:ring-focus ${density} ${className}`}
    />
  );
}
