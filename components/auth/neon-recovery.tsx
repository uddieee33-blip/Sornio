'use client';
import { useState } from 'react';
import Link from 'next/link';
import { requestNeonCode, completeNeonCode } from '@/lib/auth/client';

export function NeonRecovery() {
  const [email, setEmail] = useState('');
  const [purpose, setPurpose] = useState<'request-password' | 'request-verification'>('request-password');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const field = 'w-full rounded-lg border border-stone-300 bg-transparent px-3 py-2 text-sm';
  const choose = (value: typeof purpose) => { setPurpose(value); setSent(false); setOtp(''); setPassword(''); setDone(false); setMessage(''); };
  async function send(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setMessage('');
    const result = await requestNeonCode(email, purpose);
    setBusy(false); setSent(result.ok); setMessage(result.message || result.error || '');
  }
  async function finish(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setMessage('');
    const result = await completeNeonCode(email, otp, purpose === 'request-password' ? 'reset-password' : 'verify-email', purpose === 'request-password' ? password : undefined);
    setBusy(false); setOtp(''); setPassword('');
    if (result.ok) { setDone(true); setMessage(purpose === 'request-password' ? 'Password changed. Verify your email if required, then sign in.' : 'Email verified. Set your password if needed, then sign in.'); }
    else setMessage(result.error || 'The code could not be verified.');
  }
  return <section className="mt-6 space-y-4 rounded-2xl border border-stone-200 p-5">
    <p className="text-sm">Use the email from your existing Sornio account. Migrated accounts may need both email verification and a new password.</p>
    <div className="flex flex-wrap gap-2">
      <button disabled={busy} type="button" aria-pressed={purpose === 'request-password'} onClick={() => choose('request-password')} className="rounded-lg border border-stone-300 px-3 py-2 text-sm">Reset password</button>
      <button disabled={busy} type="button" aria-pressed={purpose === 'request-verification'} onClick={() => choose('request-verification')} className="rounded-lg border border-stone-300 px-3 py-2 text-sm">Verify email</button>
    </div>
    {!done && <form className="space-y-3" onSubmit={sent ? finish : send}>
      <label className="block text-sm font-medium">Account email<input className={field} type="email" value={email} disabled={busy || sent} onChange={e => setEmail(e.target.value)} required autoComplete="email" maxLength={254}/></label>
      {sent && <>
        <label className="block text-sm font-medium">Email code<input className={field} value={otp} onChange={e => setOtp(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8}/></label>
        {purpose === 'request-password' && <label className="block text-sm font-medium">New password<input className={field} type="password" required minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password"/></label>}
      </>}
      <button type="submit" disabled={busy} className="w-full rounded-lg bg-stone-900 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? 'Working…' : sent ? 'Confirm code' : 'Send email code'}</button>
      {sent && <button type="button" disabled={busy} onClick={() => {setSent(false); setOtp(''); setPassword('');}} className="text-sm underline">Request another code or change email</button>}
    </form>}
    {message && <p role="status" aria-live="polite" className="text-sm">{message}</p>}
    <Link href="/auth" className="inline-block text-sm font-semibold underline">Back to sign in</Link>
  </section>;
}
