/**
 * The owner profile endpoint — the reason "Welcome back" can mean something.
 *
 *   GET → the profile this signed-in owner last saved, or `null` if they never
 *         have. This is what fills the setup screen on a device that has no
 *         vault of its own: a second phone, a reinstalled PWA, a cleared
 *         browser.
 *   PUT → save it. One row per business, upserted.
 *
 * Why this is a server route and not a browser Supabase call:
 *
 *   • **The tenant is decided here.** The business id comes from
 *     `business_members` for `auth.uid()`, never from the request body, so a
 *     client cannot aim a profile at somebody else's business by editing a
 *     fetch.
 *   • **The payload is validated here.** `parseProfilePayload` is an allow-list
 *     of eleven fields with the same limits the browser used. A body that adds
 *     keys, or that ships a UPI id that is not a VPA, is corrected or refused
 *     rather than stored.
 *   • **`setup_complete` is derived here.** A client that claims to have
 *     finished setup without the required owner/business fields cannot skip
 *     setup. Payment details remain optional for cash-only businesses.
 *
 * Local-first honesty: with placeholder Supabase credentials there is no
 * database to remember anything in, and saying so is the whole answer. GET
 * replies `mode: 'local'` with a `null` profile — the device's own encrypted
 * vault is still the record, and the setup screen prefills from it. PUT replies
 * `ok: false` with the reason rather than pretending to have saved.
 *
 * Hardening inherited from the edge (restated so a refactor cannot drop it):
 * CSRF double-submit on the PUT, origin + fetch-metadata checks, and its own
 * `profile` rate bucket in `lib/security/policy.json`.
 */
import { NextResponse } from 'next/server';
import { isNeonHosted, neonWritesEnabled } from '@/lib/neon/config';
import { neonBoundClaims, neonGateway } from '@/lib/neon/hosted';
import { NeonMutationRejected } from '@/lib/neon/server-gateway.mjs';
import { currentIdentity } from '@/lib/auth/identity';
import { getGuardedServerClient, getSessionUser } from '@/lib/security/guard';
import { isKnownTemplateId } from '@/lib/portals/registry';
import { parseProfilePayload, rowFromSnapshot, snapshotFromRow, type ProfileSnapshot } from '@/lib/sync/profile';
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
type ServerClient = NonNullable<Awaited<ReturnType<typeof getGuardedServerClient>>>;
/** The business this user belongs to, or null when they have none yet. */
async function businessIdFor(client: ServerClient, userId: string): Promise<string | null> {
    const { data, error } = await client
        .from('business_members')
        .select('business_id')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
    if (error || !data?.business_id)
        return null;
    return String(data.business_id);
}
/**
 * The business to save against, provisioning it if this is the owner's first.
 *
 * Two rows that each need the other to exist first is why `businesses.owner_id`
 * carries the insert policy (see Increment 10 in `supabase/schema.sql`): the
 * business is created as owned by this user, then the membership row that every
 * RLS policy in this schema reads. A failure at either step is returned, never
 * swallowed — an owner who is told "saved" and finds an empty console next time
 * has been lied to.
 */
