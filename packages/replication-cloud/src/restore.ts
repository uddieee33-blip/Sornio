import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { eventTypeOf, parseEnvelope } from './envelope';
import { projectEvent } from './project';
import { verifyNativeSource, type NativeRestoreEvidence } from './native-restore-evidence';
import { CloudStore } from './store';
import { ReplicationError, STREAMS, type Envelope, type StreamName } from './types';

const ID = /^[A-Za-z0-9_-]{8,80}$/;
const GENERATION = /^[A-Za-z0-9_-]{1,128}$/;
const SHA = /^[a-f0-9]{64}$/;
const CURSOR = /^(0|[1-9]\d{0,38})$/;
export const RESTORE_MAX_EVENTS = 10_000;
const MAX_PAYLOAD_BYTES = 1_048_576;
const MAX_MANIFEST_PAYLOAD_BYTES = 32 * MAX_PAYLOAD_BYTES;
type Heads = Record<StreamName, string>;
type EventIdentity = Pick<Envelope, 'stream' | 'streamSequence' | 'operationId' | 'eventType' | 'occurredAtIso' | 'payloadSha256'>;
type AcknowledgedEvent = EventIdentity & Pick<Envelope, 'deviceId'> & { cursor: string | null };

export type RestoreManifest = {
  version: 1;
  businessId: string;
  deviceId: string;
  fromGeneration: string;
  toGeneration: string;
  baseCursor: string;
  heads: Heads;
  /** Exact committed acknowledgement order, not timestamps or stream names. */
  events: unknown[];
};

export type RestoreCheckpoint<Row extends AcknowledgedEvent = AcknowledgedEvent & Pick<Envelope, 'payload'>> = {
  businessId: string;
  generation: string;
  cursor: string;
  heads: Heads;
  events: Row[];
  projectionDigest: string;
};

/** These digests must come from independently verified native evidence, not
 * from the same untrusted request. They are not credentials or signatures. */
export type RestoreEvidence = { manifestDigest: string; projectionDigest: string };
export type RestorePreflight = Readonly<{
  status: 'verified-candidate-only';
  businessId: string;
  fromGeneration: string;
  toGeneration: string;
  baseCursor: string;
  heads: Readonly<Heads>;
  eventCount: number;
  committedEventCount: number;
  manifestDigest: string;
  projectionDigest: string;
  nativeSourceFactsMatched: boolean;
}>;

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const emptyHeads = (): Heads => ({ billing: '0', customer: '0', retail: '0', inventory: '0' });
function deny(message: string): never { throw new ReplicationError('CONFLICT', message); }
const textMatches = (value: unknown, regexp: RegExp): value is string => typeof value === 'string' && regexp.test(value);

function validHeads(value: unknown): value is Heads {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === STREAMS.length &&
    STREAMS.every(stream => Object.hasOwn(value, stream) && textMatches((value as Heads)[stream], CURSOR));
}

function instant(value: string): string {
  if (!Number.isFinite(Date.parse(value))) deny('Restore history contains an invalid timestamp.');
  return new Date(value).toISOString();
}

function identity(event: EventIdentity): string[] {
  return [event.stream, event.streamSequence, event.operationId, event.eventType, instant(event.occurredAtIso), event.payloadSha256];
}

/** Length-safe JSON framing of fixed-field arrays, in declared event order.
 * The verified payload digest binds the exact native outbox text. */
export function prepareRestoreCandidate(raw: RestoreManifest): Omit<RestoreManifest, 'events'> & { events: Envelope[]; digest: string } {
  if (!raw || raw.version !== 1 || !textMatches(raw.businessId, ID) || !textMatches(raw.deviceId, ID) ||
      !textMatches(raw.fromGeneration, GENERATION) || !textMatches(raw.toGeneration, GENERATION) ||
      raw.fromGeneration === raw.toGeneration || !textMatches(raw.baseCursor, CURSOR) ||
      !validHeads(raw.heads) || !Array.isArray(raw.events) || raw.events.length > RESTORE_MAX_EVENTS) {
    deny('Restore manifest is invalid or exceeds the staged limit.');
  }
  const hash = createHash('sha256');
  hash.update(JSON.stringify(['sornio-restore-manifest-v1', raw.businessId, raw.deviceId, raw.fromGeneration,
    raw.toGeneration, raw.baseCursor, STREAMS.map(stream => raw.heads[stream]), raw.events.length]) + '\n');
  const heads = emptyHeads();
  const events: Envelope[] = [];
  const operations = new Set<string>();
  let bytes = 0;
  for (const candidate of raw.events) {
    if (!candidate || typeof candidate !== 'object') deny('Restore event is missing.');
    const payloadText = (candidate as Partial<Envelope>).payloadText;
    if (typeof payloadText !== 'string' || Buffer.byteLength(payloadText) > MAX_PAYLOAD_BYTES) {
      deny('Restore requires bounded exact native outbox text.');
    }
    bytes += Buffer.byteLength(payloadText);
    if (bytes > MAX_MANIFEST_PAYLOAD_BYTES) deny('Restore manifest exceeds the staged byte limit.');
    const event = parseEnvelope(candidate, sha256);
    if (event.businessId !== raw.businessId || event.deviceId !== raw.deviceId || event.restoreGeneration !== raw.toGeneration ||
        event.eventType !== eventTypeOf(event.payload)) deny('Restore event identity or type differs from the manifest.');
    if (BigInt(event.streamSequence) !== BigInt(heads[event.stream]) + 1n) deny('Restore stream is not contiguous.');
    const key = event.stream + '|' + event.operationId;
    if (operations.has(key)) deny('Restore repeats a stream operation.');
    operations.add(key);
    heads[event.stream] = event.streamSequence;
    hash.update(JSON.stringify(identity(event)) + '\n');
    events.push(event);
  }
  if (STREAMS.some(stream => heads[stream] !== raw.heads[stream])) deny('Restore manifest stream heads do not match its events.');
  return { version: 1, businessId: raw.businessId, deviceId: raw.deviceId, fromGeneration: raw.fromGeneration,
    toGeneration: raw.toGeneration, baseCursor: raw.baseCursor, heads, events, digest: hash.digest('hex') };
}

