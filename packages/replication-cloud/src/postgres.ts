import { requirePublisher, requireReader } from './auth';
import { parseEnvelope } from './envelope';
import { projectEvent } from './project';
import { CloudStore, tenantKey } from './store';
import { ReplicationError, STREAMS, type DeviceRole, type DigestFn, type IngestAck, type Principal, type StreamName } from './types';

export type SqlQueryResult<T> = { rows: T[] };

export type SqlDatabase = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<SqlQueryResult<T>>;
  exec(sql: string): Promise<unknown>;
};

export async function applyReplicationMigration(db: SqlDatabase, sql: string): Promise<void> {
  await db.exec(sql);
}

/** Transaction-scoped claims. Never session-sticky across pooled connections. */
export async function setJwtClaimsLocal(db: SqlDatabase, claims: { business_id: string; role: string }): Promise<void> {
  const json = JSON.stringify(claims).replace(/'/g, "''");
  await db.exec(`SELECT set_config('request.jwt.claims', '${json}', true)`);
}

export async function setJwtClaims(db: SqlDatabase, claims: { business_id: string; role: string }): Promise<void> {
  await setJwtClaimsLocal(db, claims);
}

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(text)) {
    return text.endsWith('Z') ? text : `${text.replace(/([+-]\d{2}:\d{2})$/, '')}Z`;
  }
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return new Date(0).toISOString();
  return new Date(parsed).toISOString();
}

function pgCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return '';
}

function asBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?(0|[1-9]\d*)$/.test(value)) return BigInt(value);
  return 0n;
}

type DeviceRow = {
  device_id: string;
  business_id: string;
  role: Principal['role'];
  restore_generation: string;
  revoked: boolean;
};

type BusinessRow = {
  business_id: string;
  business_name: string;
  portal_id: Principal['portalId'];
};

export async function enrollPrivileged(db: SqlDatabase, principal: Principal): Promise<void> {
  await db.query(
    `INSERT INTO native_replication.businesses (business_id, business_name, portal_id)
     VALUES ($1,$2,$3)
     ON CONFLICT (business_id) DO NOTHING`,
    [principal.businessId, principal.businessName, principal.portalId],
  );
  const existing = await db.query<DeviceRow>(
    `SELECT device_id, business_id, role, restore_generation, revoked
     FROM native_replication.devices WHERE device_id = $1`,
    [principal.deviceId],
  );
  if (existing.rows[0]) {
    const row = existing.rows[0];
    if (row.business_id !== principal.businessId) {
      throw new ReplicationError('WRONG_BUSINESS', 'Device is already enrolled to another business.');
    }
    if (row.revoked) throw new ReplicationError('REVOKED', 'A revoked device cannot re-enroll itself.');
    return;
  }
  await db.query(
    `INSERT INTO native_replication.devices (device_id, business_id, role, restore_generation, revoked)
     VALUES ($1,$2,$3,$4,$5)`,
    [principal.deviceId, principal.businessId, principal.role, principal.restoreGeneration, principal.revoked],
  );
}

export const enrollSql = enrollPrivileged;

export async function revokePrivileged(db: SqlDatabase, deviceId: string): Promise<void> {
  await db.query(`UPDATE native_replication.devices SET revoked = TRUE WHERE device_id = $1`, [deviceId]);
}

/** The `restore_generation` shape enforced by `native_replication.devices`. */
const GENERATION = /^[A-Za-z0-9_-]{1,128}$/;

/** SQLSTATE values raised when a statement loses a lock race. */
const RETRYABLE_CONFLICT = new Set(['40001', '40P01']);

export type RotateGenerationResult = {
  businessId: string;
  generation: string;
  previousGeneration: string;
  deviceId: string;
};

