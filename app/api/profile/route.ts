import { NextResponse } from 'next/server';
import { isNeonHosted, neonWritesEnabled } from '@/lib/neon/config';
import { neonBoundClaims, neonGateway } from '@/lib/neon/hosted';
import { NeonMutationRejected } from '@/lib/neon/server-gateway.mjs';
import { currentIdentity } from '@/lib/auth/identity';
import { isKnownTemplateId } from '@/lib/portals/registry';
import { parseProfilePayload, rowFromSnapshot, snapshotFromRow } from '@/lib/sync/profile';
import { hasFreshStepUp } from '@/lib/auth/step-up-server';
import { readStoredProfile } from '@/lib/sync/profile-server';
/** A profile is eleven short fields; anything larger is not a profile. */
const MAX_BODY_BYTES = 8 * 1024;
/** Who may reroute the shop's collection details — same set as the portal switch. */
const PROFILE_WRITE_ROLES = new Set(['owner', 'manager']);
function json(body: unknown, status = 200): NextResponse {
    const response = NextResponse.json(body, { status });
    response.headers.set('cache-control', 'no-store, no-cache, must-revalidate');
    return response;
}
export async function GET() {
    const identity = await currentIdentity();
    if (!identity)
        return json({ ok: false, error: 'Sign in required.' }, 401);
    if (isNeonHosted() && !PROFILE_WRITE_ROLES.has(identity.role)) return json({ ok: false, error: 'Profile access denied.' }, 403);
    let stored;
    try { stored = await readStoredProfile(); } catch { return json({ ok: false, error: 'Hosted profile storage is temporarily unavailable.' }, 503); }
    if (stored.mode === 'local') {
        // Not an error: this deployment has no database, and the device's own
        // encrypted vault is the record. The caller needs to be able to tell that
        // apart from "signed in, nothing saved yet".
        return json({
            ok: true,
            mode: 'local',
            profile: null,
            note: 'This build has no account storage — the profile lives in this device’s encrypted vault.',
        });
    }
    return json({ ok: true, mode: stored.mode, businessId: stored.businessId, profile: stored.profile,
    });
}
export async function PUT(request: Request) {
    if (isNeonHosted() && !neonWritesEnabled()) return json({ ok: false, mode: 'neon', error: 'Hosted profile changes are not yet available.' }, 503);
    const identity = await currentIdentity();
    if (!identity)
        return json({ ok: false, error: 'Sign in required.' }, 401);
    if (!PROFILE_WRITE_ROLES.has(identity.role)) {
        // The UPI id on this profile is where the shop's money lands. A cashier who
        // could rewrite it could redirect every collection, so the refusal is flat
        // and the reason is the truth.
        return json({ ok: false, error: 'Only the owner or a manager can change these details.',
        }, 403);
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES)
        return json({ ok: false, error: 'Request body is too large.' }, 413);
    let payload: unknown;
    try {
        payload = JSON.parse(raw || '{}');
    }
    catch {
        return json({ ok: false, error: 'Expected a JSON body.' }, 400);
    }
    const parsed = parseProfilePayload(payload, { isKnownTemplateId });
    if (!parsed.ok)
        return json({ ok: false, error: parsed.error }, 422);
    const snapshot = parsed.snapshot;
    if (isNeonHosted()) {
        try {
            const claims = await neonBoundClaims();
            if (claims.userId !== identity.userId || claims.tenantId !== identity.tenantId || claims.role !== identity.role)
                return json({ ok: false, error: 'Sign in required.' }, 401);
            const result = await neonGateway().writeOwnerProfile(claims, rowFromSnapshot(snapshot), await hasFreshStepUp(identity.userId));
            return json({ ok: true, mode: 'neon', businessId: identity.tenantId, profile: snapshotFromRow(result.profile) });
        } catch (error) {
            const status = error instanceof NeonMutationRejected ? error.status : 503;
            return json({ ok: false, ...(status === 428 ? { code: 'step-up-required' } : {}),
                error: status === 428 ? 'Confirm it’s you before changing collection, bank, or tax details.' : 'Could not save the profile.' }, status);
        }
    }
    return json({ ok: false, mode: 'local', error: 'This device uses its encrypted local vault; no hosted profile was written.' }, 501);
}
