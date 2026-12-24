import { NextResponse } from 'next/server';
import { NEON_AUTH_SESSION_COOKIE_NAME, NEON_AUTH_SESSION_DATA_COOKIE_NAME, parseCookieValue } from '@neon/auth/server';
import { STEP_UP_COOKIE } from '@/lib/auth/step-up';
import type { ProviderRevocation } from '@/lib/auth/types';
import { isNeonHosted, neonEnrollmentEnabled } from '@/lib/neon/config';
import { detachedNeonAuth, neonAuth, neonGateway } from '@/lib/neon/hosted';
import { selectMembership } from '@/lib/neon/server-gateway.mjs';
import { snapshotFromRow } from '@/lib/sync/profile';

import { sessionSecretConfigError, sessionVerificationSecret } from '@/lib/security/session';
import { transportForRequest } from '@/lib/security/transport';
import { LIMITS, cleanLine, isEmail, passwordStrength } from '@/lib/security/validation';
import {
  AUTH_COOKIE,
  actorNameFor,
  appOrigin,
  clearedOwnerSession,
  currentIdentity,
  localOwnerSession,
  openOwnerSession,
  ownerSessionCookie,
  renderable,
  safeNext,
  sealOwnerSession,
  signInFallback,
} from '@/lib/auth';
import { PLAN_COOKIE, planCookieOptions, sealPlanRecord, type PlanRecord } from '@/lib/plans';
import { hostedSignInDestination } from '@/lib/auth/routes';

/** An email is capped at 254 by RFC 5321; a password longer than this is a bug. */
const MAX_BODY_BYTES = 8 * 1024;

function json(body: unknown, status = 200): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set('cache-control', 'no-store, no-cache, must-revalidate');
  return response;
}

/** Everything the fields have to survive before any network call is made. */
function readCredentials(payload: unknown): { email: string; password: string; remember: boolean } | string {
  const body = payload as { email?: unknown; password?: unknown; remember?: unknown } | null;
  const email = cleanLine(body?.email, 254);
  if (!isEmail(email)) return 'Enter a valid email address.';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (password.length < LIMITS.minPassword) return `Password must be at least ${LIMITS.minPassword} characters.`;
  return { email, password, remember: body?.remember !== false };
}

/** GET — report the identity, mutate nothing. */
export async function GET() {
  const identity = await currentIdentity();
  return json({
    ok: true,
    signedIn: identity !== null,
    mode: isNeonHosted() ? 'neon' : 'local',
    identity: renderable(identity),
  });
}

