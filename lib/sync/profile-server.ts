import { isNeonHosted } from '@/lib/neon/config';
import { currentIdentity } from '@/lib/auth/identity';
import { neonGateway, neonBoundClaims } from '@/lib/neon/hosted';
import { snapshotFromRow, type ProfileSnapshot } from './profile';

export type StoredProfileRead = {
  /** `local` when this deployment has no account storage to read from. */
  mode: 'local' | 'neon';
  businessId: string | null;
  profile: ProfileSnapshot | null;
};

/**
 * The signed-in owner's stored profile, or why there is not one.
 *
 * `userId` is for the one caller that has just proved who the owner is inside
 * this same request — the sign-in endpoint, which holds the provider's user
 * straight out of `signInWithPassword` and cannot rely on a cookie written
 * moments earlier being readable again. Every other caller omits it and the id
 * is resolved from the session, so a request can only ever read its own.
 */
export async function readStoredProfile(userId?: string): Promise<StoredProfileRead> {
  if (isNeonHosted()) {
    const identity = await currentIdentity();
    if (!identity || (userId && userId !== identity.userId) ||
        !['owner', 'manager'].includes(identity.role)) return { mode: 'neon', businessId: null, profile: null };
    const result = await neonGateway().readOwnerProfile(await neonBoundClaims(identity));
    if (!result) throw new Error('Profile access denied');
    return { mode: 'neon', businessId: identity.tenantId, profile: snapshotFromRow(result.profile ?? null) };
  }
  return { mode: 'local', businessId: null, profile: null };
}

/**
 * Has this owner finished setting up?
 *
 * Deliberately derived from the stored fields by `isSetupComplete` (inside
 * `snapshotFromRow`) rather than read from the `setup_complete` column: the
 * column is a convenience for a SQL query, and a row that says "complete" while
 * missing required owner/business details must still complete setup. UPI and
 * bank details are optional for cash-only businesses.
 *
 * `false` is the answer for every kind of "we cannot tell" — no database, no
 * session, no business, no row, an unreadable row. Sending an owner who is
 * already set up through setup once more is an inconvenience; an unreadable row
 * must never be treated as proof that setup completed.
 */
export async function storedSetupComplete(userId?: string): Promise<boolean> {
  try {
    const stored = await readStoredProfile(userId);
    return stored.profile?.setupComplete === true;
  } catch {
    return false;
  }
}
