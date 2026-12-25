/** Server-side check for an unexpired password confirmation on this session. */
import { cookies } from 'next/headers';
import { AUTH_COOKIE, openOwnerSession } from '@/lib/auth';
import { sessionVerificationSecret } from '@/lib/security/session';
import { STEP_UP_COOKIE, verifyStepUpToken } from './step-up';

export async function hasFreshStepUp(userId: string): Promise<boolean> {
  try {
    const secret = sessionVerificationSecret();
    if (!secret) return false;
    const store = await cookies();
    const session = await openOwnerSession(store.get(AUTH_COOKIE)?.value);
    if (!session || session.userId !== userId || !session.sid) return false;
    return verifyStepUpToken(store.get(STEP_UP_COOKIE)?.value, userId, session.sid, secret);
  } catch {
    return false;
  }
}
