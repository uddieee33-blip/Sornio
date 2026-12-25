import { createHash, randomBytes } from 'node:crypto';

const TOKEN = /^nr1_[A-Za-z0-9_-]{43}$/;

/** Only random server-generated publisher credentials are accepted. */
export function nativeCredentialDigest(token: unknown): string | null {
  return typeof token === 'string' && TOKEN.test(token)
    ? createHash('sha256').update(token).digest('hex')
    : null;
}

export function mintNativePublisherCredential(): { token: string; digest: string } {
  const token = 'nr1_' + randomBytes(32).toString('base64url');
  return { token, digest: createHash('sha256').update(token).digest('hex') };
}
