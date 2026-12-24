# R31.1: Neon-only backend continuation — read gateway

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
