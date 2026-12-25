import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { runtimeRoleIsRestricted } from './runtime-role.mjs';

// Run the production role query against PostgreSQL catalogs, without any
// provider connection, passwords or real privileges.
test('hosted connection allows only the SET-only runtime bridge', async () => {
  const db = new PGlite();
  const { rows: [{ name: fixtureAdmin }] } = await db.query('SELECT quote_ident(session_user) AS name');
  const checkRuntime = async () => {
    await db.exec('SET SESSION AUTHORIZATION sornio_neon_runtime');
    try { return await runtimeRoleIsRestricted(db); }
    finally { await db.exec(`SET SESSION AUTHORIZATION ${fixtureAdmin}`); }
  };
  try {
    await db.exec(`CREATE ROLE sornio_neon_runtime LOGIN NOINHERIT;
      CREATE ROLE sornio_neon_server NOLOGIN NOINHERIT;
      CREATE ROLE sornio_neon_device_owner NOLOGIN NOINHERIT;`);
    assert.equal(await runtimeRoleIsRestricted(db), false);
    assert.equal(await checkRuntime(), false);
    const membership = 'sornio_neon_server TO sornio_neon_runtime';
    await db.exec(`GRANT ${membership} WITH INHERIT FALSE, SET TRUE, ADMIN FALSE`);
    assert.equal(await checkRuntime(), true);

    for (const [change, reset] of [
      [`GRANT ${membership} WITH SET FALSE`, `GRANT ${membership} WITH SET TRUE`],
      [`GRANT ${membership} WITH ADMIN TRUE`, `GRANT ${membership} WITH ADMIN FALSE`],
      [`GRANT ${membership} WITH INHERIT TRUE`, `GRANT ${membership} WITH INHERIT FALSE`],
      ['GRANT sornio_neon_device_owner TO sornio_neon_runtime', 'REVOKE sornio_neon_device_owner FROM sornio_neon_runtime'],
      ['GRANT sornio_neon_device_owner TO sornio_neon_server', 'REVOKE sornio_neon_device_owner FROM sornio_neon_server'],
      ['ALTER ROLE sornio_neon_runtime CREATEROLE', 'ALTER ROLE sornio_neon_runtime NOCREATEROLE'],
      ['ALTER ROLE sornio_neon_server BYPASSRLS', 'ALTER ROLE sornio_neon_server NOBYPASSRLS'],
    ]) {
      await db.exec(change);
      assert.equal(await checkRuntime(), false, change);
      await db.exec(reset);
      assert.equal(await checkRuntime(), true, reset);
    }
  } finally { await db.close(); }
});
