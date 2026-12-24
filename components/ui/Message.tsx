'use client';

/**
 * Shared inline feedback message.
 *
 * Nineteen console surfaces each typed the same success/error block from
 * scratch — the colour ramp, the `ring-1 ring-inset`, the `role` flip between
 * `status` and `alert` — and the result was feedback that looked and announced
 * differently from one page to the next. `Message` is the one implementation:
 * green for success, red for errors, amber for warnings, and sky for
 * informational notices. The `role` is set so screen readers announce errors
 * rather than reading them as quiet text.
 *
 * The tone maps to the paint's own ramps (validated by `verify:theme`), so the
 * message is readable on every paint rather than a hardcoded light-theme green
 * sitting on a dark card.
 */

import type { ReactNode } from 'react';

export type MessageTone = 'ok' | 'error' | 'warning' | 'info';
export type MessageVariant = 'feedback' | 'card';

export type MessageProps = {
  tone: MessageTone;
  children: ReactNode;
  /** Extra content, e.g. the "record it in cash instead" actions on the POS. */
  actions?: ReactNode;
  /** `card` keeps the larger bordered treatment used by dashboard alerts. */
  variant?: MessageVariant;
  className?: string;
};

export function Message({ tone, children, actions, variant = 'feedback', className = '' }: MessageProps) {
  const feedbackStyles = {
    ok: 'bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/20',
    error: 'bg-red-500/10 text-red-700 ring-1 ring-inset ring-red-500/20',
    warning: 'bg-amber-500/10 text-amber-800 ring-1 ring-inset ring-amber-500/25',
    info: 'bg-sky-500/10 text-sky-800 ring-1 ring-inset ring-sky-500/20',
  };
  const cardStyles = {
    ok: 'border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-700',
    error: 'border-red-500/20 bg-red-500/[0.07] text-red-700',
    warning: 'border-amber-500/20 bg-amber-500/[0.07] text-amber-700',
    info: 'border-sky-500/20 bg-sky-500/[0.07] text-sky-700',
  };
  const styles = variant === 'card' ? cardStyles[tone] : feedbackStyles[tone];
  const frame = variant === 'card' ? 'rounded-2xl border text-sm' : 'rounded-xl px-3 py-2.5 text-sm';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`${frame} ${styles} ${className}`}
    >
      <div>{children}</div>
      {actions ? <div className="mt-2.5 flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
