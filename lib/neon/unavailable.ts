import { NextResponse } from 'next/server';
/** An unqualified hosted operation must never fall back to a privileged caller. */
export function hostedOperationUnavailable(feature: string) {
  return NextResponse.json({ ok: false, code: 'hosted-operation-unavailable', error: feature + ' is not yet enabled on Neon. Existing records are unchanged.' },
    { status: 503, headers: { 'cache-control': 'no-store' } });
}