async function ensureBusiness(client: ServerClient, userId: string, snapshot: ProfileSnapshot): Promise<{
    id: string;
} | {
    error: string;
}> {
    const existing = await businessIdFor(client, userId);
    if (existing)
        return { id: existing };
    /*
     * The id is minted here, and the insert deliberately does *not* chain
     * `.select('id')`.
     *
     * That chain is the shape everybody reaches for, and under row-level security
     * it is a trap: Postgres serves the `RETURNING` row through the table's SELECT
     * policies, and the SELECT policy on `businesses` asks for a membership row —
     * the one row that cannot exist yet, because its foreign key points at the
     * business being inserted. The insert succeeds, the read comes back empty, and
     * the owner is told their profile could not be saved on the one request that
     * was supposed to set them up. Minting the id keeps the two writes independent
     * and needs nothing read back.
     */
    const businessId = crypto.randomUUID();
    const { error: businessError } = await client.from('businesses').insert({
        id: businessId,
        name: snapshot.businessName || 'My Business',
        owner_id: userId,
        business_type: snapshot.templateId || null,
        description: snapshot.description || null,
        currency: snapshot.currency || 'INR',
        timezone: snapshot.timezone || 'Asia/Kolkata',
    });
    if (businessError)
        return { error: businessError.message };
    // The database trigger creates the owner seat atomically.
    return { id: businessId };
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
    const client = await getGuardedServerClient();
    if (!client) {
        return json({
            ok: false,
            mode: 'local',
            error: 'This build has no account storage — the profile lives in this device’s encrypted vault.',
        }, 501);
    }
    const user = await getSessionUser();
    if (!user)
        return json({ ok: false, error: 'Sign in required.' }, 401);
    const business = await ensureBusiness(client, user.id, snapshot);
    if ('error' in business)
        return json({ ok: false, error: 'Could not save the profile.' }, 500);
    const { data: previousRow, error: previousReadError } = await client
        .from('owner_profiles')
        .select('*')
        .eq('business_id', business.id)
        .maybeSingle();
    if (previousReadError)
        return json({ ok: false, error: 'Could not save the profile.' }, 500);
    const previous = snapshotFromRow(previousRow);
    const bankFingerprint = (value: ProfileSnapshot['bank']) => JSON.stringify([
        value.upiId ?? '',
        value.bankName ?? '',
        value.accountHolder ?? '',
        value.accountNumber ?? '',
        value.ifsc ?? '',
    ]);
    const sensitiveChanged = Boolean(previousRow && (
        !previous ||
        previous.upiId !== snapshot.upiId ||
        bankFingerprint(previous.bank) !== bankFingerprint(snapshot.bank) ||
        (previous.gstin ?? '') !== (snapshot.gstin ?? '')
    ));
    // Compare against the account row, not a local vault timestamp. An empty
    // first-onboarding row and writes that leave sensitive values untouched do
    // not ask for another password.
    if (sensitiveChanged && !(await hasFreshStepUp(user.id))) {
        return json({
            ok: false,
            code: 'step-up-required',
            error: 'Confirm it’s you before changing collection, bank, or tax details.',
        }, 428);
    }
    // Refuse success when tenant metadata fails. These are separate writes;
    // an atomic profile/business transaction still needs a database migration.
    const { data: updatedBusiness, error: businessUpdateError } = await client
        .from('businesses')
        .update({
        name: snapshot.businessName || 'My Business',
        business_type: snapshot.templateId || null,
        description: snapshot.description || null,
        currency: snapshot.currency || 'INR',
        timezone: snapshot.timezone || 'Asia/Kolkata',
        updated_at: new Date().toISOString(),
    })
        .eq('id', business.id)
        .select('id')
        .maybeSingle();
    // RLS can filter out an UPDATE without an error. Require its RETURNING
    // row before accepting the metadata write or attempting the profile save.
    if (businessUpdateError || updatedBusiness?.id !== business.id)
        return json({ ok: false, error: 'Could not save the profile.' }, 500);
    const { error } = await client
        .from('owner_profiles')
        .upsert({ business_id: business.id, user_id: user.id, ...rowFromSnapshot(snapshot),
    }, { onConflict: 'business_id' });
    if (error)
        return json({ ok: false, error: 'Could not save the profile.' }, 500);
    const auditFields = (value: ProfileSnapshot) => ({
        ownerName: value.ownerName,
        ownerPhone: value.ownerPhone,
        ownerEmail: value.ownerEmail,
        gstin: value.gstin ?? '',
        businessName: value.businessName,
        description: value.description,
        templateId: value.templateId,
        currency: value.currency,
        timezone: value.timezone,
        upiId: value.upiId,
        bank: bankFingerprint(value.bank),
    });
    const beforeFields = previous ? auditFields(previous) : null;
    const afterFields = auditFields(snapshot);
    const changedFields = beforeFields
        ? Object.keys(afterFields).filter((field) => beforeFields[field as keyof typeof afterFields] !== afterFields[field as keyof typeof afterFields])
        : Object.keys(afterFields);
    if (changedFields.length > 0) {
        const { error: auditError } = await client.from('audit_logs').insert({
            business_id: business.id,
            actor_user_id: user.id,
            entity_type: 'owner_profile',
            entity_id: business.id,
            action: previousRow ? 'profile.updated' : 'profile.created',
            details: { fieldsChanged: changedFields, sensitiveChanged },
            source: 'application',
        });
        if (auditError) {
            console.error('[profile-audit] insert failed', { code: auditError.code ?? 'unknown' });
            return json({
                ok: false,
                code: 'audit-unavailable',
                error: 'The profile changed, but its audit record could not be confirmed. Contact support before retrying.',
            }, 503);
        }
    }
    return json({ ok: true, mode: 'supabase', businessId: business.id, profile: snapshot,
    });
}