/**
 * Re-points the business's publisher to a new restore generation.
 *
 * A restore resets the publisher's sidecar, so the device replays its outbox
 * from sequence 1 under a new generation. That replay is only accepted once the
 * enrolled device row carries the new generation, which makes this the single
 * server-side step of a restore. It moves a *transport epoch*, never business
 * identity, so operation deduplication is deliberately unaffected: the same
 * operations replayed under the new generation are still recognised as
 * duplicates, and the first genuinely new operation is publishable instead of
 * being rejected as a gap.
 *
 * Paired with `enrollPrivileged` and `revokePrivileged`, and behind the same
 * privileged boundary: it requires direct database credentials, is not reachable
 * over the staging ingest HTTP route, and never takes a caller-supplied role or
 * generation from an envelope.
 *
 * Failure modes are explicit rather than silent:
 * * a malformed generation is refused before any statement runs (a malformed
 *   value could not be stored — the column has the same CHECK);
 * * an unknown business is `UNAUTHENTICATED`, matching enrollment;
 * * a business with no active (non-revoked) publisher is `FORBIDDEN`, so a
 *   restore cannot appear to succeed while nothing was re-pointed;
 * * a repeat of the current generation is refused with `CONFLICT` rather than
 *   accepted as a no-op, so a caller cannot believe a second restore happened.
 *
 * The returned `previousGeneration` lets the caller record the transition
 * without a second read. It is read back from the row the UPDATE actually
 * returned, not from an earlier SELECT, so a caller can never be told a stale
 * predecessor.
 *
 * ## Atomicity
 *
 * The existence check, the locks, the validation and the update are one
 * transaction, on the connection behind `db`. Without one, a `FOR UPDATE` lock
 * is released when its statement completes, so the row could change between the
 * read and the write and two concurrent restores could each report a transition
 * that did not happen.
 *
 * Lock order matches `ingestDurable` exactly — business row, then the publisher
 * device row — so a rotation and an ingest can never deadlock against each
 * other. `SqlDatabase` is a connection-scoped facade (`pg.Client` in the
 * harness, PGlite in-process), and this function issues every statement of the
 * transaction on the `db` it was handed: it never acquires a second connection.
 *
 * Concurrency outcomes are explicit rather than accidental:
 * * two restores racing for the same generation: the loser re-reads the row it
 *   was blocked on, sees the winner's generation already in force, and fails
 *   `CONFLICT` (its intended effect is already true — it did not rotate);
 * * two restores racing for different generations: the second waits, then
 *   reports the generation the first actually committed as its
 *   `previousGeneration`, because that value comes from `RETURNING`;
 * * a serialization or deadlock failure is retried a bounded number of times,
 *   then surfaces as `CONFLICT` rather than a raw driver error.
 */
export async function rotatePublisherGeneration(
  db: SqlDatabase,
  businessId: string,
  generation: string,
): Promise<RotateGenerationResult> {
  if (typeof generation !== 'string' || !GENERATION.test(generation)) {
    throw new ReplicationError(
      'INVALID_ENVELOPE',
      'Restore generation must be 1-128 characters of [A-Za-z0-9_-].',
    );
  }
  const MAX_ATTEMPTS = 3;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await rotateInTransaction(db, businessId, generation);
    } catch (error) {
      // pgCode is the module's existing SQLSTATE reader (used by ingestDurable).
      const state = pgCode(error);
      if (RETRYABLE_CONFLICT.has(state) && attempt < MAX_ATTEMPTS) continue;
      if (RETRYABLE_CONFLICT.has(state)) {
        throw new ReplicationError(
          'CONFLICT',
          'A concurrent restore held this business; the rotation was not applied.',
        );
      }
      throw error;
    }
  }
}

/**
 * The transaction body of {@link rotatePublisherGeneration}. Separated so the
 * retry wrapper cannot accidentally re-use a transaction that already rolled
 * back.
 */
async function rotateInTransaction(
  db: SqlDatabase,
  businessId: string,
  generation: string,
): Promise<RotateGenerationResult> {
  await db.exec('BEGIN');
  try {
    // Lock 1 — the business row, exactly as ingestDurable takes it first.
    const business = await db.query<{ business_id: string }>(
      `SELECT business_id FROM native_replication.businesses WHERE business_id = $1 FOR UPDATE`,
      [businessId],
    );
    if (!business.rows[0]) {
      throw new ReplicationError('UNAUTHENTICATED', 'This business is not enrolled.');
    }
    // Lock 2 — the active publisher device row.
    const publisher = await db.query<{ device_id: string; restore_generation: string }>(
      `SELECT device_id, restore_generation FROM native_replication.devices
       WHERE business_id = $1 AND role = 'publisher' AND revoked = FALSE
       FOR UPDATE`,
      [businessId],
    );
    const current = publisher.rows[0];
    if (!current) {
      throw new ReplicationError('FORBIDDEN', 'This business has no active publisher device.');
    }
    if (current.restore_generation === generation) {
      throw new ReplicationError('CONFLICT', 'The publisher is already on this restore generation.');
    }
    // Conditional update with RETURNING: the reported predecessor is the value
    // the database actually replaced, and a row that changed under us yields no
    // row rather than a fabricated success.
    const updated = await db.query<{ device_id: string; restore_generation: string }>(
      `UPDATE native_replication.devices
       SET restore_generation = $3
       WHERE business_id = $1 AND role = 'publisher' AND revoked = FALSE
         AND restore_generation = $2
       RETURNING device_id, restore_generation`,
      [businessId, current.restore_generation, generation],
    );
    if (!updated.rows[0]) {
      // The row is locked, so reaching this means it stopped being the active
      // publisher between the read and the write.
      throw new ReplicationError(
        'CONFLICT',
        'The publisher changed during the rotation; no transition was applied.',
      );
    }
    await db.exec('COMMIT');
    return {
      businessId,
      generation,
      previousGeneration: current.restore_generation,
      deviceId: updated.rows[0].device_id,
    };
  } catch (error) {
    try {
      await db.exec('ROLLBACK');
    } catch {
      // The transaction is already aborted; the original error is what matters.
    }
    throw error;
  }
}

