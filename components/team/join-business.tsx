'use client';

import { isNeonHosted } from '@/lib/neon/config';

/** Invitation redemption remains closed until the hosted contract is qualified. */
export function JoinBusiness({ compact = false }: { compact?: boolean }) {
  if (!isNeonHosted()) return null;
  return <p className={`rounded-xl border border-stone-200 text-sm text-stone-600 ${compact ? 'p-4' : 'p-5'}`} role="status">Joining an existing business is not yet enabled on Neon.</p>;
}
