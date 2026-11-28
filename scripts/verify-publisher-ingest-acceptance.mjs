#!/usr/bin/env node
/**
 * Publisher ingest acceptance against the BARE shipped schema.
 *
 * This is the Stage 5 gate. It exists to answer one question and only one:
 * after applying `packages/replication-cloud/sql/*_native_financial_replication.sql`
 * and nothing else, can the real `ingestDurable` complete a full lifecycle as
 * `sornio_publisher`?
 *
 * The rules it holds itself to, because the previous gates did not:
 *
 *   * No superuser as the test subject. The publisher role is a NOLOGIN role
 *     that the connecting superuser SET LOCAL ROLEs into, so grants and RLS are
 *     fully in force for every statement under test.
 *   * No extra grants after the migration. Anything the migration does not ship
 *     is a finding, not something to patch around. That is the difference
 *     between this gate and `verify-ingest-least-privilege.mjs`, which shims the
 *     missing pieces so it can isolate one policy.
 *   * No hand-written JWT claims. The claims come from the real
 *     `setJwtClaimsLocal`, so if the shipped policies and the claims contract
 *     disagree, this fails the way production would.
 *   * The schema is built from the migration file, not from a fixture.
 *
 * Fails closed without DATABASE_URL. Exit 0 pass, 1 fail, 2 cannot evaluate.
 *
 * Usage: DATABASE_URL=postgres://... node scripts/verify-publisher-ingest-acceptance.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.DATABASE_URL || process.env.SORNIO_PG_URL;
if (!url) {
  console.error('verify-publisher-ingest-acceptance: BLOCKED — no DATABASE_URL (not a pass).');
  process.exit(2);
}

let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks += 1;
  console.log(`  ok   ${label}`);
};

// --- compile the real sources ----------------------------------------------
const require = createRequire(import.meta.url);
function compiler() {
  try {
    return require.resolve('typescript/lib/tsc.js');
  } catch {
    return require.resolve('typescript/lib/tsc.js', { paths: [join(root, 'apps/mobile')] });
  }
}

const out = mkdtempSync(join(tmpdir(), 'sornio-acceptance-'));
execFileSync(
  process.execPath,
  [
    compiler(),
    ...['types', 'envelope', 'project', 'store', 'postgres', 'index', 'auth',
      'snapshot', 'publisher', 'ingest', 'https', 'payments']
      .map((n) => join(root, 'packages/replication-cloud/src', `${n}.ts`)),
    '--outDir', out,
    '--rootDir', join(root, 'packages'),
    '--module', 'commonjs',
    '--target', 'es2022',
    '--strict',
    '--skipLibCheck',
    '--ignoreConfig',
    '--esModuleInterop',
    '--types', 'node',
    '--typeRoots', join(root, 'node_modules/@types'),
  ],
  { stdio: 'pipe' },
);

const {
  ingestDurable, setJwtClaimsLocal, buildEnvelope, hydrateFromPostgres,
} = require(join(out, 'replication-cloud/src/index.js'));

const crypto = await import('node:crypto');
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const BIZ = 'biz-00000001';
const OTHER = 'biz-00000002';
const GEN = 'gen-1';
const ISO = '2026-11-28T10:00:00Z';
const ROLE = 'sornio_acceptance_probe';

const admin = new pg.Client({ connectionString: url });
await admin.connect();

/** A database handle for the real code. Every statement runs under SET LOCAL ROLE. */
const db = { query: (sql, params) => admin.query(sql, params), exec: (sql) => admin.query(sql) };

/**
 * Run `fn` as the non-superuser publisher with production's own claims, in a
 * transaction, committing only when asked. Rollback is the default because a
 * rolled-back block proves only that a statement was permitted; a later block
 * that must observe the write needs commit: true.
 */
