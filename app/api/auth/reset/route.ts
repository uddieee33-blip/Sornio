import { appOrigin } from '@/lib/auth/origin';
import { detachedNeonAuth } from '@/lib/neon/hosted';
import { isNeonHosted } from '@/lib/neon/config';
/**
 * Password recovery.
 *
 *   POST { email, action } → the provider emails a single-use verification
 *   code (never a link). Completion happens in `/api/auth/password`; sending
 *   a code here never changes a password or creates a session.
 *
 * Two rules that matter more here than anywhere else in the API:
 *
 *   1. **One answer for every outcome.** Whether the address has an account or
 *      has none, the success body is the same. A login form that says "no such user" is a signup form for other
 *      people's accounts; a *recovery* form is worse, because it hands an attacker
 *      a free, unauthenticated list of who banks with you. The message that goes
 *      to a real owner — "check your inbox, and check spam" — costs nothing.
 *   2. **Nothing is sent twice in a minute to the same address.** A forgotten
 *      password is exactly the moment a person hits "Send" three times, and each
 *      attempt is a real email against a real quota. A tight per-address bucket
 *      absorbs the double-tap; the edge's `auth` bucket absorbs a scripted run.
 *
 * In local-first mode there is no hosted account to reset, so the endpoint
 * refuses with `409 no-provider`; this device's own secret is the counter
 * PIN, set on the Security page.
 */

import { NextResponse } from 'next/server';

import { cleanLine, isEmail } from '@/lib/security/validation';
import { clientFingerprint, consume } from '@/lib/security/rate-limit';

const MAX_BODY_BYTES = 4 * 1024;

/** Three requests an hour to one address is generous for a human, useless for a script. */
const RESET_RULE = { limit: 3, windowMs: 60 * 60_000 };

function json(body: unknown, status = 200): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set('cache-control', 'no-store, no-cache, must-revalidate');
  return response;
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ ok: false, error: 'Request body is too large.' }, 413);

  let payload: unknown;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return json({ ok: false, error: 'Expected a JSON body.' }, 400);
  }

  const email = cleanLine((payload as { email?: unknown } | null)?.email, 254);
  if (!isEmail(email)) {
    // Not a valid address, so nothing could be mailed to it either way. The
    // refusal is about the format, never about whether an account exists.
    return json({ ok: false, error: 'Enter a valid email address.' }, 422);
  }

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    '';
  const fingerprint = clientFingerprint({ ip, userAgent: request.headers.get('user-agent') });
  const budget = consume(`auth-reset:${fingerprint}:${email.toLowerCase()}`, RESET_RULE);
  if (!budget.allowed) {
    const minutes = Math.max(1, Math.ceil(budget.retryAfter / 60));
    const response = json({ ok: false, error: `Too many requests. Try again in ${minutes} minutes.` }, 429);
    // Both spellings of the same sentence: `Retry-After` for a client that reads
    // headers, the message for the owner reading the screen.
    response.headers.set('retry-after', String(budget.retryAfter));
    return response;
  }

  if (isNeonHosted()) {
    const action = (payload as { action?: unknown } | null)?.action;
    if (action !== 'request-password' && action !== 'request-verification') return json({ ok: false, error: 'Choose a recovery action.' }, 422);
    try {
      const auth = detachedNeonAuth(appOrigin(request));
      // Exact installed SDK supports the forget-password and email-verification OTP types.
      // Provider responses are deliberately not forwarded (account enumeration).
      await auth.emailOtp.sendVerificationOtp({ email, type: action === 'request-password' ? 'forget-password' : 'email-verification' });
      return json({ ok: true, message: 'If this address has an account, check your inbox for a verification code.' });
    } catch {
      return json({ ok: false, error: 'Account recovery is temporarily unavailable.' }, 503);
    }
  }
  return json({ ok: false, code: 'no-provider', error: 'No hosted account is configured on this device.' }, 409);
}
