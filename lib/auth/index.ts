/**
 * DukaanOS auth — public surface.
 *
 * Sign-in has two shapes and the app must be correct in both, because both are
 * real deployments:
 *
 *   • **Hosted** (Neon Auth configured): the password goes from the browser
 *     to *this* origin, one time, over TLS, and `POST /api/auth/session` performs
 *     the exchange with a server-bound client. Neon Auth's own cookie is
 *     therefore set by the server with the server's attributes, and the
 *     DukaanOS session cookie beside it is `httpOnly`. The page never holds a
 *     token, and the console can still say who is at the counter after a reload.
 *   • **Local-first** (explicit local development): there is no provider to ask. The
 *     session is still minted, still signed, still `httpOnly` — it is the
 *     device's own record that somebody opened this console, which is what the
 *     audit trail and the idle window need. What it is *not* is a password check,
 *     and every screen that can see the difference says so out loud.
 *
 * Import from `@/lib/auth` rather than reaching into single files.
 */

export {
  checkAuthAccess,
  doorNeedsConfirmation,
  isPublicPath,
  safeNext,
  signInDestination,
  signInFallback,
  signInNextParam,
  welcomeDestination,
  CONSOLE_HOME,
  DEFAULT_NEXT,
  type AuthGateInput,
  type AuthGateVerdict,
  type DestinationInput,
} from './routes';

export {
  AUTH_COOKIE,
  clearedOwnerSession,
  localOwnerSession,
  openOwnerSession,
  ownerSessionCookie,
  providerForClaims,
  sealOwnerSession,
  sessionFromCookies,
  sessionTtlSeconds,
  type IssuedSession,
  type OwnerSession,
  type SessionProvider,
} from './cookie';

export {
  actorNameFor,
  currentIdentity,
  renderable,
  type ConsoleIdentity,
  type RenderedIdentity,
} from './identity';

export { appOrigin } from './origin';

export type { AuthMode, AuthFailureNotice } from './types';