export type HydrateFromPostgresOptions = {
  /**
   * The authenticated audience this hydration serves. This is not a
   * display preference: it decides which SQL statements run at all.
   *
   * - `cashier` selects the restricted projection (see
   *   `hydrateFromPostgres`): the `customers.phone` column, customer
   *   statement lines and raw event payloads are never selected, so
   *   restricted data cannot enter the resulting store even on a
   *   connection whose database role could have read it.
   * - Every other role, and an omitted role, selects the full
   *   projection. The full projection is the internal/persistence
   *   shape: `ingestDurable` rebuilds the store it projects onto and
   *   writes back, so it must retain `phone` and statements or
   *   `persistProjections` would erase them. Callers serving a reader
   *   must pass the reader's role; `snapshotFromPostgres` does.
   *   Under a real cashier database connection an accidental full
   *   hydration still fails closed with 42501, because the column
   *   grant withholds `phone` and no statement grant exists.
   */
  role?: DeviceRole;
};

/**
 * Rebuild a business's store from PostgreSQL.
 *
 * Field access by audience (hydration query, not snapshot filtering):
 *
 * | Data | publisher / owner / manager / auditor | cashier |
 * |---|---|---|
 * | business, devices, stream heads, cursor | full | full |
 * | invoices (posted rows under RLS) | full | full: counterparty, customer id, tenders and amounts are what the till and the activity feed operate on |
 * | pending retail, inventory | full | full |
 * | customers | `customer_id, name, phone, outstanding, credit limit, last activity` | `customer_id, name, outstanding, credit limit, last activity` — `phone` is not selected; the row's `phone` is `null` meaning *unknown to this audience*, not *absent* |
 * | customer statements | full | not selected (detailed per-customer ledger history is owner/manager/auditor data, and the cashier holds no grant for the table) |
 * | raw events / acks | full | not selected (a `customer.saved` event payload embeds `phone`, and the companion snapshot derives activity from invoices, never from the event log) |
 *
 * A restricted store is marked `customerDataRestricted` and
 * `persistProjections` refuses it, so the fields it never read can
 * never be written back as if they were empty.
 */
