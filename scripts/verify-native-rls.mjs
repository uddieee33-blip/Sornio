#!/usr/bin/env node
/**
 * Native RLS / least-privilege regression gate (N-2).
 *
 * WHY THIS EXISTS
 * ---------------
 * `verify-replication-postgres.mjs` connects with the POSTGRES_USER superuser.
 * A superuser bypasses both table grants and row-level security, so the 139
 * checks it runs cannot observe a policy defect at all. That is exactly how the
 * `acks` table shipped with RLS enabled, no FORCE, and no policy:
 * `ingestDurable` writes acks on the success path and reads them back in
 * hydrateFromSnapshot, while `sornio_publisher` held neither the grant nor a
 * policy. Verified by hand on PostgreSQL 16.2: the publisher insert is refused,
 * and with a grant it returns ZERO ROWS SILENTLY (no error), which would make
 * duplicate detection quietly stop working in production.
 *
 * This gate runs the shipped migration, then exercises the real roles as real
 * non-superuser sessions with transaction-scoped JWT claims.
 *
 * Requires DATABASE_URL pointing at a database where the connecting user can
 * CREATE ROLE and DROP SCHEMA. Fails closed when DATABASE_URL is missing.
 *
 * Usage:
 *   DATABASE_URL=postgres://... node scripts/verify-native-rls.mjs
 * Exits 0 on pass, 1 on failure, 2 when the environment cannot run it.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.DATABASE_URL || process.env.SORNIO_PG_URL;
if (!url) {
  console.error('verify-native-rls: BLOCKED — no DATABASE_URL (not a pass).');
  process.exit(2);
}

const migration = readFileSync(
  join(root, 'packages/replication-cloud/sql/20261103000000_native_financial_replication.sql'),
  'utf8',
);

let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks += 1;
};

/** Run a statement as a real least-privilege role, with transaction-scoped claims. */
async function asRole(client, role, claims, fn, { commit = false } = {}) {
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL ROLE ${role}`);
    if (claims) {
      await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    }
    const result = await fn();
    // A committed block is required whenever a later block must observe the write;
    // a rolled-back block proves only that the statement was permitted.
    await client.query(commit ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  }
}

/** Resolve to {ok:true} or {ok:false, code, message} without throwing. */
async function attempt(promise) {
  try {
    await promise;
    return { ok: true };
  } catch (error) {
    return { ok: false, code: error.code, message: error.message };
  }
}

const BIZ = 'biz-rls-probe';
const OTHER = 'biz-other-probe';
const GEN = 'gen-1';

const admin = new pg.Client({ connectionString: url });
const publisher = new pg.Client({ connectionString: url });

try {
  await admin.connect();
  await publisher.connect();

  // --- fresh schema from the shipped migration -----------------------------
  await admin.query('DROP SCHEMA IF EXISTS native_replication CASCADE');
  await admin.query(migration);

  // --- structural assertions ----------------------------------------------
  const rls = await admin.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'native_replication' AND c.relkind = 'r' AND c.relname = 'acks'`,
  );
  const acks = rls.rows[0];
  check(acks, 'the acks table exists');
  check(acks.relrowsecurity === true, 'acks has ROW LEVEL SECURITY enabled');
  check(
    acks.relforcerowsecurity === true,
    'acks has FORCE ROW LEVEL SECURITY (the table owner cannot silently bypass policy)',
  );
  check(acks.policies >= 2, `acks carries explicit policies (found ${acks.policies}, expected >= 2)`);

  const grants = await admin.query(
    `SELECT privilege_type FROM information_schema.role_table_grants
      WHERE grantee = 'sornio_publisher' AND table_name = 'acks'`,
  );
  const granted = new Set(grants.rows.map((r) => r.privilege_type));
  check(granted.has('INSERT'), 'sornio_publisher holds INSERT on acks (ingest success path)');
  check(granted.has('SELECT'), 'sornio_publisher holds SELECT on acks (duplicate detection)');
  check(!granted.has('UPDATE'), 'sornio_publisher does NOT hold UPDATE on acks (append-only)');
  check(!granted.has('DELETE'), 'sornio_publisher does NOT hold DELETE on acks (append-only)');

  // --- seed reference rows as the owner ------------------------------------
  await admin.query(
    `INSERT INTO native_replication.businesses(business_id, business_name, portal_id)
     VALUES ($1,'RLS Probe','kirana'), ($2,'Other Probe','kirana')`,
    [BIZ, OTHER],
  );
  await admin.query(
    `INSERT INTO native_replication.devices(device_id, business_id, role, restore_generation)
     VALUES ('dev-rls-probe',$1,'publisher',$2)`,
    [BIZ, GEN],
  );

  // The claim shape here is load-bearing. `setJwtClaimsLocal` emits exactly
  // { business_id, role } and no caller ever adds a third key, so a test that
  // injects restore_generation is testing a session production cannot create.
  // The first version of this gate did inject it, and that is precisely how it
  // passed while the real ingest path was rejected by RLS.
  const claims = { business_id: BIZ, role: 'publisher' };

  // --- N-2a: the real ingest path can record an ack ------------------------
  const insert = await asRole(publisher, 'sornio_publisher', claims, () =>
    publisher.query(
      `INSERT INTO native_replication.acks(business_id, restore_generation, stream, operation_id, cursor)
       VALUES ($1,$2,'retail','op-rls-1',1)`,
      [BIZ, GEN],
    ),
    { commit: true },
  );
  check(insert.rowCount === 1, 'the publisher CAN INSERT an ack using the claims production actually sends');

  // --- N-2e: the policy must not require a claim production never sets ------
  // Guards the exact regression above: no acks policy may reference a
  // restore_generation claim, because it is always NULL at runtime.
  const claimRefs = await admin.query(
    `SELECT policyname, with_check, qual FROM pg_policies
      WHERE schemaname = 'native_replication' AND tablename = 'acks'`,
  );
  for (const policy of claimRefs.rows) {
    const text = `${policy.with_check ?? ''} ${policy.qual ?? ''}`;
    check(
      !text.includes("jwt_claim('restore_generation')"),
      `acks policy ${policy.policyname} does not depend on an unset restore_generation claim`,
    );
  }

  // --- N-2f: the upgrade path repairs an already-applied broken policy ------
  // Idempotence is not delivery. A database that already ran the defective
  // version keeps its policy, because CREATE POLICY is behind an IF NOT EXISTS
  // guard and nothing else rewrites a policy in place. This re-creates that
  // exact state and asserts that re-applying the shipped file repairs it.
  await admin.query(`
    DROP POLICY acks_publisher_insert ON native_replication.acks;
    CREATE POLICY acks_publisher_insert ON native_replication.acks
      FOR INSERT TO sornio_publisher
      WITH CHECK (
        business_id = native_replication.jwt_claim('business_id')
        AND restore_generation = native_replication.jwt_claim('restore_generation')
      )`);
  const broken = await admin.query(
    `SELECT count(*)::int AS n FROM pg_policies
      WHERE schemaname = 'native_replication'
        AND with_check LIKE '%jwt_claim(''restore_generation''%'`,
  );
  check(broken.rows[0].n === 1, 'simulated legacy database holds the defective acks policy');

  await admin.query(migration);
  const repaired = await admin.query(
    `SELECT count(*)::int AS n FROM pg_policies
      WHERE schemaname = 'native_replication'
        AND with_check LIKE '%jwt_claim(''restore_generation''%'`,
  );
  check(repaired.rows[0].n === 0, 're-applying the shipped migration repairs the defective acks policy');

  // The invariant this originally expressed as "exactly two policies on acks" is
  // really "re-applying the migration never duplicates a policy". A table-wide
  // count could only express that while `acks` had exactly the two publisher
  // policies; the reader snapshot authorization added one SELECT policy per
  // human role, so the count moved without the invariant changing. Asserted
  // directly instead, and across the whole schema rather than one table, which
  // is strictly stronger than the count it replaces.
  const notDuplicated = await admin.query(
    `SELECT tablename, policyname, count(*)::int AS n
       FROM pg_policies WHERE schemaname = 'native_replication'
      GROUP BY tablename, policyname HAVING count(*) > 1`,
  );
  check(
    notDuplicated.rows.length === 0,
    `re-application duplicates no policy (duplicated: ${
      notDuplicated.rows.map((r) => `${r.tablename}.${r.policyname}`).join(', ') || 'none'})`,
  );

  const publisherAckPolicies = await admin.query(
    `SELECT policyname FROM pg_policies
      WHERE schemaname = 'native_replication' AND tablename = 'acks'
        AND 'sornio_publisher' = ANY (roles) ORDER BY policyname`,
  );
  check(
    publisherAckPolicies.rows.map((r) => r.policyname).join(',') === 'acks_publisher_insert,acks_publisher_select',
    'acks carries exactly the two publisher policies (one INSERT, one SELECT)',
  );

  // --- N-2b: and reads it back (this is the silent-zero-rows regression) ---
  const readBack = await asRole(publisher, 'sornio_publisher', claims, () =>
    publisher.query(
      `SELECT cursor FROM native_replication.acks WHERE business_id = $1 AND operation_id = 'op-rls-1'`,
      [BIZ],
    ),
  );
  check(
    readBack.rowCount === 1,
    'the publisher READS BACK its own ack (a policy-less table would return 0 rows without error)',
  );
  check(String(readBack.rows[0].cursor) === '1', 'the ack cursor round-trips exactly');

  // --- N-2c: cannot forge an ack for another business ----------------------
  const foreign = await attempt(
    asRole(publisher, 'sornio_publisher', claims, () =>
      publisher.query(
        `INSERT INTO native_replication.acks(business_id, restore_generation, stream, operation_id, cursor)
         VALUES ($1,$2,'retail','op-rls-forged',2)`,
        [OTHER, GEN],
      ),
    ),
  );
  check(!foreign.ok, 'the publisher CANNOT insert an ack for a different business');
  check(foreign.code === '42501', `cross-business ack insert is refused by RLS (got ${foreign.code})`);

  // --- N-2d: a cross-generation ack in the caller's own business is inert ---
  // It is permitted, on purpose. The claims contract carries no generation, so
  // no predicate can require one (see the note above `claims`). What has to be
  // true instead is that such a row cannot influence duplicate detection:
  // both readers join acks on equality with events.restore_generation, so an
  // ack filed under a generation the publisher does not own is never read.
  const foreignGen = await attempt(
    asRole(publisher, 'sornio_publisher', claims, () =>
      publisher.query(
        `INSERT INTO native_replication.acks(business_id, restore_generation, stream, operation_id, cursor)
         VALUES ($1,'gen-999','retail','op-rls-gen',3)`,
        [BIZ],
      ),
      // Committed so the join assertion below observes the row it created.
      { commit: true },
    ),
  );
  check(foreignGen.ok, 'a same-business ack filed under another generation is accepted (no generation claim exists)');

  const crossGenRead = await asRole(publisher, 'sornio_publisher', claims, () =>
    publisher.query(
      `SELECT count(*)::int AS n FROM native_replication.acks WHERE operation_id = 'op-rls-gen'`,
    ),
  );
  check(
    crossGenRead.rows[0].n === 1,
    'the publisher can see that row (it is its own business), so the isolation claim rests on the joins below, not on hiding',
  );
  const joinInvisible = await admin.query(
    `SELECT count(*)::int AS n
       FROM native_replication.acks a
       JOIN native_replication.events e
         ON a.business_id = e.business_id AND a.restore_generation = e.restore_generation
        AND a.stream = e.stream AND a.operation_id = e.operation_id
      WHERE a.operation_id = 'op-rls-gen'`,
  );
  check(
    joinInvisible.rows[0].n === 0,
    'a cross-generation ack joins to no event, so it cannot mask or displace real duplicate detection',
  );

  // --- N-2e: ack rows are append-only to the publisher --------------------
  const update = await attempt(
    asRole(publisher, 'sornio_publisher', claims, () =>
      publisher.query(`UPDATE native_replication.acks SET cursor = 99`),
    ),
  );
  check(!update.ok, 'the publisher CANNOT UPDATE acks');
  check(update.code === '42501', `ack UPDATE is refused (got ${update.code})`);

  const del = await attempt(
    asRole(publisher, 'sornio_publisher', claims, () =>
      publisher.query(`DELETE FROM native_replication.acks`),
    ),
  );
  check(!del.ok, 'the publisher CANNOT DELETE acks');

  // --- N-2f: an unauthenticated publisher cannot write anything -----------
  const anon = await attempt(
    asRole(publisher, 'sornio_publisher', null, () =>
      publisher.query(
        `INSERT INTO native_replication.acks(business_id, restore_generation, stream, operation_id, cursor)
         VALUES ($1,$2,'retail','op-rls-anon',4)`,
        [BIZ, GEN],
      ),
    ),
  );
  check(!anon.ok, 'an unauthenticated publisher cannot insert an ack (no claims => no policy match)');

  // --- N-2g: the events ingest path still works ---------------------------
  const eventInsert = await asRole(publisher, 'sornio_publisher', claims, () =>
    publisher.query(
      `INSERT INTO native_replication.events
         (business_id, device_id, restore_generation, stream, stream_sequence, operation_id,
          event_type, payload, payload_sha256, occurred_at)
       VALUES ($1,'dev-rls-probe',$2,'retail',1,'op-rls-ev','invoice.posted','{}'::jsonb,repeat('a',64),now())`,
      [BIZ, GEN],
    ),
  );
  check(eventInsert.rowCount === 1, 'the publisher can still INSERT events (no regression to ingest)');

  // --- N-2h: cashier cannot read customer PII ----------------------------
  const cashier = new pg.Client({ connectionString: url });
  await cashier.connect();
  // The invariant is PII, not table access. The reader snapshot authorization
  // gives a cashier column-scoped SELECT on `customers` (every column except
  // `phone`) because hydration is shared with the publisher and the cashier's
  // snapshot must fail closed rather than be handed the PII. So the precise
  // assertion is that `phone` is refused while the non-PII columns remain
  // readable; asserting "cannot read the table" would now fail on a grant that
  // is deliberately narrower than the table.
  const pii = await attempt(
    asRole(cashier, 'sornio_cashier', { business_id: BIZ, role: 'cashier' }, () =>
      cashier.query('SELECT phone FROM native_replication.customers'),
    ),
  );
  check(!pii.ok, 'a cashier cannot read customers.phone (PII stays with owner/manager/auditor)');

  const piiStar = await attempt(
    asRole(cashier, 'sornio_cashier', { business_id: BIZ, role: 'cashier' }, () =>
      cashier.query('SELECT * FROM native_replication.customers'),
    ),
  );
  check(!piiStar.ok, 'a cashier cannot SELECT * from customers, so PII cannot be reached by widening the projection');

  const nonPii = await attempt(
    asRole(cashier, 'sornio_cashier', { business_id: BIZ, role: 'cashier' }, () =>
      cashier.query('SELECT customer_id, name FROM native_replication.customers'),
    ),
  );
  check(nonPii.ok, 'a cashier CAN read the non-PII customer columns (the column grant is narrower than the table, not absent)');
  await cashier.end();

  console.log(`verify-native-rls: ${checks} checks passed on server PostgreSQL`);
} catch (error) {
  console.error(`verify-native-rls: FAILED — ${error.message}`);
  process.exitCode = 1;
} finally {
  try { await admin.end(); } catch {}
  try { await publisher.end(); } catch {}
}
