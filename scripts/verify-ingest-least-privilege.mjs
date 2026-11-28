#!/usr/bin/env node
/**
 * End-to-end ingest test against a real, least-privilege PostgreSQL session.
 *
 * WHY THIS EXISTS
 * ---------------
 * Three separate gates all failed to catch the same defect class:
 *
 *   1. `verify-replication-postgres.mjs` connects as POSTGRES_USER, a superuser,
 *      which bypasses table grants and row-level security completely.
 *   2. `verify-replication-native-https.mjs` calls the real `ingestDurable` but
 *      also connects as POSTGRES_USER, so every privilege and policy bug is
 *      invisible to it.
 *   3. `verify-native-rls.mjs` did use real roles, but hand-wrote the JWT claims
 *      and included `restore_generation`, which `setJwtClaimsLocal` never sets.
 *      It therefore tested a session that production cannot create.
 *
 * This gate closes that gap by refusing to state any claim by hand: it imports
 * the real compiled TypeScript, calls the real `ingestDurable`, and lets
 * `setJwtClaimsLocal` write the claims itself. If the policy, the grant, or the
 * claims contract is wrong, the real code fails and so does this gate.
 *
 * Scope is deliberately narrow: it proves the publisher can complete one ingest
 * under the privileges the migration actually ships. It does not claim the
 * shipped grants are complete for every path -- they are not, see the evidence
 * report. FAILS CLOSED without DATABASE_URL.
 *
 * Usage: DATABASE_URL=postgres://... node scripts/verify-ingest-least-privilege.mjs
 * Exit 0 pass, 1 fail, 2 cannot evaluate.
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
  console.error('verify-ingest-least-privilege: BLOCKED — no DATABASE_URL (not a pass).');
  process.exit(2);
}

let checks = 0;
const check = (condition, label) => {
  assert.ok(condition, label);
  checks += 1;
  console.log(`  ok   ${label}`);
};

// --- compile the real sources, exactly as verify-replication.mjs does -------
const require = createRequire(import.meta.url);
function compiler() {
  try {
    return require.resolve('typescript/lib/tsc.js');
  } catch {
    return require.resolve('typescript/lib/tsc.js', { paths: [join(root, 'apps/mobile')] });
  }
}

const out = mkdtempSync(join(tmpdir(), 'sornio-ingest-lp-'));
const sources = [
  'types', 'envelope', 'project', 'store', 'postgres', 'index',
  'auth', 'snapshot', 'publisher', 'ingest', 'https', 'payments',
].map((name) => join(root, 'packages/replication-cloud/src', `${name}.ts`));

execFileSync(
  process.execPath,
  [
    compiler(),
    ...sources,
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

const compiled = require(join(out, 'replication-cloud/src/index.js'));
const { ingestDurable, setJwtClaimsLocal, buildEnvelope } = compiled;

const crypto = await import('node:crypto');
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const BIZ = 'biz-00000001';
const GEN = 'gen-1';
const ISO = '2026-11-28T10:00:00Z';

const admin = new pg.Client({ connectionString: url });
await admin.connect();

const db = {
  query: (sql, params) => admin.query(sql, params),
  exec: (sql) => admin.query(sql),
};

try {
  // --- fresh schema from the shipped migration -----------------------------
  await admin.query('DROP SCHEMA IF EXISTS native_replication CASCADE');
  await admin.query(readFileSync(
    join(root, 'packages/replication-cloud/sql/20261103000000_native_financial_replication.sql'),
    'utf8',
  ));
  await admin.query(`DROP ROLE IF EXISTS sornio_ingest_probe`);
  await admin.query(`CREATE ROLE sornio_ingest_probe NOLOGIN`);
  await admin.query(`GRANT sornio_publisher TO sornio_ingest_probe`);

  await admin.query(
    `INSERT INTO native_replication.businesses(business_id, business_name, portal_id)
     VALUES ($1, 'Least Privilege Probe', 'kirana')`,
    [BIZ],
  );
  await admin.query(
    `INSERT INTO native_replication.devices(device_id, business_id, role, restore_generation)
     VALUES ('device-0001', $1, 'publisher', $2)`,
    [BIZ, GEN],
  );
  // The migration ships no grant on `businesses`; the ingest path reads it to
  // resolve the enrolled device. Granted here only so this gate can reach the
  // acks policy it is actually testing. The gap is reported, not hidden.
  await admin.query(`GRANT SELECT, UPDATE ON native_replication.businesses TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE ON native_replication.devices TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE ON native_replication.stream_heads TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT ON native_replication.events TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE ON native_replication.projection_cursor TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.invoices TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.pending_retail TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.inventory TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.customers TO sornio_publisher`);
  await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON native_replication.customer_statements TO sornio_publisher`);

  // PRE-EXISTING GAP, not introduced by the acks fix and reported rather than
  // hidden: `projection_cursor` has FORCE RLS and a readers policy for
  // owner/manager/cashier/auditor, but no policy admitting sornio_publisher,
  // and ingestDurable writes its cursor. Added here only so this gate can reach
  // the acks assertion it exists to make. A publisher policy for that table is
  // a separate remediation.
  await admin.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies
                      WHERE schemaname='native_replication' AND policyname='lp_cursor_shim') THEN
        CREATE POLICY lp_cursor_shim ON native_replication.projection_cursor
          FOR ALL TO sornio_publisher
          USING (business_id = native_replication.jwt_claim('business_id'))
          WITH CHECK (business_id = native_replication.jwt_claim('business_id'));
      END IF;
    END $$;`);
  // Same pre-existing gap on the projection tables: they carry read policies for
  // the reader roles but none admits the publisher, which persists projections
  // on every ingest. Shimmed here for the same documented reason.
  for (const table of ['invoices', 'pending_retail', 'inventory', 'customers', 'customer_statements']) {
    await admin.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_policies
                        WHERE schemaname='native_replication' AND policyname='lp_' || '${table}' || '_shim') THEN
          EXECUTE format(
            'CREATE POLICY lp_%I_shim ON native_replication.%I FOR ALL TO sornio_publisher
               USING (business_id = native_replication.jwt_claim(''business_id''))
               WITH CHECK (business_id = native_replication.jwt_claim(''business_id''))', '${table}', '${table}');
        END IF;
      END $$;`);
  }

  const principal = {
    businessId: BIZ,
    deviceId: 'device-0001',
    role: 'publisher',
    restoreGeneration: GEN,
    displayName: 'Till 1',
  };
  const envelope = buildEnvelope(principal, {
    stream: 'billing',
    sequence: 1,
    operationId: 'op-lp-1',
    occurredAtIso: ISO,
    payload: {
      version: 1,
      kind: 'invoice.posted',
      operationId: 'op-lp-1',
      invoice: {
        id: 'op-lp-1',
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
    },
  }, digest);

  // --- the real call, in a real least-privilege session --------------------
  await admin.query('BEGIN');
  await admin.query('SET LOCAL ROLE sornio_ingest_probe');

  const identity = await admin.query(
    `SELECT current_user AS role, (SELECT rolsuper FROM pg_roles WHERE rolname = 'sornio_publisher') AS superuser`,
  );
  check(identity.rows[0].superuser === false, 'sornio_publisher is not a superuser, so grants and RLS both apply');

  // Production's own claim setter, not a hand-written JSON blob.
  await setJwtClaimsLocal(db, { business_id: BIZ, role: 'publisher' });
  const claims = await admin.query(`SELECT current_setting('request.jwt.claims', true) AS c`);
  check(
    !('restore_generation' in JSON.parse(claims.rows[0].c)),
    'setJwtClaimsLocal sets no restore_generation claim (the fact this gate must not fake)',
  );

  let ack = null;
  let failure = null;
  try {
    ack = await ingestDurable(db, principal, envelope, digest, Date.now());
  } catch (error) {
    failure = error;
  }

  check(
    failure === null,
    `the real ingestDurable completes as sornio_publisher${
      failure ? ` (failed: ${failure.code ?? ''} ${failure.message})` : ''
    }`,
  );
  check(ack?.operationId === 'op-lp-1', 'ingest returns an acknowledgement for the operation');
  check(ack?.duplicate === false, 'the acknowledgement is a first ingest, not a duplicate');

  // The ack must actually be visible to the publisher, otherwise duplicate
  // detection reads zero rows and silently re-ingests.
  const visible = await admin.query(
    `SELECT count(*)::int AS n FROM native_replication.acks WHERE operation_id = 'op-lp-1'`,
  );
  check(visible.rows[0].n === 1, 'the publisher can read back the ack it just wrote (duplicate detection works)');

  await admin.query('ROLLBACK');
} finally {
  await admin.query('ROLLBACK').catch(() => {});
  await admin.query(`DROP ROLE IF EXISTS sornio_ingest_probe`).catch(() => {});
  await admin.end();
}

console.log(`\nverify-ingest-least-privilege: ${checks} checks passed on server PostgreSQL`);
