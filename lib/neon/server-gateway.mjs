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
import { mintNativePublisherCredential } from '../../packages/replication-cloud/src/credential.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NATIVE_ID = /^[A-Za-z0-9_-]{8,80}$/;
const RESTORE_GENERATION = /^[A-Za-z0-9_-]{1,128}$/;
const ROLES = Object.freeze({ owner: 'owner', manager: 'manager', staff: 'cashier', accountant: 'auditor', viewer: 'auditor' });
const ENROLLMENT = new Set(['denied', 'verification_required', 'password_required', 'ready_for_review', 'active']);
const STATEMENTS = Object.freeze({
  enrollment: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.enrollment_status($1::text,$2::uuid) ELSE NULL END AS result",
  context: "SELECT current_user = 'sornio_neon_server' AS least_privilege, CASE WHEN current_user = 'sornio_neon_server' THEN sornio_api.session_context($1::text,$2::uuid) ELSE NULL END AS result",
  boundRead: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.read_bound($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::text) AS result",
  teamRead: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.read_team($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text) AS result",
  teamWrite: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.change_team_member($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::text,$8::uuid,$9::text,$10::boolean) AS result",
  profileWrite: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.write_owner_profile_bound($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::jsonb,$8::boolean) AS result",
  syncWrite: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.sync_operating_records_bound($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::bigint,$8::jsonb) AS result",
  planWrite: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.change_business_plan_bound($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::text,$8::text,$9::boolean) AS result",
  nativePublisherIssue: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.issue_native_publisher($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::text,$8::text,$9::integer,$10::boolean) AS result",
  nativePublisherRevoke: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.revoke_native_publisher($1::text,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::boolean) AS result",
  enrollmentWrite: "SELECT current_user = 'sornio_neon_server' AS least_privilege, sornio_api.complete_re_enrollment_bound($1::text,$2::uuid,$3::uuid) AS result",
});

export class NeonGatewayUnavailable extends Error {
  constructor() {
    // Never attach provider error, database error, arguments or token as cause.
    super('Hosted account storage is temporarily unavailable.');
    this.name = 'NeonGatewayUnavailable';
    this.code = 'neon-gateway-unavailable';
  }
}

