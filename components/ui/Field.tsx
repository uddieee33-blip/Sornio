'use client';

/**
 * Shared form layout and label.
 *
 * The console labelled its inputs three different ways across a dozen pages,
 * so the same field did not look the same in two places. `Field` supplies the
 * spacing and optional helper text; `FieldLabel` supplies one label treatment.
 * Both accept their copy as children, keeping labels beside the feature that
 * owns them and preserving the i18n extractor's source-copy contract.
 *
 * Wire `htmlFor` to the control's `id` so assistive technology announces the
 * field with its label rather than a bare input.
 */

import type { ReactNode } from 'react';

export type FieldProps = {
  /** Optional helper text under the control. */
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function Field({ hint, children, className = '' }: FieldProps) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      {children}
      {hint ? <p className="mt-0.5 text-[11px] leading-relaxed text-stone-500">{hint}</p> : null}
    </div>
  );
}

export type FieldLabelProps = {
  htmlFor?: string;
  /** Adds a visual required marker. Native `required` should also be set on the control. */
  required?: boolean;
  children: ReactNode;
  className?: string;
};

export function FieldLabel({ htmlFor, required = false, children, className = '' }: FieldLabelProps) {
  return (
    <label htmlFor={htmlFor} className={`block text-xs font-semibold uppercase tracking-wide text-stone-600 ${className}`}>
      {children}
      {required ? <span className="ml-0.5 text-red-600" aria-hidden="true">*</span> : null}
    </label>
  );
}

/** Fieldset equivalent of `FieldLabel`, for grouped choices. */
export function FieldLegend({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <legend className={`block text-xs font-semibold uppercase tracking-wide text-stone-600 ${className}`}>{children}</legend>;
}
