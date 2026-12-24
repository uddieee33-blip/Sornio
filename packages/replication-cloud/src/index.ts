export { assertPrincipal, requirePublisher, requirePublisherRole, requireReader, verifyToken } from './auth';
export { classifyPayments, parsePaymentParts } from './payments';
export { buildEnvelope, parseEnvelope, canonicalPayload, eventTypeOf } from './envelope';
export { ingestEnvelope } from './ingest';
export { projectEvent } from './project';
export { CloudStore } from './store';
export {
  ingestDurable,
  ingestCredentialBound,
  hydrateFromPostgres,
  applyReplicationMigration,
  enrollPrivileged,
  revokePrivileged,
  setJwtClaimsLocal,
  snapshotFromPostgres,
  preflightRestoreFromPostgres,
} from './postgres';
export { issueStagingToken, verifyStagingToken, listenStagingIngest, postStagingIngest } from './https';
export { buildCompanionSnapshot, toSyncEnvelope } from './snapshot';
export {
  DesktopPublisher,
  InMemoryTransport,
  emptyAck,
  checkoutProceedsIfCloudDown,
  type Transport,
  type FailureMode,
  type SidecarAck,
} from './publisher';
export {
  REPLICATION_SCHEMA_VERSION,
  STREAMS,
  ReplicationError,
  type Envelope,
  type NativeOutboxRow,
  type Principal,
  type DigestFn,
  type TokenVerifier,
  type DeviceRole,
  type StreamName,
  type IngestAck,
} from './types';

export { restoreManifestDigest, restoreProjectionDigest, verifyRestoreCandidate, type RestoreManifest, type RestoreEvidence, type RestoreCheckpoint, type RestorePreflight } from './restore';
export type { NativeRestoreEvidence } from './native-restore-evidence';