export async function POST(request: Request) {
  // Bounded before parsing: this endpoint is reachable anonymously by design, and
  // a 40 MB body is a denial of service even when the answer is 401.
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ ok: false, error: 'Request body is too large.' }, 413);

  let payload: unknown;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return json({ ok: false, error: 'Expected a JSON body.' }, 400);
  }

  const action = (payload as { action?: unknown } | null)?.action;
  if (action !== 'sign-in' && action !== 'sign-up' && action !== 'confirm') {
    return json({ ok: false, error: 'Unknown action.' }, 422);
  }

  // Minting is the fail-closed half of the session secret: a production
  // deployment without a usable DUKAANOS_SESSION_SECRET must not open sessions.
  // Say so in words — this is the one door an owner walks up to, and a bare 500
  // here (or the "could not reach the authentication service" catch below)
  // hides a configuration gap behind what looks like a network fault. The
  // sentence is shared with every other minting door and the start-up log
  // (`sessionSecretConfigError`), so the fix reads the same wherever it is met.
  if (sessionVerificationSecret() === null) {
    return json(
      {
        ok: false,
        code: 'sessions-disabled',
        error: sessionSecretConfigError(),
      },
      503,
    );
  }

  const requested = (payload as { next?: unknown } | null)?.next;
  const transport = transportForRequest(request);

  // Confirmation has no email to read, so it branches before the field check
  // rather than borrowing a validation that would refuse every request to it.
  if (isNeonHosted()) {
    if (action === 'sign-up') return json({ ok: false, error: 'New registrations are paused during account migration.' }, 503);
    if (action === 'confirm') return json({ ok: false, code: 'confirm-session-ended', error: 'Please sign in again to confirm your account.' }, 401);
    const credentials = readCredentials(payload);
    if (typeof credentials === 'string') return json({ ok: false, error: credentials }, 422);
    const clear = (body: unknown, status: number) => {
      const response = json(body, status);
      response.cookies.set(AUTH_COOKIE, '', clearedOwnerSession(transport));
      response.cookies.set(PLAN_COOKIE, '', { ...planCookieOptions(transport), maxAge: 0 });
      return response;
    };
    try {
      const auth = neonAuth();
      const result = await auth.signIn.email({ email: credentials.email, password: credentials.password, rememberMe: credentials.remember });
      if (result.error || !result.data?.user) return clear({ ok: false, error: 'Email or password is incorrect, or verification is required.' }, 401);
      const session = await auth.getSession({ query: { disableCookieCache: "true" } });
      if (session.error || !session.data || session.data.user.id !== result.data.user.id ||
          session.data.session.token !== result.data.token) {
        return clear({ ok: false, error: 'Could not establish a verified account session.' }, 503);
      }
      const gateway = neonGateway(auth);
      let context = await gateway.sessionContext();
      if (!context && neonEnrollmentEnabled() && await gateway.enrollmentStatus() === 'ready_for_review') {
        if (await gateway.completeEnrollment(session.data.session.id) === 'active') context = await gateway.sessionContext();
      }
      if (!context) {
        const enrollment = await gateway.enrollmentStatus();
        await auth.signOut().catch(() => undefined);
        return clear({ ok: false, error: enrollment === 'ready_for_review' ?
          'Your account is verified but migration approval is still pending.' :
          'Your account cannot access migrated business records yet.' }, 403);
      }
      const membership = selectMembership(context);
      if (!membership) {
        await auth.signOut().catch(() => undefined);
        return clear({ ok: false, error: 'A single verified business membership is required.' }, 403);
      }
      const { businessId: tenantId, role } = membership;
      if (context.sessionId !== session.data.session.id) return clear({ ok: false, error: 'Session changed. Sign in again.' }, 401);
      const bound = { userId: context.userId, tenantId, role, providerSessionId: context.sessionId };
      const profile = role === 'owner' || role === 'manager' ? await gateway.readOwnerProfile(bound) : null;
      if ((role === 'owner' || role === 'manager') && !profile) return clear({ ok: false, error: 'Profile access is unavailable.' }, 403);
      const plan = await gateway.readBusinessPlan(bound);
      if (!plan) return clear({ ok: false, error: 'Business access is unavailable.' }, 403);
      const issued = await sealOwnerSession({ userId: context.userId, tenantId, role,
        providerSessionId: context.sessionId, displayName: actorNameFor(session.data.user.email),
        remember: credentials.remember });
      const response = clear({ ok: true, action, mode: 'neon', provider: 'neon', scoped: true,
        next: hostedSignInDestination(requested, snapshotFromRow(profile?.profile ?? null)?.setupComplete === true, role),
        identity: renderable({ provider: 'neon', userId: context.userId, tenantId, role,
          displayName: issued.claims.displayName, expiresAt: Math.min(issued.claims.exp, context.expiresAt),
          remember: credentials.remember }) }, 200);
      response.cookies.set(AUTH_COOKIE, issued.value, ownerSessionCookie(transport, issued.maxAge));
      if (plan.record) response.cookies.set(PLAN_COOKIE, await sealPlanRecord({ ...(plan.record as PlanRecord), businessId: tenantId }), planCookieOptions(transport));
      return response;
    } catch { return clear({ ok: false, error: 'Hosted account storage is temporarily unavailable.' }, 503); }
  }
  if (action === 'confirm') return json({ ok: false, code: 'confirm-unavailable', error: 'This build has no account password to confirm. Use the console passcode set on this device.' }, 422);

  const credentials = readCredentials(payload);
  if (typeof credentials === 'string') return json({ ok: false, error: credentials }, 422);

  const { email, password, remember } = credentials;

  // Production must never silently fall back to a simulated local login.
  if (process.env.NODE_ENV === 'production') {
    return json({ ok: false, code: 'auth-unavailable', error: 'Account sign-in is unavailable because hosted authentication is not configured. Contact the platform administrator.' }, 503);
  }

  // ---- Local-first: no provider, so the session is the device's own. ----
  {
    // A password is checked for *shape* here and nothing more, because there is
    // nothing to check it against. A weak one is refused so the demo does not
    // teach an owner a habit that will fail them on a real deployment.
    if (action === 'sign-up' && passwordStrength(password).score < 2) {
      return json({ ok: false, error: 'Choose a stronger password. Mix upper case, a number, and a symbol.' }, 422);
    }
    const issued = await localOwnerSession(email, actorNameFor(email), { remember });
    const response = json({
      ok: true,
      action,
      mode: 'local',
      provider: 'local',
      // There is no account storage here to ask whether this owner is already
      // set up, so setup is the only honest destination — and on a local build
      // the screen it opens has the device's own vault to prefill from.
      next: safeNext(requested, signInFallback(false)),
      identity: renderable({
        provider: 'local',
        userId: issued.claims.userId,
        tenantId: issued.claims.tenantId,
        role: issued.claims.role,
        displayName: issued.claims.displayName,
        expiresAt: issued.claims.exp,
        remember,
      }),
    });
    response.cookies.set(AUTH_COOKIE, issued.value, ownerSessionCookie(transport, issued.maxAge));
    response.cookies.set(PLAN_COOKIE, '', { ...planCookieOptions(transport), maxAge: 0 });
    return response;
  }


}

