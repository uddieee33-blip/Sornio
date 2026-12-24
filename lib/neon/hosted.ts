import 'server-only';
import { createNeonAuth } from '@neon/auth/next/server';
import { Pool } from 'pg';
import { isNeonHosted } from './config';
import { createNeonReadGateway, NeonGatewayUnavailable } from './server-gateway.mjs';

let pool: Pool | undefined;
function configuration() {
  if (!isNeonHosted()) throw new NeonGatewayUnavailable();
  try {
    const auth = new URL(process.env.NEON_AUTH_BASE_URL ?? '');
    const database = new URL(process.env.NEON_DATABASE_URL ?? '');
    const secret = process.env.NEON_AUTH_COOKIE_SECRET ?? '';
    if (auth.protocol !== 'https:' || auth.username || auth.password || auth.search || auth.hash ||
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
async function restrictedQuery(sql: string, params: string[]) {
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
    await client.query('BEGIN READ ONLY');
    const role = await client.query("SELECT session_user = 'sornio_neon_runtime' AND current_user = 'sornio_neon_runtime' AS valid");
    if (role.rows[0]?.valid !== true) throw new NeonGatewayUnavailable();
    await client.query('SET LOCAL ROLE sornio_neon_server');
    await client.query("SET LOCAL statement_timeout = '5s'");
    const result = await client.query(sql, params);
    await client.query('COMMIT');
    return result;
  } catch {
    discard = true;
    try { await client.query('ROLLBACK'); } catch { /* connection discarded */ }
    throw new NeonGatewayUnavailable();
  } finally { client.release(discard); }
}

export function neonGateway(auth = neonAuth()) {
  return createNeonReadGateway({ getSession: () => auth.getSession({ query: { disableCookieCache: "true" } }), query: restrictedQuery });
}