export async function hydrateFromPostgres(
  db: SqlDatabase,
  businessId: string,
  options: HydrateFromPostgresOptions = {},
): Promise<CloudStore> {
  const store = new CloudStore();
  const restricted = options.role === 'cashier';
  store.customerDataRestricted = restricted;
  const businesses = await db.query<BusinessRow>(
    `SELECT business_id, business_name, portal_id FROM native_replication.businesses WHERE business_id = $1`,
    [businessId],
  );
  const business = businesses.rows[0];
  if (business) store.registerBusiness(business.business_id, business.business_name, business.portal_id);
  const devices = await db.query<DeviceRow>(
    `SELECT device_id, business_id, role, restore_generation, revoked FROM native_replication.devices WHERE business_id = $1`,
    [businessId],
  );
  for (const row of devices.rows) {
    store.registerDevice({
      businessId: row.business_id,
      businessName: business?.business_name ?? row.business_id,
      portalId: business?.portal_id ?? 'general',
      deviceId: row.device_id,
      displayName: row.role,
      role: row.role,
      restoreGeneration: row.restore_generation,
      expiresAtMs: Date.now() + 3_600_000,
      revoked: row.revoked,
    });
  }
  const heads = await db.query<{ restore_generation: string; stream: StreamName; last_sequence: unknown }>(
    `SELECT restore_generation, stream, last_sequence FROM native_replication.stream_heads WHERE business_id = $1`,
    [businessId],
  );
  for (const row of heads.rows) {
    store.streamHead.set(store.headKey(businessId, row.restore_generation, row.stream), asBigInt(row.last_sequence));
  }
  const cursor = await db.query<{ cursor: string }>(
    `SELECT cursor FROM native_replication.projection_cursor WHERE business_id = $1`,
    [businessId],
  );
  if (cursor.rows[0]) store.cursorByBusiness.set(businessId, asBigInt(cursor.rows[0].cursor));
  // Restricted hydration does not select the raw event log at all. A
  // `customer.saved` envelope embeds the customer's phone in its payload,
  // so selecting `events.payload` for a cashier would bring the very
  // field the column grant withholds into this process, merely in a
  // different column. The companion snapshot and the till derive
  // activity from `invoices`; only the full (publisher/internal)
  // hydration needs the event log for dedup and projection rebuilds.
  // For a restricted store, an empty `events`/`byOperation` therefore
  // means "not hydrated for this audience", never "no events exist".
  if (!restricted) {
    const events = await db.query<{
      operation_id: string;
      payload_sha256: string;
      cursor: string | null;
      stream: StreamName;
      stream_sequence: unknown;
      restore_generation: string;
      event_type: string;
      payload: unknown;
      occurred_at: string;
      device_id: string;
    }>(
      `SELECT e.operation_id, e.payload_sha256, a.cursor, e.stream, e.stream_sequence, e.restore_generation,
              e.event_type, e.payload, e.occurred_at::text, e.device_id
       FROM native_replication.events e
       LEFT JOIN native_replication.acks a
         ON a.business_id = e.business_id AND a.restore_generation = e.restore_generation
        AND a.stream = e.stream AND a.operation_id = e.operation_id
       WHERE e.business_id = $1`,
      [businessId],
    );
    for (const row of events.rows) {
      const stored = {
        schemaVersion: 1 as const,
        businessId,
        deviceId: row.device_id,
        restoreGeneration: row.restore_generation,
        stream: row.stream,
        streamSequence: String(row.stream_sequence),
        operationId: row.operation_id,
        eventType: row.event_type,
        payload: row.payload,
        occurredAtIso: asIso(row.occurred_at),
        payloadSha256: row.payload_sha256,
        cursor: row.cursor ?? '0',
      };
      store.events.push(stored);
      store.byOperation.set(store.operationKey(businessId, row.stream, row.operation_id), stored);
    }
  }
  const invoices = await db.query<Record<string, unknown>>(
    `SELECT invoice_id, billing_operation_id, retail_operation_id, occurred_at::text, counterparty, customer_id,
            tender, total_paise, cash_paise, digital_paise, customer_credit_paise, allocation_status
     FROM native_replication.invoices WHERE business_id = $1`,
    [businessId],
  );
  for (const row of invoices.rows) {
    const invoiceId = String(row.invoice_id);
    store.invoices.set(tenantKey(businessId, invoiceId), {
      invoiceId,
      billingOperationId: String(row.billing_operation_id),
      retailOperationId: row.retail_operation_id == null ? null : String(row.retail_operation_id),
      occurredAtIso: asIso(row.occurred_at),
      counterparty: String(row.counterparty),
      customerId: row.customer_id == null ? null : String(row.customer_id),
      tender: row.tender as 'cash' | 'credit' | 'retail',
      totalPaise: asBigInt(row.total_paise),
      cashPaise: asBigInt(row.cash_paise),
      digitalPaise: asBigInt(row.digital_paise),
      customerCreditPaise: asBigInt(row.customer_credit_paise),
      allocation: row.allocation_status === 'posted' ? 'posted' : 'pending',
    });
  }
  const pending = await db.query<Record<string, unknown>>(
    `SELECT invoice_id, retail_operation_id, payload, payload_sha256, occurred_at::text
     FROM native_replication.pending_retail WHERE business_id = $1`,
    [businessId],
  );
  for (const row of pending.rows) {
    store.pendingRetail.set(tenantKey(businessId, String(row.invoice_id)), {
      retailOperationId: String(row.retail_operation_id),
      invoiceId: String(row.invoice_id),
      occurredAtIso: asIso(row.occurred_at),
      payloadSha256: String(row.payload_sha256),
      payments: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
    });
  }
  const inventory = await db.query<Record<string, unknown>>(
    `SELECT product_id, name, sku, quantity_milli, reorder_milli, updated_at::text
     FROM native_replication.inventory WHERE business_id = $1`,
    [businessId],
  );
  for (const row of inventory.rows) {
    store.inventory.set(tenantKey(businessId, String(row.product_id)), {
      productId: String(row.product_id),
      name: String(row.name),
      sku: String(row.sku),
      quantityMilli: asBigInt(row.quantity_milli),
      reorderMilli: asBigInt(row.reorder_milli),
      updatedAtIso: asIso(row.updated_at),
    });
  }
  // The customer projection is where the audience decides the SQL, not
  // the snapshot. A cashier's checkout work needs the customer's
  // identity, name, outstanding balance and credit limit; it never
  // needs the phone. The restricted statement therefore does not name
  // the `phone` column at all (the database independently refuses it:
  // the cashier's grant is column-scoped), and the resulting row's
  // `phone: null` means "not read for this audience".
  const customers = restricted
    ? await db.query<Record<string, unknown>>(
        `SELECT customer_id, name, outstanding_paise, credit_limit_paise, last_activity_at::text
         FROM native_replication.customers WHERE business_id = $1`,
        [businessId],
      )
    : await db.query<Record<string, unknown>>(
        `SELECT customer_id, name, phone, outstanding_paise, credit_limit_paise, last_activity_at::text
         FROM native_replication.customers WHERE business_id = $1`,
        [businessId],
      );
  for (const row of customers.rows) {
    store.customers.set(tenantKey(businessId, String(row.customer_id)), {
      customerId: String(row.customer_id),
      name: String(row.name),
      // A restricted row has no `phone` key at all (it was not
      // selected), so this is `null` by construction, not by filtering
      // a value that was read.
      phone: row.phone == null ? null : String(row.phone),
      outstandingPaise: asBigInt(row.outstanding_paise),
      creditLimitPaise: row.credit_limit_paise == null ? null : asBigInt(row.credit_limit_paise),
      lastActivityIso: row.last_activity_at == null ? null : asIso(row.last_activity_at),
    });
  }
  // Statement lines are the customer's detailed ledger history. A
  // cashier holds no grant on the table, so even attempting this
  // statement would fail the whole hydration; the restricted
  // projection does not run it. An empty `statements` map in a
  // restricted store means "not hydrated", not "no history exists".
  const statements = restricted
    ? { rows: [] as Record<string, unknown>[] }
    : await db.query<Record<string, unknown>>(
        `SELECT customer_id, line_id, occurred_at::text, narrative, amount_paise, direction
         FROM native_replication.customer_statements WHERE business_id = $1`,
        [businessId],
      );
  for (const row of statements.rows) {
    const key = tenantKey(businessId, String(row.customer_id));
    const lines = store.statements.get(key) ?? [];
    lines.push({
      id: String(row.line_id),
      occurredAtIso: asIso(row.occurred_at),
      narrative: String(row.narrative),
      amountPaise: asBigInt(row.amount_paise),
      direction: row.direction === 'credit' ? 'credit' : 'debit',
    });
    store.statements.set(key, lines);
  }
  return store;
}

