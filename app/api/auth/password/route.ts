import { appOrigin } from '@/lib/auth/origin';
import { detachedNeonAuth } from '@/lib/neon/hosted';
import { STEP_UP_COOKIE } from '@/lib/auth/step-up';
import { PLAN_COOKIE, planCookieOptions } from '@/lib/plans';
import { clearedOwnerSession } from '@/lib/auth/cookie';
import { cleanLine, isEmail } from '@/lib/security/validation';
import { isNeonHosted } from '@/lib/neon/config';
/**
 * Setting a new password on an account.
 *
 *   POST { password } → the provider updates it, and the session is rotated.
 *
 * This endpoint exists because a recovery link that only *signs you back in* is
 * not a recovery. If the link alone were enough, whoever read the mail would keep
 * the old password working — and the owner would have no reason, ever, to change
 * the thing that was actually compromised. So the flow this app generates is
 * "confirm the code → land on the Security page with a password field in front of
 * you → the account is only usable again once that field is filled".
 *
 * Two things happen on success, in this order:
 *
 *   1. the provider changes the password — the only place a password is written;
 *   2. the DukaanOS session is re-minted with a fresh `sid`. A password change is
 *      precisely the moment to stop trusting the token that was in circulation
 *      beforehand, even though the old one still *verifies* (an HMAC cannot be
 *      "unsaid"). The old cookie is replaced here, on the same response, so the
 *      rotation is not a promise about the next page load — it is this one.
 *
 * What is required first, in order: a live provider session (checked against the
 * provider, not against a cookie's existence), a password that clears the same
 * strength bar the signup form asks for, and the CSRF token the edge enforces for
 * every mutating request on `/api/*`.
 */

import { NextResponse } from 'next/server';

import { getGuardedServerClient } from '@/lib/security/guard';
import { sessionSecretConfigError, sessionVerificationSecret } from '@/lib/security/session';
import { transportForRequest } from '@/lib/security/transport';
import { LIMITS, passwordStrength } from '@/lib/security/validation';
import {
  AUTH_COOKIE,
  actorNameFor,
  ownerSessionCookie,
  resolveMembership,
  sealOwnerSession,
} from '@/lib/auth';

const MAX_BODY_BYTES = 4 * 1024;

/** A changed password should not inherit the session that came in with it. */
const NEW_SESSION_TTL_REMEMBER = true;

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

  // Checked before the provider is touched: `updateUser` would change the
  // password and then the session rotation below would fail closed, leaving
  // the owner with a changed password, an old cookie, and an error message
  // that explains nothing. Refuse up front, with the shared configuration
  // error, while nothing has happened yet.
  if (sessionVerificationSecret() === null) {
    return json({ ok: false, code: 'sessions-disabled', error: sessionSecretConfigError() }, 503);
  }

  if (isNeonHosted()) {
    const body = payload as { action?: unknown; email?: unknown; otp?: unknown; password?: unknown } | null;
    const email = cleanLine(body?.email, 254);
    const otp = typeof body?.otp === 'string' ? body.otp.trim() : '';
    if (!isEmail(email) || !/^\d{6,8}$/.test(otp)) return json({ ok: false, error: 'Enter a valid email and verification code.' }, 422);
    try {
      const auth = detachedNeonAuth(appOrigin(request));
      if (body?.action === 'verify-email') {
        const result = await auth.emailOtp.verifyEmail({ email, otp });
        // This never mints an app session, even if the provider verifies email.
        return result.error || !result.data ? json({ ok: false, error: 'The code is invalid or expired.' }, 400) : json({ ok: true });
      }
      if (body?.action !== 'reset-password') return json({ ok: false, error: 'Choose a recovery action.' }, 422);
      const password = typeof body.password === 'string' ? body.password : '';
      if (password.length < LIMITS.minPassword || password.length > 128 || passwordStrength(password).score < 2)
        return json({ ok: false, error: 'Choose a stronger password (8–128 characters).' }, 422);
      const result = await auth.emailOtp.resetPassword({ email, otp, password });
      if (result.error || !result.data?.success) return json({ ok: false, error: 'The code is invalid or expired, or the password could not be reset.' }, 400);
      const transport = transportForRequest(request);
      const response = json({ ok: true, message: 'Password changed. Sign in again.' });
      response.cookies.set(AUTH_COOKIE, '', clearedOwnerSession(transport));
      response.cookies.set(STEP_UP_COOKIE, '', clearedOwnerSession(transport));
      response.cookies.set(PLAN_COOKIE, '', { ...planCookieOptions(transport), maxAge: 0 });
      return response;
    } catch { return json({ ok: false, error: 'Account recovery is temporarily unavailable.' }, 503); }
  }

  const password = typeof (payload as { password?: unknown } | null)?.password === 'string'
    ? String((payload as { password: string }).password)
    : '';

  // The same bar as the sign-up form, checked here too — a client that skips the
  // form must not be able to set `password123` on a business's account.
  if (password.length < LIMITS.minPassword) {
    return json({ ok: false, error: `Password must be at least ${LIMITS.minPassword} characters.` }, 422);
  }
  if (passwordStrength(password).score < 2) {
    return json({ ok: false, error: 'Choose something stronger. Mix upper case, a number, and a symbol.' }, 422);
  }

  const client = await getGuardedServerClient();
  if (!client) {
    return json({
      ok: false,
      code: 'no-provider',
      error: 'This build has no account to change. The secret on this device is the counter PIN, which is set below.',
    }, 409);
  }

  try {
    const { data, error } = await client.auth.updateUser({ password });
    if (error) {
      return json({ ok: false, error: 'The password could not be changed. Request a fresh reset link and try again.' }, 400);
    }

    const userId = data.user?.id;
    if (!userId) return json({ ok: false, error: 'The password could not be changed. Request a fresh reset link and try again.' }, 400);

    const membership = await resolveMembership(userId);
    const issued = await sealOwnerSession({
      userId,
      tenantId: membership?.tenantId ?? '',
      role: membership?.role ?? 'owner',
      displayName: actorNameFor(data.user?.email),
      remember: NEW_SESSION_TTL_REMEMBER,
    });

    const response = json({ ok: true, changed: true });
    response.cookies.set(AUTH_COOKIE, issued.value, ownerSessionCookie(transportForRequest(request), issued.maxAge));
    return response;
  } catch {
    return json({ ok: false, code: 'unreachable', error: 'Could not reach the authentication service. Please try again.' }, 503);
  }
}
