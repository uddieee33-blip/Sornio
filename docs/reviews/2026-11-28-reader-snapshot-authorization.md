# Reader snapshot authorization + reproducible Rust advisory remediation

**Repository** uddieee33-blip/Sornio
**Branch** `arena/478acd69-sornio` (base `main` @ `1cc5c79`)
**Final SHA** `5af4976`
**PostgreSQL** 16.2, real server, real non-superuser roles
**PR #203** untouched — still draft, still open, not merged, not marked ready

Commits on this branch:

| SHA | Subject |
|---|---|
| `a3c8b18` | publisher hardening (carried in, fast-forwarded from `arena/475a4866-sornio`) |
| `37f9fe6` | reader snapshot authorization + acceptance gate |
| `c477ef8` | RUSTSEC-2026-0459 analysis, remediation BLOCKED |
| `5af4976` | comment correction (no behaviour change) |

---

## 0. Baseline note — the branch was re-pointed, not rewritten

Stage 0 found the working branch at `1cc5c79` with the previous milestone living
only on `arena/475a4866-sornio` (PR #203's head). `1cc5c79` is an ancestor of
`a3c8b18`, so the branch was fast-forwarded with `git merge --ff-only a3c8b18`.
No commit was rewritten, no history was rebased, nothing was forced, and the five
untracked evidence documents in `docs/reviews/` were verified to be absent from
the incoming commits before the merge and were left untouched afterwards.

`gh pr view --json headRefOid` reports `a3c8b18` for PR #203; that PR still points
at `arena/475a4866-sornio`. This milestone's work is **not** in PR #203 and no
attempt was made to put it there.

---

## 1. Stage 1 — the reader contract, derived from call sites

### 1.1 The only reader path

```
snapshotFromPostgres(db, principal, nowIso, nowMs, build)
  └─ hydrateFromPostgres(db, principal.businessId)      postgres.ts:268-436
       └─ 10 SELECT statements, every one `WHERE business_id = $1`
  └─ requireReader(store, principal, nowMs)             auth.ts:56
  └─ build(store, ...)  →  buildCompanionSnapshot       snapshot.ts:34
```

`snapshotFromPostgres` has exactly one production caller shape and, today, **no
HTTP route and no UI caller**: the only route in `https.ts` is
`POST /v1/replication/ingest` (line 73), and `grep` across `app/`, `lib/`,
`components/` and `packages/` finds no non-test caller. It is reached through the
package's public API (`index.ts:19`). This matters for §4 and is stated there
rather than assumed.

`hydrateFromPostgres` is also called by `ingestDurable` (`postgres.ts:666`) to
rebuild the store it projects onto. Reader and publisher hydration are therefore
the **same reads**; the reader grants cannot diverge from what the publisher
already holds.

### 1.2 Statements executed, tables and columns read

| # | Table | Columns read | Filter | Notes |
|---|---|---|---|---|
| 1 | `businesses` | `business_id, business_name, portal_id` | `business_id = $1` | |
| 2 | `devices` | `device_id, business_id, role, restore_generation, revoked` | `business_id = $1` | resolves the reader's own credential |
| 3 | `stream_heads` | `restore_generation, stream, last_sequence` | `business_id = $1` | |
| 4 | `projection_cursor` | `cursor` | `business_id = $1` | |
| 5 | `events` ⨝ `acks` | `e.operation_id, e.payload_sha256, a.cursor, e.stream, e.stream_sequence, e.restore_generation, e.event_type, e.payload, e.occurred_at, e.device_id` | `e.business_id = $1` | LEFT JOIN on `(business, generation, stream, operation_id)` |
| 6 | `invoices` | 12 columns incl. `total_paise, cash_paise, digital_paise, customer_credit_paise, allocation_status` | `business_id = $1` | |
| 7 | `pending_retail` | `invoice_id, retail_operation_id, payload, payload_sha256, occurred_at` | `business_id = $1` | |
| 8 | `inventory` | `product_id, name, sku, quantity_milli, reorder_milli, updated_at` | `business_id = $1` | |
| 9 | `customers` | `customer_id, name, **phone**, outstanding_paise, credit_limit_paise, last_activity_at` | `business_id = $1` | the PII column, §2.3 |
| 10 | `customer_statements` | `customer_id, line_id, occurred_at, narrative, amount_paise, direction` | `business_id = $1` | |

Zero INSERT, zero UPDATE, zero DELETE, zero `FOR UPDATE`, zero DDL on the whole
path. A reader is exactly a SELECT principal.

### 1.3 Role × table × operation matrix

`R` = read (SELECT). `—` = no grant. All reads are single-business, filtered by the
caller's own claim. **No role has any write, lock, or DDL privilege on any table.**

| Table | owner | manager | cashier | auditor | publisher (unchanged) |
|---|---|---|---|---|---|
| `businesses` | R | R | R | R | R + `UPDATE(created_at)` (lock only) |
| `devices` | R | R | R | R | R + `UPDATE(enrolled_at)` (lock only) |
| `stream_heads` | R | R | R | R | SELECT/INSERT/UPDATE |
| `projection_cursor` | R | R | R | R | SELECT/INSERT/UPDATE |
| `events` | R | R | R | R | SELECT/INSERT |
| `acks` | R | R | R | R | SELECT/INSERT |
| `invoices` | R (posted only) | R (posted only) | R (posted only) | R (posted only) | SELECT/INSERT/UPDATE/DELETE |
| `pending_retail` | R | R | R | R | SELECT/INSERT/UPDATE/DELETE |
| `inventory` | R | R | R | R | SELECT/INSERT/UPDATE/DELETE |
| `customers` | R | R | **R (6 of 7 columns; no `phone`)** | R | SELECT/INSERT/UPDATE/DELETE |
| `customer_statements` | R | R | — | R | SELECT/INSERT/UPDATE/DELETE |

Verified from `information_schema.role_table_grants` on the live server: every
reader row is `SELECT` and nothing else.

### 1.4 The questions the brief asked, answered from the code

* **Tenant filtering** — every statement filters by `business_id`; every policy is
  `business_id = jwt_claim('business_id')`.
* **One business or many** — one. No reader role spans businesses; there is no
  `USING (true)`, no `OR`, no subquery that widens scope.
* **Authenticated context** — yes, and it matters. `snapshotFromPostgres` passes
  `principal.businessId`, and `requireReader` re-resolves the presented credential
  against the enrolled device row, rejecting a business mismatch
  (`WRONG_BUSINESS`), a role mismatch (`FORBIDDEN`), a generation mismatch
  (`STALE_GENERATION`) and a revoked device (`REVOKED`). The `business_id` is
  never a caller-supplied parameter — it comes from a verified credential.
* **Locks or writes** — none. Asserted for all four roles.
* **`restore_generation` rotation** — `rotatePublisherGeneration` is the only
  operation that moves a business and it is a **write**: it locks `businesses` and
  `devices` FOR UPDATE and updates `devices.restore_generation`. No reader grant
  permits it (measured, 42501). It was **not** widened.

### 1.5 Before this change

Measured by driving the real `snapshotFromPostgres` + `buildCompanionSnapshot`
under each real role against the shipped schema:

```
owner    FAILED  42501: permission denied for table businesses
manager  FAILED  42501: permission denied for table businesses
cashier  FAILED  42501: permission denied for table businesses
auditor  FAILED  42501: permission denied for table businesses
```

### 1.6 After

```
owner    OK      biz=biz-reader-alpha activity=3 customers=1 statements=1 projectionComplete=true
manager  OK      biz=biz-reader-alpha activity=3 customers=1 statements=1 projectionComplete=true
auditor  OK      biz=biz-reader-alpha activity=3 customers=1 statements=1 projectionComplete=true
cashier  FAILED  42501: permission denied for table customers
```

---

## 2. Stage 2 — what was implemented

Appended to the same review-only migration (`+205 / −8` lines vs `a3c8b18`, all idempotent):

1. **`GRANT SELECT`** on `businesses`, `devices`, `stream_heads`, `events`, `acks`
   to all four readers; `pending_retail` to manager and cashier (owner and auditor
   already held it).
2. **Column-scoped `SELECT`** on `customers` for the cashier: every column except
   `phone`.
3. **Reader SELECT policies** for `businesses`, `devices`, `stream_heads`,
   `events`, `acks`, one per role, plus `pending_retail` for manager/cashier and
   `customers` for the cashier, all `USING (business_id = jwt_claim('business_id'))`,
   created through a `DO` loop with existence guards so re-application is a no-op.

### 2.1 No trust in caller-supplied business IDs

`businessId` is the resolved principal's, validated by `requireReader` against the
enrolled device row. But that check is TypeScript in the same process as the
caller, so it is **not** the boundary. The boundary is RLS keyed to the claim, and
the gate tests both: the enrollment-mismatch case (`WRONG_BUSINESS`) **and** the
case where the claim itself names another tenant (zero rows).

### 2.2 Publisher restrictions preserved

Nothing in the reader block touches a publisher policy or grant. Re-asserted in
the gate at the new commit:

```
ok  all four publisher write boundaries from a3c8b18 still refuse with 42501
ok  the publisher can still take the businesses row lock ingest depends on
ok  the publisher still cannot rewrite devices.restore_generation (a3c8b18 boundary intact)
```

`GRANT UPDATE (created_at)` / `UPDATE (enrolled_at)`, the `REVOKE UPDATE`, and
`businesses_publisher_lock` / `devices_publisher_lock` are byte-identical to
`a3c8b18`.

### 2.3 The one deliberate limitation — customer PII, and the dangling-grant bug it exposed

`canSeeCustomers('cashier')` is false, so `buildCompanionSnapshot` returns an
empty customer list to a cashier. But hydration is **shared**, so the cashier's
connection still runs `SELECT … name, phone …`. A table-wide grant would put every
customer's phone number one query away with only a TypeScript filter in front of
it — the exact "application convention as a security boundary" this milestone
forbids. So the grant is column-scoped. Measured:

```
cashier: SELECT customer_id, name FROM customers   -> 1 row
cashier: SELECT customer_id, phone FROM customers  -> 42501
cashier: SELECT * FROM customers                   -> 42501
```

**Consequence, stated rather than hidden:** a cashier snapshot fails closed with
`42501`. Making it work needs hydration to project customer columns by role, which
changes the shared publisher path the brief says not to touch. The gate **asserts
the refusal**, so a future table-wide grant to a cashier fails CI.

**The bug this found.** The first version of the block granted the cashier the
column-scoped SELECT but added no policy on `customers`, because
`customers_restricted` "covers readers". It does not cover the cashier. Result: a
**dangling grant** — a grant on a FORCE-RLS table with no matching policy returns
**zero rows silently**, no error. A business with a real customer row read as an
empty customer list. Caught by the gate on its first run, fixed with
`customers_sornio_cashier`. This is the same failure mode that let the `acks`
defect survive an earlier gate suite, and it is now asserted structurally:

```
ok  no reader holds SELECT on an RLS table without a matching policy (dangling: none)
```

---

## 3. Stage 3 — adversarial acceptance

`scripts/verify-reader-snapshot-acceptance.mjs`, **79 checks**, wired into
`replication-postgres.yml` and `package.json`
(`verify:reader-snapshot-acceptance`).

It holds itself to the same rules as the publisher gate: no superuser as subject
(`SET LOCAL ROLE` into real NOLOGIN roles), no extra grants after the migration,
real code paths (`snapshotFromPostgres` + `parseCompanionSnapshot`), production's
own claims (real `setJwtClaimsLocal`, which emits only `{business_id, role}`), and
no fixture inventing a claim production never sends.

### 3.1 A test-harness trap worth recording

`set_config('request.jwt.claims', …, true)` is **transaction-local**. Outside an
explicit transaction it expires after one statement, and every policy then
evaluates against a NULL claim — which returns **zero rows with no error**. During
design work that produced a false "0 rows, tenant isolation works" reading on a
query that should have returned 1. Every block in the gate is inside `BEGIN`, and
the trap is documented in the helper.

### 3.2 What the 79 checks cover

| Area | Checks |
|---|---|
| Real ingest produces the rows readers read | 1 (3 events via real `ingestDurable`) |
| Each reader completes its legitimate snapshot | 18 (owner, manager, auditor × 6) |
| Cashier fails closed on PII, by privilege | 3 |
| Cashier *can* read non-PII columns and all six other tables | 7 |
| Each reader's own snapshot of a second tenant contains none of the first | 9 |
| Cross-tenant invisibility across all ten tables, per role | 4 |
| 18 write/DDL attempts refused per role, all 42501 | 8 |
| `FOR UPDATE` refused per role | 4 |
| Missing / malformed / wrong-type / mismatched claims | 5 |
| Rotation refused to every reader and to the publisher; owner rotation works | 8 |
| Rotation moves the publisher, not readers; stale reader generation refused | 4 |
| Publisher boundaries from `a3c8b18` intact | 2 |
| Structural: no dangling grant, RLS+FORCE on all 11 tables, reader policies SELECT-only & tenant-pinned, no reader table or column write grant, the one column grant enumerated | 5 |

The 18 write/DDL attempts per role include self-escalation (`devices SET
role='owner'`), device revocation, re-generation, `TRUNCATE`, `ALTER TABLE ADD
COLUMN`, `DROP TABLE`, and `CREATE TABLE`.

### 3.3 Negative controls — 13, zero survivors

Each control removes exactly one boundary and the gate must fail. The gate
rebuilds the schema from the migration, so a mutation applied externally is erased
before the first assertion; a `SORNIO_READER_MUTATION` hook applies it immediately
after the migration. It has no effect unless set, never runs in CI, and cannot
weaken anything — every assertion still has to pass.

| # | Boundary removed | Gate failure |
|---|---|---|
| 1 | `businesses_sornio_owner` policy dropped | dangling grant: sornio_owner.businesses |
| 2 | policy predicate widened to `USING (true)` | sees rows of the other tenant |
| 3 | table-wide `SELECT` on `customers` to cashier | cashier can read `phone` |
| 4 | RLS disabled on `businesses` | sees rows of the other tenant |
| 5 | `NO FORCE` on `devices` | RLS not forced: devices |
| 6 | `INSERT,UPDATE,DELETE` to `sornio_auditor` | auditor UPDATE of a device role succeeded |
| 7 | `REVOKE SELECT` from manager | permission denied for table businesses |
| 8 | `phone` granted to cashier | cashier can read `phone` |
| 9 | cashier `customers` policy dropped | cashier scoped read returns nothing |
| 10 | column `UPDATE(name)` to owner | column-scoped write privilege |
| 11 | `phone` re-granted | cashier can read `phone` |
| 12 | cashier `SELECT` on `businesses` revoked | permission denied for table businesses |
| 13 | `events_sornio_owner` policy dropped | dangling grant: sornio_owner.events |

**Two controls initially passed, and both were real gate defects, not controls to
discard.** NC-10 passed because column-scoped `UPDATE` is invisible to
`role_table_grants` (it lives in `column_privileges`) — for `devices.role` that is
self-escalation. NC-12 passed because revoking a cashier grant was masked by the
cashier's *expected* PII failure, so the gate asserted what a cashier cannot do but
never what it legitimately can. Both are now asserted, and all 13 fail the gate.

### 3.4 Existing gate kept honest

`verify-native-rls.mjs` **27 → 34 checks**. Two of its assertions encoded the old
shape and had to be re-expressed:

* "exactly two acks policies" — really *"re-application duplicates no policy"*,
  now asserted directly across the whole schema.
* "a cashier cannot read the customers table" — really *"a cashier cannot read
  PII"*, now asserted against `phone` **and** `SELECT *`, **plus** a new assertion
  that the non-PII columns remain readable so the column grant cannot silently
  disappear.

Neither was deleted or weakened; both are strictly more precise. This is the only
existing gate that needed changing, and the change is disclosed here rather than
buried.

---

## 4. Stage 4 — migration safety

Same file, so the repository's migration runner is unaffected: it is one
review-only migration applied by `applyReplicationMigration`, marked `REVIEW ONLY`
and never auto-applied.

Schema fingerprint covers columns, defaults, constraints, table grants, column
grants, policies (name, command, roles, `USING`, `WITH CHECK`), RLS/FORCE flags and
indexes.

| Path | Fingerprint | Result |
|---|---|---|
| Fresh install (empty schema) | `ad3605f644d43061ee610225a606d0ca` | baseline |
| 4× consecutive re-apply | `ad3605f644d43061ee610225a606d0ca` | idempotent |
| Upgrade from `a3c8b18` | `ad3605f644d43061ee610225a606d0ca` | converged |
| Upgrade from `8c97453` (pre-hardening) | `ad3605f644d43061ee610225a606d0ca` | converged |
| Upgrade from `4e09ce4` (pre-grant) | `ad3605f644d43061ee610225a606d0ca` | converged |

Counts stable across all paths: **44 policies, 162 table grants, 886 column
grants, 11 tables**. Seeded rows survived the upgrade intact
(`businesses=1 devices=2 customers=1 heads=1 last_sequence=7`).

An earlier version of this script produced an empty fingerprint from a malformed
query, which made every comparison read as "converged". That is the same
false-green class as the empty-hash trap recorded in the previous milestone; the
script now refuses to compare an empty fingerprint.

---

## 5. Stage 5 — RUSTSEC-2026-0459

Full analysis in `docs/reviews/iv5-rust-advisory-remediation/BLOCKED-REMEDIATION.md`.
**Status: BLOCKED. Not remediated, not suppressed.** No dependency, lockfile or
audit gate was modified.

### 5.1 The chain, verified from source

```
packages/local-store/Cargo.toml   rusqlite = { version = "0.37",
                                             features = ["bundled-sqlcipher-vendored-openssl"] }
Cargo.lock                        rusqlite 0.37.0 -> libsqlite3-sys 0.35.0
apps/desktop/src-tauri            sornio-local-store (path) -> same crate
verify-native-sqlite.mjs          compiled SQLite 3.46.1   (fix landed in 3.54.0)
```

At `rusqlite v0.37.0`, `libsqlite3-sys` vendors the SQLCipher amalgamation itself;
there is no `sqlcipher-src` in the graph.

**In the shipped Windows app: yes.** The feature compiles SQLCipher from the
vendored amalgamation rather than linking a system library, and
`apps/desktop/src-tauri/src/main.rs` uses `sornio_local_store` as a normal (not
dev) dependency, so it is linked into the binary.

### 5.2 Patched combination

| Link | Evidence |
|---|---|
| `rusqlite v0.42.0` → `libsqlite3-sys = "0.40.0"` | `Cargo.toml` @ v0.42.0:183 |
| `libsqlite3-sys 0.40.0` → `sqlcipher-src = "=420.0.0"` | `libsqlite3-sys/Cargo.toml` @ v0.42.0:58 |
| SQLCipher `v4.20.0` → SQLite **3.54.1** | `VERSION` file @ v4.20.0; release notes |
| 3.54.1 ≥ 3.54.0 | patched |

**`rusqlite 0.41` is a trap.** Its `libsqlite3-sys 0.39.0` satisfies the advisory's
`patched = [">= 0.39.0"]` floor, but its `sqlcipher-src =419.0.6` resolves to
SQLite **3.53.4** — measured from SQLCipher `v4.19.0`'s `VERSION` file — and the
advisory says so outright. A scanner comparing `libsqlite3-sys` against the floor
calls that clean while the affected C source is compiled. `rusqlite 0.42` is the
lowest release that actually moves the C source. It needs Rust 1.89; every
workflow already uses `dtolnay/rust-toolchain # stable` and no
`rust-toolchain.toml` pins anything, so CI needs no change.

### 5.3 Why BLOCKED, measured

| Route | Result |
|---|---|
| `static.rust-lang.org`, rsproxy, ustc, tuna, `sh.rustup.rs` | `000` |
| `index.crates.io`, `static.crates.io` | `000` |
| PyPI `rustup` → `/tmp/venv/bin/rustc` | **Not a compiler.** Python shim; wheel has 6 files, no binary; `rustup toolchain list` → "no installed toolchains" |
| apt | lists dir not writable; bookworm ships SQLite 3.40.1 (affected) |
| host SQLite | 3.40.1 (affected), no `sqlite3.h` |
| `github.com` | reachable, but `rust-lang/rust` publishes **0 release assets**; dist tarballs remain on the unreachable host |
| `gh workflow run` | `403 Resource not accessible by integration` (no `actions:write`) |
| push to branch | no run triggered — every Rust workflow here is `pull_request`-triggered |

Compatibility is **reported, not asserted**: `rusqlite 0.38` is the only release in
range with breaking changes that could touch this code (u64/usize `ToSql`/`FromSql`
off by default, optional statement cache); `0.39`–`0.43` are VTab and MSRV work
this project does not use. `cargo test --locked` has **not** been run, so nothing
here claims the upgrade compiles.

### 5.4 Acceptance rule for whoever unblocks it

The four commands are in the document. Acceptance requires **both**:

* `cargo audit` clean on both lockfiles, **and**
* `verify-native-sqlite.mjs` at 10/10 with a `sqlcipher-src` in the graph and a
  compiled SQLite ≥ 3.54.0.

`cargo audit` alone is not acceptance — that is how the `rusqlite 0.41` trap passes
while shipping an affected amalgamation. A real SQLCipher round-trip over a
database written by the current build is also required and **has not been run**.

---

## 6. Stage 6 — full regression

All run at `5af4976` on real PostgreSQL 16.2 unless noted.

| Gate | Result |
|---|---|
| `verify-reader-snapshot-acceptance` (new) | **79 / 79** |
| `verify-publisher-ingest-acceptance` | **55 / 55** |
| `verify-native-rls` | **34 / 34** (was 27) |
| `verify-ingest-least-privilege` | **6 / 6** |
| `verify-replication-postgres` | **139 / 139** |
| `verify-replication` | **148 / 148** |
| `verify-mobile-contracts` | **63 / 63** |
| `npm run verify` | **exit 0** |
| `verify-native-sqlite` | exit 1 — **correct**; still reports the advisory |
| Negative controls | **13 / 13** invalidate the gate |
| Migration paths | 5 / 5 converge to `ad3605f6` |

### 6.1 CI — none ran for these commits, and that is reported, not hidden

`a3c8b18` was green where it mattered (Replication PostgreSQL `46177719273`,
Windows `46177719286`, Workspace browser `46177719350`; CI `46177719276` failed at
steps 9–10, the advisory — expected).

For `37f9fe6` / `c477ef8` / `5af4976` **no workflow ran**. Verified:
`gh run list --branch arena/478acd69-sornio` → `[]`, and the only check-run on
either commit is `Supabase Preview :: skipped`. Cause: every Rust/PostgreSQL
workflow in this repository is `pull_request`-triggered, the only `push` trigger is
`main` (forbidden), and `workflow_dispatch` returns 403.

So the new gate is **wired into CI but has not executed in CI.** Its local result
is 79/79 on the same PostgreSQL major version the workflow pins; the first run will
be on whichever PR picks this branch up. This is a real gap and is listed in §8.

---

## 7. Files changed

| File | Change | Why |
|---|---|---|
| `packages/replication-cloud/sql/20261103000000_native_financial_replication.sql` | +205 / −8 | reader grants, cashier column scope, reader policies, corrected comments |
| `scripts/verify-reader-snapshot-acceptance.mjs` | new, 625 lines | the 79-check reader gate |
| `scripts/verify-native-rls.mjs` | +48 / −5 | two assertions re-expressed precisely; 27 → 34 checks |
| `.github/workflows/replication-postgres.yml` | +12 | run the reader gate; include it in the path filter |
| `package.json` | +1 | `verify:reader-snapshot-acceptance` |
| `docs/reviews/iv5-rust-advisory-remediation/BLOCKED-REMEDIATION.md` | new | Rust analysis + BLOCKED evidence |

No production TypeScript changed. No publisher grant, policy or lock changed. No
dependency or lockfile changed.

Tracked rather than untracked because `docs/security-release-gate.md` §"Review
before merge" says to *document evidence and keep an untestable item blocked* —
both apply — and `docs/reviews/` already holds 232 tracked evidence files.

---

## 8. Remaining risks and blocked items

1. **Rust advisory — BLOCKED.** Release blocker for the Windows application. Needs a
   toolchain ≥ 1.89 with crates.io access, or a PR that triggers CI.
2. **No CI execution for this milestone's commits.** The gate is wired but unrun in
   CI (§6.1). Local evidence is real, but CI is the shared authority.
3. **Cashier snapshot does not work.** Deliberate: PII is refused at the privilege
   layer rather than filtered in TypeScript. Closing it needs role-aware hydration
   projection in the shared publisher path. Asserted as a limitation, not fixed.
4. **Reader read surface is broader than the snapshot uses.** `stream_heads`,
   `projection_cursor`, `events` and `acks` are read by hydration but consumed by no
   snapshot field (verified: `buildCompanionSnapshot` references none of them). They
   cannot be dropped — the shared hydration query needs them — so narrowing further
   requires the role-aware hydration change above. Documented, not hidden.
5. **The snapshot path has no production caller.** It is exercised through the
   package API and the gate, but no HTTP route or UI calls it. This work makes the
   authorization model correct and testable; it does not put the path into
   production.
6. **Grants remain table-wide where the snapshot uses whole tables** (`events`,
   `acks`, `invoices`, `inventory`). Column-scoping those is possible but would
   break the shared hydration query, same constraint as (3).
7. **Unchanged from the previous milestone:** reader roles still hold no grants on
   tables outside this set; `DELETE` on `invoices` / `inventory` / `customers`
   granted to the publisher exceeds its workload (shared `persistProjections`);
   hardware gates `W-01..W-12`, `H-13..H-15` **NOT RUN** — no physical hardware.
8. **`verify-replication-native-https` not run** — it needs the real SQLCipher
   export produced by cargo, blocked with (1).

---

## 9. Verdict

The reader authorization model is implemented, tested, and adversarially
controlled: four human roles moved from *no working reader path at all* to
SELECT-only, tenant-pinned access verified by 79 checks and 13 negative controls
with zero survivors, with the publisher boundary from `a3c8b18` untouched and
re-asserted.

One intentional gap is open and named (cashier PII → snapshot fails closed), and one
blocker is open and named (RUSTSEC-2026-0459, BLOCKED on toolchain access). Neither
is suppressed, and neither is represented as done.