/** Useful for a future trusted exporter. Computing this digest is not proof of
 * native completeness and must not be used to self-authorize a request. */
export function restoreManifestDigest(manifest: RestoreManifest): string {
  return prepareRestoreCandidate(manifest).digest;
}

function canonical(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(row).sort().map(key => [
      key, key.endsWith('Iso') && typeof row[key] === 'string' ? instant(row[key]) : canonical(row[key]),
    ]));
  }
  return value;
}

/** Every projected row and statement, not just aggregate sales totals.
 * Ignores map insertion order and equivalent timestamp formatting. */
export function restoreProjectionDigest(store: CloudStore, businessId: string): string {
  if (store.customerDataRestricted) deny('A restricted projection cannot verify a restore.');
  const prefix = businessId + '|';
  const rows = <T>(map: Map<string, T>) => [...map.entries()].filter(([key]) => key.startsWith(prefix))
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const statements = rows(store.statements).map(([key, lines]) => [key, [...lines].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)]);
  return sha256(JSON.stringify(canonical([
    'sornio-restore-projection-v1', businessId, rows(store.invoices), rows(store.pendingRetail),
    rows(store.inventory), rows(store.customers), statements,
  ])));
}

/** Pure, isolated, no-loss restore preflight. Never mutates the checkpoint,
 * existing store, devices, acknowledgements or generation. */
export function verifyRestoreCandidate(manifest: RestoreManifest, checkpoint: RestoreCheckpoint, evidence: RestoreEvidence, trustedNativeSource?: NativeRestoreEvidence): RestorePreflight {
  return verifyPreparedRestoreCandidate(prepareRestoreCandidate(manifest), checkpoint, evidence,
    (prior, event) => isDeepStrictEqual(prior.payload, event.payload), trustedNativeSource);
}

/** Internal: use a freshly parsed candidate and a trusted checkpoint reader. */
export function verifyPreparedRestoreCandidate<Row extends AcknowledgedEvent>(
  manifest: ReturnType<typeof prepareRestoreCandidate>, checkpoint: RestoreCheckpoint<Row>, evidence: RestoreEvidence,
  payloadMatches: (prior: Row, candidate: Envelope) => boolean, trustedNativeSource?: NativeRestoreEvidence,
): RestorePreflight {
  const { events, digest } = manifest;
  if (!evidence || !textMatches(evidence.manifestDigest, SHA) || !textMatches(evidence.projectionDigest, SHA) ||
      digest !== evidence.manifestDigest) deny('Restore manifest differs from independently verified evidence.');
  if (checkpoint.businessId !== manifest.businessId || checkpoint.generation !== manifest.fromGeneration ||
      checkpoint.cursor !== manifest.baseCursor || !validHeads(checkpoint.heads) ||
      !textMatches(checkpoint.projectionDigest, SHA) || !Array.isArray(checkpoint.events) ||
      checkpoint.events.length !== events.length) deny('Restore requires exactly the acknowledged history; pending events are not proven.');
  // No earlier generation or imported cursor offset is supported by this
  // protocol. A contiguous tail is not evidence of a complete acknowledgement log.
  if (events.length === 0 || checkpoint.cursor !== String(events.length)) {
    deny('Restore requires a complete committed acknowledgement log.');
  }
  const committedHeads = emptyHeads();
  const rebuilt = new CloudStore();
  for (const [index, prior] of checkpoint.events.entries()) {
    const event = events[index];
    // Check persisted JSONB as a value, not as the original native text. JSONB
    // need not preserve key order, and a matching hash column alone doesn't
    // verify that the stored event still carries the acknowledged payload.
    if (!prior || prior.cursor !== String(index + 1) || prior.deviceId !== event.deviceId ||
        !payloadMatches(prior, event) || JSON.stringify(identity(prior)) !== JSON.stringify(identity(event))) {
      deny('Restore omits, reorders or changes a committed event; manual recovery required.');
    }
    committedHeads[event.stream] = event.streamSequence;
    projectEvent(rebuilt, event);
  }
  if (STREAMS.some(stream => committedHeads[stream] !== checkpoint.heads[stream])) deny('Committed stream heads do not match immutable history.');
  if (rebuilt.pendingRetail.size || [...rebuilt.invoices.values()].some(row => row.allocation !== 'posted')) {
    deny('Restored projection contains unresolved retail allocations.');
  }
  const projectionDigest = restoreProjectionDigest(rebuilt, manifest.businessId);
  if (projectionDigest !== checkpoint.projectionDigest) deny('Committed history does not reproduce the existing projection.');
  if (projectionDigest !== evidence.projectionDigest) deny('Rebuilt projection differs from independently verified evidence.');
  if (trustedNativeSource !== undefined) verifyNativeSource(trustedNativeSource, manifest.businessId, manifest.toGeneration, events, rebuilt);
  return Object.freeze({
    status: 'verified-candidate-only', businessId: manifest.businessId, fromGeneration: manifest.fromGeneration,
    toGeneration: manifest.toGeneration, baseCursor: manifest.baseCursor, heads: Object.freeze({ ...manifest.heads }),
    eventCount: events.length, committedEventCount: checkpoint.events.length, manifestDigest: digest, projectionDigest, nativeSourceFactsMatched: trustedNativeSource !== undefined,
  });
}
