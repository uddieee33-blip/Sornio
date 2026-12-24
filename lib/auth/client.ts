'use client';

/**
 * The browser side of sign-in.
 *
 * Same-origin calls to `app/api/auth/*`:
 *
 *   • `fetchIdentity()` — who is at this console. Called once after hydration by
 *     the store, which is what decides whether sync may run and what name appears
 *     on every audit entry.
 *   • `submitCredentials()` — sign in or sign up. The password goes to *this
 *     origin*; the origin hands it to Neon Auth. A browser that talked to the
 *     provider directly would hold the resulting tokens in reach of page script.
 *   • `signOut()` — requires a local acknowledgement, separately from provider revocation.
 *   • `requestNeonCode()` / `completeNeonCode()` — hosted recovery.
 *
 * Each one carries the double-submit CSRF token the edge requires for a mutating
 * request. A marked token failure can be retried once with the current cookie;
 * origin, session and rate-limit refusals are not eligible for a retry.
 */

import { CSRF_COOKIE, CSRF_HEADER } from '@/lib/security/csrf';
import type { RenderedIdentity } from './identity';
import { SIGN_OUT_UNCONFIRMED, type AuthMode, type ConfirmFailureCode, type ProviderRevocation } from './types';

export type { RenderedIdentity };

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export type SignInResult = {
  ok: boolean;
  error?: string;
  /** Where to send the owner next — validated on the server, never here. */
  next?: string;
  /** `email-confirmation` means the account exists and the session does not yet. */
  pending?: string;
  identity?: RenderedIdentity | null;
  mode?: AuthMode;
};

export type ConfirmResult = {
  ok: boolean;
  error?: string;
  /**
   * A fixed code, never provider text. `confirm-session-ended` is the one that
   * changes the screen instead of the message: there is no account session left
   * to confirm against, so the door has to become the full sign-in form.
   */
  code?: ConfirmFailureCode;
  next?: string;
  identity?: RenderedIdentity | null;
};

export type IdentityResponse = {
  /** `null` when the request could not be made at all — never "signed out". */
  identity: RenderedIdentity | null;
  signedIn: boolean;
  mode: AuthMode;
  error?: string;
};

/** `unknown` vs `signed out` has to stay distinguishable, or offline = logged out. */
export async function fetchIdentity(): Promise<IdentityResponse | null> {
  if (typeof window === 'undefined') return null;
  try {
    const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return null;
    const payload = (await response.json().catch(() => ({}))) as {
      signedIn?: unknown;
      mode?: unknown;
      identity?: RenderedIdentity | null;
    };
    const mode: AuthMode = payload.mode === 'neon' ? 'neon' : 'local';
    const identity = payload.identity && typeof payload.identity === 'object' ? payload.identity : null;
    return { identity, signedIn: Boolean(payload.signedIn) && identity !== null, mode };
  } catch {
    return null;
  }
}