async function asPublisher(claims, fn, { commit = false } = {}) {
  await admin.query('BEGIN');
  try {
    await admin.query(`SET LOCAL ROLE ${ROLE}`);
    if (claims) await setJwtClaimsLocal(db, claims);
    const result = await fn();
    await admin.query(commit ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (error) {
    try { await admin.query('ROLLBACK'); } catch { /* transaction already gone */ }
    throw error;
  }
}

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return { ok: false, code: error.code, message: error.message };
  }
}

const invoicePayload = (opId) => ({
  version: 1,
  kind: 'invoice.posted',
  operationId: opId,
  invoice: {
    id: opId,
    createdAt: ISO,
    lines: [{ productId: 'atta-001', name: 'Atta 10kg', unit: 'bag', quantityMilli: 1000, unitPricePaise: 100000, totalPaise: 100000 }],
    subtotalPaise: 100000,
    taxPaise: 0,
    totalPaise: 100000,
    taxBasisPoints: 0,
    tender: 'cash',
    customerId: null,
    customerName: 'Walk-in',
  },
});

const principal = (businessId = BIZ, generation = GEN) => ({
  businessId, deviceId: 'device-0001', role: 'publisher',
  restoreGeneration: generation, displayName: 'Till 1',
});

const envelopeFor = (opId, sequence, businessId = BIZ) =>
  buildEnvelope(principal(businessId), {
    stream: 'billing', sequence, operationId: opId, occurredAtIso: ISO,
    payload: invoicePayload(opId),
  }, digest);

