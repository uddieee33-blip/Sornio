import { createHash } from 'node:crypto';
import { nativeCredentialDigest } from './credential';
import type { NativeRestoreEvidence } from './native-restore-evidence';
import { requireProjectionGeneration, requirePublisher, requireReader } from './auth';
import { parseEnvelope, requireExactReplay } from './envelope';
import { projectEvent, type ProjectionDelta } from './project';
import { prepareRestoreCandidate, restoreProjectionDigest, verifyPreparedRestoreCandidate, type RestoreCheckpoint, type RestoreEvidence, type RestoreManifest, type RestorePreflight } from './restore';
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
  // Bound parameter, not string interpolation: the claims are tenant data and a
  // quote in an id must never be able to end the SQL literal it sits in.
  await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
}

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) throw new ReplicationError('CONFLICT', 'Stored event timestamp is invalid.');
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
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?(0|[1-9]\d*)$/.test(value)) return BigInt(value);
  throw new ReplicationError('CONFLICT', 'Stored replication integer is invalid.');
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

export async function revokePrivileged(db: SqlDatabase, deviceId: string): Promise<void> {
  await db.query(`UPDATE native_replication.devices SET revoked = TRUE WHERE device_id = $1`, [deviceId]);
}

export async function hydrateFromPostgres(db: SqlDatabase, businessId: string, options?: { role?: DeviceRole; includeHistory?: boolean }): Promise<CloudStore> {
  const store = new CloudStore();
  const restricted = options?.role === 'cashier';
  const canReadPendingRetail = !options?.role || options.role === 'owner' || options.role === 'auditor';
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
  const cursor = await db.query<{ cursor: string; restore_generation: string }>(
    `SELECT cursor, restore_generation FROM native_replication.projection_cursor WHERE business_id = $1`,
    [businessId],
  );
  if (cursor.rows[0]) {
    store.cursorByBusiness.set(businessId, asBigInt(cursor.rows[0].cursor));
    store.projectionGenerationByBusiness.set(businessId, cursor.rows[0].restore_generation);
  }
  if (!restricted && options?.includeHistory !== false) {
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
      store.byOperation.set(store.operationKey(stored), stored);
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
  if (canReadPendingRetail) {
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
  if (!restricted) {
    const customers = await db.query<Record<string, unknown>>(
      `SELECT customer_id, name, phone, outstanding_paise, credit_limit_paise, last_activity_at::text
       FROM native_replication.customers WHERE business_id = $1`,
      [businessId],
    );
    for (const row of customers.rows) {
      store.customers.set(tenantKey(businessId, String(row.customer_id)), {
        customerId: String(row.customer_id),
        name: String(row.name),
        phone: row.phone == null ? null : String(row.phone),
        outstandingPaise: asBigInt(row.outstanding_paise),
        creditLimitPaise: row.credit_limit_paise == null ? null : asBigInt(row.credit_limit_paise),
        lastActivityIso: row.last_activity_at == null ? null : asIso(row.last_activity_at),
      });
    }
    const statements = await db.query<Record<string, unknown>>(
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
  }
  return store;
}

async function persistProjections(db: SqlDatabase, businessId: string, delta: ProjectionDelta): Promise<void> {
  const { invoice, customer, statement, pendingRetail } = delta;
  if (invoice) {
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
  if (pendingRetail?.kind === 'remove') {
    await db.query(`DELETE FROM native_replication.pending_retail WHERE business_id = $1 AND invoice_id = $2`, [businessId, pendingRetail.invoiceId]);
  } else if (pendingRetail?.kind === 'upsert') {
    const pending = pendingRetail.row;
    await db.query(
      `INSERT INTO native_replication.pending_retail (
         business_id, invoice_id, retail_operation_id, payload, payload_sha256, occurred_at
       ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::timestamptz)
       ON CONFLICT (business_id, invoice_id) DO UPDATE SET
         retail_operation_id = EXCLUDED.retail_operation_id, payload = EXCLUDED.payload,
         payload_sha256 = EXCLUDED.payload_sha256, occurred_at = EXCLUDED.occurred_at`,
      [businessId, pending.invoiceId, pending.retailOperationId, JSON.stringify(pending.payments), pending.payloadSha256, pending.occurredAtIso],
    );
  }
  for (const item of delta.inventory ?? []) {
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
  if (customer) {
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
  if (statement) {
    const { customerId, line } = statement;
    await db.query(
      `INSERT INTO native_replication.customer_statements (
         business_id, customer_id, line_id, occurred_at, narrative, amount_paise, direction
       ) VALUES ($1,$2,$3,$4::timestamptz,$5,$6,$7)`,
      [businessId, customerId, line.id, line.occurredAtIso, line.narrative, line.amountPaise.toString(), line.direction],
    );
  }
}

export async function ingestDurable(
  db: SqlDatabase,
  presented: Principal,
  raw: unknown,
  digest: DigestFn,
  nowMs: number,
): Promise<IngestAck> {
  return ingestAuthorized(db, async () => presented, raw, digest, nowMs);
}

type PublisherAdmission = () => Promise<Principal>;

async function ingestAuthorized(db: SqlDatabase, authorize: PublisherAdmission, raw: unknown, digest: DigestFn, nowMs: number): Promise<IngestAck> {
  try {
    return await ingestDurableAttempt(db, authorize, raw, digest, nowMs);
  } catch (error) {
    const code = pgCode(error);
    if (code === '23505' || code === '40P01') {
      return ingestDurableAttempt(db, authorize, raw, digest, nowMs);
    }
    throw error;
  }
}

/**
 * Staged server boundary: use a dedicated transaction-pinned SQL connection.
 * The resolver acquires the hosted and native business locks before returning
 * a principal; admission is repeated on each transaction retry.
 * No HTTP endpoint or runtime role/grant is enabled by this helper.
 */
export async function ingestCredentialBound(
  db: SqlDatabase,
  token: unknown,
  raw: unknown,
  nowMs: number = Date.now(),
): Promise<IngestAck> {
  const hash = nativeCredentialDigest(token);
  const denied = () => new ReplicationError('UNAUTHENTICATED', 'Publisher credential could not be verified.');
  if (!hash || !raw || typeof raw !== 'object') throw denied();
  const { businessId, deviceId, restoreGeneration } = raw as Partial<Record<keyof Principal, unknown>>;
  const id = /^[A-Za-z0-9_-]{8,80}$/;
  if (typeof businessId !== 'string' || !id.test(businessId) ||
      typeof deviceId !== 'string' || !id.test(deviceId) ||
      typeof restoreGeneration !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(restoreGeneration)) throw denied();
  try {
    return await ingestAuthorized(db, async () => {
      const result = await db.query<{ result: Principal | null }>(
        'SELECT sornio_api.resolve_native_publisher($1,$2,$3,$4) AS result',
        [hash, businessId, deviceId, restoreGeneration],
      );
      const principal = result.rows[0]?.result;
      if (result.rows.length !== 1 || !principal || principal.businessId !== businessId ||
          principal.deviceId !== deviceId || principal.restoreGeneration !== restoreGeneration ||
          principal.role !== 'publisher' || principal.revoked !== false ||
          !Number.isSafeInteger(principal.expiresAtMs) || principal.expiresAtMs <= nowMs) throw denied();
      return principal;
    }, raw, value => createHash('sha256').update(value).digest('hex'), nowMs);
  } catch (error) {
    if (error instanceof ReplicationError) throw error;
    if (pgCode(error) === '42501') throw denied();
    // Database errors can contain query parameters; never forward them to a caller.
    throw new Error('Publisher replication temporarily unavailable.');
  }
}

async function ingestDurableAttempt(
  db: SqlDatabase,
  authorize: PublisherAdmission,
  raw: unknown,
  digest: DigestFn,
  nowMs: number,
): Promise<IngestAck> {
  await db.exec('BEGIN');
  try {
    const presented = await authorize();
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
    const projection = await db.query<{ restore_generation: string }>(
      `SELECT restore_generation FROM native_replication.projection_cursor WHERE business_id = $1`,
      [publisher.businessId],
    );
    requireProjectionGeneration(projection.rows[0]?.restore_generation, publisher.restoreGeneration);
    const existing = await db.query<{
      payload_sha256: string; cursor: string | null; device_id: string;
      stream_sequence: string; event_type: string; occurred_at: unknown;
    }>(
      `SELECT e.payload_sha256, a.cursor, e.device_id, e.stream_sequence::text, e.event_type, e.occurred_at
       FROM native_replication.events e
       LEFT JOIN native_replication.acks a
         ON a.business_id = e.business_id AND a.restore_generation = e.restore_generation
        AND a.stream = e.stream AND a.operation_id = e.operation_id
       WHERE e.business_id = $1 AND e.restore_generation = $2 AND e.stream = $3 AND e.operation_id = $4`,
      [publisher.businessId, publisher.restoreGeneration, envelope.stream, envelope.operationId],
    );
    if (existing.rows[0]) {
      const prior = existing.rows[0];
      requireExactReplay({
        deviceId: prior.device_id,
        streamSequence: prior.stream_sequence,
        eventType: prior.event_type,
        occurredAtIso: asIso(prior.occurred_at),
        payloadSha256: prior.payload_sha256,
      }, envelope);
      if (!existing.rows[0].cursor) {
        throw new ReplicationError('CONFLICT', 'Event exists without a durable ack; ingest is incomplete.');
      }
      await db.exec('COMMIT');
      return { operationId: envelope.operationId, cursor: existing.rows[0].cursor, duplicate: true };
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
    const working = await hydrateFromPostgres(db, publisher.businessId, { includeHistory: false });
    working.registerDevice(publisher);
    const cursor = working.nextCursor(publisher.businessId);
    const delta = projectEvent(working, envelope);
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
    await persistProjections(db, publisher.businessId, delta);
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

/** A direct connection or exclusive checked-out lease, never a pool. The
 * transaction status must come from that same connection, without a query. */
export type SnapshotConnection = SqlDatabase & { isInTransaction(): boolean };

/** Own the transaction: a caller's READ COMMITTED transaction cannot pin a snapshot. */
export async function snapshotFromPostgres<T>(
  db: SnapshotConnection,
  principal: Principal,
  nowIso: string,
  nowMs: number,
  build: (store: CloudStore, principal: Principal, nowIso: string, nowMs: number) => T,
  prepare?: (transaction: SqlDatabase) => Promise<void>,
): Promise<T> {
  if (db.isInTransaction()) throw new Error('A companion snapshot requires an idle, exclusively leased connection.');
  const reader = { ...principal };
  await db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  let store: CloudStore;
  try {
    // Trusted adapters may set transaction-local claims/role here. All device,
    // cursor, and projection reads share one MVCC snapshot, with no journal IO.
    await prepare?.(db);
    store = await hydrateFromPostgres(db, reader.businessId, { role: reader.role, includeHistory: false });
    requireReader(store, reader, nowMs);
    await db.exec('COMMIT');
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
  return build(store, reader, nowIso, nowMs);
}

export { STREAMS };

/** Administrative, read-only staged preflight; not an authorization to
 * publish. A later cutover must independently verify evidence and recheck the
 * checkpoint under a write lock. Always use a transaction-pinned connection. */
export async function preflightRestoreFromPostgres(
  db: SqlDatabase, manifest: RestoreManifest, evidence: RestoreEvidence, trustedNativeSource?: NativeRestoreEvidence,
): Promise<RestorePreflight> {
  // Parse and bind the candidate once before I/O. The verifier sees the
  // exact same values even if callers reuse their original objects.
  const candidate = prepareRestoreCandidate(manifest);
  if (candidate.digest !== evidence?.manifestDigest) {
    throw new ReplicationError('CONFLICT', 'Restore manifest differs from independently verified evidence.');
  }
  const expected = { manifestDigest: evidence.manifestDigest, projectionDigest: evidence.projectionDigest };
  const nativeSource = structuredClone(trustedNativeSource);
  const { businessId, fromGeneration, baseCursor, events: candidateEvents } = candidate;
  await db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    const cursor = await db.query<{ cursor: string; restore_generation: string }>(
      'SELECT cursor, restore_generation FROM native_replication.projection_cursor WHERE business_id=$1', [businessId],
    );
    if (cursor.rows.length !== 1 || cursor.rows[0].cursor !== baseCursor || cursor.rows[0].restore_generation !== fromGeneration) {
      throw new ReplicationError('CONFLICT', 'Restore checkpoint changed or is not enrolled.');
    }
    const acks = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM (SELECT 1 FROM native_replication.acks
       WHERE business_id=$1 AND restore_generation=$2 LIMIT $3) AS bounded_acks`,
      [businessId, fromGeneration, candidateEvents.length + 1],
    );
    if (candidateEvents.length === 0 || acks.rows[0]?.count !== candidateEvents.length) {
      throw new ReplicationError('CONFLICT', 'Restore requires exactly the acknowledged history; pending events are not proven.');
    }
    // Compare JSONB where it is stored. Reading it back through JSON.parse
    // can erase numeric differences; it also needlessly transfers the raw history.
    const events = await db.query<Omit<RestoreCheckpoint['events'][number], 'payload'> & { payloadMatches: boolean }>(
      `WITH history AS MATERIALIZED (
         SELECT e.stream, e.stream_sequence::text AS "streamSequence", e.operation_id AS "operationId",
                e.device_id AS "deviceId", e.event_type AS "eventType", e.occurred_at::text AS "occurredAtIso",
                e.payload_sha256 AS "payloadSha256", e.payload, a.cursor
         FROM native_replication.events e LEFT JOIN native_replication.acks a
           ON a.business_id=e.business_id AND a.restore_generation=e.restore_generation
          AND a.stream=e.stream AND a.operation_id=e.operation_id
         WHERE e.business_id=$1 AND e.restore_generation=$2 LIMIT $3
       )
       SELECT "streamSequence", "operationId", "deviceId", "eventType", "occurredAtIso", "payloadSha256", stream, cursor,
              COALESCE(payload = ($4::jsonb -> CASE WHEN cursor ~ '^[1-9][0-9]{0,4}$' THEN cursor::int - 1 END), false) AS "payloadMatches"
       FROM history ORDER BY length(cursor) NULLS LAST, cursor COLLATE "C"`,
      [businessId, fromGeneration, candidateEvents.length + 1, JSON.stringify(candidateEvents.map(event => event.payload))],
    );
    const projection = await hydrateFromPostgres(db, businessId, { includeHistory: false });
    const heads = Object.fromEntries(STREAMS.map(stream => [
      stream, (projection.streamHead.get(projection.headKey(businessId, fromGeneration, stream)) ?? 0n).toString(),
    ])) as RestoreCheckpoint['heads'];
    const result = verifyPreparedRestoreCandidate(candidate, {
      businessId, generation: fromGeneration, cursor: baseCursor,
      heads, events: events.rows, projectionDigest: restoreProjectionDigest(projection, businessId),
    }, expected, row => row.payloadMatches === true, nativeSource);
    await db.exec('COMMIT');
    return result;
  } catch (error) {
    try { await db.exec('ROLLBACK'); } catch { /* already aborted */ }
    if (error instanceof ReplicationError) throw error;
    throw new Error('Restore preflight temporarily unavailable.');
  }
}
