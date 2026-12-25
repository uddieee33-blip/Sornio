'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { FlaskConical, Sprout, X } from 'lucide-react';
import { useDukaanStore } from '@/lib/store';
import { usePortal } from '@/lib/portals/portal-provider';

/**
 * Hands focus to the page heading after a banner control unmounts, so keyboard
 * users are not dropped onto <body> mid-interaction.
 */
function focusMainHeading() {
  const heading = document.querySelector<HTMLElement>('main#main h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

/**
 * Makes the zero-start / demo-data separation explicit everywhere in the console:
 * - Demo business loaded  → amber bar, clearly flagged sample data.
 * - Fresh real business   → quiet invitation to load the demo or start recording.
 */
export function DemoBanner() {
  const { state, actions, hydrated } = useDukaanStore();
  const { portal } = usePortal();
  const [dismissed, setDismissed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const returnButtonRef = useRef<HTMLButtonElement>(null);
  const wasDemo = useRef(state.demoMode);

  // Loading or leaving the demo swaps this banner out from under the keyboard:
  // keep focus on a live control instead of dropping it to <body>.
  useEffect(() => {
    if (state.demoMode === wasDemo.current) return;
    const nowDemo = state.demoMode;
    wasDemo.current = nowDemo;
    if (nowDemo) returnButtonRef.current?.focus();
    else focusMainHeading();
  }, [state.demoMode]);

  // Dismissing unmounts the focused Dismiss button — same handover.
  useEffect(() => {
    if (!dismissed) return;
    const frame = requestAnimationFrame(focusMainHeading);
    return () => cancelAnimationFrame(frame);
  }, [dismissed]);

  if (state.demoMode) {
    return (
      <div className="flex flex-col gap-2.5 border-b border-amber-500/25 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-700 sm:flex-row sm:items-center sm:justify-between md:px-8">
        <p className="flex min-w-0 items-start gap-2 font-semibold leading-relaxed">
          <FlaskConical size={14} className="mt-0.5 shrink-0" />
          <span>
            DEMO BUSINESS — sample data in the {portal.name} console, clearly separated from real records.
          </span>
        </p>
        <button
          ref={returnButtonRef}
          onClick={() => {
            actions.leaveDemo();
          }}
          className="touch-manipulation min-h-11 self-start rounded-lg bg-amber-500/15 px-3 py-2 font-bold ring-1 ring-inset ring-amber-500/30 transition hover:bg-amber-500/25 sm:shrink-0"
        >
          Return to your business
        </button>
      </div>
    );
  }

  const isFresh = state.transactions.length === 0 && state.products.length === 0;
  if (!isFresh || dismissed) return null;

  return (
    <div className="workspace-welcome-banner flex flex-col gap-2.5 border-b border-brand-500/20 bg-brand-500/[0.07] px-4 py-3 text-xs text-brand-700 sm:flex-row sm:items-center sm:justify-between md:px-8">
      <p className="flex min-w-0 items-start gap-2 font-semibold leading-relaxed">
        <Sprout size={14} className="mt-0.5 shrink-0" />
        <span>
          Your business starts at ₹0 — record real activity, or load the sample business to explore.
          {hydrated ? null : (
            <span role="status" className="ml-1.5 font-normal opacity-75">
              Preparing your workspace…
            </span>
          )}
          {loadError ? (
            <span role="alert" className="ml-1.5 font-bold text-red-700">
              {loadError}
            </span>
          ) : null}
        </span>
      </p>
      <span className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:shrink-0">
        <Link href="/products?new=1" className="hidden min-h-11 items-center rounded-lg bg-stone-100 px-3 py-2 font-bold text-stone-800 ring-1 ring-inset ring-stone-200 transition hover:bg-stone-200 sm:inline-flex">
          Add first product
        </Link>
        <button
          onClick={() => {
            const result = actions.loadDemoBusiness();
            setLoadError(result.ok ? null : result.error ?? 'Could not load the sample business. Try again.');
          }}
          disabled={!hydrated}
          className="touch-manipulation min-h-11 flex-1 rounded-lg bg-brand-500/20 px-3 py-2 font-bold ring-1 ring-inset ring-brand-400/30 transition hover:bg-brand-500/30 disabled:opacity-50 sm:flex-none"
        >
          Load demo business
        </button>
        <button
          onClick={() => setDismissed(true)}
          aria-label="Dismiss"
          className="touch-manipulation flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-600 transition hover:bg-stone-100 hover:text-stone-900"
        >
          <X size={15} />
        </button>
      </span>
    </div>
  );
}
