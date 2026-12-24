'use client';

/**
 * The session card — who this device says you are, and how to end or change it.
 *
 * It sits on the same page as the counter PIN on purpose. Those are the two
 * secrets in a DukaanOS install, and they answer two different questions:
 *
 *   • the **counter PIN** proves somebody at this keyboard is the owner, on this
 *     device, against a hash the device holds; and
 *   • the **session** proves this device is allowed to see a business at all, on
 *     the server, and it is what every audit entry is attributed to.
 *
 * Two failure modes follow from confusing them, and both are worth naming: a
 * forgotten PIN has no server-side reset (the answer is to reset the device
 * state), and a forgotten *account* password has no meaning on this device (the
 * answer is a provider email, which is why the field below only exists where
 * there is a provider).
 *
 * The password form is the second half of recovery. A reset link that only signs
 * you back in leaves the stolen password working; this one does not, and the
 * session is re-minted with a fresh id when it succeeds, so the token that was in
 * circulation before the change is not the one that keeps the console open.
 */

import { useState } from 'react';
import Link from 'next/link';
import { LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { signOutAndLeave } from '@/lib/auth/client';
import { useDukaanStore } from '@/lib/store';

function endsAt(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function SessionCard() {
  const { identity } = useDukaanStore();
  const [leaving, setLeaving] = useState(false);

  const hosted = identity?.provider === 'neon';
  const signedInAs = identity ? `Signed in as ${identity.displayName}` : 'Not signed in.';


  return (
    <Card className="animate-fade-up mt-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <CardTitle icon={<UserRound size={17} />}>Your session</CardTitle>
        <Badge tone={hosted ? 'emerald' : 'amber'} dot>
          {hosted ? 'Neon (staged)' : 'Local demo mode'}
        </Badge>
      </div>

      <div className="rounded-xl bg-stone-50 p-4 ring-1 ring-inset ring-stone-200">
        <p className="flex items-center gap-2 text-sm font-semibold text-stone-800">
          <ShieldCheck size={15} className={hosted ? 'text-emerald-700' : 'text-amber-700'} />
          {signedInAs}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
          {identity?.expiresAt
            ? `This access ends ${endsAt(identity.expiresAt)}${identity.remember ? '' : ', or when you close this browser — whichever comes first'}.`
            : 'This console has no expiring access to show: the session comes from a provider that has not issued one to this app.'}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
          Signing out ends access on this device and leaves your records here, encrypted. It does not delete anything,
          and it does not sign you out on any other device.
        </p>

        <Button
          variant="secondary"
          className="mt-3"
          disabled={leaving}
          onClick={() => {
            setLeaving(true);
            void signOutAndLeave();
          }}
        >
          <LogOut size={15} />
          {leaving ? 'Signing out…' : 'Sign out'}
        </Button>
      </div>

      {hosted ? <div className="mt-4"><Link href="/auth/reset" className="text-sm font-semibold underline">Change or recover account password using an email code</Link></div> : null}

    </Card>
  );
}
