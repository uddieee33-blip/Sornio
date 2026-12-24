import { detachedNeonAuth, neonAuth } from '@/lib/neon/hosted';
import { appOrigin } from '@/lib/auth/origin';
import { isNeonHosted } from '@/lib/neon/config';
/**
 * Re-check the current account password and issue a short-lived step-up proof.
 * This confirms the existing app session; it never re-mints its session cookie.
 */
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { AUTH_COOKIE, currentIdentity, openOwnerSession, ownerSessionCookie } from '@/lib/auth';
import { getGuardedServerClient, getSessionUser } from '@/lib/security/guard';
import { sessionSecretConfigError, sessionVerificationSecret } from '@/lib/security/session';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/supabase/config';
import { transportForRequest } from '@/lib/security/transport';
import { LIMITS } from '@/lib/security/validation';
import { createStepUpToken, STEP_UP_COOKIE, STEP_UP_TTL_SECONDS } from '@/lib/auth/step-up';

const MAX_BODY_BYTES = 4 * 1024;
const PASSWORD_MISMATCH = 'That password did not match this account.';

function json(body: unknown, status = 200): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set('cache-control', 'no-store, no-cache, must-revalidate');
  return response;
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: 'Request body is too large.' }, 413);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return json({ ok: false, error: 'Expected a JSON body.' }, 400);
  }

  // The deployment must be able to sign the proof before any provider calls or
  // cookie writes occur. The main owner-session cookie is intentionally not
  // touched by this route.
  const secret = sessionVerificationSecret();
  if (secret === null) {
    return json({ ok: false, code: 'sessions-disabled', error: sessionSecretConfigError() }, 503);
  }

  const password = typeof (payload as { password?: unknown } | null)?.password === 'string'
    ? (payload as { password: string }).password
    : '';
  if (password.length < LIMITS.minPassword) {
    return json({ ok: false, error: `Password must be at least ${LIMITS.minPassword} characters.` }, 422);
  }

  if (isNeonHosted()) {
    // A fresh detached SDK session confirms the password without replacing
    // either the main provider cookie or the signed app session.
    const identity = await currentIdentity();
    const store = await cookies();
    const session = await openOwnerSession(store.get(AUTH_COOKIE)?.value);
    if (!identity || identity.provider !== 'neon' || !session?.providerSessionId || session.userId !== identity.userId || !session.sid)
      return json({ ok: false, error: 'Sign in required.' }, 401);
    try {
      const live = await neonAuth().getSession({ query: { disableCookieCache: "true" } });
      if (live.error || !live.data?.user.email || live.data.session.id !== session.providerSessionId)
        return json({ ok: false, error: 'Sign in required.' }, 401);
      const proof = detachedNeonAuth(appOrigin(request));
      const result = await proof.signIn.email({ email: live.data.user.email, password, rememberMe: false });
      if (result.error || !result.data?.user)
        return json({ ok: false, error: PASSWORD_MISMATCH }, 401);
      let valid = false;
      try {
        const check = await proof.getSession({ query: { disableCookieCache: "true" } });
        valid = !check.error && check.data?.user.id === live.data.user.id &&
          check.data.session.id !== live.data.session.id && check.data.session.token === result.data.token &&
          result.data.user.id === live.data.user.id;
      } finally {
        // The proof session must be revoked before issuing the step-up token.
        const revoked = await proof.signOut();
        if (revoked.error) valid = false;
      }
      const current = await currentIdentity();
      const latest = await openOwnerSession((await cookies()).get(AUTH_COOKIE)?.value);
      if (!valid || !current || current.userId !== identity.userId || current.tenantId !== identity.tenantId ||
          current.role !== identity.role || latest?.sid !== session.sid || latest.providerSessionId !== session.providerSessionId)
        return json({ ok: false, error: 'Could not confirm the current session.' }, 401);
      const token = await createStepUpToken(identity.userId, session.sid, secret);
      const response = json({ ok: true, confirmed: true, expiresIn: STEP_UP_TTL_SECONDS });
      response.cookies.set(STEP_UP_COOKIE, token, ownerSessionCookie(transportForRequest(request), STEP_UP_TTL_SECONDS));
      return response;
    } catch { return json({ ok: false, error: 'Could not reach the authentication service. Please try again.' }, 503); }
  }

  // In local-first mode there is no account password to confirm. Check the
  // guarded provider before resolving identity so that mode receives the same
  // explicit refusal as other password-only account actions.
  const guardedClient = await getGuardedServerClient();
  if (!guardedClient) {
    return json({
      ok: false,
      code: 'no-provider',
      error: 'This build has no account password to confirm. Use the console passcode set on this device.',
    }, 409);
  }

  const identity = await currentIdentity();
  if (!identity || identity.provider !== 'supabase') {
    return json({ ok: false, error: 'Sign in required.' }, 401);
  }

  const user = await getSessionUser();
  if (!user?.email || user.id !== identity.userId) {
    return json({ ok: false, error: 'Sign in required.' }, 401);
  }

  const store = await cookies();
  const session = await openOwnerSession(store.get(AUTH_COOKIE)?.value);
  if (!session || session.userId !== user.id || !session.sid) {
    return json({ ok: false, error: 'Sign in required.' }, 401);
  }

  try {
    // Use a non-persistent Auth client for the credential check. Supabase may
    // return a fresh access/refresh pair from signInWithPassword; it belongs to
    // this one check and must not replace either the provider cookie or the
    // DukaanOS session cookie.
    const proofClient = createClient(getSupabaseUrl(), getSupabasePublishableKey(), {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data, error } = await proofClient.auth.signInWithPassword({ email: user.email, password });
    if (error || data.user?.id !== user.id) {
      return json({ ok: false, error: PASSWORD_MISMATCH }, 401);
    }

    const token = await createStepUpToken(user.id, session.sid, secret);
    const response = json({ ok: true, confirmed: true, expiresIn: STEP_UP_TTL_SECONDS });
    response.cookies.set(
      STEP_UP_COOKIE,
      token,
      ownerSessionCookie(transportForRequest(request), STEP_UP_TTL_SECONDS),
    );
    return response;
  } catch {
    return json({ ok: false, error: 'Could not reach the authentication service. Please try again.' }, 503);
  }
}