try {
  // --- 1. bare shipped schema, nothing else --------------------------------
  await admin.query('DROP SCHEMA IF EXISTS native_replication CASCADE');
  await admin.query(readFileSync(
    join(root, 'packages/replication-cloud/sql/20261103000000_native_financial_replication.sql'),
    'utf8',
  ));
  check(true, 'schema built from the shipped migration file alone');

  // Two businesses so cross-tenant isolation can actually be tested.
  await admin.query(
    `INSERT INTO native_replication.businesses(business_id, business_name, portal_id)
     VALUES ($1, 'Acceptance Shop', 'kirana'), ($2, 'Other Shop', 'kirana')`,
    [BIZ, OTHER],
  );
  await admin.query(
    `INSERT INTO native_replication.devices(device_id, business_id, role, restore_generation)
     VALUES ('device-0001', $1, 'publisher', $2),
            ('device-0002', $3, 'publisher', $2)`,
    [BIZ, GEN, OTHER],
  );

  // --- 2. the real role, non-superuser -------------------------------------
  await admin.query(`DROP ROLE IF EXISTS ${ROLE}`);
  await admin.query(`CREATE ROLE ${ROLE} NOLOGIN`);
  await admin.query(`GRANT sornio_publisher TO ${ROLE}`);
  const identity = await admin.query(
    `SELECT rolsuper FROM pg_roles WHERE rolname = 'sornio_publisher'`,
  );
  check(identity.rows[0].rolsuper === false, 'sornio_publisher is NOT a superuser: grants and RLS both apply');
  const owned = await admin.query(
    `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'native_replication' AND tableowner = 'sornio_publisher'`,
  );
  check(owned.rows[0].n === 0, 'the publisher owns no table, so FORCE RLS cannot be bypassed by ownership');

  // --- 3. the full real ingest --------------------------------------------
  const firstEnvelope = envelopeFor('op-acc-1', 1);
  const first = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    ingestDurable(db, principal(), firstEnvelope, digest, Date.now()),
    { commit: true },
  );
  check(first.operationId === 'op-acc-1', 'the real ingestDurable commits a new operation');
  check(first.duplicate === false, 'the first delivery is not reported as a duplicate');
  check(typeof first.cursor === 'string' && first.cursor.length > 0, 'ingest returns a cursor');

  const persisted = await admin.query(
    `SELECT
       (SELECT count(*)::int FROM native_replication.events WHERE operation_id = 'op-acc-1') AS events,
       (SELECT count(*)::int FROM native_replication.acks   WHERE operation_id = 'op-acc-1') AS acks,
       (SELECT count(*)::int FROM native_replication.stream_heads
         WHERE business_id = $1 AND restore_generation = $2 AND stream = 'billing') AS heads,
       (SELECT count(*)::int FROM native_replication.projection_cursor
         WHERE business_id = $1 AND restore_generation = $2) AS cursors,
       (SELECT count(*)::int FROM native_replication.invoices WHERE invoice_id = 'op-acc-1') AS invoices`,
    [BIZ, GEN],
  );
  const row = persisted.rows[0];
  check(row.events === 1, 'the event row persisted');
  check(row.acks === 1, 'the ACK row persisted');
  check(row.heads === 1, 'the stream head exists for the generation');
  check(row.cursors === 1, 'the projection cursor advanced');
  check(row.invoices === 1, 'the projection row persisted inside the ingest transaction');

  const head = await admin.query(
    `SELECT last_sequence::text AS n FROM native_replication.stream_heads
      WHERE business_id = $1 AND restore_generation = $2 AND stream = 'billing'`,
    [BIZ, GEN],
  );
  check(head.rows[0].n === '1', `the stream head advanced to 1 (got ${head.rows[0].n})`);

  // --- 4. duplicate delivery is idempotent, not a second write -------------
  // The shipped contract, read off ingestDurableAttempt and pinned by the
  // 139-check suite: an operation_id that was already ingested is answered from
  // the existing event as a duplicate carrying the original cursor, whereas a
  // fresh operation_id whose sequence is not exactly last+1 fails closed
  // (DUPLICATE_SEQUENCE when <= last, GAP when it skips ahead). Both are
  // legitimate; neither may write a second row. Asserting that a redelivered
  // op-acc-1 on sequence 2 returns duplicate:true would be asserting a behaviour
  // the product does not have, so this tests what it actually does.
  const replay = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    ingestDurable(db, principal(), firstEnvelope, digest, Date.now()),
  );
  check(replay.duplicate === true, 'redelivering sequence 1 returns duplicate:true, not a second write');
  check(replay.cursor === first.cursor, 'the redelivery returns the original cursor, not a new one');

  const higherSeq = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      ingestDurable(db, principal(), envelopeFor('op-acc-1b', 9), digest, Date.now()),
    ),
  );
  check(!higherSeq.ok && higherSeq.code === 'GAP', `a new operation that skips ahead fails closed as GAP (got ${higherSeq.code ?? 'success'})`);

  const atHead = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      ingestDurable(db, principal(), envelopeFor('op-acc-1c', 1), digest, Date.now()),
    ),
  );
  check(
    !atHead.ok && atHead.code === 'DUPLICATE_SEQUENCE',
    `a new operation at a sequence at or below the head fails closed as DUPLICATE_SEQUENCE (got ${atHead.code ?? 'success'})`,
  );

  const afterReplay = await admin.query(
    `SELECT (SELECT count(*)::int FROM native_replication.events WHERE operation_id = 'op-acc-1') AS events,
            (SELECT count(*)::int FROM native_replication.acks   WHERE operation_id = 'op-acc-1') AS acks,
            (SELECT count(*)::int FROM native_replication.events) AS total_events`,
  );
  check(afterReplay.rows[0].events === 1, 'redelivery did not write a second event');
  check(afterReplay.rows[0].acks === 1, 'redelivery did not write a second ACK');
  check(afterReplay.rows[0].total_events === 1, 'no failed or duplicate attempt leaked an extra event row');

  // --- 5. the publisher can read its ACKs back (silent-zero-rows guard) ----
  const readBack = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.acks WHERE operation_id = 'op-acc-1'`),
  );
  check(readBack.rows[0].n === 1, 'the publisher reads back its ACK (a policy-less table would return 0 silently, no error)');

  // --- 6. a second distinct operation advances the head --------------------
  const second = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    ingestDurable(db, principal(), envelopeFor('op-acc-2', 2), digest, Date.now()),
    { commit: true },
  );
  check(second.duplicate === false, 'a subsequent distinct operation ingests normally');
  const head2 = await admin.query(
    `SELECT last_sequence::text AS n FROM native_replication.stream_heads
      WHERE business_id = $1 AND restore_generation = $2 AND stream = 'billing'`,
    [BIZ, GEN],
  );
  check(head2.rows[0].n === '2', `the stream head advanced to 2 (got ${head2.rows[0].n})`);

  // --- 7. transactional writes roll back completely -----------------------
  // `ingestDurable` issues its own COMMIT, so wrapping it in an outer
  // transaction does not make it roll back -- an earlier version of this check
  // did exactly that and was wrong. What has to hold is that the publisher's
  // writes are genuinely transactional under the granted privileges, with no
  // autocommit surprise: write both rows, roll back, observe nothing.
  const rollbackOp = 'op-acc-rollback';
  await asPublisher({ business_id: BIZ, role: 'publisher' }, async () => {
    await admin.query(
      `INSERT INTO native_replication.events
         (business_id, device_id, restore_generation, stream, stream_sequence, operation_id,
          event_type, payload, payload_sha256, occurred_at)
       VALUES ($1,'device-0001',$2,'billing',90,$3,'invoice.posted','{}'::jsonb,$4,$5::timestamptz)`,
      [BIZ, GEN, rollbackOp, digest('rollback-payload'), ISO],
    );
    await admin.query(
      `INSERT INTO native_replication.acks(business_id, restore_generation, stream, operation_id, cursor)
       VALUES ($1,$2,'billing',$3,'cur-rollback')`,
      [BIZ, GEN, rollbackOp],
    );
  }); // commit: false
  const afterRollback = await admin.query(
    `SELECT (SELECT count(*)::int FROM native_replication.events WHERE operation_id = $1) AS events,
            (SELECT count(*)::int FROM native_replication.acks   WHERE operation_id = $1) AS acks`,
    [rollbackOp],
  );
  check(afterRollback.rows[0].events === 0, 'a rolled-back event insert leaves no event behind');
  check(afterRollback.rows[0].acks === 0, 'a rolled-back ACK insert leaves no ACK behind');

  // --- 8. cross-business isolation ----------------------------------------
  const foreignEnvelope = envelopeFor('op-acc-4', 1, OTHER);
  const foreign = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      ingestDurable(db, principal(), foreignEnvelope, digest, Date.now()),
    ),
  );
  check(!foreign.ok, `a publisher of ${BIZ} cannot ingest an envelope for ${OTHER} (${foreign.code ?? foreign.message})`);

  const foreignRead = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.invoices WHERE business_id = $1`, [OTHER]),
  );
  check(foreignRead.rows[0].n === 0, 'the publisher of one business reads zero rows of another (RLS, not an error)');

  const foreignWrite = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      admin.query(
        `INSERT INTO native_replication.acks(business_id, restore_generation, stream, operation_id, cursor)
         VALUES ($1, $2, 'billing', 'op-forged', 'cur-forged')`, [OTHER, GEN],
      ),
    ),
  );
  check(!foreignWrite.ok && foreignWrite.code === '42501', 'a cross-business ACK insert is refused by RLS (42501)');

  // --- 9. missing / invalid claims ---------------------------------------
  const noClaims = await attempt(() =>
    asPublisher(null, () =>
      admin.query(`SELECT count(*)::int AS n FROM native_replication.invoices`),
    ),
  );
  check(noClaims.ok && noClaims.value.rows[0].n === 0, 'with no claims at all the publisher sees zero invoices, not an error');

  const badClaims = await attempt(() =>
    asPublisher({ business_id: 'biz-does-not-exist', role: 'publisher' }, () =>
      admin.query(`SELECT count(*)::int AS n FROM native_replication.invoices`),
    ),
  );
  check(badClaims.ok && badClaims.value.rows[0].n === 0, 'an unknown business claim yields zero rows and no privilege error');

  // --- 10. append-only event semantics -----------------------------------
  const eventUpdate = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      admin.query(`UPDATE native_replication.events SET payload_sha256 = 'x'`),
    ),
  );
  check(!eventUpdate.ok && eventUpdate.code === '42501', 'the publisher cannot UPDATE the event log (append-only holds)');

  const eventDelete = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      admin.query(`DELETE FROM native_replication.events`),
    ),
  );
  check(!eventDelete.ok && eventDelete.code === '42501', 'the publisher cannot DELETE from the event log');

  const ackUpdate = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      admin.query(`UPDATE native_replication.acks SET cursor = 'tampered'`),
    ),
  );
  check(!ackUpdate.ok && ackUpdate.code === '42501', 'the publisher cannot rewrite ACKs');

  // --- 10b. the lock privilege must not be a write privilege --------------
  // The publisher holds UPDATE on one column of businesses and devices so that
  // `SELECT ... FOR UPDATE` is permitted. That grant is only acceptable if it
  // cannot be used to write anything meaningful. Every statement below is the
  // exact shape that succeeded before the hardening, so this is the regression
  // test for that finding, not a restatement of it.
  const writeAttempts = [
    ['rename its own business', `UPDATE native_replication.businesses SET business_name='HIJACKED' WHERE business_id='${BIZ}'`],
    ['repoint its own portal_id', `UPDATE native_replication.businesses SET portal_id='kirana' WHERE business_id='${BIZ}'`],
    ['rewrite ANOTHER business name', `UPDATE native_replication.businesses SET business_name='PWNED' WHERE business_id='${OTHER}'`],
    ['bulk-rewrite every business', `UPDATE native_replication.businesses SET business_name='ALL'`],
    ['promote its own device to owner', `UPDATE native_replication.devices SET role='owner' WHERE device_id='device-0001'`],
    ['revoke ANOTHER business device', `UPDATE native_replication.devices SET revoked=TRUE WHERE device_id='device-0002'`],
    ['bulk-revoke every device', `UPDATE native_replication.devices SET revoked=TRUE`],
    ['re-generation ANOTHER device', `UPDATE native_replication.devices SET restore_generation='gen-9' WHERE device_id='device-0002'`],
  ];
  for (const [label, sql] of writeAttempts) {
    const result = await attempt(() =>
      asPublisher({ business_id: BIZ, role: 'publisher' }, () => admin.query(sql)),
    );
    check(!result.ok && result.code === '42501', `the publisher CANNOT ${label} (42501)`);
  }

  // ...and the lock those grants exist for must still be taken successfully.
  const locks = await asPublisher({ business_id: BIZ, role: 'publisher' }, async () => {
    const b = await admin.query(
      `SELECT business_id FROM native_replication.businesses WHERE business_id = $1 FOR UPDATE`, [BIZ],
    );
    const d = await admin.query(
      `SELECT device_id FROM native_replication.devices WHERE device_id = 'device-0001' FOR UPDATE`,
    );
    return { business: b.rowCount, device: d.rowCount };
  });
  check(locks.business === 1, 'SELECT ... FOR UPDATE on its own business still succeeds (the lock is preserved)');
  check(locks.device === 1, 'SELECT ... FOR UPDATE on its own device still succeeds (the lock is preserved)');

  // --- 10c. RLS now covers the three formerly-unprotected tables ----------
  const lockTableRls = await admin.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'native_replication'
        AND relname IN ('businesses','devices','stream_heads')`,
  );
  check(lockTableRls.rowCount === 3, 'all three formerly-unprotected tables are present');
  for (const r of lockTableRls.rows) {
    check(r.relrowsecurity === true, `${r.relname} has RLS enabled`);
    check(r.relforcerowsecurity === true, `${r.relname} has FORCE RLS (owner cannot bypass)`);
  }

  const crossTenantRead = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.businesses WHERE business_id = $1`, [OTHER]),
  );
  check(crossTenantRead.rows[0].n === 0, 'RLS hides another business row from the publisher (0 rows, no error)');

  const ownBusinessVisible = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.businesses WHERE business_id = $1`, [BIZ]),
  );
  check(ownBusinessVisible.rows[0].n === 1, 'RLS still shows the publisher its own business row');

  const headForge = await attempt(() =>
    asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
      admin.query(
        `INSERT INTO native_replication.stream_heads(business_id, restore_generation, stream, last_sequence)
         VALUES ($1, 'gen-1', 'inventory', 5)`, [OTHER],
      ),
    ),
  );
  check(!headForge.ok && headForge.code === '42501', 'a publisher cannot create a stream head for another business');

  // --- 10d. the row lock is load-bearing: concurrent writers serialise -----
  // The hardening narrowed UPDATE on businesses/devices to a single column each
  // while keeping the lock. That is only acceptable if the lock still works, so
  // this exercises it the way production does: several sessions contending for
  // the same business row, each doing a read-modify-write on the stream head.
  // A lost or weakened lock shows up immediately as a final sequence below the
  // number of committed workers.
  {
    const WORKERS = 6;
    const pool = await Promise.all(Array.from({ length: WORKERS }, async () => {
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      return c;
    }));
    try {
      const worker = async (c) => {
        await c.query('BEGIN');
        await c.query(`SET LOCAL ROLE ${ROLE}`);
        await setJwtClaimsLocal(
          { query: (q, p2) => c.query(q, p2), exec: (q) => c.query(q) },
          { business_id: BIZ, role: 'publisher' },
        );
        await c.query(
          `SELECT business_id FROM native_replication.businesses WHERE business_id = $1 FOR UPDATE`, [BIZ],
        );
        await c.query(
          `SELECT device_id FROM native_replication.devices WHERE device_id = 'device-0001' FOR UPDATE`,
        );
        await c.query(
          `INSERT INTO native_replication.stream_heads(business_id, restore_generation, stream, last_sequence)
           VALUES ($1, $2, 'inventory', 0)
           ON CONFLICT (business_id, restore_generation, stream) DO NOTHING`, [BIZ, GEN],
        );
        await c.query(
          `UPDATE native_replication.stream_heads SET last_sequence = last_sequence + 1
            WHERE business_id = $1 AND restore_generation = $2 AND stream = 'inventory'`, [BIZ, GEN],
        );
        await c.query('COMMIT');
      };
      const results = await Promise.allSettled(pool.map(worker));
      const committed = results.filter((r) => r.status === 'fulfilled').length;
      const reasons = [...new Set(results.filter((r) => r.status === 'rejected').map((r) => r.reason.code))];
      check(committed === WORKERS, `${WORKERS} concurrent lock-holders all commit (got ${committed}${reasons.length ? `, ${reasons.join(',')}` : ''})`);

      const final = await admin.query(
        `SELECT last_sequence::text AS n FROM native_replication.stream_heads
          WHERE business_id = $1 AND restore_generation = $2 AND stream = 'inventory'`, [BIZ, GEN],
      );
      check(
        final.rows[0].n === String(WORKERS),
        `the row lock serialised every read-modify-write: last_sequence ${final.rows[0].n} == ${WORKERS}`,
      );
    } finally {
      await Promise.all(pool.map((c) => c.end().catch(() => {})));
    }
  }

  // --- 11. hydrateFromPostgres reads back a consistent state --------------
  const hydrated = await asPublisher({ business_id: BIZ, role: 'publisher' }, () =>
    hydrateFromPostgres(db, BIZ),
  );
  check(hydrated !== null, 'hydrateFromPostgres completes as the publisher');
} finally {
  await admin.query('ROLLBACK').catch(() => {});
  await admin.query(`DROP ROLE IF EXISTS ${ROLE}`).catch(() => {});
  await admin.end();
}

console.log(`\nverify-publisher-ingest-acceptance: ${checks} checks passed on the bare shipped schema`);
