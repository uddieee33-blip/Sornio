import { createHash } from 'node:crypto';
import type { CloudStore } from './store';
import { ReplicationError, STREAMS, type Envelope } from './types';

export type NativeRestoreEvidence = {
  version: 1;
  businessId: string;
  restoreGeneration: string;
  orderAuthority: 'per-stream-only';
  heads: readonly [string, string, string, string];
  eventCount: number;
  outboxDigest: string;
  factCount: number;
  factsDigest: string;
};

const SHA = /^[a-f0-9]{64}$/;
const MAX = 10_000;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

function conflict(): never {
  throw new ReplicationError('CONFLICT', 'Restore candidate differs from native source evidence.');
}

const frame = (hash: ReturnType<typeof createHash>, fields: readonly string[]) =>
  hash.update(JSON.stringify(fields) + '\n');

/**
 * Match the versioned native read transaction's outbox digest and financial
 * facts. Per-stream completeness is not global causal order, and these
 * financial facts do not represent the full projection or authenticate a
 * publisher. Caller must obtain source evidence through a trusted path.
 */
export function verifyNativeSource(
  source: NativeRestoreEvidence, businessId: string, generation: string, events: readonly Envelope[],
  rebuilt: CloudStore,
): void {
  if (!source || source.version !== 1 || source.businessId !== businessId || source.restoreGeneration !== generation ||
      source.orderAuthority !== 'per-stream-only' || !Array.isArray(source.heads) || source.heads.length !== STREAMS.length ||
      !Number.isSafeInteger(source.eventCount) || source.eventCount !== events.length || events.length > MAX ||
      !Number.isSafeInteger(source.factCount) || source.factCount < 0 || source.factCount > MAX ||
      typeof source.outboxDigest !== 'string' || !SHA.test(source.outboxDigest) ||
      typeof source.factsDigest !== 'string' || !SHA.test(source.factsDigest) || rebuilt.customerDataRestricted) conflict();

  const outbox = createHash('sha256');
  frame(outbox, ['sornio-native-outbox-v1', businessId, generation]);
  for (const [index, stream] of STREAMS.entries()) {
    const rows = events.filter(event => event.stream === stream);
    if (source.heads[index] !== String(rows.length)) conflict();
    for (const [i, event] of rows.entries()) {
      if (event.businessId !== businessId || event.restoreGeneration !== generation || event.streamSequence !== String(i + 1)) conflict();
      frame(outbox, [stream, event.streamSequence, event.operationId, event.eventType, event.occurredAtIso, event.payloadSha256]);
    }
  }
  if (outbox.digest('hex') !== source.outboxDigest) conflict();

  // Exactly the independent native SQL query's scalar business facts.
  // No names, phone numbers, payment references, or raw outbox payload text.
  const prefix = businessId + '|';
  const rows: string[][] = [];
  for (const [key, row] of rebuilt.customers) {
    if (key.startsWith(prefix)) rows.push(['customer', row.customerId, row.outstandingPaise.toString()]);
  }
  for (const [key, row] of rebuilt.invoices) {
    if (!key.startsWith(prefix)) continue;
    if (row.allocation !== 'posted') conflict();
    rows.push(['invoice', row.invoiceId, row.totalPaise.toString(), row.cashPaise.toString(),
      row.digitalPaise.toString(), row.customerCreditPaise.toString(), row.tender, row.customerId ?? '']);
  }
  for (const [key, row] of rebuilt.inventory) {
    if (key.startsWith(prefix)) rows.push(['stock', row.productId, row.quantityMilli.toString()]);
  }
  if (rows.length !== source.factCount || rows.length > MAX ||
      rows.some(row => !ID.test(row[1]) || (row[0] === 'invoice' && row[7] !== '' && !ID.test(row[7])))) conflict();
  rows.sort((a, b) => {
    const x = a[0] + '|' + a[1];
    const y = b[0] + '|' + b[1];
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const facts = createHash('sha256');
  frame(facts, ['sornio-native-facts-v1', businessId]);
  for (const row of rows) frame(facts, row);
  if (facts.digest('hex') !== source.factsDigest) conflict();
}
