#!/usr/bin/env node
/**
 * Real PostgreSQL concurrency tests for Phase 2 ingest.
 * Requires DATABASE_URL. Fails closed in CI when it is missing.
 * Distinguishes from PGlite unit checks in verify-replication.mjs.
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { verifyAcknowledgedReplay } from './verify-replication-replay.mjs';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.DATABASE_URL || process.env.SORNIO_PG_URL;
if (!url) {
  if (process.env.CI) {
    console.error('DATABASE_URL is required in CI for real PostgreSQL replication tests.');
    process.exit(1);
  }
  console.error('verify-replication-postgres: BLOCKED — no DATABASE_URL (not a pass).');
  process.exit(2);
}

function compiler() {
  try {
    return require.resolve('typescript/lib/tsc.js');
  } catch {
    return require.resolve('typescript/lib/tsc.js', { paths: [join(root, 'apps/mobile')] });
  }
}

const out = mkdtempSync(join(tmpdir(), 'sornio-pg-replication-'));
let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks += 1;
};

function statements(sql) {
  const outStmts = [];
  let buf = '';
  let dollar = null;
  for (let i = 0; i < sql.length; i += 1) {
    if (dollar) {
      if (sql.startsWith(dollar, i)) {
        buf += dollar;
        i += dollar.length - 1;
        dollar = null;
      } else {
        buf += sql[i];
      }
      continue;
    }
    if (sql[i] === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      buf += '\n';
      continue;
    }
    if (sql[i] === '$') {
      const match = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (match) {
        dollar = match[0];
        buf += match[0];
        i += match[0].length - 1;
        continue;
      }
    }
    if (sql[i] === ';') {
      const stmt = buf.trim();
      if (stmt) outStmts.push(stmt);
      buf = '';
      continue;
    }
    buf += sql[i];
  }
  const tail = buf.trim();
  if (tail) outStmts.push(tail);
  return outStmts;
}

function asDb(client) {
  return {
    isInTransaction: () => client.getTransactionStatus() !== 'I',
    async query(sql, params = []) {
      const result = await client.query(sql, params);
      return { rows: result.rows };
    },
    async exec(sql) {
      await client.query(sql);
    },
  };
}

try {
  execFileSync(
    process.execPath,
    [
      compiler(),
      join(root, 'packages/replication-cloud/src/types.ts'),
      join(root, 'packages/replication-cloud/src/auth.ts'),
      join(root, 'packages/replication-cloud/src/envelope.ts'),
      join(root, 'packages/replication-cloud/src/payments.ts'),
      join(root, 'packages/replication-cloud/src/store.ts'),
      join(root, 'packages/replication-cloud/src/project.ts'),
      join(root, 'packages/replication-cloud/src/ingest.ts'),
      join(root, 'packages/replication-cloud/src/snapshot.ts'),
      join(root, 'packages/replication-cloud/src/publisher.ts'),
      join(root, 'packages/replication-cloud/src/postgres.ts'),
      join(root, 'packages/replication-cloud/src/https.ts'),
      join(root, 'packages/replication-cloud/src/index.ts'),
      join(root, 'packages/mobile-contracts/src/money.ts'),
      join(root, 'packages/mobile-contracts/src/errors.ts'),
      join(root, 'packages/mobile-contracts/src/identity.ts'),
      join(root, 'packages/mobile-contracts/src/session.ts'),
      join(root, 'packages/mobile-contracts/src/sync.ts'),
      join(root, 'packages/mobile-contracts/src/snapshot.ts'),
      join(root, 'packages/mobile-contracts/src/validation.ts'),
      '--outDir',
      out,
      '--rootDir',
      join(root, 'packages'),
      '--module',
      'commonjs',
      '--target',
      'es2022',
      '--strict',
      '--skipLibCheck',
      '--ignoreConfig',
      '--esModuleInterop',
      '--types',
      'node',
      '--typeRoots',
      join(root, 'node_modules/@types'),
    ],
    { stdio: 'inherit' },
  );

  const {
    ReplicationError,
    buildEnvelope,
    buildCompanionSnapshot,
    ingestDurable,
    hydrateFromPostgres,
    snapshotFromPostgres,
    preflightRestoreFromPostgres,
    restoreManifestDigest,
    restoreProjectionDigest,
    enrollPrivileged,
    revokePrivileged,
    issueStagingToken,
    verifyStagingToken,
    listenStagingIngest,
    postStagingIngest,
  } = require(join(out, 'replication-cloud/src/index.js'));
  const { parseCompanionSnapshot } = require(join(out, 'mobile-contracts/src/validation.js'));

  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const NOW = Date.parse('2026-11-03T10:00:00.000Z');
  const ISO = '2026-11-03T10:00:00.000Z';
  const sql = readFileSync(
    join(root, 'packages/replication-cloud/sql/20261103000000_native_financial_replication.sql'),
    'utf8',
  );
  // The forward RLS hardening reaches databases where the base was already
  // applied. The upgrade path below applies them in sequence on real PostgreSQL.
  const hardeningSql = readFileSync(
    join(root, 'packages/replication-cloud/sql/20261204000000_replication_rls_hardening.sql'),
    'utf8',
  );

  const actor = (role, extra = {}) => ({
    businessId: extra.businessId || 'biz-pg-worker1',
    businessName: extra.businessName || 'Jalandhar Kirana',
    portalId: extra.portalId || 'kirana',
    deviceId: extra.deviceId || `device-${role}-pg01`,
    displayName: extra.displayName || `${role} desk`,
    role,
    restoreGeneration: extra.restoreGeneration || 'gen-1',
    expiresAtMs: extra.expiresAtMs ?? NOW + 3_600_000,
    revoked: extra.revoked === true,
  });

  const invoiceRow = (sequence, extra = {}) => ({
    stream: 'billing',
    sequence,
    operationId: extra.id || `bill-${sequence}`,
    occurredAtIso: ISO,
    payload: {
      version: 1,
      kind: 'invoice.posted',
      operationId: extra.id || `bill-${sequence}`,
      invoice: {
        id: extra.id || `bill-${sequence}`,
        createdAt: ISO,
        lines: extra.lines === undefined
          ? [{ productId: 'atta-001', name: 'Atta 10kg', unit: 'bag', quantityMilli: 1000, unitPricePaise: 100000, totalPaise: 100000 }]
          : extra.lines,
        subtotalPaise: extra.totalPaise || 100000,
        taxPaise: 0,
        totalPaise: extra.totalPaise || 100000,
        taxBasisPoints: 0,
        tender: extra.tender || 'cash',
        customerId: extra.customerId === undefined ? null : extra.customerId,
        customerName: extra.customerName || 'Walk-in',
      },
    },
  });

  const retailSale = (sequence, invoiceId, payments) => ({
    stream: 'retail',
    sequence,
    operationId: `sale-${sequence}`,
    occurredAtIso: ISO,
    payload: {
      version: 1,
      actorId: 'owner-1',
      receipt: {
        operationId: `sale-${sequence}`,
        kind: 'sale',
        data: {
          invoice: { id: invoiceId, totalPaise: 100000, customerId: payments.some((p) => p.method === 'credit') ? 'cust-ravi' : null },
          payments,
        },
      },
    },
  });

  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  const db = asDb(admin);

  // --- Upgrade path on real PostgreSQL -------------------------------------
  // Apply ONLY the base migration first, exactly as a database provisioned
  // before the hardening existed would have it, then prove the forward migration
  // hardens it in place (the base re-run would be skipped by the runner).
  for (const stmt of statements(sql)) {
    await admin.query(stmt);
  }
  check(true, 'base migration applied on server PostgreSQL (pre-hardening upgrade baseline)');

  const rlsState = async () => {
    const res = await admin.query(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'native_replication'
          AND c.relname IN ('businesses','devices','stream_heads','acks')`,
    );
    return Object.fromEntries(res.rows.map((row) => [row.relname, row]));
  };
  const readerPolicyCount = async () => {
    const res = await admin.query(
      `SELECT COUNT(*)::int AS n FROM pg_policies
        WHERE schemaname = 'native_replication'
          AND policyname IN ('businesses_readers','devices_readers','stream_heads_readers','events_readers','acks_readers')`,
    );
    return res.rows[0].n;
  };

  const before = await rlsState();
  check(
    !before.businesses.relrowsecurity && !before.devices.relrowsecurity && !before.stream_heads.relrowsecurity,
    'provisioned base leaves businesses/devices/stream_heads without RLS before the forward migration',
  );
  check(!before.acks.relforcerowsecurity, 'provisioned base does not force RLS on acks before the forward migration');
  check((await readerPolicyCount()) === 0, 'provisioned base has no companion reader policies before the forward migration');

  // Apply ONLY the forward hardening, as the upgrade runner would on the already
  // provisioned database, then re-apply it to prove idempotency.
  for (const stmt of statements(hardeningSql)) {
    await admin.query(stmt);
  }
  const after = await rlsState();
  check(
    after.businesses.relrowsecurity && after.businesses.relforcerowsecurity
      && after.devices.relrowsecurity && after.devices.relforcerowsecurity
      && after.stream_heads.relrowsecurity && after.stream_heads.relforcerowsecurity
      && after.acks.relforcerowsecurity,
    'forward migration enables and forces RLS on the upgraded server PostgreSQL database',
  );
  check((await readerPolicyCount()) === 5, 'forward migration adds all five companion reader policies on upgrade');
  for (const stmt of statements(hardeningSql)) {
    await admin.query(stmt);
  }
  check((await readerPolicyCount()) === 5, 'forward migration is idempotent on re-application (upgrade runner safe)');
  check(true, 'migration applied on server PostgreSQL');

  const pub = actor('publisher');
  const owner = actor('owner');
  await enrollPrivileged(db, pub);
  await enrollPrivileged(db, owner);

  const workerA = new pg.Client({ connectionString: url });
  const workerB = new pg.Client({ connectionString: url });
  await workerA.connect();
  await workerB.connect();
  const dbA = asDb(workerA);
  const dbB = asDb(workerB);

  const envSame = buildEnvelope(pub, invoiceRow(1, { id: 'bill-race-same', tender: 'cash', lines: [] }), digest);
  const raced = await Promise.allSettled([
    ingestDurable(dbA, pub, envSame, digest, NOW),
    ingestDurable(dbB, pub, envSame, digest, NOW),
  ]);
  const fulfilled = raced.filter((row) => row.status === 'fulfilled').map((row) => row.value);
  const rejected = raced.filter((row) => row.status === 'rejected');
  check(fulfilled.length + rejected.length === 2, 'both workers returned');
  check(fulfilled.some((row) => row.duplicate === false), 'exactly one worker committed a new event');
  check(
    fulfilled.every((row) => row.operationId === 'bill-race-same'),
    'acks name the sent operation',
  );
  if (fulfilled.length === 2) {
    check(fulfilled.filter((row) => row.duplicate).length === 1, 'identical retry is duplicate, not a second row');
  } else {
    const err = rejected[0].reason;
    check(
      err instanceof ReplicationError && (err.code === 'DUPLICATE_SEQUENCE' || err.code === 'CONFLICT' || err.code === 'GAP'),
      'loser failed closed with a replication error',
    );
  }
  const sameCount = await admin.query(
    `SELECT COUNT(*)::int AS n FROM native_replication.events WHERE operation_id = 'bill-race-same'`,
  );
  check(sameCount.rows[0].n === 1, 'same event committed at most once');

  const envConflict = {
    ...buildEnvelope(pub, invoiceRow(1, { id: 'bill-race-same', tender: 'cash', totalPaise: 1, lines: [] }), digest),
    streamSequence: '99',
  };
  let conflicted = false;
  try {
    await ingestDurable(dbA, pub, envConflict, digest, NOW);
  } catch (error) {
    conflicted = error instanceof ReplicationError && error.code === 'CONFLICT';
  }
  check(conflicted, 'same operation id with a different payload is rejected');

  const billingRetail = await Promise.allSettled([
    ingestDurable(
      dbA,
      pub,
      buildEnvelope(pub, invoiceRow(2, { id: 'bill-later-retail', tender: 'retail', customerId: null, customerName: 'Walk-in' }), digest),
      digest,
      NOW,
    ),
    ingestDurable(
      dbB,
      pub,
      buildEnvelope(
        pub,
        retailSale(1, 'bill-later-retail', [{ id: 'p-upi', method: 'upi', amountPaise: 100000 }]),
        digest,
      ),
      digest,
      NOW,
    ),
  ]);
  check(
    billingRetail.every((row) => row.status === 'fulfilled'),
    'concurrent billing and retail both commit',
  );
  const posted = await admin.query(
    `SELECT cash_paise::text AS cash, digital_paise::text AS digital, customer_credit_paise::text AS credit, allocation_status
     FROM native_replication.invoices WHERE invoice_id = 'bill-later-retail'`,
  );
  check(posted.rows[0].allocation_status === 'posted', 'concurrent billing then retail posts the invoice');
  check(posted.rows[0].digital === '100000' && posted.rows[0].credit === '0' && posted.rows[0].cash === '0', 'UPI is digital not credit');

  const envGap = buildEnvelope(pub, invoiceRow(9, { id: 'bill-gap', tender: 'cash', lines: [] }), digest);
  let gapped = false;
  try {
    await ingestDurable(dbA, pub, envGap, digest, NOW);
  } catch (error) {
    gapped = error instanceof ReplicationError && error.code === 'GAP';
  }
  const gapAck = await admin.query(`SELECT COUNT(*)::int AS n FROM native_replication.acks WHERE operation_id = 'bill-gap'`);
  check(gapped && gapAck.rows[0].n === 0, 'out-of-order stream does not write an ack');

  await workerA.query('BEGIN');
  await workerA.query(
    `INSERT INTO native_replication.events (
       business_id, device_id, restore_generation, stream, stream_sequence, operation_id,
       event_type, payload, payload_sha256, occurred_at
     ) VALUES ($1,$2,'gen-1','billing',80,'bill-aborted','invoice.posted','{}',$3,$4::timestamptz)`,
    [pub.businessId, pub.deviceId, 'ab'.repeat(32), ISO],
  );
  await workerA.query('ROLLBACK');
  const aborted = await admin.query(`SELECT COUNT(*)::int AS n FROM native_replication.events WHERE operation_id = 'bill-aborted'`);
  check(aborted.rows[0].n === 0, 'worker abort before COMMIT leaves no event');

  const committed = await ingestDurable(
    dbA,
    pub,
    buildEnvelope(pub, invoiceRow(3, { id: 'bill-lost-ack', tender: 'cash', lines: [] }), digest),
    digest,
    NOW,
  );
  check(committed.duplicate === false, 'COMMIT succeeded before the lost response');
  const retry = await ingestDurable(
    dbB,
    pub,
    buildEnvelope(pub, invoiceRow(3, { id: 'bill-lost-ack', tender: 'cash', lines: [] }), digest),
    digest,
    NOW,
  );
  check(retry.duplicate === true && retry.cursor === committed.cursor, 'lost ack retry is idempotent');
  const lostCount = await admin.query(`SELECT COUNT(*)::int AS n FROM native_replication.events WHERE operation_id = 'bill-lost-ack'`);
  check(lostCount.rows[0].n === 1, 'retry after lost ack does not duplicate the event');

  const dropped = new pg.Client({ connectionString: url });
  await dropped.connect();
  const dbDropped = asDb(dropped);
  await dropped.end();
  let lostConnection = false;
  try {
    await ingestDurable(
      dbDropped,
      pub,
      buildEnvelope(pub, invoiceRow(4, { id: 'bill-conn-lost', tender: 'cash', lines: [] }), digest),
      digest,
      NOW,
    );
  } catch {
    lostConnection = true;
  }
  check(lostConnection, 'connection loss is an error, not a fabricated ack');
  const connLost = await admin.query(`SELECT COUNT(*)::int AS n FROM native_replication.events WHERE operation_id = 'bill-conn-lost'`);
  check(connLost.rows[0].n === 0, 'connection loss does not commit an event');

  await revokePrivileged(db, pub.deviceId);
  let revoked = false;
  try {
    await ingestDurable(
      dbA,
      { ...pub, revoked: false },
      buildEnvelope(pub, invoiceRow(4, { id: 'bill-revoked', tender: 'cash', lines: [] }), digest),
      digest,
      NOW,
    );
  } catch (error) {
    revoked = error instanceof ReplicationError && error.code === 'REVOKED';
  }
  check(revoked, 'revoked device cannot ingest');
  await admin.query(`UPDATE native_replication.devices SET revoked = FALSE WHERE device_id = $1`, [pub.deviceId]);

  const otherPub = actor('publisher', {
    businessId: 'biz-pg-salon99',
    businessName: 'Model Town Salon',
    portalId: 'salon',
    deviceId: 'device-publisher-salon',
  });
  const otherOwner = actor('owner', {
    businessId: 'biz-pg-salon99',
    businessName: 'Model Town Salon',
    portalId: 'salon',
    deviceId: 'device-owner-salon',
  });
  await enrollPrivileged(db, otherPub);
  await enrollPrivileged(db, otherOwner);
  await Promise.all([
    ingestDurable(
      dbA,
      pub,
      buildEnvelope(pub, invoiceRow(4, { id: 'bill-kirana-iso', tender: 'cash', lines: [] }), digest),
      digest,
      NOW,
    ),
    ingestDurable(
      dbB,
      otherPub,
      buildEnvelope(otherPub, invoiceRow(1, { id: 'bill-salon-iso', tender: 'cash', lines: [] }), digest),
      digest,
      NOW,
    ),
  ]);
  const isoA = await admin.query(
    `SELECT COUNT(*)::int AS n FROM native_replication.invoices WHERE business_id = $1 AND invoice_id = 'bill-salon-iso'`,
    [pub.businessId],
  );
  const isoB = await admin.query(
    `SELECT COUNT(*)::int AS n FROM native_replication.invoices WHERE business_id = $1 AND invoice_id = 'bill-kirana-iso'`,
    [otherPub.businessId],
  );
  check(isoA.rows[0].n === 0 && isoB.rows[0].n === 0, 'tenants cannot see each other invoices');

  let cashierBlocked = false;
  await admin.query('BEGIN');
  try {
    await admin.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ business_id: pub.businessId, role: 'cashier' }),
    ]);
    await admin.query('SET LOCAL ROLE sornio_cashier');
    try {
      await admin.query('SELECT * FROM native_replication.customers');
    } catch {
      cashierBlocked = true;
    }
  } finally {
    await admin.query('ROLLBACK');
  }
  check(cashierBlocked, 'cashier role cannot read customer ledger on server PostgreSQL');

  // Each denial has a separate transaction: PostgreSQL aborts the current
  // transaction after an expected permission error. Test the real cashier role,
  // not the superuser connection used for migration setup.
  for (const [label, query] of [
    ['customer phone', 'SELECT phone FROM native_replication.customers'],
    ['customer statements', 'SELECT * FROM native_replication.customer_statements'],
    ['raw event payloads', 'SELECT payload FROM native_replication.events'],
  ]) {
    await admin.query('BEGIN');
    let denied = false;
    try {
      await admin.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ business_id: pub.businessId, role: 'cashier' }),
      ]);
      await admin.query('SET LOCAL ROLE sornio_cashier');
      try { await admin.query(query); }
      catch (error) { denied = error?.code === '42501'; }
    } finally { await admin.query('ROLLBACK'); }
    check(denied, `cashier database role is denied ${label}`);
  }
  await admin.query('BEGIN');
  try {
    await admin.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ business_id: pub.businessId, role: 'cashier' }),
    ]);
    await admin.query('SET LOCAL ROLE sornio_cashier');
    const own = await admin.query(`SELECT invoice_id FROM native_replication.invoices WHERE invoice_id = 'bill-kirana-iso'`);
    const foreign = await admin.query(`SELECT invoice_id FROM native_replication.invoices WHERE invoice_id = 'bill-salon-iso'`);
    check(own.rows.length === 1 && foreign.rows.length === 0, 'cashier invoice RLS permits own business and hides other business');
  } finally { await admin.query('ROLLBACK'); }

  // Use a privileged connection to verify the application projection itself
  // never reads customer PII or journal payloads for a cashier. The separate
  // least-privilege role gate above remains unchanged.
  const cashier = actor('cashier');
  await enrollPrivileged(db, cashier);
  await admin.query(
    `INSERT INTO native_replication.customers (business_id, customer_id, name, phone, outstanding_paise)
     VALUES ($1, 'cust-private-check', 'Synthetic', '9876543210', 0)`,
    [pub.businessId],
  );
  const readerSql = [];
  const observedDb = {
    isInTransaction: db.isInTransaction,
    query: async (query, params = []) => { readerSql.push(query); return asDb(admin).query(query, params); },
    exec: async (query) => asDb(admin).exec(query),
  };
  let cashierStore;
  const cashierResult = await snapshotFromPostgres(observedDb, cashier, ISO, NOW, (store, principal, iso, now) => {
    cashierStore = store;
    return buildCompanionSnapshot(store, principal, iso, now);
  });
  check(cashierStore.customerDataRestricted, 'cashier hydration is marked restricted');
  check(cashierStore.customers.size === 0, 'cashier projection never loads restricted customer ledger');
  check(!readerSql.some((q) => /native_replication\.(events|customers|customer_statements|pending_retail)/i.test(q)), 'cashier skips restricted customer, event, and pending retail queries');
  check(!JSON.stringify(cashierResult).includes('9876543210'), 'cashier snapshot excludes seeded phone');
  const fullProjection = await hydrateFromPostgres(asDb(admin), pub.businessId);
  check(fullProjection.customers.get(`${pub.businessId}|cust-private-check`)?.phone === '9876543210', 'full hydration retains phone');
  readerSql.length = 0;
  const ownerSnapshot = await snapshotFromPostgres(observedDb, owner, ISO, NOW, buildCompanionSnapshot);
  assert.deepEqual(ownerSnapshot, buildCompanionSnapshot(fullProjection, owner, ISO, NOW));
  check(!readerSql.some((q) => /native_replication\.(events|acks)\b/i.test(q)),
    'owner snapshot keeps every projected value without reading raw event or acknowledgement history');

  // Execute snapshotFromPostgres under real restricted PostgreSQL roles.
  const manager = actor('manager');
  const auditor = actor('auditor');
  await enrollPrivileged(db, manager);
  await enrollPrivileged(db, auditor);
  for (const [rolePrincipal, pgRole] of [
    [cashier, 'sornio_cashier'],
    [manager, 'sornio_manager'],
    [owner, 'sornio_owner'],
    [auditor, 'sornio_auditor'],
  ]) {
    const snap = parseCompanionSnapshot(
      await snapshotFromPostgres(db, rolePrincipal, ISO, NOW, buildCompanionSnapshot, async tx => {
        await tx.query("SELECT set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ business_id: pub.businessId, role: rolePrincipal.role }),
        ]);
        await tx.exec(`SET LOCAL ROLE ${pgRole}`);
      }),
    );
    check(snap.businessId === pub.businessId, `real ${pgRole} executes snapshotFromPostgres on server PostgreSQL`);
    if (pgRole === 'sornio_cashier') {
      check(snap.customers.length === 0 && !JSON.stringify(snap).includes('9876543210'), 'real sornio_cashier snapshot omits customers and phone');
    } else {
      check(snap.customers.some((c) => c.phone === '9876543210'), `real ${pgRole} snapshot retains customer phone`);
    }
  }

  // Force a commit between the cursor and materialized reads, without relying
  // on scheduler timing or a mock. Compare the complete result, not just its cursor.
  const racePub = actor('publisher', { businessId: 'snapshot-race-fixture', deviceId: 'snapshot-race-publisher' });
  const raceOwner = actor('owner', { businessId: racePub.businessId, deviceId: 'snapshot-race-reader' });
  await enrollPrivileged(db, racePub);
  await enrollPrivileged(db, raceOwner);
  await ingestDurable(db, racePub, buildEnvelope(racePub, invoiceRow(1), digest), digest, NOW);
  const raceBefore = await snapshotFromPostgres(db, raceOwner, ISO, NOW, buildCompanionSnapshot);
  const raceQueries = [];
  let racedAck;
  const raceDb = {
    ...db,
    async query(sql, params) {
      raceQueries.push(sql);
      const result = await db.query(sql, params);
      if (sql.includes('FROM native_replication.projection_cursor')) {
        assert.equal(result.rows[0].cursor, '1');
        racedAck = await ingestDurable(asDb(workerA), racePub, buildEnvelope(racePub, invoiceRow(2), digest), digest, NOW);
      }
      return result;
    },
  };
  const racing = await snapshotFromPostgres(raceDb, raceOwner, ISO, NOW, buildCompanionSnapshot);
  assert.deepEqual(racing, raceBefore);
  const raceAfter = await snapshotFromPostgres(db, raceOwner, ISO, NOW, buildCompanionSnapshot);
  check(racedAck?.cursor === '2' && raceAfter.cursor === '2' && raceAfter.activity.length === 2,
    'the held reader sees the complete old projection; a fresh read sees the new durable ack and invoice');
  check(racing.cursor === '1' && !raceQueries.some(sql => /native_replication\.(events|acks)\b/.test(sql)),
    'overlapping companion snapshot returns the old cursor with zero history reads');
  await admin.query('BEGIN');
  try {
    await assert.rejects(snapshotFromPostgres(db, raceOwner, ISO, NOW, buildCompanionSnapshot), /requires an idle/);
    assert.equal(admin.getTransactionStatus(), 'T');
  } finally { await admin.query('ROLLBACK'); }
  await assert.rejects(snapshotFromPostgres(db, { ...raceOwner, restoreGeneration: 'wrong' }, ISO, NOW, buildCompanionSnapshot),
    error => error instanceof ReplicationError && error.code === 'STALE_GENERATION');
  check(admin.getTransactionStatus() === 'I', 'nested snapshots are refused without changing the caller transaction; rejected reads roll back');

  // Targeted projection writes must still handle non-local effects (e.g. an
  // invoice consumes a pending retail row and touches stock in the same commit).
  const writeTrace = [];
  const writeDb = {
    ...db,
    async query(sql, params) {
      const result = await admin.query(sql, params);
      const write = /^(INSERT INTO|DELETE FROM) native_replication\.(invoices|inventory|customers|customer_statements|pending_retail)\b/.exec(sql);
      if (write) writeTrace.push(`${write[1]} ${write[2]}:${result.rowCount}`);
      return result;
    },
  };
  const ingestRow = (row, connection = writeDb) => ingestDurable(connection, racePub, buildEnvelope(racePub, row, digest), digest, NOW);
  await ingestRow({ stream: 'inventory', sequence: 1, operationId: 'stock-race', occurredAtIso: ISO,
    payload: { kind: 'product.saved', product: { id: 'atta-001', stockMilli: 4000 } } });
  await ingestRow(retailSale(1, 'linked-race', [{ id: 'linked-cash', method: 'cash', amountPaise: 100000 }]));
  await ingestRow(retailSale(2, 'unrelated-race', [{ id: 'unrelated-cash', method: 'cash', amountPaise: 100000 }]));
  const beforeAllocation = restoreProjectionDigest(await hydrateFromPostgres(db, racePub.businessId), racePub.businessId);
  const settlement = invoiceRow(3, { id: 'linked-race', tender: 'retail' });
  await assert.rejects(ingestRow(settlement, {
    ...writeDb,
    async query(sql, params) {
      if (sql.startsWith('INSERT INTO native_replication.acks')) return admin.query('SELECT 1/0');
      return writeDb.query(sql, params);
    },
  }), error => error?.code === '22012');
  const rolledBack = await hydrateFromPostgres(db, racePub.businessId);
  check(restoreProjectionDigest(rolledBack, racePub.businessId) === beforeAllocation && rolledBack.cursor(racePub.businessId) === 5n,
    'database failure after projection DML rolls back stock, allocation, event, heads and cursor before any ack');
  writeTrace.length = 0;
  const recorded = await ingestRow(settlement);
  assert.deepEqual(writeTrace, ['INSERT INTO invoices:1', 'DELETE FROM pending_retail:1', 'INSERT INTO inventory:1']);
  writeTrace.length = 0;
  assert.deepEqual(await ingestRow(settlement), { ...recorded, duplicate: true });
  assert.deepEqual(writeTrace, []);
  const allocated = await hydrateFromPostgres(db, racePub.businessId);
  check(allocated.invoices.get(`${racePub.businessId}|linked-race`)?.cashPaise === 100000n &&
    allocated.inventory.get(`${racePub.businessId}|atta-001`)?.quantityMilli === 3000n &&
    allocated.pendingRetail.has(`${racePub.businessId}|unrelated-race`) && !allocated.pendingRetail.has(`${racePub.businessId}|linked-race`),
    'retry settles only the linked receipt, writes affected stock once and leaves unrelated pending state untouched');
  for (const [sequence, kind] of [[1, 'sale'], [2, 'repayment']]) {
    writeTrace.length = 0;
    await ingestRow({ stream: 'customer', sequence, operationId: `customer-race-${sequence}`, occurredAtIso: ISO,
      payload: { kind: 'credit.posted', value: { customerId: 'customer-race', kind, amountPaise: 500 } } });
    assert.deepEqual(writeTrace, ['INSERT INTO customers:1', 'INSERT INTO customer_statements:1']);
  }
  const paidOff = await hydrateFromPostgres(db, racePub.businessId);
  check(paidOff.customers.get(`${racePub.businessId}|customer-race`)?.outstandingPaise === 0n &&
    paidOff.statements.get(`${racePub.businessId}|customer-race`)?.length === 2,
    'statement changes append only the new line while updating the corresponding customer balance');

  // Independent batch/journal oracle: two empty tenants with overlapping IDs.
  // Business time deliberately disagrees with acknowledgement order.
  const replayA = actor('publisher', { businessId: 'biz-replay-a', deviceId: 'device-replay-a' });
  const replayB = actor('publisher', { businessId: 'biz-replay-b', deviceId: 'device-replay-b' });
  const accepted = new Map([[replayA.businessId, []], [replayB.businessId, []]]);
  const submit = async (connection, publisher, row) => {
    const envelope = buildEnvelope(publisher, row, digest);
    const ack = await ingestDurable(connection, publisher, envelope, digest, NOW);
    assert.equal(ack.duplicate, false);
    assert.equal(ack.operationId, row.operationId);
    accepted.get(publisher.businessId).push({ ack, envelope });
    return ack;
  };
  const compareReplay = publisher => verifyAcknowledgedReplay(admin, publisher,
    [...accepted.get(publisher.businessId)].sort((a, b) => Number(a.ack.cursor) - Number(b.ack.cursor)));
  const stockSaved = (sequence, id, stockMilli, shop) => ({ stream: 'inventory', sequence, operationId: `stock-${id}-${sequence}`,
    occurredAtIso: ISO, payload: { kind: 'product.saved', product: { id, name: `${shop} ${id}`, sku: `${shop}-${id}`, stockMilli, reorderMilli: 750 } } });
  const creditMove = (sequence, kind, amountPaise, balancePaise) => ({ stream: 'customer', sequence, operationId: `credit-${sequence}`,
    occurredAtIso: ISO, payload: { kind: kind === 'sale' ? 'credit.linked' : 'credit.posted', value: { customerId: 'cust-ravi', kind, amountPaise, balancePaise } } });
  for (const [publisher, shop, stockLevels, limit, opening] of [
    [replayA, 'A', [5500, 9000], 500000, '0'], [replayB, 'B', [16000, 21000], 650000, '1500'],
  ]) {
    await enrollPrivileged(db, publisher);
    await submit(db, publisher, stockSaved(1, 'atta-001', stockLevels[0], shop));
    await submit(db, publisher, stockSaved(2, 'dal-001', stockLevels[1], shop));
    await submit(db, publisher, { stream: 'customer', sequence: 1, operationId: 'save-ravi', occurredAtIso: ISO,
      payload: { kind: 'customer.saved', value: { id: 'cust-ravi', name: `${shop} Ravi`, phone: shop === 'A' ? '9000000001' : '9000000002',
        balancePaise: opening, creditLimitPaise: limit } } });
  }
  const lines = [
    { productId: 'atta-001', name: 'Atta', unit: 'kg', quantityMilli: 500, unitPricePaise: 25000, totalPaise: 12500 },
    { productId: 'dal-001', name: 'Dal', unit: 'kg', quantityMilli: 2500, unitPricePaise: 20000, totalPaise: 50000 },
    { productId: 'atta-001', name: 'Atta', unit: 'kg', quantityMilli: 1500, unitPricePaise: 25000, totalPaise: 37500 },
  ];
  const dalOnly = [{ productId: 'dal-001', name: 'Dal', unit: 'kg', quantityMilli: 1000, unitPricePaise: 100000, totalPaise: 100000 }];
  const split = [{ id: 'cash', method: 'cash', amountPaise: 25000 }, { id: 'upi', method: 'upi', amountPaise: 30000 },
    { id: 'card', method: 'card', amountPaise: 5000 }, { id: 'credit', method: 'credit', amountPaise: 40000 }];
  await submit(db, replayA, retailSale(1, 'shared-sale', split));
  await submit(db, replayA, retailSale(2, 'receipt-only', [{ id: 'card', method: 'card', amountPaise: 100000 }]));
  await submit(db, replayB, invoiceRow(1, { id: 'shared-sale', lines }));
  await submit(db, replayB, retailSale(1, 'receipt-only', [{ id: 'upi', method: 'upi', amountPaise: 100000 }]));
  await submit(db, replayB, creditMove(2, 'repayment', 500, '1000'));
  const beforeReplayA = await compareReplay(replayA);
  const beforeReplayB = await compareReplay(replayB);
  const shared = { ...invoiceRow(1, { id: 'shared-sale', lines, tender: 'retail', customerId: 'cust-ravi', customerName: 'A Ravi' }),
    occurredAtIso: '2026-11-02T10:00:00.000Z' };
  const sharedEnvelope = buildEnvelope(replayA, shared, digest);
  await assert.rejects(ingestDurable(db, replayB, sharedEnvelope, digest, NOW), error => error instanceof ReplicationError && error.code === 'WRONG_BUSINESS');
  await assert.rejects(ingestDurable({ ...db, query(sql, params) {
    return sql.startsWith('INSERT INTO native_replication.acks') ? admin.query('SELECT 1/0') : db.query(sql, params);
  } }, replayA, sharedEnvelope, digest, NOW), error => error?.code === '22012');
  assert.deepEqual(await compareReplay(replayA), beforeReplayA);
  check(true, 'failure after multi-product projection writes leaves the complete acknowledged prefix and pending retail unchanged');

  const sharedAck = await submit(db, replayA, shared);
  assert.deepEqual(await ingestDurable(dbB, replayA, sharedEnvelope, digest, NOW), { ...sharedAck, duplicate: true });
  const changed = buildEnvelope(replayA, { ...shared, occurredAtIso: ISO }, digest);
  await assert.rejects(ingestDurable(dbB, replayA, changed, digest, NOW), error => error instanceof ReplicationError && error.code === 'CONFLICT');
  await submit(db, replayA, creditMove(2, 'sale', 40000, '40000'));
  await submit(db, replayA, creditMove(3, 'repayment', 12500, '27500'));
  const [billAck, recountAck] = await Promise.all([
    submit(dbA, replayA, invoiceRow(2, { id: 'billing-first', lines: dalOnly, tender: 'retail' })),
    submit(dbB, replayA, stockSaved(3, 'dal-001', 24000, 'A')),
  ]);
  assert.deepEqual([Number(billAck.cursor), Number(recountAck.cursor)].sort((a, b) => a - b), [9, 10]);
  await submit(db, replayA, retailSale(3, 'billing-first', [{ id: 'cash', method: 'cash', amountPaise: 17500 }, { id: 'upi', method: 'upi', amountPaise: 82500 }]));
  await submit(db, replayA, invoiceRow(3, { id: 'billing-only', lines: dalOnly, tender: 'retail' }));
  const projected = await compareReplay(replayA);
  assert.deepEqual(await compareReplay(replayB), beforeReplayB);
  check(true, 'complete 12- and 6-ack histories match all durable projection rows, heads and cursors; concurrent writes, retry and tenant overlap preserve equivalence');

  const money = row => [row.total_paise, row.cash_paise, row.digital_paise, row.customer_credit_paise, row.allocation_status];
  const sale = id => projected.invoices.find(row => row.invoice_id === id);
  assert.deepEqual(money(sale('shared-sale')), ['100000', '25000', '35000', '40000', 'posted']);
  assert.deepEqual(money(sale('billing-first')), ['100000', '17500', '82500', '0', 'posted']);
  assert.deepEqual(money(sale('billing-only')), ['100000', '0', '0', '0', 'pending']);
  assert.deepEqual(money(beforeReplayB.invoices[0]), ['100000', '100000', '0', '0', 'posted']);
  assert.deepEqual(projected.pending_retail.map(row => row.invoice_id), ['receipt-only']);
  assert.equal(projected.customers[0].outstanding_paise, '27500');
  assert.equal(beforeReplayB.customers[0].outstanding_paise, '1000');
  assert.deepEqual(projected.customer_statements.map(row => [row.line_id, row.direction, row.amount_paise]).sort(),
    [['cust-ravi-stmt-1', 'debit', '40000'], ['cust-ravi-stmt-2', 'credit', '12500']]);
  const stockQuantity = id => projected.inventory.find(row => row.product_id === id).quantity_milli;
  assert.equal(stockQuantity('atta-001'), '3500');
  assert.equal(stockQuantity('dal-001'), Number(billAck.cursor) < Number(recountAck.cursor) ? '23000' : '22000');
  check(true, 'independent financial expectations hold for split allocation, pending exclusion, signed credit and per-product stock');
  await admin.query('BEGIN READ ONLY');
  try {
    await admin.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ business_id: replayA.businessId, role: 'owner' })]);
    await admin.query('SET LOCAL ROLE sornio_owner');
    for (const [table, count] of [['invoices', 2], ['inventory', 2], ['customers', 1], ['customer_statements', 2], ['pending_retail', 1]]) {
      const visible = await admin.query(`SELECT business_id FROM native_replication.${table}`);
      assert.deepEqual(visible.rows.map(row => row.business_id), Array(count).fill(replayA.businessId));
    }
  } finally {
    await admin.query('ROLLBACK');
  }
  check(true, 'restricted owner SQL reads only the scoped fixture projections, with no other tenant or billing-only invoice');

  // Test the read-only restore contract with a disposable tenant and two
  // connections. A report describes one snapshot, never a later checkpoint.
  const restorePublisher = actor('publisher', {businessId:'restore-pg-fixture', deviceId:'restore-pg-publisher'});
  const restoreBusiness = restorePublisher.businessId;
  await enrollPrivileged(db, restorePublisher);
  const restoreEvent = buildEnvelope(restorePublisher, invoiceRow(1, {id:'restore-committed'}), digest);
  const committedAck = await ingestDurable(db, restorePublisher, restoreEvent, digest, NOW);
  const manifest = {
    version:1, businessId:restoreBusiness, deviceId:restorePublisher.deviceId,
    fromGeneration:restorePublisher.restoreGeneration, toGeneration:'gen-restored', baseCursor:committedAck.cursor,
    heads:{billing:'1',customer:'0',retail:'0',inventory:'0'},
    events:[{...restoreEvent,restoreGeneration:'gen-restored'}],
  };
  const evidence = {manifestDigest:restoreManifestDigest(manifest),
    projectionDigest:restoreProjectionDigest(await hydrateFromPostgres(db,restoreBusiness),restoreBusiness)};
  const conflict = error => error instanceof ReplicationError && error.code === 'CONFLICT';
  const verified = await preflightRestoreFromPostgres(db,manifest,evidence);
  check(verified.status === 'verified-candidate-only' && verified.committedEventCount === 1,
    'server PostgreSQL gives a read-only report for the exact ack and stored JSONB');

  const mutableManifest = structuredClone(manifest);
  const mutableEvidence = { ...evidence };
  const duringAwait = {
    query: (sql, params) => db.query(sql, params),
    async exec(sql) {
      if (sql.startsWith('BEGIN')) {
        mutableManifest.businessId = 'another-fixture-business';
        mutableManifest.events[0].payloadText = '{}';
        mutableEvidence.projectionDigest = '0'.repeat(64);
      }
      return db.exec(sql);
    },
  };
  const pinned = await preflightRestoreFromPostgres(duringAwait, mutableManifest, mutableEvidence);
  assert.deepEqual(pinned, verified);
  await assert.rejects(preflightRestoreFromPostgres(db, {...manifest,businessId:'another-fixture-business'}, evidence), conflict);
  check(true, 'preflight pins its inputs before awaiting I/O and rejects an altered tenant');

  // This app role can read its own companion projection, but never restore history.
  await admin.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ business_id: restoreBusiness, role: 'cashier' })]);
  await admin.query('SET ROLE sornio_cashier');
  let deniedCode;
  const restrictedRestoreDb = {
    exec: db.exec,
    async query(sql, params) {
      try { return await db.query(sql, params); }
      catch (error) { deniedCode = error?.code; throw error; }
    },
  };
  try {
    await assert.rejects(preflightRestoreFromPostgres(restrictedRestoreDb,manifest,evidence), /^Error: Restore preflight temporarily unavailable\.$/);
  } finally {
    await admin.query('RESET ROLE');
    await admin.query('RESET request.jwt.claims');
  }
  check(deniedCode === '42501', 'a cashier database session cannot read restore history; the preflight redacts the SQL error');

  // Model an incomplete acknowledgement log without issuing a publisher or
  // production grant. The orphan must not be silently ignored by the join.
  await admin.query(`INSERT INTO native_replication.acks (business_id,restore_generation,stream,operation_id,cursor)
    VALUES ($1,$2,'billing','orphan-fixture','2')`,[restoreBusiness,manifest.fromGeneration]);
  await assert.rejects(preflightRestoreFromPostgres(db,manifest,evidence),conflict);
  await admin.query('DELETE FROM native_replication.acks WHERE business_id=$1 AND operation_id=$2',[restoreBusiness,'orphan-fixture']);
  check(true,'restore preflight rejects an ack that does not belong to a committed event');

  const next = buildEnvelope(restorePublisher,invoiceRow(2,{id:'restore-published-during-review'}),digest);
  let parallelAck;
  const preflightDb = {
    exec: sql => db.exec(sql),
    async query(sql,params) {
      const result = await db.query(sql,params);
      if (!parallelAck && sql.includes('SELECT cursor, restore_generation FROM native_replication.projection_cursor')) {
        parallelAck = await ingestDurable(asDb(workerA),restorePublisher,next,digest,NOW);
      }
      return result;
    },
  };
  const overlapping = await preflightRestoreFromPostgres(preflightDb,manifest,evidence);
  check(overlapping.baseCursor === committedAck.cursor && parallelAck?.cursor === '2',
    'concurrent ingest commits separately; read-only preflight sees a consistent earlier snapshot');
  await assert.rejects(preflightRestoreFromPostgres(db,manifest,evidence),conflict);
  check((await ingestDurable(db,restorePublisher,next,digest,NOW)).duplicate,
    'stale preflight fails and leaves the newer immutable acknowledgement available for retry');
  const restoredPublisher = {...restorePublisher,restoreGeneration:manifest.toGeneration};
  await assert.rejects(ingestDurable(db,restoredPublisher,{...next,restoreGeneration:manifest.toGeneration},digest,NOW),
    error=>error instanceof ReplicationError && error.code === 'STALE_GENERATION');
  const state = await hydrateFromPostgres(db,restoreBusiness);
  check(state.events.length === 2 && state.cursor(restoreBusiness) === 2n &&
    state.projectionGenerationByBusiness.get(restoreBusiness) === manifest.fromGeneration,
  'no preflight advances a generation, deletes history or publishes financial state');

  const currentManifest = {...manifest,baseCursor:'2',heads:{...manifest.heads,billing:'2'},
    events:[...manifest.events,{...next,restoreGeneration:manifest.toGeneration}]};
  const currentEvidence = {manifestDigest:restoreManifestDigest(currentManifest),projectionDigest:restoreProjectionDigest(state,restoreBusiness)};
  const updated = await preflightRestoreFromPostgres(db,currentManifest,currentEvidence);
  assert.equal(updated.committedEventCount, 2);
  // Deliberate drift in the disposable fixture only. This value round-trips as
  // the same JavaScript number; the exact stored JSONB is nevertheless different.
  await admin.query(`UPDATE native_replication.events
    SET payload = jsonb_set(payload, '{invoice,totalPaise}', '100000.000000000000001'::jsonb)
    WHERE business_id=$1 AND operation_id=$2`,[restoreBusiness,next.operationId]);
  await assert.rejects(preflightRestoreFromPostgres(db,currentManifest,currentEvidence),conflict);
  check(true, 'restore rejects stored JSONB drift even when decoding it to JavaScript would lose the difference');

  await workerA.end();
  await workerB.end();
  const restarted = new pg.Client({ connectionString: url });
  await restarted.connect();
  const hydrated = await hydrateFromPostgres(asDb(restarted), pub.businessId);
  const snap = parseCompanionSnapshot(buildCompanionSnapshot(hydrated, owner, ISO, NOW));
  check(snap.activity.some((row) => row.id === 'bill-later-retail'), 'restart hydrate reconstructs posted invoices');
  check(snap.activity.find((row) => row.id === 'bill-later-retail').digitalPaise === '100000', 'restarted UPI stays digital');
  await restarted.end();

  const matrixPub = actor('publisher', {
    businessId: 'biz-pg-matrix',
    businessName: 'Matrix Kirana',
    deviceId: 'device-publisher-matrix',
  });
  const matrixOwner = actor('owner', {
    businessId: 'biz-pg-matrix',
    businessName: 'Matrix Kirana',
    deviceId: 'device-owner-matrix',
  });
  await enrollPrivileged(db, matrixPub);
  await enrollPrivileged(db, matrixOwner);

  const secret = randomBytes(32).toString('hex');
  const tlsDir = mkdtempSync(join(tmpdir(), 'sornio-pg-tls-'));
  const keyPath = join(tlsDir, 'key.pem');
  const certPath = join(tlsDir, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '1', '-nodes',
      '-keyout', keyPath, '-out', certPath, '-subj', '/CN=127.0.0.1',
      '-addext', 'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'pipe' },
  );
  const httpsDb = new pg.Client({ connectionString: url });
  await httpsDb.connect();
  const server = await listenStagingIngest({
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
    ingest: (principal, body) => ingestDurable(asDb(httpsDb), principal, body, digest, NOW),
    verify: verifyStagingToken(secret),
    nowMs: () => NOW,
  });
  try {
    const token = issueStagingToken(secret, pub);
    const httpsAck = await postStagingIngest({
      hostname: '127.0.0.1',
      port: server.port,
      ca: readFileSync(certPath),
      token,
      body: buildEnvelope(pub, invoiceRow(5, { id: 'bill-https-pg', tender: 'cash', lines: [] }), digest),
    });
    check(httpsAck.duplicate === false, 'HTTPS ingest against real PostgreSQL commits');
    let stolen = false;
    try {
      await postStagingIngest({
        hostname: '127.0.0.1',
        port: server.port,
        ca: readFileSync(certPath),
        token: issueStagingToken(secret, owner),
        body: buildEnvelope(pub, invoiceRow(6, { id: 'bill-https-stolen', tender: 'cash', lines: [] }), digest),
      });
    } catch (error) {
      stolen = error instanceof ReplicationError && error.code === 'FORBIDDEN';
    }
    check(stolen, 'owner token cannot ingest on HTTPS');
    let expired = false;
    try {
      await postStagingIngest({
        hostname: '127.0.0.1',
        port: server.port,
        ca: readFileSync(certPath),
        token: issueStagingToken(secret, { ...pub, expiresAtMs: NOW - 1 }),
        body: buildEnvelope(pub, invoiceRow(6, { id: 'bill-https-exp', tender: 'cash', lines: [] }), digest),
      });
    } catch (error) {
      expired = error instanceof ReplicationError && error.code === 'EXPIRED';
    }
    check(expired, 'expired staging token fails closed');

    const matrixToken = issueStagingToken(secret, matrixPub);
    const failedToken = issueStagingToken(secret, { ...matrixPub, expiresAtMs: NOW - 1 });
    const nativeInvoice = (id, tender, customerId = null) => ({
      stream: 'billing',
      sequence: 0,
      operationId: id,
      occurredAtIso: ISO,
      payload: {
        version: 1,
        kind: 'invoice.posted',
        operationId: id,
        invoice: {
          id,
          createdAt: ISO,
          lines: [
            {
              productId: 'rice',
              name: 'Rice',
              unit: 'kg',
              quantityMilli: 1000,
              unitPricePaise: 100000,
              totalPaise: 100000,
            },
          ],
          subtotalPaise: 100000,
          taxPaise: 0,
          totalPaise: 100000,
          taxBasisPoints: 0,
          tender,
          customerId,
        },
      },
    });
    const nativeRetail = (invoiceId, payments, customerId = null) => ({
      stream: 'retail',
      sequence: 0,
      operationId: invoiceId,
      occurredAtIso: ISO,
      payload: {
        version: 1,
        actorId: 'owner-1',
        receipt: {
          operationId: invoiceId,
          kind: 'sale',
          data: {
            invoice: { id: invoiceId, totalPaise: 100000, tender: 'retail', customerId },
            payments,
            externallyVerified: false,
          },
        },
      },
    });
    const postHttps = (token, row) =>
      postStagingIngest({
        hostname: '127.0.0.1',
        port: server.port,
        ca: readFileSync(certPath),
        token,
        body: buildEnvelope(matrixPub, row, digest),
      });
    const failThenCommit = async (row, label) => {
      let failed = false;
      try {
        await postHttps(failedToken, row);
      } catch (error) {
        failed = error instanceof ReplicationError && error.code === 'EXPIRED';
      }
      check(failed, `${label} delivery failure fails closed`);
      const ack = await postHttps(matrixToken, row);
      check(ack.duplicate === false, `${label} recovered over TLS against PostgreSQL`);
      const retry = await postHttps(matrixToken, row);
      check(retry.duplicate === true && retry.cursor === ack.cursor, `${label} lost-ack retry is idempotent`);
    };
    const matrix = [
      { billingSeq: 1, retailSeq: null, id: 'bill-cash-1000', tender: 'cash', customerId: null, payments: null, cash: '100000', digital: '0', credit: '0' },
      { billingSeq: 2, retailSeq: 1, id: 'bill-upi-1000', tender: 'retail', customerId: null, payments: [{ id: 'p-upi', method: 'upi', amountPaise: 100000 }], cash: '0', digital: '100000', credit: '0' },
      { billingSeq: 3, retailSeq: 2, id: 'bill-card-1000', tender: 'retail', customerId: null, payments: [{ id: 'p-card', method: 'card', amountPaise: 100000 }], cash: '0', digital: '100000', credit: '0' },
      { billingSeq: 4, retailSeq: null, id: 'bill-credit-1000', tender: 'credit', customerId: 'cust-ravi', payments: null, cash: '0', digital: '0', credit: '100000' },
      { billingSeq: 5, retailSeq: 3, id: 'bill-cash-upi', tender: 'retail', customerId: null, payments: [{ id: 'p-cu-cash', method: 'cash', amountPaise: 60000 }, { id: 'p-cu-upi', method: 'upi', amountPaise: 40000 }], cash: '60000', digital: '40000', credit: '0' },
      { billingSeq: 6, retailSeq: 4, id: 'bill-cash-card', tender: 'retail', customerId: null, payments: [{ id: 'p-cc-cash', method: 'cash', amountPaise: 25000 }, { id: 'p-cc-card', method: 'card', amountPaise: 75000 }], cash: '25000', digital: '75000', credit: '0' },
      { billingSeq: 7, retailSeq: 5, id: 'bill-cash-credit', tender: 'retail', customerId: 'cust-ravi', payments: [{ id: 'p-cr-cash', method: 'cash', amountPaise: 60000 }, { id: 'p-cr-credit', method: 'credit', amountPaise: 40000 }], cash: '60000', digital: '0', credit: '40000' },
    ];
    for (const sale of matrix) {
      const billing = { ...nativeInvoice(sale.id, sale.tender, sale.customerId), sequence: sale.billingSeq };
      await failThenCommit(billing, `${sale.id} billing`);
      if (sale.payments) {
        const retail = { ...nativeRetail(sale.id, sale.payments, sale.customerId), sequence: sale.retailSeq };
        await failThenCommit(retail, `${sale.id} retail`);
      }
    }
    const postedMatrix = await admin.query(
      `SELECT invoice_id, cash_paise::text AS cash, digital_paise::text AS digital,
              customer_credit_paise::text AS credit, allocation_status, tender
         FROM native_replication.invoices
        WHERE business_id = $1
        ORDER BY invoice_id`,
      [matrixPub.businessId],
    );
    check(postedMatrix.rows.length === 7, 'seven native-shaped sales persisted on PostgreSQL');
    for (const sale of matrix) {
      const row = postedMatrix.rows.find((item) => item.invoice_id === sale.id);
      check(
        row
          && row.allocation_status === 'posted'
          && row.cash === sale.cash
          && row.digital === sale.digital
          && row.credit === sale.credit,
        `${sale.id} allocation matches the native tender`,
      );
    }
    const mixed = postedMatrix.rows.find((item) => item.invoice_id === 'bill-cash-credit');
    check(mixed && mixed.cash === '60000' && mixed.credit === '40000' && mixed.digital === '0', 'mixed cash+credit is posted, not blocked');
    const upi = postedMatrix.rows.find((item) => item.invoice_id === 'bill-upi-1000');
    check(upi && upi.digital === '100000' && upi.credit === '0', 'UPI stays digital after HTTPS recovery');
  } finally {
    await server.close();
    await httpsDb.end();
    rmSync(tlsDir, { recursive: true, force: true });
  }

  // --- Durable-layer malformed-input atomicity (R34.5) ---------------------
  // The projector-level cases live in verify-replication.mjs; these assert the
  // PostgreSQL consequence: rejection leaves zero rows and an unpoisoned head.
  const probePub = actor('publisher', { businessId: 'biz-pg-probe1', deviceId: 'device-pub-probe1' });
  await enrollPrivileged(db, probePub);
  const probeEvents = async () => (await admin.query(
    'SELECT count(*)::int AS n FROM native_replication.events WHERE business_id = $1', [probePub.businessId],
  )).rows[0].n;
  const probeRejects = async (run, code, label) => {
    try { await run(); } catch (error) {
      check(error instanceof ReplicationError && error.code === code, `${label} rejected (${code})`);
      return;
    }
    check(false, `${label} must reject`);
  };
  const probeAck = await ingestDurable(db, probePub, buildEnvelope(probePub, invoiceRow(1, { id: 'bill-probe-1' }), digest), digest, NOW);
  check(probeAck.duplicate === false, 'probe anchor invoice commits');
  await probeRejects(
    () => ingestDurable(db, probePub, buildEnvelope(probePub, invoiceRow(2, { id: 'bill-probe-float', totalPaise: 100.5 }), digest), digest, NOW),
    'INVALID_ENVELOPE', 'float paise at durable ingest',
  );
  await probeRejects(
    () => ingestDurable(db, probePub, buildEnvelope(probePub, invoiceRow(2, { id: 'bill-probe-neg', totalPaise: '-100' }), digest), digest, NOW),
    'INVALID_ENVELOPE', 'negative paise at durable ingest',
  );
  await probeRejects(
    () => ingestDurable(db, probePub, buildEnvelope(probePub, invoiceRow(2, { id: 'bill-probe-huge', totalPaise: '9000000000001' }), digest), digest, NOW),
    'INVALID_ENVELOPE', 'paise above native bounds at durable ingest',
  );
  const probeTampered = { ...buildEnvelope(probePub, invoiceRow(2, { id: 'bill-probe-2' }), digest) };
  probeTampered.payloadText = probeTampered.payloadText.replace('100000', '100001');
  await probeRejects(
    () => ingestDurable(db, probePub, probeTampered, digest, NOW),
    'INVALID_ENVELOPE', 'digest mismatch at durable ingest',
  );
  check((await probeEvents()) === 1, 'malformed durable ingests roll back completely (no partial rows)');
  const probeAck2 = await ingestDurable(db, probePub, buildEnvelope(probePub, invoiceRow(2, { id: 'bill-probe-2' }), digest), digest, NOW);
  check(probeAck2.duplicate === false, 'stream head unpoisoned after malformed rejections');
  const foreignPub = { ...probePub, businessId: 'biz-pg-foreign1', deviceId: 'device-pub-foreign1' };
  await probeRejects(
    () => ingestDurable(db, probePub, buildEnvelope(foreignPub, invoiceRow(3, { id: 'bill-probe-x' }), digest), digest, NOW),
    'WRONG_BUSINESS', 'cross-tenant envelope at durable ingest',
  );
  check((await probeEvents()) === 2, 'cross-tenant attempt writes nothing');
  await ingestDurable(db, probePub, buildEnvelope(probePub, invoiceRow(3, { id: 'bill-probe-retail', tender: 'retail' }), digest), digest, NOW);
  await probeRejects(
    () => ingestDurable(db, probePub, buildEnvelope(probePub, retailSale(1, 'bill-probe-retail', [{ id: 'pay-probe', method: 'cash', amountPaise: 99999 }]), digest), digest, NOW),
    'INVALID_ENVELOPE', 'payment parts sum mismatch at durable ingest',
  );
  const probeInvoice = (await admin.query(
    'SELECT allocation_status FROM native_replication.invoices WHERE business_id = $1 AND invoice_id = $2',
    [probePub.businessId, 'bill-probe-retail'],
  )).rows[0];
  check(probeInvoice?.allocation_status === 'pending', 'rejected linked sale leaves invoice pending (no partial financial effect)');

  await admin.end();
  console.log(`verify-replication-postgres: ${checks} checks passed on server PostgreSQL`);
} finally {
  rmSync(out, { recursive: true, force: true });
}