async function persistProjections(db: SqlDatabase, businessId: string, store: CloudStore): Promise<void> {
  // A restricted store never read `customers.phone`, statement lines or
  // event payloads. Writing it back would persist those unknowns as
  // erasures (the customer upsert below writes `phone` unconditionally
  // and statements are deleted and re-inserted), so refuse rather than
  // let a reader-shaped store become a destructive writer by accident.
  if (store.customerDataRestricted) {
    throw new ReplicationError(
      'FORBIDDEN',
      'A restricted (cashier) hydration must not be persisted: it never read the restricted customer fields.',
    );
  }
  const prefix = `${businessId}|`;
  for (const [key, invoice] of store.invoices) {
    if (!key.startsWith(prefix)) continue;
    await db.query(
      `INSERT INTO native_replication.invoices (
         business_id, invoice_id, billing_operation_id, retail_operation_id, occurred_at,
         counterparty, customer_id, tender, total_paise, cash_paise, digital_paise,
         customer_credit_paise, allocation_status
       ) VALUES ($1,$2,$3,$4,$5::timestamptz,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (business_id, invoice_id) DO UPDATE SET
         retail_operation_id = EXCLUDED.retail_operation_id,
         cash_paise = EXCLUDED.cash_paise,
         digital_paise = EXCLUDED.digital_paise,
         customer_credit_paise = EXCLUDED.customer_credit_paise,
         allocation_status = EXCLUDED.allocation_status,
         counterparty = EXCLUDED.counterparty`,
      [
        businessId,
        invoice.invoiceId,
        invoice.billingOperationId,
        invoice.retailOperationId,
        invoice.occurredAtIso,
        invoice.counterparty,
        invoice.customerId,
        invoice.tender,
        invoice.totalPaise.toString(),
        invoice.cashPaise.toString(),
        invoice.digitalPaise.toString(),
        invoice.customerCreditPaise.toString(),
        invoice.allocation,
      ],
    );
  }
  await db.query(`DELETE FROM native_replication.pending_retail WHERE business_id = $1`, [businessId]);
  for (const [key, pending] of store.pendingRetail) {
    if (!key.startsWith(prefix)) continue;
    await db.query(
      `INSERT INTO native_replication.pending_retail (
         business_id, invoice_id, retail_operation_id, payload, payload_sha256, occurred_at
       ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::timestamptz)`,
      [businessId, pending.invoiceId, pending.retailOperationId, JSON.stringify(pending.payments), pending.payloadSha256, pending.occurredAtIso],
    );
  }
  for (const [key, item] of store.inventory) {
    if (!key.startsWith(prefix)) continue;
    await db.query(
      `INSERT INTO native_replication.inventory (
         business_id, product_id, name, sku, quantity_milli, reorder_milli, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz)
       ON CONFLICT (business_id, product_id) DO UPDATE SET
         name = EXCLUDED.name, sku = EXCLUDED.sku, quantity_milli = EXCLUDED.quantity_milli,
         reorder_milli = EXCLUDED.reorder_milli, updated_at = EXCLUDED.updated_at`,
      [businessId, item.productId, item.name, item.sku, item.quantityMilli.toString(), item.reorderMilli.toString(), item.updatedAtIso],
    );
  }
  for (const [key, customer] of store.customers) {
    if (!key.startsWith(prefix)) continue;
    await db.query(
      `INSERT INTO native_replication.customers (
         business_id, customer_id, name, phone, outstanding_paise, credit_limit_paise, last_activity_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz)
       ON CONFLICT (business_id, customer_id) DO UPDATE SET
         name = EXCLUDED.name, phone = EXCLUDED.phone, outstanding_paise = EXCLUDED.outstanding_paise,
         credit_limit_paise = EXCLUDED.credit_limit_paise, last_activity_at = EXCLUDED.last_activity_at`,
      [
        businessId,
        customer.customerId,
        customer.name,
        customer.phone,
        customer.outstandingPaise.toString(),
        customer.creditLimitPaise == null ? null : customer.creditLimitPaise.toString(),
        customer.lastActivityIso,
      ],
    );
  }
  await db.query(`DELETE FROM native_replication.customer_statements WHERE business_id = $1`, [businessId]);
  for (const [key, lines] of store.statements) {
    if (!key.startsWith(prefix)) continue;
    const customerId = key.slice(prefix.length);
    for (const line of lines) {
      await db.query(
        `INSERT INTO native_replication.customer_statements (
           business_id, customer_id, line_id, occurred_at, narrative, amount_paise, direction
         ) VALUES ($1,$2,$3,$4::timestamptz,$5,$6,$7)`,
        [businessId, customerId, line.id, line.occurredAtIso, line.narrative, line.amountPaise.toString(), line.direction],
      );
    }
  }
}

