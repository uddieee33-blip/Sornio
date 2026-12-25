/**
 * A short-lived proof that the account password was checked for this app session.
 *
 * This is not a session token: it carries no role or tenant grant, is bound to
 * exactly one existing `sid`, and expires after five minutes. It uses a separate
 * HttpOnly cookie and never rotates the owner-session cookie.
 */
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  hmacSha256Base64Url,
  randomToken,
} from '@/lib/security/crypto';

export const STEP_UP_COOKIE = 'dukaan.stepup';
export const STEP_UP_TTL_SECONDS = 5 * 60;

type StepUpClaims = {
  v: 1;
  sub: string;
  sid: string;
  iat: number;
  exp: number;
  nonce: string;
};

/** Mint an opaque proof for an already-open account session. */
export async function createStepUpToken(
  userId: string,
  sessionId: string,
  secret: string,
  now = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (!userId || !sessionId || !secret) throw new Error('A live account session is required.');
  const claims: StepUpClaims = {
    v: 1,
    sub: userId,
    sid: sessionId,
    iat: now,
    exp: now + STEP_UP_TTL_SECONDS,
    nonce: randomToken(12),
  };
  const payload = base64UrlEncode(JSON.stringify(claims));
  const signature = await hmacSha256Base64Url(secret, `sornio-step-up-v1:${payload}`);
  return `${payload}.${signature}`;
}

/** Verify the signature, lifetime, account and exact app-session id. */
export async function verifyStepUpToken(
  token: string | null | undefined,
  userId: string,
  sessionId: string,
  secret: string | null,
  now = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!token || token.length > 1024 || !userId || !sessionId || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{40,64}$/.test(parts[1])) {
    return false;
  }

  try {
    const expected = await hmacSha256Base64Url(secret, `sornio-step-up-v1:${parts[0]}`);
    if (!constantTimeEqual(parts[1], expected)) return false;
    const claims = JSON.parse(base64UrlDecode(parts[0])) as Partial<StepUpClaims>;
    return claims.v === 1 &&
      claims.sub === userId &&
      claims.sid === sessionId &&
      Number.isSafeInteger(claims.iat) &&
      Number.isSafeInteger(claims.exp) &&
      typeof claims.nonce === 'string' &&
      /^[a-f0-9]{24}$/.test(claims.nonce) &&
      claims.iat! <= now + 30 &&
      claims.exp! > now &&
      claims.exp! > claims.iat! &&
      claims.exp! - claims.iat! <= STEP_UP_TTL_SECONDS;
  } catch {
    return false;
  }
}
