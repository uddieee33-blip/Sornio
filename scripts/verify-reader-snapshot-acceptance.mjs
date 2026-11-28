#!/usr/bin/env node
/**
 * Reader snapshot acceptance against the BARE shipped schema.
 *
 * WHAT THIS ANSWERS
 * -----------------
 * `snapshotFromPostgres` -> `hydrateFromPostgres` -> `buildCompanionSnapshot` is
 * the only reader path in the replication package. Before this gate existed the
 * four human roles could not run it at all: every one of them was refused with
 * `42501 permission denied for table businesses`. This gate exists so that the
 * reader authorization model is a tested claim rather than a reviewed one.
 *
 * THE RULES IT HOLDS ITSELF TO
 * ----------------------------
 *   * No superuser as the test subject. `sornio_owner`, `sornio_manager`,
 *     `sornio_auditor` and `sornio_cashier` are NOLOGIN roles the connecting
 *     superuser SET LOCAL ROLEs into, so grants and RLS are fully in force for
 *     every statement under test.
 *   * No extra grants. The schema is built from the migration file and nothing
 *     else. A missing privilege is a finding, never something patched in here.
 *   * The real code path. Snapshots are produced by the real
 *     `snapshotFromPostgres` and validated by the real `parseCompanionSnapshot`.
 *     Handcrafted SQL is used only where the question is explicitly about the
 *     privilege boundary itself, and those blocks are labelled.
 *   * Production's own claims. Claims come from the real `setJwtClaimsLocal`,
 *     which emits exactly `{business_id, role}`. No fixture invents a claim
 *     production never sends.
 *   * No superuser bypass. Every reader assertion runs inside `SET LOCAL ROLE`.
 *
 * THE CASHIER PROJECTION
 * ----------------------
 * A cashier snapshot must now COMPLETE, and this gate asserts that it
 * does so without the restricted fields ever being read.
 * `hydrateFromPostgres` is role-aware: for a cashier it never selects
 * `customers.phone`, never selects `customer_statements` (the cashier
 * holds no grant for that table) and never selects the raw event log
 * (a `customer.saved` payload embeds the phone). The column-scoped
 * grant remains the database boundary underneath that choice, so
 * reintroducing `phone` into the cashier statement fails here twice:
 * once as 42501 under the real cashier role, and once as a leaked
 * value in the store hydrated over a superuser connection, where the
 * database would have allowed the read the code must not make.
 * The companion snapshot's cashier shape is unchanged product
 * behaviour: no customer list, no statements, outstanding withheld.
 * What changed is only that hydration no longer reads what the
 * snapshot was already entitled not to show.
 *
 * Fails closed without DATABASE_URL. Exit 0 pass, 1 fail, 2 cannot evaluate.
 *
 * Usage:
 *   DATABASE_URL=postgres://... node scripts/verify-reader-snapshot-acceptance.mjs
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
  console.error('verify-reader-snapshot-acceptance: BLOCKED — no DATABASE_URL (not a pass).');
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

const out = mkdtempSync(join(tmpdir(), 'sornio-reader-acceptance-'));
execFileSync(
  process.execPath,
  [
    compiler(),
    ...['types', 'envelope', 'project', 'store', 'postgres', 'index', 'auth',
      'snapshot', 'publisher', 'ingest', 'https', 'payments']
      .map((n) => join(root, 'packages/replication-cloud/src', `${n}.ts`)),
    join(root, 'packages/mobile-contracts/src/money.ts'),
    join(root, 'packages/mobile-contracts/src/errors.ts'),
    join(root, 'packages/mobile-contracts/src/identity.ts'),
    join(root, 'packages/mobile-contracts/src/session.ts'),
    join(root, 'packages/mobile-contracts/src/sync.ts'),
    join(root, 'packages/mobile-contracts/src/snapshot.ts'),
    join(root, 'packages/mobile-contracts/src/validation.ts'),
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
  ingestDurable, setJwtClaimsLocal, buildEnvelope, snapshotFromPostgres,
  buildCompanionSnapshot, rotatePublisherGeneration, hydrateFromPostgres,
} = require(join(out, 'replication-cloud/src/index.js'));
const { parseCompanionSnapshot } = require(join(out, 'mobile-contracts/src/validation.js'));

const crypto = await import('node:crypto');
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const BIZ = 'biz-reader-a1';
const OTHER = 'biz-reader-b2';
const GEN = 'gen-1';
const ISO = '2026-11-28T10:00:00Z';
const NOW = Date.parse(ISO);

const READERS = ['owner', 'manager', 'auditor'];
const ALL_READERS = ['owner', 'manager', 'cashier', 'auditor'];

const admin = new pg.Client({ connectionString: url });
await admin.connect();

const db = { query: (sql, params) => admin.query(sql, params), exec: (sql) => admin.query(sql) };

/**
 * Run `fn` as `role` with production's own claims, inside one transaction.
 *
 * `set_config(..., true)` is transaction-local: outside an explicit transaction
 * it expires after a single statement and every policy silently evaluates
 * against a NULL claim. Measured on 16.2, that yields ZERO ROWS with no error,
 * which a naive test reads as a passing tenant predicate. So every block here
 * is inside BEGIN, and `claims` is applied before the statement under test.
 */
