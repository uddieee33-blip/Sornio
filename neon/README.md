# Neon staging and native recovery

**Current state:** provider sign-in and the write paths are not production-qualified. Keep the write, team, and enrollment switches off and leave native publisher runtime grants unset. See [the release gate](../docs/security-release-gate.md) and [current recovery scope](#r3112r3113-qualification-status) before operating a staging branch. Earlier R31 sections record the state at each increment, not the current feature set.

## R31.1: Neon-only backend continuation — read gateway

This is a **staged, deny-by-default security foundation**, not a production cutover.
The previous 0001/0002 migrations preserved operational data and the native
replication schema. This increment installs the separate `sornio_api` interface,
which reads only through a verified managed Auth session, the explicit private
identity map, active principal, and current database membership.

## Boundary

* `sornio_neon_gateway_owner`: NOLOGIN, NOBYPASSRLS. Owns the seven fixed-search-path
  SECURITY DEFINER functions; selected-column grants and internal read-only RLS
  policies provide only their execution context. This role is never assigned to
  the application connection or user. The existing Neon owner is not repurposed.
* `sornio_neon_server`: NOLOGIN, NOBYPASSRLS; executes five functions, has no direct
  access to app, private or managed Auth tables. Do not grant it the gateway owner.
* The database validates the **opaque session token and subject**, live expiry,
  non-impersonation, non-banned user, verified email and password credential,
  explicit mapping state, active principal, and membership. Even a valid signed
  app cookie is insufficient by itself. Cached SDK sessions are rechecked in
  the database; session removal/expiry rejects subsequent reads.
* `enrollment_status` is read-only. A pending account with verified email and
  a password remains `ready_for_review`, not active. No real reset/verification
  email, credentials, session, or activation is created by these migrations.
* Read plan: all active membership roles; read owner profile and entire operating
  snapshot: owner/manager only in this initial stage (the full snapshot can contain
  sensitive categories). Staff-specific projections need explicit authorization
  before restoring those workflows. No hosted writes, financial posting, sync reset,
  team mutation or native replication publisher access is permitted by this gateway.

The provider-neutral `lib/neon/server-gateway.mjs` is Node-only. It consumes an
injected **trusted server SDK** `getSession` and a bound-parameter query adapter
executing as `sornio_neon_server` in a transaction. Results distinguish unavailable
from denied; a privileged connection fails closed. The provider token is neither
returned nor logged. Multiple memberships require explicit selection; never use
the strongest role from one business to authorize another business.

## Qualification

* Apply 0003 only on the migration branch; privileges are intentionally not
  attached to any new LOGIN.
* Run `node --test lib/neon/server-gateway.test.mjs`.
* Run `neon/tests/0003_fixture_contract.sql` on PostgreSQL 17; every synthetic
  fixture is rolled back and no managed Auth tables are written.
* Run `neon/tests/0003_live_negative.sql` on the isolated populated staged branch
  with the original migration administrator. Inspect true/false checks and verify
  zero public function grants, no role inheritance to gateway/admin, pending
  principals unchanged and zero sessions.

## Remaining gates (not implemented)

1. Recover complete repository checkout and installed Next.js 16.4.6 bundled
   docs per AGENTS.md; integrate supported `@neon/auth` server SDK and correct
   server-only connection adapter with a separately provisioned restricted
   PostgreSQL login (no owner credential in app, no browser database URL).
   Confirm actual server `getSession()` includes opaque session token and matching
   UUID/session fields; this adapter deliberately fails closed if SDK shape differs.
   Preserve existing HTTP-only cookies, CSRF, route rate limits and local-only
   identity semantics. Use documented Managed Better Auth email OTP verify/reset
   flow, no automatic public sign-up, no mail until account holder initiates it.
   Shared SMTP is for development; production delivery must be qualified without
   violating the zero-additional-cost constraint.
2. Implement activation after verified re-enrollment, with independent security
   qualification. Keep the existing three principals pending until then.
3. Port the R30.2 session-bound password step-up and audited atomic mutations
   (profile, entitlement changes, team, operating sync/reset); no broad service
   role or browser-facing RLS bypass. Test sensitive-field changes, session
   revocation and reset conflict/idempotency.
4. Port native publisher/reader authorization with separate least-privilege
   roles and device enrollment/revocation. Preserve Rust/SQLCipher as the
   authoritative financial ledger.
5. Replace all Supabase server/browser/admin/SDK/env references and the legacy
   insecure Edge Function with qualified server endpoints. No hybrid cutover.
6. Build, lint, typecheck, browser/real-device and installed Windows lifecycle,
   negative tenant tests, backups/rollback. Production remains unchanged until
   founder approval and passing gates.

Provider reference: https://neon.com/docs/auth/reference/nextjs-server and
https://neon.com/docs/auth/guides/plugins/email-otp.

## R31.2: explicit re-enrollment transaction

`0004_gated_re_enrollment.sql` adds a third separately-owned, NOLOGIN/NOBYPASSRLS
enrollment definer. The server still cannot execute completion; the function is
installed for qualification only. It independently checks the live provider
session, verified email, non-banned and non-impersonated identity, password
credential, exact old/new mapping and equality of the verified email to the
original private identity snapshot. The original email is never returned.

The pending identity-map and principal transitions are locked, atomic, and
recorded in an append-only, forced-RLS private enrollment audit. A successful
retry produces no duplicate audit. No role is assigned, no new tenant is
created, and existing membership remains the authority.

`neon/tests/0004_fixture_contract.sql` uses the actual enrollment-owner role
with synthetic temporary fixtures and forced RLS (17 assertions, rollback).
`neon/tests/0004_live_negative.sql` proves the live role and activation gate,
forged-session rejection, restricted source snapshot visibility, immutable
audit trigger and unchanged pending accounts without returning any private
values. Run 0003's catalog verification before applying 0004, since 0004 adds
an additional definer owned function and role.

Before deliberately granting completion to a trusted server login or exposing
an enrollment UI, verify the actual installed Neon SDK session shape, OTP email
verification, password reset and sign-in, session revocation, a real authorized
account's self-service activation, and concurrent retry behavior. Existing
production and the migration accounts remain unchanged until then.


## R31.3: staged application adapter

The web app has an explicit `NEXT_PUBLIC_SORNIO_HOSTED_MODE=neon` selection.
It uses the pinned Neon Auth server SDK and Node PostgreSQL driver, never a
browser database client. The adapter requests an uncached provider session and
passes opaque credentials only to the previously qualified gateway. Each query
runs in a read-only transaction, verifies the dedicated runtime LOGIN, sets the
restricted NOLOGIN role locally, and uses verified TLS. No runtime LOGIN or
credentials are provisioned by these changes.

The signed app cookie additionally binds the exact verified provider session.
The console rechecks identity, tenant and role on every protected server
request. Existing local sessions and legacy provider sessions cannot enter
Neon mode. Only a single verified membership is selected automatically;
multi-business selection requires a future explicit selector. The hosted
profile, plan and operating snapshot routes use the tenant-scoped Neon gateway.
The app fails closed on missing configuration, pending enrollment, absent
membership and restricted operations. Explicit Neon mode disables the prior
Supabase guard, service client, browser client and proxy session refresh.

This is a **staging-only read path**, not production cutover. Account
re-enrollment, OTP recovery, hosted mutations, step-up and native replication
are still gated. Legacy code remains for the existing baseline outside explicit
Neon mode while its routes are ported. Do not expose the staging application to
customers or remove the source until complete end-to-end qualification.


## R31.4: account recovery and atomic mutations (staging)

Migrations 0005 and 0006 were applied to the isolated Neon migration branch.
They add a restricted NOLOGIN mutation definer, with no application/PUBLIC
EXECUTE grants. Profile/business/audit writes are atomic; plan activation uses
a tenant-bound hash and one-time redemption; operating-record writes preserve
revision, append-only ledgers, sync generation, stock and receivables checks.
0006 preserves formatted phone input and validates bank details in SQL.

The app implements the Neon Auth email-code recovery paths and a detached
server SDK session for fresh password proof. The detached session is revoked
before the short-lived step-up proof can be issued. PostgreSQL checks the
opaque provider credential and active membership; server code rechecks the
signed application session ID, role, and tenant for each write.

Leave both `SORNIO_NEON_ENROLLMENT_ENABLED` and
`SORNIO_NEON_WRITES_ENABLED` unset. Neither switch alone authorizes SQL.
The runtime LOGIN, restricted function grants, positive OTP/password recovery
and session/step-up qualification are not yet complete. Do not use shared
development SMTP for production account recovery, or create a paid service.

Validation: local PostgreSQL fixture test executes 0001 DDL (without source
imports), 0003–0006 with synthetic identities and tenant data; live negative
checks use 0005_live_negative.sql. Live branch has 3 businesses, 6 products,
3 pending identities, 0 provider sessions. All three mutation functions
deny forged sessions; server role cannot execute them; no real business data,
credentials, or audit entries were changed.

Remaining gates: provision/secure runtime login, positive account recovery,
session revocation and re-enrollment, grant narrowly and qualify writes,
port additional team/portal/plan-payment request/key endpoints, generation
reset and native device enrollment/replication, remove legacy provider
dependencies after successful cutover, complete installed Windows acceptance.
Do not publish or cut over solely from these staging results.


## R31.5: Neon-only source cleanup

The legacy runtime, schema, provider environment keys, direct SDK dependencies
and provider-specific verification scripts have been removed from the active
tree; historical reports and Git history remain for provenance and rollback.
Production always selects Neon. A development-local demo is available only
outside production and without hosted selection. Missing hosted credentials
never grant local authority. The pinned official Neon Auth SDK internally
depends on an authentication library from the former provider; Sornio has no
direct import, project connection or configuration for it.

Run `npm run verify:neon` for the active gateway, permission and transaction
contracts plus the source/dependency guard. Previous provider-specific tests
documented functionality that has not all been ported: invitation redemption,
platform key issuance, portal persistence, destructive reset and native
replication remain blocked or unqualified. Keep both writes and enrollment
switches unset until the live qualification succeeds. The old source database
and production deployment are unchanged.

## R31.6: session-bound reads and existing team access (staged)

Migration `0007_bound_reads_and_team.sql` installs:
- `read_bound`: validates the provider session ID, mapped principal, tenant and
  current role within the same SQL statement that retrieves profile, plan or
  operating records. A stale or changed app session has no read authority.
- `sornio_neon_runtime`: a deliberately locked NOLOGIN/NOINHERIT role with
  SET-only membership of `sornio_neon_server`. No direct table access,
  privileged owner membership, password, or credential is supplied.
- A separate NOLOGIN/NOBYPASSRLS definer for an owner's existing membership
  roster and atomic role/removal changes, with owner protection, step-up,
  business-row locking, fresh authorization and attributed audit. No PUBLIC
  or server EXECUTE on those team functions. Invitations (including minting
  and redemption), platform issuance, portal persistence, cloud reset and
  native replication remain unavailable.

The team flag `SORNIO_NEON_TEAM_ENABLED` independently gates roster reads.
Team mutations also require `SORNIO_NEON_WRITES_ENABLED` and a fresh password
proof. These switches must remain unset pending provider qualification and
deliberate function grants. The UI does not offer invitation minting.
Revoking a membership denies future server requests; cached offline data
is not remotely erased. Native local financial authority is unchanged.

### Isolated staging qualification (no production deployment)

1. Confirm the exact migration branch and database (`sornio`) in the Neon
   console, then run `neon/tests/0007_live_negative.sql` as its migration
   administrator. All seven Boolean assertions must be true.
2. Use a trusted direct PostgreSQL administration session on that branch;
   set a unique random runtime password through psql's interactive
   `\password sornio_neon_runtime` (never put the password in code, tool logs,
   chat, or shell history). Only after that step explicitly enable the role
   with `ALTER ROLE sornio_neon_runtime LOGIN`. Do not use a provider-created
   elevated role. The runtime must stay NOINHERIT with exactly one direct
   membership in the server role (SET allowed; INHERIT and ADMIN disallowed).
   The server role must have no parent roles.
3. Configure the staging host with the branch-specific restricted
   `NEON_DATABASE_URL` (verified TLS; no owner connection),
   `NEON_AUTH_BASE_URL`, randomly generated independent
   `NEON_AUTH_COOKIE_SECRET`, `DUKAANOS_SESSION_SECRET`, and exact trusted
   HTTPS staging origin. Keep credentials in the hosting secret store,
   not in Git. Ensure the Neon Auth trusted origin matches the deployed host.
4. The account holder must complete their own password reset and email-code
   verification on the isolated staging app. Test sign-in, reload, sign-out,
   reset/session revocation, step-up, expiry, concurrent retries and tenant
   denial. Do not manually mark an existing identity verified or manufacture
   provider sessions. A trusted migration administrator must review the mapping
   before granting `complete_re_enrollment_bound` (0008) on the isolated branch. Enable
   enrollment only for the approved rehearsal, then recheck access and audit.
5. After positive provider qualification, review the exact function signatures
   and grant only the necessary reviewed mutation and team functions to the
   restricted server role. Independently enable only their corresponding
   staging flags. Run positive and negative tests with synthetic data; leave
   destructive reset and invitations unavailable. Remove old unbound read
   function EXECUTE grants from the server at the eventual qualified cutover.
6. Production requires an appropriate configured mail provider, trusted
   production origin, backup/restore drill, secure native device credentials,
   online/offline replication qualification and installed Windows acceptance.
   No paid provider or plan may be enabled without founder approval. Never
   proceed from these staging results alone.

Reference: https://neon.com/docs/auth/production-checklist and
https://neon.com/docs/auth/guides/configure-domains.

## R31.7: exact-bound hosted mutations and reconnect retry contracts

Migration `0008_bound_mutations.sql` introduces separately gated entry points for
profile, plan, record synchronization and verified account re-enrollment.
The hosted gateway passes the opaque provider credential plus signed app
session ID, principal, business and role. The database checks the exact scope
before and after acquiring the business row lock, delegates to the existing
atomic transaction and rechecks scope before returning. Existing team
role/removal writes use that same business lock. The original mutation
functions are private implementation details; do not grant their EXECUTE
privilege to the server. For enrollment, the wrapper requires the exact
provider session ID before invoking the existing audited enrollment transaction.

All new mutation functions remain inaccessible to the runtime/server and
PUBLIC. No runtime login, enrollment or writes are activated by this
migration. Apply on the isolated migration branch only and run
`neon/tests/0008_live_negative.sql` to verify the denial boundaries.
When eventual real-provider testing is approved, grant only the reviewed
bound entry points (and separately reviewed team entry points), never the
unbound implementation helpers.

The synthetic PostgreSQL contract now includes stale manager claims after a
role change, wrong session/principal/tenant, expired provider sessions,
rollback of an entire conflicting batch, and an identical replay after a
lost acknowledgement. This checks the staged web operating-record gateway,
not installed native replication or a physical network disconnect. The
Windows offline SQLCipher authority is unchanged. No claim of native
reconnect qualification or real-provider sign-in is made.

### Native replication prerequisite — exact retries and restore fencing

The replication package keeps operation identities scoped to business, restore
generation and stream, matching the durable unique keys. An acknowledgement
can be replayed only for the same publisher, sequence, event type, timestamp
instant and native payload digest. Reusing an operation ID in a different
stream is legitimate (billing and retail may share an invoice ID).

Until an authoritative, atomic restore reconciliation/rebuild is designed and
qualified, a generation change with an existing committed projection fails
closed for ingestion and companion reads. This intentionally pauses cloud
replication rather than blending generations or applying historical stock and
payment events twice. Local SQLCipher checkout remains authoritative and
unchanged. No projection rows are deleted and no new-generation ack is issued
by this guard. This is **not** completion of restore reconciliation or
authorization to grant the Neon runtime access to replication tables.

`npm run verify:replication` exercises the in-memory and PGlite durable
paths with synthetic fixtures, including same-ID cross-stream correlation,
exact retries, changed metadata rejection, and old/new reader fencing after
restore. Real PostgreSQL concurrency, device enroll/revoke transport, positive
Neon Auth, native Windows disconnect/reconnect and reconciliation remain release
gates. The standalone pre-Neon PostgreSQL SQL/roles used by legacy replication
tests are not authorized for installation on the Neon migration branch.

## R31.9: staged native publisher admission

Migration `0009_locked_native_device_credentials.sql` introduces an
administrator-controlled one-to-one link between hosted and native businesses.
The administrator must verify ownership and the native business identity before
creating a link. No desktop or ordinary server role can create the mapping.
Current verified owners require an exact provider/app session and fresh step-up
to enroll, rotate or revoke the active publisher. Credentials are random
256-bit opaque values; only SHA-256 digests enter SQL, and the raw value is
returned once. The seven-day lifetime is a conservative staging policy, not
a final offline operating policy. Rotation requires the expected revision and
invalidates the preceding token. A lost response requires authenticated owner
recovery (rotate using the current revision); never store or recover raw tokens
from logs. Revocation is terminal for that device identity.

The credential-bound ingestion entry point uses a **single transaction-pinned
database connection**. It resolves the credential and locks the hosted and
native business rows before validation and projection writes, rechecking on
transaction retry. It derives business/device/generation from the database and
does not accept a caller-supplied principal. Raw database errors are not exposed
to the caller. The staged owner gateway methods are not public endpoints.
No runtime privileges are added, no production secrets are created, and no
live database is modified by these source changes.

Local exact-migration and durable-ingest tests use synthetic data. Before
activation, qualify real PostgreSQL role and concurrency behavior, positive
Neon Auth and owner step-up, a secure Windows credential store and rotation
recovery, bounded TLS transport and installed offline/reconnect behavior.
Restore generation fencing remains active: an authoritative manifest, isolated
projection rebuild, verified stream heads and financial totals, and atomic
generation publication must be implemented and qualified separately. Do not
clear the projection or allow new-generation admission around the fence.

## R31.10: no-loss restore reconciliation preflight (not cutover)

The native outbox has independent billing, customer, inventory and retail
sequence numbers, not a global commit ordinal. Several native events also
lack a real timestamp. Replaying all rows in stream order or sorting by time
is not authoritative: absolute inventory/customer snapshots can interact with
financial changes in different orders. Older backups may omit cloud-committed
events. Never delete those events, advance acknowledgements, relabel a
projection, or rotate device generations to bypass reconciliation.

The staged `restore.ts` contract accepts a versioned, bounded manifest for
one business, device, previous generation/base cursor and different candidate
generation. It requires exact native JSON text, its SHA-256, operation identity,
four contiguous stream heads and explicit replay order. It rejects any
missing/reordered/changed previously committed event (including cross-stream
order), gaps, reused identities, mismatched event types, wrong tenant or
generation, malformed dates and sequences, and unresolved retail allocations.
Prior events are matched in durable acknowledgement order, then projected once
into a fresh isolated store; its entire row-level digest must reproduce
the committed projection. R31.12 narrows the preflight to exactly acknowledged
history. The digest covers invoices, pending retail, inventory, customers and
statements. It is not a sales-total checksum or proof of native authority.

`preflightRestoreFromPostgres` takes a transaction-pinned administrative
connection, reads a consistent repeatable-read/read-only snapshot, verifies
the exact base cursor/generation and durable history, and returns an immutable
**candidate-only** report. It performs no writes. SHA-256 is an integrity
check, not authentication: independently trusted manifest and projection
digests must be obtained from the native authority, not copied from a
publisher request or generated from the same cloud replay to authorize a
cutover. Staging limits: 10,000 events, 1 MiB/event, 32 MiB aggregate native
text. Above these limits, fail closed until a streaming protocol is qualified.
Synthetic tests use independently constructed fixtures, not an installed
native exporter or real PostgreSQL concurrency test.

The next implementation must export a consistent native ledger snapshot and
an authoritative causal ordering or direct verified projection, bind it to
owner-approved restore identity, preserve cloud history and resolve any
divergence through explicit recovery rather than silent deletion. Under the
same tenant write lock, recheck cursor, approved evidence, and credential
generation; atomically publish complete verified projections, new-generation
stream heads, new-generation acknowledgement identities, and credentials;
invalidate stale companion readers. A failed transaction must preserve all
old records. No publication, grant, migration, endpoint or live database
change is introduced here. Existing R31.8/9 generation fences remain enforced.

### Foundation cleanup

The private replication package now exposes its single durable ingest and
transaction-local claim helpers without redundant compatibility aliases.
The unused privileged generation relabel helper is removed rather than
offering an unsafe shortcut around restore. Normal durable ingestion no longer
hydrates the entire historical payload log; it still loads the current
projection, verifies the exact operation directly in SQL and preserves
ledger and acknowledgement writes in one transaction. Historical migration
SQL, offline/native authorities and staging compatibility tests are retained.
Invalid stored financial integers/timestamps fail closed instead of silently
turning into zero or epoch dates.

## R31.11: native source evidence (staged, no generation publication)

The native `Workspace::restore_source_evidence` method uses the existing
owner-only Outbox permission and verifies authority inside the same read
transaction as every evidence query. It reads actual local identity and
restore generation (no caller-supplied tenant), scans the four complete
outbox streams with exact text digests, and independently reads financial
facts from invoice records, billing ledger, original payment allocations,
product stock and signed customer credit entries. The SQL query aggregates
ledger, payments and credit balances once, compares invoice amounts against
the ledger and allocations, and rejects missing/inconsistent records. It
exports only version, scope, generation, counts, heads and digests, no raw
payloads, names, phone numbers, credentials or payment references. No IPC,
network transport or database write has been introduced.

Evidence format v1 stays explicitly **per-stream-only**. Both sides frame
arrays of strings with compact JSON plus LF, UTF-8 encoded, then SHA-256.
Outbox framing starts with `["sornio-native-outbox-v1",businessId,generation]`;
rows are `[stream,sequence,operationId,eventType,occurredAtIso,payloadSha256]`
in billing/customer/retail/inventory order, ascending contiguous sequence
within the stream. The facts framing starts with
`["sornio-native-facts-v1",businessId]`, followed by rows sorted by family
and ID (ASCII binary order):

- `["customer",customerId,outstandingPaise]`
- `["invoice",invoiceId,totalPaise,cashPaise,digitalPaise,creditPaise,tender,customerIdOrEmpty]`
- `["stock",productId,stockMilli]`

Numbers are decimal strings, not floating-point values. A shared fixture
pins the SQLite/Rust/TypeScript wire digest. Bounds remain 10,000 outbox
events, 1 MiB/event, 32 MiB exact payload text, 10,000 financial fact rows;
overflows, gaps, invalid identity and partial allocations fail closed.

The isolated preflight now optionally checks a separately trusted native
source capture. Only a matching outbox/financial-facts digest sets
`nativeSourceFactsMatched`; a cloud-only replay cannot claim this status.
The report remains **verified-candidate-only**. These digests alone cannot
authenticate a new device, prove the global causal order, verify every
descriptive field, statement, return or expense, or establish a complete
native ledger projection. In particular the native evidence is NOT the full
independently trusted projection digest required by R31.10. No attempt is
made to relabel or erase the current cloud history or grant live replication.

A safe first atomic cutover could be restricted to exact acknowledged
history (no new suffix, no gaps, verified checkpoint/projection, independently
authenticated current native capture, verified owner and generation). A
divergent backup or uncommitted inter-stream suffix needs a genuinely
authoritative ordering/direct-source projection and explicit resolution.
Neither case is authorized by this stage.

## R31.12/R31.13 qualification status

**Implemented: stricter read-only preflight, not reconciliation.** The candidate
must reproduce every event acknowledged from cursor `1` through the current
checkpoint. No pending suffix, missing/orphan acknowledgement, non-contiguous
cursor, changed publisher, changed stored payload, or unresolved allocation is
accepted. The manifest is parsed and checked before opening a read-only
repeatable-read transaction. A concurrent ingest can commit without changing the
report's snapshot; rerunning against that old checkpoint then refuses it. A
`verified-candidate-only` report cannot be used as an owner approval or authority
to publish a generation. The preflight has no public endpoint and makes no
financial or credential writes.

**Blocked: atomic generation cutover.** R31.11 facts remain useful as an
independent cross-check, but not as proof of a full native projection or as an
authenticated owner approval tied to a candidate, checkpoint, and live session.
There is no installed export/approval protocol, no durable reconciliation
receipt, and no way to establish previously unknown event order. Keep the
existing generation fence. The next safe scope is exact acknowledged history
only, after the native projection and owner approval can be verified; hold the
shared tenant lock, revalidate credentials and checkpoint under that lock, and
qualify atomicity, rollback, and idempotent retry before enabling a write path.

**Locally qualified: database boundary only.** The runtime login is checked at
each transaction before `SET LOCAL ROLE`; only the defined SET-only role
membership is accepted. `neon/tests/0009_live_negative.sql` checks locked device
functions, the definer role, ACLs, and forced RLS without reading private rows.
Run `npm run verify:neon`, `npm run verify:replication-postgres`, and
`node scripts/verify-neon-postgres.mjs` as appropriate. The last command expects
an empty `sornio_neon_fixture` database in a dedicated disposable local
PostgreSQL 16+ cluster and `SORNIO_DISPOSABLE_POSTGRES=1`. Use a local Unix socket
or a loopback address. Do not run it on a shared, tunneled, staging, or production
cluster because migrations create cluster-wide roles. See
[the PostgreSQL workflow](../.github/workflows/replication-postgres.yml) for setup.
The fixture's synthetic identities/sessions cannot qualify the managed provider.

**Local evidence additions, not a protocol change.** The owner-only native
capture also computes a bounded logical-row digest inside the same read
transaction after archive journal checks. It covers local tables outside the
cloud projectors, including purchasing. The digest is not serialized into v1
portable evidence: it describes the source database, including recovery and
audit state, not a cloud projection or parity after a generation-changing
restore. The staged web sign-out now distinguishes acknowledged local cookie
removal from provider revocation. A simulated provider response can check that
contract but cannot prove that a real provider session stopped working.

**Still required on authorized staging:** an isolated Neon branch and restricted
runtime login, a trusted HTTPS origin and real account-holder verification,
password reset, sign-in/out and revocation, owner step-up, a second tenant for
denials, and a native credential/rotation and backup/restore drill on an installed
Windows build. Do not put staging secrets or OTPs in source, artifacts, or chat.
Do not convert a local or fixture pass into a provider or production result.
