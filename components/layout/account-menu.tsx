'use client';

/** Shared sidebar and drawer control. Acknowledged sign-out discards the
 * in-memory console with a full document load; it does not delete its vault. */
import { Loader2, LogOut, UserRound } from 'lucide-react';
import type { RenderedIdentity } from '@/lib/auth/client';
import { useSignOut } from '@/lib/auth/use-sign-out';

/** `12 Mar, 09:40` — long enough to be useful, short enough for a top bar. */
function endsAt(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function AccountRow({ identity }: { identity: RenderedIdentity | null }) {
  const { leave, signingOut: busy } = useSignOut();
  if (!identity) return null;

  const expiry = identity.expiresAt ? endsAt(identity.expiresAt) : '';

  return (
    <div className="rounded-xl bg-stone-50 p-3 ring-1 ring-inset ring-stone-200">
      <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-stone-900">
        <UserRound size={11} className="shrink-0 text-brand-500" />
        {identity.displayName}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-stone-600">
        {identity.provider === 'local' ? 'Local demo mode' : expiry ? `Session ends ${expiry}` : 'Signed in'}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void leave()}
        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 transition hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-700 disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <LogOut size={12} />}
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
}