async function asRole(role, claims, fn, { commit = false } = {}) {
  await admin.query('BEGIN');
  try {
    await admin.query(`SET LOCAL ROLE sornio_${role}`);
    if (claims) await setJwtClaimsLocal(db, claims);
    const result = await fn();
    await admin.query(commit ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (error) {
    try { await admin.query('ROLLBACK'); } catch { /* already aborted */ }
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

const readerPrincipal = (role, businessId = BIZ, generation = GEN) => ({
  businessId,
  businessName: 'Reader Acceptance Shop',
  portalId: 'kirana',
  deviceId: `device-${role}-${businessId}`,
  displayName: `${role} desk`,
  role,
  restoreGeneration: generation,
  expiresAtMs: NOW + 3_600_000,
  revoked: false,
});

const publisherPrincipal = (businessId = BIZ, generation = GEN) => ({
  ...readerPrincipal('publisher', businessId, generation),
  deviceId: `device-publisher-${businessId}`,
});

const invoicePayload = (opId, totalPaise) => ({
  version: 1,
  kind: 'invoice.posted',
  operationId: opId,
  invoice: {
    id: opId,
    createdAt: ISO,
    lines: [],
    subtotalPaise: totalPaise,
    taxPaise: 0,
    totalPaise,
    taxBasisPoints: 0,
    tender: 'cash',
    customerId: null,
    customerName: 'Walk-in',
  },
});

try {
  // --- 1. bare shipped schema, nothing else --------------------------------
  await admin.query('DROP SCHEMA IF EXISTS native_replication CASCADE');
  await admin.query(readFileSync(
    join(root, 'packages/replication-cloud/sql/20261103000000_native_financial_replication.sql'),
    'utf8',
  ));

  // Negative-control hook. This gate rebuilds the schema from the migration, so
  // a mutation applied by an external script would be erased before the first
  // assertion -- which is exactly how the first version of the negative controls
  // reported eight invalid results. `SORNIO_READER_MUTATION` is applied here,
  // once, immediately after the migration and before anything is asserted, so a
  // control can prove the gate fails when the boundary it tests is removed.
  //
  // It has no effect unless set, it never runs in CI, and it cannot weaken what
  // the gate checks: the assertions below are unchanged and every one of them
  // still has to pass. Its only purpose is to be a control.
  const mutation = process.env.SORNIO_READER_MUTATION;
  if (mutation) {
    await admin.query(mutation);
    console.log(`  ..   applied negative-control mutation: ${mutation.replace(/\s+/g, ' ').slice(0, 110)}`);
  }
  check(true, 'schema built from the shipped migration file alone');

  // Two tenants so cross-business isolation is a real test, not an assumption.
  await admin.query(
    `INSERT INTO native_replication.businesses(business_id, business_name, portal_id)
     VALUES ($1, 'Reader Acceptance Shop', 'kirana'), ($2, 'Other Reader Shop', 'salon')`,
    [BIZ, OTHER],
  );
  await admin.query(
    `INSERT INTO native_replication.devices(device_id, business_id, role, restore_generation)
     VALUES
       ('device-publisher-' || $1, $1, 'publisher', $3),
       ('device-owner-'     || $1, $1, 'owner',     $3),
       ('device-manager-'   || $1, $1, 'manager',   $3),
       ('device-cashier-'   || $1, $1, 'cashier',   $3),
       ('device-auditor-'   || $1, $1, 'auditor',   $3),
       ('device-publisher-' || $2, $2, 'publisher', $3),
       ('device-owner-'     || $2, $2, 'owner',     $3),
       ('device-manager-'   || $2, $2, 'manager',   $3),
       ('device-cashier-'   || $2, $2, 'cashier',   $3),
       ('device-auditor-'   || $2, $2, 'auditor',   $3)`,
    [BIZ, OTHER, GEN],
  );

  // --- 2. real ingest, so the snapshot has real rows to return -------------
  // The publisher writes through the real ingestDurable; the readers below
  // then read what it wrote. No fixture inserts ledger rows directly.
  for (let i = 1; i <= 3; i += 1) {
    const opId = `op-reader-${i}`;
    const envelope = buildEnvelope(
      publisherPrincipal(),
      { stream: 'billing', sequence: i, operationId: opId, occurredAtIso: ISO, payload: invoicePayload(opId, 100_000 * i) },
      digest,
    );
    await asRole('publisher', { business_id: BIZ, role: 'publisher' }, () =>
      ingestDurable(db, publisherPrincipal(), envelope, digest, NOW), { commit: true });
  }
  const written = await admin.query(
    `SELECT count(*)::int AS n FROM native_replication.events WHERE business_id = $1`, [BIZ]);
  check(written.rows[0].n === 3, 'the real publisher ingested three events for the business under test');

  // A real customer event through the same publisher path. This matters
  // twice: the customers row below is projected (and its phone persisted)
  // by production code, and the event log now genuinely contains the
  // phone inside a `customer.saved` payload -- the copy of the restricted
  // field that a naive "just don't select customers.phone" fix would
  // still load into a cashier's store.
  const customerEnvelope = buildEnvelope(
    publisherPrincipal(),
    {
      stream: 'customer', sequence: 1, operationId: 'cust-a1', occurredAtIso: ISO,
      payload: {
        version: 1, kind: 'customer.saved', operationId: 'cust-a1',
        value: {
          id: 'cust-a1', name: 'Ravi Kumar', phone: '+919000000001',
          creditLimitPaise: 200000, balancePaise: '50000',
        },
      },
    },
    digest,
  );
  await asRole('publisher', { business_id: BIZ, role: 'publisher' }, () =>
    ingestDurable(db, publisherPrincipal(), customerEnvelope, digest, NOW), { commit: true });
  const projectedCustomer = await admin.query(
    `SELECT phone, outstanding_paise::text AS outstanding FROM native_replication.customers
      WHERE business_id = $1 AND customer_id = 'cust-a1'`, [BIZ]);
  check(projectedCustomer.rows[0]?.phone === '+919000000001',
    'the real publisher projected and persisted the customer, phone included (full projection intact)');
  check(projectedCustomer.rows[0]?.outstanding === '50000',
    'the projected customer carries the outstanding balance a cashier legitimately needs');

  await admin.query(
    `INSERT INTO native_replication.customers(business_id, customer_id, name, phone, outstanding_paise)
     VALUES ($1, 'cust-b2', 'Sita Devi',  '+919000000002',  7000)`,
    [OTHER],
  );
  // One detailed statement line for Ravi: owner/manager/auditor data that
  // must survive for them and must never be selected for a cashier.
  await admin.query(
    `INSERT INTO native_replication.customer_statements(
       business_id, customer_id, line_id, occurred_at, narrative, amount_paise, direction)
     VALUES ($1, 'cust-a1', 'stmt-a1-1', $2::timestamptz, 'Credit sale', 50000, 'debit')`,
    [BIZ, ISO],
  );

  // --- 3. each intended reader completes its legitimate snapshot -----------
  // Real path, real claims, non-superuser, validated against the real contract.
  for (const role of READERS) {
    const snap = await asRole(role, { business_id: BIZ, role }, async () =>
      parseCompanionSnapshot(await snapshotFromPostgres(
        db, readerPrincipal(role), ISO, NOW, buildCompanionSnapshot)));
    check(snap.businessId === BIZ, `${role} snapshot hydrates its own business`);
    check(snap.role === role, `${role} snapshot reports the reader's own role`);
    check(snap.activity.length === 3, `${role} snapshot reconstructs the three posted invoices`);
    check(snap.mode === 'live' && snap.source === 'desktop-outbox', `${role} snapshot is a live desktop projection`);
    check(snap.customers.length === 1, `${role} snapshot returns its own tenant's one customer`);
    check(snap.customers[0]?.id === 'cust-a1', `${role} snapshot customer belongs to its own tenant`);
  }

  // --- 4. a cashier completes its snapshot without restricted data --------
  // The legitimate cashier workflow: the real snapshot path, the real
  // cashier role, production claims. It must succeed, and the object it
  // produces must contain neither tenant's phone number anywhere.
  const cashierSnap = await asRole('cashier', { business_id: BIZ, role: 'cashier' }, async () =>
    parseCompanionSnapshot(await snapshotFromPostgres(
      db, readerPrincipal('cashier'), ISO, NOW, buildCompanionSnapshot)));
  check(cashierSnap.businessId === BIZ, 'a cashier snapshot now completes for its own business');
  check(cashierSnap.role === 'cashier', 'a cashier snapshot reports the cashier role');
  check(cashierSnap.activity.length === 3, 'a cashier snapshot reconstructs the three posted invoices (sales hydration works)');
  check(cashierSnap.customers.length === 0, 'a cashier snapshot still lists no customers (snapshot shape unchanged)');
  check(Object.keys(cashierSnap.statements).length === 0, 'a cashier snapshot contains no customer statement lines');
  check(cashierSnap.overview.outstandingCreditPaise === '0', 'a cashier snapshot still withholds the outstanding aggregate');
  const cashierSnapJson = JSON.stringify(cashierSnap);
  check(!cashierSnapJson.includes('919000000001') && !cashierSnapJson.includes('919000000002'),
    'no restricted phone number appears anywhere in the cashier snapshot object');

  // Hydration itself, under the real cashier role: the checkout fields
  // arrive, the restricted fields were never selected.
  const bigintReplacer = (_key, value) => (typeof value === 'bigint' ? value.toString() : value);
  const cashierStore = await asRole('cashier', { business_id: BIZ, role: 'cashier' }, () =>
    hydrateFromPostgres(db, BIZ, { role: 'cashier' }));
  check(cashierStore.customerDataRestricted === true, 'a cashier hydration is marked restricted');
  const cashierCustomer = [...cashierStore.customers.values()][0];
  check(cashierStore.customers.size === 1, 'a cashier hydration returns its own tenant\u2019s customer');
  check(cashierCustomer?.customerId === 'cust-a1' && cashierCustomer?.name === 'Ravi Kumar',
    'a cashier hydrates the customer identity and name needed at the till');
  check(cashierCustomer?.outstandingPaise === 50000n && cashierCustomer?.creditLimitPaise === 200000n,
    'a cashier hydrates outstanding and credit limit needed to decide a credit sale');
  check(cashierCustomer?.phone === null,
    'a cashier hydration carries phone as null: not read for this audience, not asserted absent');
  check(cashierStore.invoices.size === 3, 'a cashier hydration returns the posted invoices checkout operates on');
  check(cashierStore.statements.size === 0, 'a cashier hydration selects no statement lines (not "no history exists")');
  check(cashierStore.events.length === 0, 'a cashier hydration selects no raw event payloads (which can embed a phone)');
  const cashierStoreJson = JSON.stringify(
    {
      customers: [...cashierStore.customers.values()],
      statements: [...cashierStore.statements.values()],
      events: cashierStore.events,
      invoices: [...cashierStore.invoices.values()],
    },
    bigintReplacer,
  );
  check(!cashierStoreJson.includes('919000000001'),
    'the restricted phone never enters the cashier\u2019s hydrated store, in any field');

  // The same restricted hydration over the connecting superuser, where
  // the database would happily return the phone: the code must still
  // not select it. This is what makes reintroducing `phone` into the
  // cashier statement fail even before the grant is consulted.
  const cashierStorePrivileged = await hydrateFromPostgres(db, BIZ, { role: 'cashier' });
  const privilegedCustomer = [...cashierStorePrivileged.customers.values()][0];
  check(privilegedCustomer?.phone === null && cashierStorePrivileged.events.length === 0,
    'cashier hydration does not select restricted fields even on a privileged connection');
  check(!JSON.stringify(cashierStorePrivileged.events).includes('919000000001'),
    'no event payload carrying a phone is loaded for a cashier, privileged connection or not');

  // The full projection is untouched for the roles entitled to it.
  const ownerStore = await asRole('owner', { business_id: BIZ, role: 'owner' }, () =>
    hydrateFromPostgres(db, BIZ, { role: 'owner' }));
  const ownerCustomer = [...ownerStore.customers.values()][0];
  check(ownerCustomer?.phone === '+919000000001', 'an owner hydration retains the customer phone');
  check(ownerStore.statements.size === 1, 'an owner hydration retains customer statement lines');
  check(ownerStore.events.length === 4, 'an owner hydration retains the raw event log');
  check(ownerStore.customerDataRestricted === false, 'an owner hydration is the full projection');

  // The column grant is the database boundary underneath: everything
  // but phone, refused at the privilege layer, not filtered later.
  const cashierColumns = await asRole('cashier', { business_id: BIZ, role: 'cashier' }, async () => {
    const readable = await admin.query(
      `SELECT customer_id, name, outstanding_paise FROM native_replication.customers WHERE business_id = $1`, [BIZ]);
    return readable.rows;
  });
  check(cashierColumns.length === 1, 'a cashier may read the non-PII customer columns under RLS');

  // ...and everything a cashier's hydration is supposed to read, it can. Without
  // this, revoking a cashier grant is invisible behind another expected
  // failure. Measured as the number of rows the cashier sees of its own
  // tenant, which must be non-zero for each table it holds a grant on.
  const cashierReads = await asRole('cashier', { business_id: BIZ, role: 'cashier' }, async () => {
    const reads = {};
    for (const table of ['businesses', 'devices', 'stream_heads', 'events', 'acks', 'invoices']) {
      const r = await admin.query(
        `SELECT count(*)::int AS n FROM native_replication.${table} WHERE business_id = $1`, [BIZ]);
      reads[table] = r.rows[0].n;
    }
    return reads;
  });
  for (const [table, n] of Object.entries(cashierReads)) {
    check(n > 0, `a cashier can read its own tenant's ${table} rows (found ${n})`);
  }

  const cashierPhone = await attempt(() => asRole('cashier', { business_id: BIZ, role: 'cashier' }, () =>
    admin.query(`SELECT phone FROM native_replication.customers`)));
  check(!cashierPhone.ok && cashierPhone.code === '42501', 'a cashier cannot read customers.phone');

  const cashierStar = await attempt(() => asRole('cashier', { business_id: BIZ, role: 'cashier' }, () =>
    admin.query(`SELECT * FROM native_replication.customers`)));
  check(!cashierStar.ok && cashierStar.code === '42501', 'SELECT * on customers is refused to a cashier');

  // --- 5. tenant isolation, exercised through the real reader path ---------
  // The strongest form: the reader credential is valid, the reader role is
  // real, and the business being requested is ANOTHER tenant's. Hydration must
  // find no business row, and the snapshot must refuse rather than hand back a
  // store of the wrong tenant.
  for (const role of READERS) {
    const cross = await attempt(() => asRole(role, { business_id: OTHER, role }, async () =>
      parseCompanionSnapshot(await snapshotFromPostgres(
        db, readerPrincipal(role, OTHER), ISO, NOW, buildCompanionSnapshot))));
    // Claims say OTHER, credential says OTHER, so this is a legitimate read of
    // OTHER -- and it must contain none of BIZ's rows.
    check(cross.ok, `${role} can take its own snapshot of a business it holds a claim for`);
    check(cross.value.activity.length === 0, `${role}'s OTHER snapshot contains none of BIZ's invoices`);
    check(cross.value.customers.length === 1 && cross.value.customers[0].id === 'cust-b2',
      `${role}'s OTHER snapshot contains only OTHER's customer`);
  }

  // The cashier form of the same read: a legitimate snapshot of OTHER,
  // containing none of BIZ, and no phone from either tenant.
  const cashierCross = await asRole('cashier', { business_id: OTHER, role: 'cashier' }, async () =>
    parseCompanionSnapshot(await snapshotFromPostgres(
      db, readerPrincipal('cashier', OTHER), ISO, NOW, buildCompanionSnapshot)));
  check(cashierCross.activity.length === 0, 'a cashier\u2019s OTHER snapshot contains none of BIZ\u2019s invoices');
  check(cashierCross.customers.length === 0, 'a cashier\u2019s OTHER snapshot lists no customers');
  check(!JSON.stringify(cashierCross).includes('919000000'),
    'a cashier\u2019s OTHER snapshot contains neither tenant\u2019s phone number');
  const cashierCrossStore = await asRole('cashier', { business_id: OTHER, role: 'cashier' }, () =>
    hydrateFromPostgres(db, OTHER, { role: 'cashier' }));
  check([...cashierCrossStore.customers.values()][0]?.name === 'Sita Devi',
    'a cashier hydrates only the claimed tenant\u2019s customer (cross-tenant customer is invisible)');

  // The boundary itself: a reader whose CLAIM is one tenant cannot read another's rows.
  // A refusal (42501) is a stricter pass than zero rows: a cashier genuinely holds
  // no grant on `customer_statements`, so the statement fails rather than returning
  // an empty set, and both outcomes prove nothing leaked.
  for (const role of ALL_READERS) {
    const leaked = await asRole(role, { business_id: BIZ, role }, async () => {
      const rows = {};
      for (const table of ['businesses', 'devices', 'stream_heads', 'events', 'acks',
        'invoices', 'pending_retail', 'inventory', 'customers', 'customer_statements']) {
        const r = await attempt(() => admin.query(
          `SELECT count(*)::int AS n FROM native_replication.${table} WHERE business_id = $1`, [OTHER]));
        rows[table] = r.ok ? r.value.rows[0].n : 0;
      }
      return rows;
    });
    const total = Object.values(leaked).reduce((sum, n) => sum + n, 0);
    check(total === 0, `a ${role} holding ${BIZ}'s claim sees zero rows of ${OTHER} across all ten tables`);
  }

  // --- 6. a reader cannot write, lock, or escalate ------------------------
  // Labelled raw SQL on purpose: the question is the privilege boundary, and
  // production has no statement that attempts these.
  const writeAttempts = [
    ['INSERT a business', `INSERT INTO native_replication.businesses(business_id, business_name, portal_id)
                           VALUES ('biz-forged-01', 'Forged', 'kirana')`],
    ['UPDATE its own business name', `UPDATE native_replication.businesses SET business_name = 'PWNED' WHERE business_id = '${BIZ}'`],
    ['UPDATE a device role (self-escalation)', `UPDATE native_replication.devices SET role = 'owner' WHERE device_id = 'device-manager-${BIZ}'`],
    ['UPDATE a device restore generation', `UPDATE native_replication.devices SET restore_generation = 'gen-evil' WHERE business_id = '${BIZ}'`],
    ['revoke a device', `UPDATE native_replication.devices SET revoked = TRUE WHERE business_id = '${BIZ}'`],
    ['DELETE a device', `DELETE FROM native_replication.devices WHERE business_id = '${BIZ}'`],
    ['INSERT a stream head', `INSERT INTO native_replication.stream_heads(business_id, restore_generation, stream, last_sequence)
                              VALUES ('${BIZ}', 'gen-1', 'billing', 99)`],
    ['UPDATE the event log', `UPDATE native_replication.events SET payload = '{}'::jsonb WHERE business_id = '${BIZ}'`],
    ['DELETE from the event log', `DELETE FROM native_replication.events WHERE business_id = '${BIZ}'`],
    ['UPDATE an ack', `UPDATE native_replication.acks SET cursor = '0' WHERE business_id = '${BIZ}'`],
    ['INSERT an invoice', `INSERT INTO native_replication.invoices(
       business_id, invoice_id, billing_operation_id, occurred_at, counterparty, tender,
       total_paise, cash_paise, digital_paise, customer_credit_paise, allocation_status)
       VALUES ('${BIZ}', 'inv-forged', 'op-forged', now(), 'Forged', 'cash', 100, 100, 0, 0, 'posted')`],
    ['DELETE an invoice', `DELETE FROM native_replication.invoices WHERE business_id = '${BIZ}'`],
    ['UPDATE inventory', `UPDATE native_replication.inventory SET quantity_milli = 0 WHERE business_id = '${BIZ}'`],
    ['INSERT a customer', `INSERT INTO native_replication.customers(business_id, customer_id, name, outstanding_paise)
                           VALUES ('${BIZ}', 'cust-forged', 'Forged', 0)`],
    ['TRUNCATE the event log', `TRUNCATE native_replication.events`],
    ['ALTER the businesses table', `ALTER TABLE native_replication.businesses ADD COLUMN backdoor TEXT`],
    ['DROP the businesses table', `DROP TABLE native_replication.businesses`],
    ['create a table', `CREATE TABLE native_replication.exfiltrate (business_id TEXT)`],
  ];

  for (const role of ALL_READERS) {
    const outcomes = [];
    for (const [label, sql] of writeAttempts) {
      const result = await attempt(() => asRole(role, { business_id: BIZ, role }, () => admin.query(sql)));
      outcomes.push({ label, result });
    }
    const succeeded = outcomes.filter((o) => o.result.ok).map((o) => o.label);
    check(succeeded.length === 0,
      `a ${role} is refused every one of ${writeAttempts.length} write/DDL attempts (allowed: ${succeeded.join(', ') || 'none'})`);
    const notPrivilege = outcomes.filter((o) => !o.result.ok && o.result.code !== '42501');
    check(notPrivilege.length === 0,
      `every ${role} refusal is 42501, not an incidental error (${notPrivilege.map((o) => `${o.label}=${o.result.code}`).join(', ') || 'all 42501'})`);
  }

  // A reader holds no UPDATE privilege, so it cannot even take a row lock.
  // Ingest depends on that lock; readers must not be able to starve it.
  for (const role of ALL_READERS) {
    const lock = await attempt(() => asRole(role, { business_id: BIZ, role }, () =>
      admin.query(`SELECT business_id FROM native_replication.businesses WHERE business_id = $1 FOR UPDATE`, [BIZ])));
    check(!lock.ok && lock.code === '42501', `a ${role} cannot take a FOR UPDATE row lock on businesses`);
  }

  // --- 7. missing, malformed and mismatched claims deny access ------------
  const noClaim = await attempt(() => asRole('owner', null, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.businesses`)));
  check(noClaim.ok && noClaim.value.rows[0].n === 0,
    'a reader session with no claims sees zero businesses (policy denies, grant does not)');

  const malformed = await attempt(() => asRole('owner', { role: 'owner' }, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.businesses`)));
  check(malformed.ok && malformed.value.rows[0].n === 0,
    'a claim without business_id sees zero businesses');

  const wrongType = await attempt(() => asRole('owner', { business_id: 42, role: 'owner' }, () =>
    admin.query(`SELECT count(*)::int AS n FROM native_replication.businesses`)));
  check(!wrongType.ok || wrongType.value.rows[0].n === 0,
    'a non-text business_id claim is denied rather than coerced into a match');

  // A credential whose business does not match its enrollment is rejected by
  // requireReader before any tenant filter matters.
  const mismatched = await attempt(() => asRole('owner', { business_id: OTHER, role: 'owner' }, () =>
    snapshotFromPostgres(db, readerPrincipal('owner', BIZ), ISO, NOW, buildCompanionSnapshot)));
  check(!mismatched.ok, 'a credential claiming one business cannot hydrate another (enrollment mismatch is refused)');

  // A publisher credential cannot read a companion snapshot at all.
  const publisherAsReader = await attempt(() => asRole('owner', { business_id: BIZ, role: 'owner' }, () =>
    snapshotFromPostgres(db, publisherPrincipal(), ISO, NOW, buildCompanionSnapshot)));
  check(!publisherAsReader.ok && publisherAsReader.code === 'FORBIDDEN',
    'a publisher credential is refused a companion snapshot (requireReader)');

  // --- 8. generation rotation keeps its write boundary --------------------
  // Rotation is a write path. A reader must not be able to perform it, and the
  // publisher must not be able to either: the column grant withholds
  // devices.restore_generation from both.
  for (const role of ALL_READERS) {
    const rotate = await attempt(() => asRole(role, { business_id: BIZ, role }, () =>
      rotatePublisherGeneration(db, BIZ, 'gen-rotated')));
    check(!rotate.ok && rotate.code === '42501',
      `a ${role} cannot perform a restore-generation rotation (it is a write)`);
  }
  const publisherRotate = await attempt(() => asRole('publisher', { business_id: BIZ, role: 'publisher' }, () =>
    rotatePublisherGeneration(db, BIZ, 'gen-rotated')));
  check(!publisherRotate.ok && publisherRotate.code === '42501',
    'the publisher still cannot rewrite devices.restore_generation (a3c8b18 boundary intact)');

  // The rotation itself, performed by the schema owner, must still work, and
  // readers must still see the business afterwards -- the grant is read-only,
  // not frozen data.
  const rotated = await rotatePublisherGeneration(db, BIZ, 'gen-2');
  check(rotated.generation === 'gen-2', 'rotation still works for the schema owner');
  // The rotation moved the PUBLISHER's generation; the reader devices stay on
  // gen-1. That asymmetry is the production shape -- a restore re-points the
  // desktop publisher, not the phones -- and it is asserted rather than assumed,
  // because a reader whose credential generation had been silently rewritten
  // would be a different security posture.
  const publisherRow = await db.query(
    `SELECT role, restore_generation FROM native_replication.devices
      WHERE business_id = $1 AND role = 'publisher'`, [BIZ]);
  check(publisherRow.rows[0].restore_generation === 'gen-2',
    'rotation re-points the publisher device generation');
  const ownerRow = await db.query(
    `SELECT restore_generation FROM native_replication.devices
      WHERE business_id = $1 AND role = 'owner'`, [BIZ]);
  check(ownerRow.rows[0].restore_generation === GEN,
    'rotation does NOT rewrite a reader device generation');

  const afterRotation = await asRole('owner', { business_id: BIZ, role: 'owner' }, async () =>
    parseCompanionSnapshot(await snapshotFromPostgres(
      db, readerPrincipal('owner', BIZ, GEN), ISO, NOW, buildCompanionSnapshot)));
  check(afterRotation.businessId === BIZ, 'a reader still hydrates its business after a generation rotation');

  // And a reader whose credential claims the publisher's new generation is
  // rejected, because its own enrollment did not move. Stale-generation
  // detection keeps working through the reader path.
  const stale = await attempt(() => asRole('owner', { business_id: BIZ, role: 'owner' }, () =>
    snapshotFromPostgres(db, readerPrincipal('owner', BIZ, 'gen-2'), ISO, NOW, buildCompanionSnapshot)));
  check(!stale.ok && stale.code === 'STALE_GENERATION',
    'a reader presenting the publisher\'s rotated generation is refused as stale');

  await rotatePublisherGeneration(db, BIZ, GEN);

  // --- 9. the publisher boundary from a3c8b18 is intact -------------------
  // The reader block must not have widened anything the publisher relies on.
  const publisherWrites = [
    ['rename its business', `UPDATE native_replication.businesses SET business_name = 'PWNED' WHERE business_id = '${BIZ}'`],
    ['promote its device to owner', `UPDATE native_replication.devices SET role = 'owner' WHERE business_id = '${BIZ}'`],
    ['rewrite a restore generation', `UPDATE native_replication.devices SET restore_generation = 'gen-evil' WHERE business_id = '${BIZ}'`],
    ['revoke a device', `UPDATE native_replication.devices SET revoked = TRUE WHERE business_id = '${BIZ}'`],
  ];
  const publisherOutcomes = [];
  for (const [label, sql] of publisherWrites) {
    publisherOutcomes.push({ label, result: await attempt(() =>
      asRole('publisher', { business_id: BIZ, role: 'publisher' }, () => admin.query(sql))) });
  }
  check(publisherOutcomes.every((o) => !o.result.ok && o.result.code === '42501'),
    'all four publisher write boundaries from a3c8b18 still refuse with 42501');

  const lockStillWorks = await asRole('publisher', { business_id: BIZ, role: 'publisher' }, async () => {
    const b = await admin.query(
      `SELECT business_id FROM native_replication.businesses WHERE business_id = $1 FOR UPDATE`, [BIZ]);
    return b.rows.length;
  });
  check(lockStillWorks === 1, 'the publisher can still take the businesses row lock ingest depends on');

  // --- 10. grants and policies are paired, never dangling ----------------
  // A grant on a FORCE-RLS table with no policy returns zero rows silently.
  // This asserts the pairing structurally, for every reader and every table it
  // holds SELECT on, so that failure mode cannot be reintroduced quietly.
  const dangling = await admin.query(`
    SELECT g.grantee, g.table_name
      FROM information_schema.role_table_grants g
      JOIN pg_class c ON c.relname = g.table_name
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = g.table_schema
     WHERE g.table_schema = 'native_replication'
       AND g.privilege_type = 'SELECT'
       AND g.grantee IN ('sornio_owner', 'sornio_manager', 'sornio_cashier', 'sornio_auditor')
       AND c.relrowsecurity
       AND NOT EXISTS (
         SELECT 1 FROM pg_policy p
           JOIN pg_roles r ON r.oid = ANY (p.polroles)
          WHERE p.polrelid = c.oid
            AND p.polcmd IN ('r', '*')
            AND r.rolname = g.grantee)
     ORDER BY g.grantee, g.table_name`);
  check(dangling.rows.length === 0,
    `no reader holds SELECT on an RLS table without a matching policy (dangling: ${
      dangling.rows.map((r) => `${r.grantee}.${r.table_name}`).join(', ') || 'none'})`);

  // RLS must be both enabled and forced on every table a reader reads: FORCE is
  // what stops the table owner from bypassing the policy.
  const notForced = await admin.query(`
    SELECT c.relname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'native_replication' AND c.relkind = 'r'
       AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
     ORDER BY c.relname`);
  check(notForced.rows.length === 0,
    `every native_replication table has RLS enabled and forced (missing: ${
      notForced.rows.map((r) => r.relname).join(', ') || 'none'})`);

  // Every reader policy must be SELECT-only and pinned to the business claim.
  const loosePolicies = await admin.query(`
    SELECT policyname, tablename, cmd, qual
      FROM pg_policies
     WHERE schemaname = 'native_replication'
       AND 'sornio_owner' = ANY (roles) OR 'sornio_manager' = ANY (roles)
        OR 'sornio_cashier' = ANY (roles) OR 'sornio_auditor' = ANY (roles)`);
  const offending = loosePolicies.rows.filter(
    (p) => p.cmd !== 'SELECT' || !/jwt_claim\('business_id'::text\)/.test(p.qual ?? ''));
  check(offending.length === 0,
    `every reader policy is SELECT-only and tenant-pinned (offending: ${
      offending.map((p) => `${p.tablename}.${p.policyname}(${p.cmd})`).join(', ') || 'none'})`);

  // No reader holds a write privilege anywhere in the schema.
  const readerWrites = await admin.query(`
    SELECT grantee, table_name, privilege_type
      FROM information_schema.role_table_grants
     WHERE table_schema = 'native_replication'
       AND grantee IN ('sornio_owner', 'sornio_manager', 'sornio_cashier', 'sornio_auditor')
       AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')
     ORDER BY grantee, table_name, privilege_type`);
  check(readerWrites.rows.length === 0,
    `no reader holds any write privilege (found: ${
      readerWrites.rows.map((r) => `${r.grantee}.${r.table_name}.${r.privilege_type}`).join(', ') || 'none'})`);

  // Column-scoped write grants are invisible to `role_table_grants`: they live in
  // `column_privileges` and would let a reader rewrite exactly one column, which
  // for `devices.role` is self-escalation. The cashier's column-scoped SELECT on
  // `customers` is the only column grant a reader may hold, and it must be
  // SELECT. This check is what makes a column-level grant (negative control
  // NC-10) fail.
  const readerColumnWrites = await admin.query(`
    SELECT grantee, table_name, column_name, privilege_type
      FROM information_schema.column_privileges
     WHERE table_schema = 'native_replication'
       AND grantee IN ('sornio_owner', 'sornio_manager', 'sornio_cashier', 'sornio_auditor')
       AND privilege_type <> 'SELECT'
     ORDER BY grantee, table_name, column_name`);
  check(readerColumnWrites.rows.length === 0,
    `no reader holds a column-scoped write privilege (found: ${
      readerColumnWrites.rows.map((r) => `${r.grantee}.${r.table_name}.${r.column_name}.${r.privilege_type}`).join(', ') || 'none'})`);

  // The one column grant a reader does hold is enumerated, so widening it is a
  // visible diff rather than a silent addition. `column_privileges` expands a
  // table-level grant into one row per column, so a column is only "column
  // scoped" when the grantee holds no table-level SELECT on that table.
  const readerColumnReads = await admin.query(`
    SELECT cp.grantee, cp.table_name, count(*)::int AS columns, array_agg(cp.column_name ORDER BY cp.column_name)::text AS column_names
      FROM information_schema.column_privileges cp
     WHERE cp.table_schema = 'native_replication'
       AND cp.grantee IN ('sornio_owner', 'sornio_manager', 'sornio_cashier', 'sornio_auditor')
       AND cp.privilege_type = 'SELECT'
       AND NOT EXISTS (
         SELECT 1 FROM information_schema.role_table_grants g
          WHERE g.table_schema = cp.table_schema
            AND g.table_name = cp.table_name
            AND g.grantee = cp.grantee
            AND g.privilege_type = 'SELECT')
     GROUP BY cp.grantee, cp.table_name ORDER BY cp.grantee, cp.table_name`);
  const expectedColumnReads = [{
    grantee: 'sornio_cashier',
    table_name: 'customers',
    columns: 6,
    column_names: '{business_id,credit_limit_paise,customer_id,last_activity_at,name,outstanding_paise}',
  }];
  check(JSON.stringify(readerColumnReads.rows.map((r) => ({ ...r }))) === JSON.stringify(expectedColumnReads),
    `the only column-scoped reader grant is the cashier's six non-PII customers columns (found: ${
      JSON.stringify(readerColumnReads.rows.map((r) => ({ grantee: r.grantee, table: r.table_name, columns: r.column_names })))})`);

  console.log(`\nverify-reader-snapshot-acceptance: ${checks} checks passed on the bare shipped schema`);
} catch (error) {
  console.error(`verify-reader-snapshot-acceptance: FAILED — ${error.message}`);
  process.exitCode = 1;
} finally {
  try { await admin.end(); } catch { /* already closed */ }
}
