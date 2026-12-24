#!/usr/bin/env node
// Apply the exact staged gateway migrations to a disposable PostgreSQL server.
// Synthetic Auth rows test the SQL boundary, not the actual Neon Auth service.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { runtimeRoleIsRestricted } from '../lib/neon/runtime-role.mjs';
import { neon, setupNeonFixture } from '../neon/tests/fixture.mjs';

// PGHOST, PGPORT and local authentication can be configured per environment,
// but the whole cluster must be disposable: migrations create cluster-wide roles.
const host = process.env.PGHOST ?? 'localhost';
assert.ok(['localhost', '127.0.0.1', '::1'].includes(host) || host.startsWith('/'), 'a local host or socket is required');
const database = 'sornio_neon_fixture';
const client = new pg.Client({ host, database });
try {
  await client.connect();
  const { rows: [server] } = await client.query(`SELECT current_database() AS database,
    (inet_server_addr() IS NULL OR inet_server_addr() <<= '127.0.0.0/8'::inet OR inet_server_addr() = '::1'::inet) AS local,
    current_setting('server_version_num')::integer AS version`);
  assert.equal(server.database, database, 'use a disposable fixture database');
  assert.equal(server.local, true, 'refusing a non-local database');
  assert.ok(server.version >= 160000, 'PostgreSQL 16 or later is required');
  await setupNeonFixture({ query: (sql, args) => client.query(sql, args), exec: sql => client.query(sql) });

  const checks = readFileSync(new URL('../neon/tests/0009_live_negative.sql', import.meta.url), 'utf8');
  const results = await client.query(checks);
  for (const { rows } of results) {
    assert.equal(rows.length, 1);
    for (const [name, value] of Object.entries(rows[0])) assert.equal(value, true, name);
  }

  // Only the local synthetic fixture may enable a runtime LOGIN. Roll back
  // all temporary role changes and keep the actual migration ACLs untouched.
  await client.query('BEGIN');
  try {
    await client.query('ALTER ROLE sornio_neon_runtime LOGIN');
    await client.query('SET LOCAL SESSION AUTHORIZATION sornio_neon_runtime');
    assert.equal(await runtimeRoleIsRestricted(client), true);
    await client.query('SET LOCAL ROLE sornio_neon_server');
    assert.equal(await runtimeRoleIsRestricted(client), false, 'must validate the login before switching roles');
    const { rows: [{ context }] } = await client.query('SELECT sornio_api.session_context($1,$2) AS context', [
      'synthetic-no-provider-session', neon.owner,
    ]);
    assert.equal(context, null, 'unknown sessions are denied while using the actual SQL role');
  } finally {
    await client.query('ROLLBACK');
  }
  console.log('Neon staged migrations: 4 catalog checks and 3 connection/session checks passed on local PostgreSQL.');
} finally {
  await client.end();
}