async function confirmProviderSignOut(request: Request): Promise<boolean> {
  const cookieHeader = request.headers.get('cookie') ?? '';
  const token = parseCookieValue(cookieHeader, NEON_AUTH_SESSION_COOKIE_NAME);
  if (!token) return false;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const appSession = await openOwnerSession(parseCookieValue(cookieHeader, AUTH_COOKIE) ?? undefined);
    const auth = detachedNeonAuth(appOrigin(request), token);
    // The SDK's server calls do not expose an abort signal. Bound how long
    // they can delay local sign-out; the detached jar cannot write late cookies.
    const deadline = new Promise<false>(resolve => {
      timer = setTimeout(() => { expired = true; resolve(false); }, 5000);
    });
    const revoke = async () => {
      const current = await auth.getSession({ query: { disableCookieCache: 'true' } }).catch(() => null);
      if (expired) return false;
      const id = current?.error ? undefined : current?.data?.session?.id;
      const result = await auth.signOut();
      // Provider success without a live session may be a no-op. Do not claim
      // revocation of an app-bound account if its provider session differs.
      return typeof id === 'string' && id.length > 0 &&
        (!appSession?.providerSessionId || appSession.providerSessionId === id) &&
        !result.error && result.data?.success === true;
    };
    return await Promise.race([revoke(), deadline]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function DELETE(request: Request) {
  const hosted = isNeonHosted();
  const providerRevocation: ProviderRevocation = hosted
    ? await confirmProviderSignOut(request) ? 'confirmed' : 'unconfirmed'
    : 'not-applicable';
  const response = json({ ok: true, signedIn: false, identity: null, providerRevocation });
  const transport = transportForRequest(request);
  response.cookies.set(AUTH_COOKIE, '', clearedOwnerSession(transport));
  response.cookies.set(STEP_UP_COOKIE, '', clearedOwnerSession(transport));
  response.cookies.set(PLAN_COOKIE, '', { ...planCookieOptions(transport), maxAge: 0 });
  if (hosted) {
    const options = { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 } as const;
    response.cookies.set(NEON_AUTH_SESSION_COOKIE_NAME, '', options);
    response.cookies.set(NEON_AUTH_SESSION_DATA_COOKIE_NAME, '', options);
  }
  return response;
}