/** POST or DELETE with the CSRF token attached, retrying once on rotation. */
async function send(path: string, method: 'POST' | 'DELETE', body?: unknown): Promise<Response | null> {
  if (typeof window === 'undefined') return null;

  try {
    const options: RequestInit = { credentials: 'same-origin', cache: 'no-store' };
    if (method === 'DELETE') {
      options.signal = AbortSignal.timeout(15_000);
      options.redirect = 'error';
    }
    const attempt = (token: string | null) => fetch(path, {
      ...options,
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { [CSRF_HEADER]: token } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const refreshToken = async () => {
      // The edge mints the token on a safe GET when it is absent.
      await fetch('/api/auth/session', options).catch(() => null);
      return readCookie(CSRF_COOKIE);
    };
    const response = await attempt(readCookie(CSRF_COOKIE) || await refreshToken());
    if (response.status === 403 && (await response.clone().json().catch(() => null))?.code === 'csrf') {
      return await attempt(await refreshToken());
    }
    return response;
  } catch {
    return null;
  }
}

async function submit<T>(path: string, body: unknown, fallback: string): Promise<T & { ok: boolean; error?: string }> {
  const response = await send(path, 'POST', body);
  if (!response) {
    return { ok: false, error: 'Could not reach the server. Check your connection and try again.' } as T & {
      ok: boolean;
      error?: string;
    };
  }
  const payload = (await response.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  const ok = Boolean(payload?.ok) && response.ok;
  return { ...payload, ok, error: payload?.error ?? (ok ? undefined : fallback) } as T & { ok: boolean; error?: string };
}

export type SignInInput = {
  action: 'sign-in' | 'sign-up';
  email: string;
  password: string;
  remember: boolean;
  /** A validated destination the server already knows how to refuse. */
  next?: string;
};

export async function submitCredentials(input: SignInInput): Promise<SignInResult> {
  const result = await submit<SignInResult>(
    '/api/auth/session',
    input,
    'That did not work. Check the email and password and try again.',
  );
  // An empty `error` with `ok: false` is a server bug, not a message; never show
  // a red box that says nothing.
  return { ...result, error: result.ok ? undefined : result.error };
}

/**
 * The welcome door's gate: confirm the person at the keyboard owns this session.
 *
 * No email is sent, because none is asked for. The endpoint reads the address
 * from the provider session the request arrived with, so the browser never has
 * to hold it — the door only ever had `ki•••` to show — and the password can
 * only ever be checked against the account this device is already signed in to.
 *
 * `next` is passed only when this browser has an answer of its own (a requested
 * destination, or a vault that says setup is finished); otherwise the endpoint
 * decides from the account row it can read after the password checks out.
 */
export async function confirmConsoleAccess(password: string, next?: string): Promise<ConfirmResult> {
  return submit<ConfirmResult>(
    '/api/auth/session',
    { action: 'confirm', password, ...(next ? { next } : {}) },
    'That did not work. Check the password and try again.',
  );
}

/**
 * End the session and put the sign-in screen on screen — with a full document
 * load rather than a router push.
 *
 * The store lives in the root layout, so a soft route change would keep the
 * previous session's state in memory. Replace the current history entry as well
 * so the just-signed-out screen is not the immediate Back destination.
 */
export async function signOutAndLeave(): Promise<SignOutResult> {
  const result = await signOut();
  if (result.ok) {
    window.location.replace(result.providerRevocation === 'unconfirmed' ? `/auth?error=${SIGN_OUT_UNCONFIRMED}` : '/auth');
  }
  return result;
}

type SignOutResult = { ok: true; providerRevocation: ProviderRevocation } | { ok: false; error: string };

export async function signOut(): Promise<SignOutResult> {
  const response = await send('/api/auth/session', 'DELETE');
  if (!response) return { ok: false, error: 'Could not confirm sign-out. Check your connection and try again.' };
  if (response.status === 429) return { ok: false, error: 'Too many sign-out requests. Wait a moment, then try again.' };
  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: 'Sign-out was refused. Refresh this page and try again.' };
  }
  if (response.ok && !response.redirected) {
    const payload: { ok?: unknown; signedIn?: unknown; identity?: unknown; providerRevocation?: unknown } | null =
      await response.json().catch(() => null);
    const revocation = payload?.providerRevocation;
    if (payload?.ok === true && payload.signedIn === false && payload.identity === null &&
        (revocation === 'confirmed' || revocation === 'unconfirmed' || revocation === 'not-applicable')) {
      return { ok: true, providerRevocation: revocation };
    }
  }
  return { ok: false, error: 'Could not confirm sign-out. Try again before leaving this device unattended.' };
}

type ResetResult = { ok: boolean; error?: string; message?: string };

/** Same-origin OTP flow. No provider cookie, code or token is persisted in JS. */
export async function requestNeonCode(email: string, purpose: 'request-password' | 'request-verification'): Promise<ResetResult> {
  return submit<ResetResult>('/api/auth/reset', { email, action: purpose }, 'Could not request a code.');
}
export async function completeNeonCode(email: string, otp: string, purpose: 'verify-email' | 'reset-password', password?: string): Promise<ResetResult> {
  return submit<ResetResult>('/api/auth/password', { email, otp, action: purpose, ...(password ? { password } : {}) }, 'The code could not be verified.');
}
