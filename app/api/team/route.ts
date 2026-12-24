import { NextResponse } from 'next/server';
import { currentIdentity } from '@/lib/auth/identity';
import { hasFreshStepUp } from '@/lib/auth/step-up-server';
import { isNeonHosted, neonTeamEnabled, neonWritesEnabled } from '@/lib/neon/config';
import { neonBoundClaims, neonGateway } from '@/lib/neon/hosted';
import { NeonMutationRejected } from '@/lib/neon/server-gateway.mjs';
import { hostedOperationUnavailable } from '@/lib/neon/unavailable';
import { ROLE_LABELS } from '@/lib/security/rbac';
import { appRoleForMembership, isInvitableRole, membershipRoleForApp } from '@/lib/team/roles';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
export async function GET() {
  if (!isNeonHosted()) return json({ ok: true, state: 'local', message: 'Hosted team management is not available on this device.' });
  if (!neonTeamEnabled()) return hostedOperationUnavailable('Team management');
  const identity = await currentIdentity();
  if (!identity) return json({ ok: false, error: 'Sign in required.' }, 401);
  if (identity.role !== 'owner') return json({ ok: true, state: 'readonly', role: identity.role, roleLabel: ROLE_LABELS[identity.role] });
  try {
    const roster = await neonGateway().readTeam(await neonBoundClaims(identity));
    if (!roster || !Array.isArray(roster.members)) return json({ ok: false, error: 'Team access denied.' }, 403);
    const members = roster.members.map(m => {
      if (!m || typeof m.userId !== 'string' || !UUID.test(m.userId) || !['owner','manager','staff','accountant','viewer'].includes(m.role)) throw new Error('Invalid roster');
      const role = appRoleForMembership(m.role);
      return { userId: m.userId, email: typeof m.email === 'string' ? m.email : null, role, roleLabel: ROLE_LABELS[role],
        you: m.userId === identity.userId, addedAt: typeof m.addedAt === 'string' ? m.addedAt : null };
    });
    return json({ ok: true, state: 'ready', business: { name: typeof roster.name === 'string' ? roster.name : null },
      members, invites: [], canManageExisting: neonWritesEnabled(), canInvite: false });
  } catch { return json({ ok: false, error: 'Could not read the team.' }, 503); }
}
export async function POST(request: Request) {
  if (!isNeonHosted() || !neonTeamEnabled() || !neonWritesEnabled()) return hostedOperationUnavailable('Team management');
  const identity = await currentIdentity();
  if (!identity || identity.role !== 'owner') return json({ ok: false, error: 'Owner access required.' }, identity ? 403 : 401);
  let body;
  try {
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = []; let bytes = 0;
    if (!reader) return json({ ok: false, error: 'Expected a JSON body.' }, 400);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4096) { await reader.cancel(); return json({ ok: false, error: 'Request body is too large.' }, 413); }
      chunks.push(value);
    }
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { return json({ ok: false, error: 'Expected a JSON body.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'Invalid team action.' }, 422);
  if (body.action === 'invite' || body.action === 'revoke') return hostedOperationUnavailable('Team invitations');
  if (!['role','remove'].includes(body.action) || typeof body.userId !== 'string' || !UUID.test(body.userId) ||
      (body.action === 'role' && !isInvitableRole(body.role))) return json({ ok: false, error: 'Invalid team action.' }, 422);
  if (body.userId.toLowerCase() === identity.userId.toLowerCase()) return json({ ok: false, error: 'The owner seat is protected.' }, 403);
  try {
    const claims = await neonBoundClaims(identity);
    const proof = await hasFreshStepUp(identity.userId);
    if (!proof) return json({ ok: false, code: 'step-up-required', error: 'Confirm it’s you before changing team access.' }, 428);
    const result = await neonGateway().changeTeamMember(claims, body.action, body.userId,
      body.action === 'role' ? membershipRoleForApp(body.role) : null, proof);
    return json({ ok: true, changed: result.changed });
  } catch (error) {
    const status = error instanceof NeonMutationRejected ? error.status : 503;
    return json({ ok: false, ...(status === 428 ? { code: 'step-up-required' } : {}), error: 'Team access change refused.' }, status);
  }
}
