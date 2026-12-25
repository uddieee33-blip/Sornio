import 'server-only';
import { createAuthServer, NEON_AUTH_SESSION_COOKIE_NAME, resolveNeonAuthLogging } from '@neon/auth/server';
import { createNeonAuth } from '@neon/auth/next/server';
import { Pool } from 'pg';
import { cookies } from 'next/headers';
import { AUTH_COOKIE, openOwnerSession } from '@/lib/auth/cookie';
import { isNeonHosted, neonWritesEnabled, neonEnrollmentEnabled, neonTeamEnabled } from './config';
import { createNeonReadGateway, NeonGatewayUnavailable, NeonMutationRejected } from './server-gateway.mjs';
import { runtimeRoleIsRestricted } from './runtime-role.mjs';

let pool: Pool | undefined;
function configuration() {
  if (!isNeonHosted()) throw new NeonGatewayUnavailable();
  try {
    const auth = new URL(process.env.NEON_AUTH_BASE_URL ?? '');
    const database = new URL(process.env.NEON_DATABASE_URL ?? '');
    const secret = process.env.NEON_AUTH_COOKIE_SECRET ?? '';
    if (auth.protocol !== 'https:' || !auth.hostname.endsWith('.neon.tech') || auth.username || auth.password || auth.search || auth.hash ||
        secret.length < 32 || !['postgres:', 'postgresql:'].includes(database.protocol) ||
        database.username !== 'sornio_neon_runtime' || !database.password ||
        database.pathname !== '/sornio' ||
        !database.hostname.endsWith('.neon.tech') ||
        database.searchParams.getAll('sslmode').length !== 1 || database.searchParams.get('sslmode') !== 'verify-full' ||
        [...database.searchParams.keys()].some(key => !['sslmode', 'channel_binding'].includes(key))) {
      throw new Error();
    }
    return { auth: auth.toString(), secret, database: database.toString() };
  } catch { throw new NeonGatewayUnavailable(); }
}
export function neonAuth() {
  const config = configuration();
  return createNeonAuth({ baseUrl: config.auth, cookies: { secret: config.secret, sessionDataTtl: 1 }, logLevel: 'silent' });
}
/** A request-private SDK jar. Provider responses cannot change browser cookies. */
export function detachedNeonAuth(origin: string, sessionToken?: string) {
  const config = configuration();
  const jar = new Map<string, string>();
  if (sessionToken) jar.set(NEON_AUTH_SESSION_COOKIE_NAME, encodeURIComponent(sessionToken));
  const context = {
    getCookies: () => [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
    setCookie: (name: string, value: string, options: { maxAge?: number; expires?: Date }) => {
      if (options.maxAge === 0 || (options.expires && options.expires.getTime() <= Date.now())) jar.delete(name);
      else jar.set(name, value);
    },
    getHeader: () => null,
    getOrigin: () => origin,
    getFramework: () => 'nextjs',
  };
  return createAuthServer({ baseUrl: config.auth, context: () => context, cookieSecret: config.secret,
    sessionDataTtl: 1, sameSite: 'strict', log: resolveNeonAuthLogging({ logLevel: 'silent' }) });
}
async function restrictedQuery(sql: string, params: unknown[], write = false) {
  const config = configuration();
  if (!pool) {
    pool = new Pool({ connectionString: config.database, ssl: { rejectUnauthorized: true },
      max: 4, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, query_timeout: 8000 });
    // An idle socket can be terminated by Neon. Never log driver errors or credentials.
    pool.on('error', () => {});
  }
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(write ? 'BEGIN' : 'BEGIN READ ONLY');
    if (!await runtimeRoleIsRestricted(client)) throw new NeonGatewayUnavailable();
    await client.query('SET LOCAL ROLE sornio_neon_server');
    await client.query("SET LOCAL statement_timeout = '5s'");
    const result = await client.query(sql, params);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    discard = true;
    try { await client.query('ROLLBACK'); } catch { /* connection discarded */ }
    if (write && error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
      throw new NeonMutationRejected(error.code);
    }
    throw new NeonGatewayUnavailable();
  } finally { client.release(discard); }
}

export function neonGateway(auth = neonAuth()) {
  return createNeonReadGateway({ getSession: () => auth.getSession({ query: { disableCookieCache: "true" } }), query: restrictedQuery,
    writeQuery: (sql, params) => {
      const enrollment = sql.includes('sornio_api.complete_re_enrollment_bound(');
      if (enrollment ? !neonEnrollmentEnabled() : !neonWritesEnabled() || (sql.includes('sornio_api.change_team_member(') && !neonTeamEnabled())) throw new NeonGatewayUnavailable();
      return restrictedQuery(sql, params, true);
    } });
}

/** Match signed app claims before each privileged SQL call. */
export async function neonBoundClaims(expected?: { userId: string; tenantId: string; role: string }) {
  const store = await cookies();
  const claims = await openOwnerSession(store.get(AUTH_COOKIE)?.value);
  if (!claims?.providerSessionId || (expected && (claims.userId !== expected.userId || claims.tenantId !== expected.tenantId || claims.role !== expected.role))) throw new NeonMutationRejected('42501');
  return claims;
}
