'use client';

import Link from 'next/link';
import { LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useSignOut } from '@/lib/auth/use-sign-out';
import { useDukaanStore } from '@/lib/store';

function endsAt(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function SessionCard() {
  const { identity } = useDukaanStore();
  const { leave, signingOut: leaving } = useSignOut();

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
          Signing out clears this browser’s session without deleting records or signing you out on other devices.
        </p>

        <Button
          variant="secondary"
          className="mt-3"
          disabled={leaving}
          onClick={() => void leave()}
        >
          <LogOut size={15} />
          {leaving ? 'Signing out…' : 'Sign out'}
        </Button>
      </div>

      {hosted ? <div className="mt-4"><Link href="/auth/reset" className="text-sm font-semibold underline">Change or recover account password using an email code</Link></div> : null}

    </Card>
  );
}
