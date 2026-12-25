import { isNeonHosted } from '@/lib/neon/config';
import { neonGateway } from '@/lib/neon/hosted';
import { matchBoundSession } from '@/lib/neon/server-gateway.mjs';
import { cookies } from 'next/headers';
import { type Role } from '@/lib/security/rbac';
import { SESSION_COOKIE, SESSION_IDLE_SECONDS, actorLabel, type SessionClaims } from '@/lib/security/session';
import { openOwnerSession, providerForClaims, type SessionProvider } from './cookie';
export type ConsoleIdentity = {
    provider: SessionProvider;
    userId: string;
    tenantId: string;
    role: Role;
    /** Already redacted — see `actorNameFor`. Never a full address. */
    displayName: string;
    /** Epoch seconds, or `null` for a provider session this app has not wrapped. */
    expiresAt: number | null;
    /** Whether the owner asked to stay signed in after the browser closes. */
    remember: boolean;
};
/**
 * The human label for an actor — in the audit trail, on the top bar, in a toast.
 *
 * The address itself never appears anywhere in a record: the local part is
 * truncated and marked, which is enough for a shopkeeper reading their own trail
 * ("wh••• changed the tax rate") and useless to anyone who steals the file.
 */
export function actorNameFor(email: string | null | undefined): string {
    if (!email)
        return 'Local owner (this device)';
    const [local] = email.split('@');
    return local ? local.slice(0, 2) + '•••' : 'Signed-in owner';
}
function identityFromClaims(claims: SessionClaims, provider: SessionProvider): ConsoleIdentity {
    // The only way to be issued a window longer than the idle one is to have asked
    // to stay signed in, so the token says which promise was made — no extra claim
    // field, and nothing the client can relabel.
    const remember = claims.exp - claims.iat > SESSION_IDLE_SECONDS;
    return {
        provider,
        userId: claims.userId,
        tenantId: claims.tenantId,
        role: claims.role,
        displayName: actorLabel(claims.displayName),
        expiresAt: claims.exp,
        remember,
    };
}
/** The identity this request carries, or `null`. Never throws, never hangs. */
export async function currentIdentity(): Promise<ConsoleIdentity | null> {
    const store = await cookies();
    const claims = await openOwnerSession(store.get(SESSION_COOKIE)?.value);
    if (isNeonHosted()) {
        if (!claims?.providerSessionId || providerForClaims(claims) !== 'neon') return null;
        try {
            const context = await neonGateway().sessionContext();
            const membership = matchBoundSession(context, claims);
            if (!context || !membership) return null;
            return { ...identityFromClaims(claims, 'neon'), expiresAt: Math.min(claims.exp, context.expiresAt) };
        } catch { return null; }
    }
    return claims && providerForClaims(claims) === 'local' ? identityFromClaims(claims, 'local') : null;
}
/**
 * The shape handed to a client component.
 *
 * It is `ConsoleIdentity` minus the tenant. `tenantId` stays server-side because
 * nothing in the browser may scope a query with it; `userId` comes along because
 * the audit trail needs a stable subject for an entry, and an opaque id — a
 * Neon-mapped principal uuid or a device-bound `local_…` digest — is not a person's address.
 * A display name and an expiry are what the top bar renders.
 */
export type RenderedIdentity = Pick<ConsoleIdentity, 'userId' | 'displayName' | 'role' | 'provider' | 'expiresAt' | 'remember'> & {
    businessId?: string;
};
export function renderable(identity: ConsoleIdentity | null): RenderedIdentity | null {
    if (!identity)
        return null;
    return {
        userId: identity.userId,
        businessId: identity.tenantId || undefined,
        displayName: identity.displayName,
        role: identity.role,
        provider: identity.provider,
        expiresAt: identity.expiresAt,
        remember: identity.remember,
    };
}
