#!/usr/bin/env node
// Exercise the staged gateway migrations on the synthetic PostgreSQL fixture.
// This tests the SQL boundary, not the actual Neon Auth service.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { runtimeRoleIsRestricted } from '../lib/neon/runtime-role.mjs';
import { neon, setupNeonFixture } from '../neon/tests/fixture.mjs';

// The whole cluster must be disposable: migrations create cluster-wide roles.
// Validate the dialled address, not inet_server_addr(), which reports the
// service container's private address even for a loopback port mapping.
assert.equal(process.env.SORNIO_DISPOSABLE_POSTGRES, '1', 'use a dedicated disposable PostgreSQL cluster');
const host = process.env.PGHOST ?? '127.0.0.1';
assert.ok(['127.0.0.1', '::1'].includes(host) || host.startsWith('/'), 'a loopback address or a local Unix socket is required');
const database = 'sornio_neon_fixture';
const client = new pg.Client({ host, database });
try {
  await client.connect();
  const { rows: [server] } = await client.query(`SELECT current_database() AS database,
    current_setting('server_version_num')::integer AS version`);
  assert.equal(server.database, database, 'use a disposable fixture database');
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