export class NeonMutationRejected extends Error {
  constructor(sqlstate) {
    super('Hosted change refused.');
    this.name = 'NeonMutationRejected';
    this.status = ({ '42501': 403, P0428: 428, '40001': 409, '23505': 409,
      '22023': 422, '22P02': 422, '23514': 422, P0001: 422 })[sqlstate] ?? 503;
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

export function createNeonReadGateway({ getSession, query, writeQuery, now = Date.now }) {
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

  async function execute(kind, cred, businessId, extra = [], write = false) {
    let result;
    try {
      if (write && typeof writeQuery !== 'function') throw new NeonGatewayUnavailable();
      result = await (write ? writeQuery : query)(STATEMENTS[kind], [
        cred.token, cred.neonUserId, ...(businessId === undefined ? [] : [businessId]), ...extra,
      ]);
    } catch (error) { if (write && error instanceof NeonMutationRejected) throw error; throw new NeonGatewayUnavailable(); }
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

  async function contextFor(cred) {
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

  async function sessionContext() { return contextFor(await credential()); }

  async function mutate(kind, claims, extra) {
    if (!validClaims(claims)) throw new NeonMutationRejected('42501');
    const cred = await credential();
    if (!cred || !sameUuid(cred.sessionId, claims.providerSessionId)) throw new NeonMutationRejected('42501');
    const context = await contextFor(cred);
    if (!matchBoundSession(context, claims) || !['owner', 'manager'].includes(claims.role)) {
      throw new NeonMutationRejected('42501');
    }
    const result = await execute(kind, cred, claims.tenantId, [claims.providerSessionId, claims.userId, claims.role, ...extra], true);
    if (!object(result) || !sameUuid(result.businessId, claims.tenantId)) throw new NeonGatewayUnavailable();
    return result;
  }

  async function completeEnrollment(expectedSessionId) {
    const cred = await credential();
    if (!cred || !sameUuid(cred.sessionId, expectedSessionId)) throw new NeonMutationRejected('42501');
    const result = await execute('enrollmentWrite', cred, undefined, [expectedSessionId], true);
    if (result !== 'active' && result !== 'denied') throw new NeonGatewayUnavailable();
    return result;
  }

  function validClaims(claims) {
    return claims && uuid(claims.userId) && uuid(claims.tenantId) && uuid(claims.providerSessionId) &&
      ['owner','manager','cashier','auditor'].includes(claims.role);
  }

  async function read(kind, claims) {
    if (!validClaims(claims)) return null;
    const cred = await credential();
    if (!cred || !sameUuid(cred.sessionId, claims.providerSessionId)) return null;
    const bound = [claims.providerSessionId, claims.userId, claims.role];
    const result = await execute(kind === 'team' ? 'teamRead' : 'boundRead', cred, claims.tenantId,
      kind === 'team' ? bound : [...bound, kind]);
    if (result === null) return null;
    if (!object(result) || !sameUuid(result.businessId, claims.tenantId)) throw new NeonGatewayUnavailable();
    return result;
  }

  async function changeTeamMember(claims, action, target, nextRole, stepUp) {
    if (!validClaims(claims) || claims.role !== 'owner' || !uuid(target)) throw new NeonMutationRejected('42501');
    const cred = await credential();
    if (!cred || !sameUuid(cred.sessionId, claims.providerSessionId)) throw new NeonMutationRejected('42501');
    const result = await execute('teamWrite', cred, claims.tenantId,
      [claims.providerSessionId, claims.userId, claims.role, action, target, nextRole, stepUp === true], true);
    if (!object(result) || !sameUuid(result.businessId, claims.tenantId) || typeof result.changed !== 'boolean') throw new NeonGatewayUnavailable();
    return result;
  }

  // Internal, staged-only owner operation. The application must obtain stepUp
  // from its detached provider password proof, never from caller JSON.
  async function nativeOwnerChange(kind, claims, deviceId, stepUp, extra) {
    if (!validClaims(claims) || claims.role !== 'owner') throw new NeonMutationRejected('42501');
    if (stepUp !== true) throw new NeonMutationRejected('P0428');
    if (typeof deviceId !== 'string' || !NATIVE_ID.test(deviceId)) throw new NeonMutationRejected('22023');
    const cred = await credential();
    if (!cred || !sameUuid(cred.sessionId, claims.providerSessionId) ||
        !matchBoundSession(await contextFor(cred), claims)) throw new NeonMutationRejected('42501');
    const result = await execute(kind, cred, claims.tenantId,
      [claims.providerSessionId, claims.userId, deviceId, ...extra, true], true);
    if (!object(result) || !sameUuid(result.businessId, claims.tenantId) || result.deviceId !== deviceId) {
      throw new NeonGatewayUnavailable();
    }
    return result;
  }

  async function issueNativePublisher(claims, deviceId, restoreGeneration, expectedRevision, stepUp) {
    if (typeof restoreGeneration !== 'string' || !RESTORE_GENERATION.test(restoreGeneration) ||
        !Number.isInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= 2147483647) {
      throw new NeonMutationRejected('22023');
    }
    const { token, digest } = mintNativePublisherCredential();
    const result = await nativeOwnerChange('nativePublisherIssue', claims, deviceId, stepUp,
      [restoreGeneration, digest, expectedRevision]);
    if (typeof result.nativeBusinessId !== 'string' || !NATIVE_ID.test(result.nativeBusinessId) ||
        result.restoreGeneration !== restoreGeneration || result.revision !== expectedRevision + 1 ||
        !Number.isSafeInteger(result.expiresAtMs) || result.expiresAtMs <= now()) throw new NeonGatewayUnavailable();
    // Raw random credential returned once, never sent to SQL or echoed from it.
    return { businessId: result.businessId, nativeBusinessId: result.nativeBusinessId, deviceId, restoreGeneration,
      revision: result.revision, expiresAtMs: result.expiresAtMs, token };
  }

  async function revokeNativePublisher(claims, deviceId, stepUp) {
    const result = await nativeOwnerChange('nativePublisherRevoke', claims, deviceId, stepUp, []);
    if (typeof result.changed !== 'boolean') throw new NeonGatewayUnavailable();
    return { businessId: result.businessId, deviceId, changed: result.changed };
  }

  return Object.freeze({
    enrollmentStatus, sessionContext, completeEnrollment, issueNativePublisher, revokeNativePublisher,
    writeOwnerProfile: (claims, profile, stepUp) => mutate('profileWrite', claims, [JSON.stringify(profile), stepUp === true]),
    syncOperatingRecords: (claims, generation, changes) => mutate('syncWrite', claims, [generation, JSON.stringify(changes)]),
    changeBusinessPlan: (claims, action, codeHash, stepUp) => mutate('planWrite', claims, [action, codeHash, stepUp === true]),
    readBusinessPlan: claims => read('plan', claims),
    readOwnerProfile: claims => read('profile', claims),
    readOperatingSnapshot: claims => read('snapshot', claims),
    readTeam: claims => read('team', claims), changeTeamMember,
  });
}
