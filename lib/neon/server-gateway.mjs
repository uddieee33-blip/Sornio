/**
 * Provider-neutral, Node-only boundary for the staged Neon read gateway.
 *
 * Dependencies are injected by the trusted application server. getSession MUST
 * be Neon Auth's server SDK getSession, never a request body or decoded client
 * claims; query MUST run on the server inside a transaction with SET LOCAL ROLE
 * sornio_neon_server using a dedicated least-privilege LOGIN (not provisioned).
 *
 * The database independently validates the opaque provider session token,
 * subject, expiry, verified email, credential, enrollment and membership.
 * This module is NOT a Next.js handler. The staged adapter is opt-in only.
 * Do not export this module through a client barrel or log query parameters.
 */
import { Buffer } from 'node:buffer';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = Object.freeze({ owner: 'owner', manager: 'manager', staff: 'cashier', accountant: 'auditor', viewer: 'auditor' });
const ENROLLMENT = new Set(['denied', 'verification_required', 'password_required', 'ready_for_review', 'active']);
const STATEMENTS = Object.freeze({
  enrollment: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.enrollment_status($1::text,$2::uuid) ELSE NULL END AS result",
  context: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.session_context($1::text,$2::uuid) ELSE NULL END AS result",
  plan: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.read_business_plan($1::text,$2::uuid,$3::uuid) ELSE NULL END AS result",
  profile: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.read_owner_profile($1::text,$2::uuid,$3::uuid) ELSE NULL END AS result",
  snapshot: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.read_operating_snapshot($1::text,$2::uuid,$3::uuid) ELSE NULL END AS result",
});

export class NeonGatewayUnavailable extends Error {
  constructor() {
    // Never attach provider error, database error, arguments or token as cause.
    super('Hosted account storage is temporarily unavailable.');
    this.name = 'NeonGatewayUnavailable';
    this.code = 'neon-gateway-unavailable';
  }
}

const uuid = value => typeof value === 'string' && UUID.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sameUuid = (a, b) => uuid(a) && uuid(b) && a.toLowerCase() === b.toLowerCase();

export function selectMembership(context, requestedBusinessId) {
  if (!context || !Array.isArray(context.memberships)) return null;
  if (requestedBusinessId === undefined || requestedBusinessId === null) {
    return context.memberships.length === 1 ? context.memberships[0] : null;
  }
  if (!uuid(requestedBusinessId)) return null;
  return context.memberships.find(m => sameUuid(m.businessId, requestedBusinessId)) ?? null;
}

// The app cookie cannot substitute for a live provider session or an active seat.
export function matchBoundSession(context, claims) {
  if (!context || !claims || !uuid(claims.providerSessionId) ||
      !sameUuid(context.userId, claims.userId) || !sameUuid(context.sessionId, claims.providerSessionId)) return null;
  const membership = selectMembership(context, claims.tenantId);
  return membership && membership.role === claims.role ? membership : null;
}

export function createNeonReadGateway({ getSession, query, now = Date.now }) {
  if (typeof getSession !== 'function' || typeof query !== 'function' || typeof now !== 'function') {
    throw new TypeError('Neon gateway requires trusted server dependencies.');
  }

  async function credential() {
    let response;
    try { response = await getSession(); } catch { throw new NeonGatewayUnavailable(); }
    if (!object(response) || response.error) throw new NeonGatewayUnavailable();
    if (response.data === null) return null;
    const { user, session } = response.data ?? {};
    if (!object(user) || !object(session) || !uuid(user.id) ||
        !sameUuid(session.userId, user.id) || !uuid(session.id) ||
        typeof session.token !== 'string' || Buffer.byteLength(session.token, 'utf8') < 20 ||
        Buffer.byteLength(session.token, 'utf8') > 512 ||
        !(typeof session.expiresAt === 'string' || session.expiresAt instanceof Date)) {
      throw new NeonGatewayUnavailable();
    }
    const expiresMs = new Date(session.expiresAt).getTime();
    if (!Number.isFinite(expiresMs)) throw new NeonGatewayUnavailable();
    if (expiresMs <= now()) return null;
    // Opaque credential stays in this closure and bound SQL params only.
    return { token: session.token, neonUserId: user.id, sessionId: session.id };
  }

  async function execute(kind, cred, businessId) {
    let result;
    try {
      result = await query(STATEMENTS[kind], [
        cred.token, cred.neonUserId, ...(businessId === undefined ? [] : [businessId]),
      ]);
    } catch { throw new NeonGatewayUnavailable(); }
    if (!object(result) || !Array.isArray(result.rows) || result.rows.length !== 1 ||
        result.rows[0]?.least_privilege !== true || !Object.hasOwn(result.rows[0], 'result')) {
      throw new NeonGatewayUnavailable();
    }
    return result.rows[0].result;
  }

  async function enrollmentStatus() {
    const cred = await credential();
    if (!cred) return 'denied';
    const status = await execute('enrollment', cred);
    if (!ENROLLMENT.has(status)) throw new NeonGatewayUnavailable();
    return status;
  }

  async function sessionContext() {
    const cred = await credential();
    if (!cred) return null;
    const value = await execute('context', cred);
    if (value === null) return null;
    if (!object(value) || !uuid(value.userId) || !sameUuid(value.sessionId, cred.sessionId) ||
        !Number.isSafeInteger(value.expiresAt) || !Array.isArray(value.memberships) ||
        value.memberships.length === 0) throw new NeonGatewayUnavailable();
    // Check again after the database round trip. SQL also checked live expiry.
    if (value.expiresAt * 1000 <= now()) return null;
    const seen = new Set();
    const memberships = value.memberships.map(m => {
      if (!object(m) || !uuid(m.businessId) || typeof m.role !== 'string' || !Object.hasOwn(ROLES, m.role) ||
          seen.has(m.businessId.toLowerCase())) throw new NeonGatewayUnavailable();
      seen.add(m.businessId.toLowerCase());
      return { businessId: m.businessId, role: ROLES[m.role] };
    });
    // sessionId is server-only, reserved for R30.2 step-up binding. Do not serialize
    // this whole object to the browser. No provider token or email is returned.
    return { provider: 'neon', userId: value.userId, sessionId: value.sessionId, expiresAt: value.expiresAt, memberships };
  }

  async function read(kind, businessId) {
    if (!uuid(businessId)) return null;
    const cred = await credential();
    if (!cred) return null;
    // The businessId is a selector, never proof of membership; SQL checks it.
    const result = await execute(kind, cred, businessId);
    if (result === null) return null;
    if (!object(result) || !sameUuid(result.businessId, businessId)) throw new NeonGatewayUnavailable();
    return result;
  }

  return Object.freeze({
    enrollmentStatus, sessionContext,
    readBusinessPlan: businessId => read('plan', businessId),
    readOwnerProfile: businessId => read('profile', businessId),
    readOperatingSnapshot: businessId => read('snapshot', businessId),
  });
}