export async function ingestDurable(
  db: SqlDatabase,
  presented: Principal,
  raw: unknown,
  digest: DigestFn,
  nowMs: number,
): Promise<IngestAck> {
  try {
    return await ingestDurableAttempt(db, presented, raw, digest, nowMs);
  } catch (error) {
    const code = pgCode(error);
    if (code === '23505' || code === '40P01') {
      return ingestDurableAttempt(db, presented, raw, digest, nowMs);
    }
    throw error;
  }
}

async function ingestDurableAttempt(
  db: SqlDatabase,
  presented: Principal,
  raw: unknown,
  digest: DigestFn,
  nowMs: number,
): Promise<IngestAck> {
  await db.exec('BEGIN');
  try {
    const locked = await db.query<{ business_id: string }>(
      `SELECT business_id FROM native_replication.businesses WHERE business_id = $1 FOR UPDATE`,
      [presented.businessId],
    );
    if (!locked.rows[0]) throw new ReplicationError('UNAUTHENTICATED', 'This business is not enrolled.');
    const device = await db.query<DeviceRow>(
      `SELECT device_id, business_id, role, restore_generation, revoked
       FROM native_replication.devices WHERE device_id = $1 FOR UPDATE`,
      [presented.deviceId],
    );
    const enrolled = device.rows[0];
    if (!enrolled) throw new ReplicationError('UNAUTHENTICATED', 'This device is not enrolled.');
    const business = await db.query<BusinessRow>(
      `SELECT business_id, business_name, portal_id FROM native_replication.businesses WHERE business_id = $1`,
      [enrolled.business_id],
    );
    const store = new CloudStore();
    if (business.rows[0]) {
      store.registerBusiness(business.rows[0].business_id, business.rows[0].business_name, business.rows[0].portal_id);
    }
    store.registerDevice({
      businessId: enrolled.business_id,
      businessName: business.rows[0]?.business_name ?? presented.businessName,
      portalId: business.rows[0]?.portal_id ?? presented.portalId,
      deviceId: enrolled.device_id,
      displayName: presented.displayName,
      role: enrolled.role,
      restoreGeneration: enrolled.restore_generation,
      expiresAtMs: presented.expiresAtMs,
      revoked: enrolled.revoked,
    });
    const publisher = requirePublisher(store, presented, nowMs);
    const envelope = parseEnvelope(raw, digest);
    if (envelope.businessId !== publisher.businessId || envelope.deviceId !== publisher.deviceId) {
      throw new ReplicationError('WRONG_BUSINESS', 'Envelope identity does not match the enrolled publisher.');
    }
    if (envelope.restoreGeneration !== publisher.restoreGeneration) {
      throw new ReplicationError('STALE_GENERATION', 'Restore generation does not match the enrolled publisher.');
    }
    // Operation identity is business-scoped and generation-independent, so the
    // duplicate lookup deliberately omits restore_generation. A restore replays
    // the snapshot's outbox under a new generation; without this, those rows
    // would be treated as new events and re-projected, double-counting credit
    // deltas (bumpCustomer applies a delta rather than recomputing a balance).
    // The original event is authoritative; acks stay per-generation bookkeeping.
    const existing = await db.query<{ payload_sha256: string; cursor: string | null }>(
      `SELECT e.payload_sha256, a.cursor
       FROM native_replication.events e
       LEFT JOIN native_replication.acks a
         ON a.business_id = e.business_id AND a.restore_generation = e.restore_generation
        AND a.stream = e.stream AND a.operation_id = e.operation_id
       WHERE e.business_id = $1 AND e.stream = $2 AND e.operation_id = $3
       ORDER BY e.event_pk ASC
       LIMIT 1`,
      [publisher.businessId, envelope.stream, envelope.operationId],
    );
    if (existing.rows[0]) {
      if (existing.rows[0].payload_sha256 !== envelope.payloadSha256) {
        throw new ReplicationError('CONFLICT', 'Operation identity was reused with a different payload.');
      }
      if (!existing.rows[0].cursor) {
        throw new ReplicationError('CONFLICT', 'Event exists without a durable ack; ingest is incomplete.');
      }
      const cursor = existing.rows[0].cursor;
      // Advance THIS generation's head when the replay is the next expected
      // sequence, so the first new operation after a restore is not rejected as
      // a gap. A retry of an already-seen sequence leaves the head untouched.
      await db.query(
        `INSERT INTO native_replication.stream_heads (business_id, restore_generation, stream, last_sequence)
         VALUES ($1,$2,$3,0)
         ON CONFLICT (business_id, restore_generation, stream) DO NOTHING`,
        [publisher.businessId, publisher.restoreGeneration, envelope.stream],
      );
      const dupHead = await db.query<{ last_sequence: unknown }>(
        `SELECT last_sequence FROM native_replication.stream_heads
         WHERE business_id = $1 AND restore_generation = $2 AND stream = $3
         FOR UPDATE`,
        [publisher.businessId, publisher.restoreGeneration, envelope.stream],
      );
      const dupLast = asBigInt(dupHead.rows[0]?.last_sequence ?? 0);
      const dupSequence = BigInt(envelope.streamSequence);
      if (dupSequence === dupLast + 1n) {
        await db.query(
          `UPDATE native_replication.stream_heads SET last_sequence = $4
           WHERE business_id = $1 AND restore_generation = $2 AND stream = $3`,
          [publisher.businessId, publisher.restoreGeneration, envelope.stream, dupSequence.toString()],
        );
      }
      // Record the duplicate against the current generation too, so this
      // publisher's ack history is complete. The cursor is business-scoped.
      await db.query(
        `INSERT INTO native_replication.acks (business_id, restore_generation, stream, operation_id, cursor)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (business_id, restore_generation, stream, operation_id) DO NOTHING`,
        [publisher.businessId, publisher.restoreGeneration, envelope.stream, envelope.operationId, cursor],
      );
      await db.exec('COMMIT');
      return { operationId: envelope.operationId, cursor, duplicate: true };
    }
    await db.query(
      `INSERT INTO native_replication.stream_heads (business_id, restore_generation, stream, last_sequence)
       VALUES ($1,$2,$3,0)
       ON CONFLICT (business_id, restore_generation, stream) DO NOTHING`,
      [publisher.businessId, publisher.restoreGeneration, envelope.stream],
    );
    const head = await db.query<{ last_sequence: unknown }>(
      `SELECT last_sequence FROM native_replication.stream_heads
       WHERE business_id = $1 AND restore_generation = $2 AND stream = $3
       FOR UPDATE`,
      [publisher.businessId, publisher.restoreGeneration, envelope.stream],
    );
    const last = asBigInt(head.rows[0]?.last_sequence ?? 0);
    const sequence = BigInt(envelope.streamSequence);
    if (sequence !== last + 1n) {
      if (sequence <= last) throw new ReplicationError('DUPLICATE_SEQUENCE', 'Stream sequence already committed.');
      throw new ReplicationError('GAP', 'Stream sequence skipped a gap.');
    }
    // Ingest is the internal persistence path: it projects onto this
    // store and writes it back, so it explicitly takes the full
    // projection (phone and statements included) under the publisher's
    // own grants. Never a restricted reader projection.
    const working = await hydrateFromPostgres(db, publisher.businessId, { role: publisher.role });
    working.registerDevice(publisher);
    const cursor = working.nextCursor(publisher.businessId);
    projectEvent(working, envelope);
    await db.query(
      `INSERT INTO native_replication.events (
         business_id, device_id, restore_generation, stream, stream_sequence,
         operation_id, event_type, payload, payload_sha256, occurred_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::timestamptz)`,
      [
        envelope.businessId,
        envelope.deviceId,
        envelope.restoreGeneration,
        envelope.stream,
        envelope.streamSequence,
        envelope.operationId,
        envelope.eventType,
        JSON.stringify(envelope.payload),
        envelope.payloadSha256,
        envelope.occurredAtIso,
      ],
    );
    await db.query(
      `UPDATE native_replication.stream_heads SET last_sequence = $4
       WHERE business_id = $1 AND restore_generation = $2 AND stream = $3`,
      [publisher.businessId, publisher.restoreGeneration, envelope.stream, envelope.streamSequence],
    );
    await db.query(
      `INSERT INTO native_replication.projection_cursor (business_id, restore_generation, cursor, updated_at)
       VALUES ($1,$2,$3, now())
       ON CONFLICT (business_id) DO UPDATE SET cursor = EXCLUDED.cursor, restore_generation = EXCLUDED.restore_generation, updated_at = now()`,
      [publisher.businessId, publisher.restoreGeneration, cursor],
    );
    await persistProjections(db, publisher.businessId, working);
    await db.query(
      `INSERT INTO native_replication.acks (business_id, restore_generation, stream, operation_id, cursor)
       VALUES ($1,$2,$3,$4,$5)`,
      [publisher.businessId, publisher.restoreGeneration, envelope.stream, envelope.operationId, cursor],
    );
    await db.exec('COMMIT');
    return { operationId: envelope.operationId, cursor, duplicate: false };
  } catch (error) {
    try {
      await db.exec('ROLLBACK');
    } catch {
      // already aborted
    }
    throw error;
  }
}

/** @deprecated Hydrating ingest. Prefer ingestDurable. */
export async function ingestEnvelopeSql(
  db: SqlDatabase,
  _store: CloudStore,
  principal: Principal,
  raw: unknown,
  digest: DigestFn,
  nowMs: number,
): Promise<IngestAck> {
  return ingestDurable(db, principal, raw, digest, nowMs);
}

export async function snapshotFromPostgres(
  db: SqlDatabase,
  principal: Principal,
  nowIso: string,
  nowMs: number,
  build: (store: CloudStore, principal: Principal, nowIso: string, nowMs: number) => unknown,
): Promise<unknown> {
  // The reader's own authenticated role decides the hydration
  // projection before any customer data is read, so a cashier's
  // snapshot is built from a store the restricted fields never
  // entered — the withholding is in the SQL, not in a later filter.
  const store = await hydrateFromPostgres(db, principal.businessId, { role: principal.role });
  requireReader(store, principal, nowMs);
  return build(store, principal, nowIso, nowMs);
}

export { STREAMS };
