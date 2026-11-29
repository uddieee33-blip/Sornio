# SORNIO — WINDOWS FINANCIAL FOUNDATION FINAL ACCEPTANCE
## Integrated Engineering, Durability, Recovery & Retail Pilot Readiness — 2026-11-29

**Verdict: C — significant gaps remain. The foundation is substantially implemented but NOT accepted.**
Do not pilot. Do not release. Do not treat this document as production approval.

| | |
|---|---|
| **Branch under acceptance** | `arena/ba287d8e-sornio` |
| **Code under acceptance** | `f91fbccd48dd1d06099a17ee2ffe1e352d60e481` (`f91fbcc`) |
| **SHA hosting this report** | docs-only commits after `f91fbcc` (this report itself and its self-audit corrections). The hosting hash moves with every edit of this file, so it is deliberately not hard-coded here — see `git log` on this branch. Zero code/CI effect: the code under acceptance is exactly `f91fbcc` |
| **Upstream base** | `main` @ `1cc5c798d1eada9a16463213b0776c01e99d36f9` (fully contained in HEAD) |
| **Relation to CI-tested sibling** | `arena/7a055bf0-sornio` @ `a7851fd` (PR #204) — **patch-identical for the M2 changeset** (Stage 8 §6 audit), **divergent otherwise**: a7851fd additionally carries the Phase-5 durable-recovery engine (~4,300 lines, not in this tree) — see §2 |
| **Date / timezone** | 2026-11-29, UTC (acceptance executed ~11:00–11:45Z) |
| **Environments available** | (a) Linux sandbox: Node 22.22.3 (2× Xeon 2.60 GHz, 4.1 GB RAM), Python 3, stock `node:sqlite`, **no Rust/cargo toolchain**, no Windows, no hardware; (b) GitHub API (read-only; `workflow_dispatch` returns HTTP 403); (c) sibling-branch CI history (evidence citation only) |
| **Environments NOT available** | Windows (any edition), Windows SDK/.NET/Inno Setup, printer/scanner/cash-drawer hardware, power-cut rig, pilot store, production database |
| **Verdict scale** | A = foundation accepted (all gates green, external gates either green or explicitly waived with maintainer sign-off) · B = accepted with non-blocking external gates outstanding · C = significant gaps; not ready · D = failed acceptance |
| **Matrix statuses used** | PASS · FAIL · BLOCKED · NOT RUN · INFERRED (INFERRED = not executed here; evidence cited; never presented as execution) |

**A is not production approval.** Even a future A verdict authorizes only the Windows Financial
Foundation milestone, not a retail release. Installed-app acceptance, hardware acceptance, the
supervised pilot, and production release authorization are five separate milestones evaluated
in §14 — four of the five are not achieved here.

---

## 0. Executive summary

SORNIO's local-first financial store is real, careful engineering. Integer paise with `i128`
intermediates, half-up rounding, one writer transaction per posting, revision-fenced stock,
`operation_id` idempotency with replay-equality checks, append-only ledgers enforced by triggers,
encrypted SQLCipher snapshot export/restore with an owner-password gate and a publication-durability
fix (d17ea7f), a fixed IST business-day rule with 405 lines of date-boundary regression tests, and
a fully local (no-network) retail workflow. That is the strong part, and it is verified as far as
this environment permits.

What prevents acceptance:

1. **This exact SHA has never compiled.** No cargo in this environment; this branch has **zero
   CI runs** for any of its 32 code-line commits (`git rev-list --count main..f91fbcc`; the branch triggers no CI workflow — `ci.yml`/
   `windows-local.yml` run on `push` to `main` and on PRs into enumerated bases only).
2. **The only Windows evidence is red.** On the patch-identical sibling (`a7851fd`, PR #204),
   `local-windows` failed at step 17 (`cargo build --release --locked --example
   cashier_review_bridge`) in ≤3s with exit 1 and no diagnostics, on three consecutive distinct
   agents (…067 @ 10:05Z, …072 @ 10:12Z, …079 @ 10:17Z), after steps 10–12 (cargo test release,
   cargo test debug, installer build) went green in every run. Root cause is unestablished; the
   step-17 shell/PWSH-capture hypothesis is open (recovery report §3); `workflow_dispatch` is
   403-blocked from this sandbox; logs are unreachable. The failure has **not** been attributed
   to the source, but it has **not** been cleared either.
3. **No Windows durability evidence exists for this tree at all** — directory-fsync FFI is
   review-only and has never been compiled on any machine this project controls (Stage 8 §6).
4. **Supplier payables are absent from this branch.** The `purchasing*` line arrives with the
   Phase 22/23 Windows foundation (PR #198, head `98d285c`, SCHEMA v23) — which is open,
   non-mergeable-here, red on `local-windows`/`browser`, and contains its own unresolved issues.
   Mission §13 requires supplier-payable integrity; it cannot be accepted here.
5. **Phase-5 durable-recovery engine is absent** (it exists only on the sibling/PR line):
   restore-side financial verification, recovery fencing, and operation-identity
   `(business, stream, operation)` are not in this tree.
6. **Historical migrations are inspection-verified + DDL-harness-verified only** — the one
   non-additive step (v9 `local_credit_entries` rebuild) passed a 12/12 stock-SQLite DDL
   harness this session, but no migration ran end-to-end on this tree (no cargo); see §5.
7. **Power-loss durability, printer/scanner hardware, installer, upgrade/reinstall, and the
   supervised retail pilot remain BLOCKED/NOT RUN.**

**Final verdict: C.** The path to B and then A is enumerated in §15.

---

## 1. Repository & branch integrity (executed)

All commands executed 2026-11-29 ~11:15–11:25Z on `f91fbcc` (working tree clean before and after
this document was written):

| Check | Result |
|---|---|
| `git rev-parse HEAD` | `f91fbccd48dd1d06099a17ee2ffe1e352d60e481` ✓ matches the mission's last reported HEAD |
| `git status --short --branch` | clean, `arena/ba287d8e-sornio` ✓ |
| `git merge-base HEAD main` | `1cc5c798…` — **main is a full ancestor of HEAD**; nothing on main is missing here |
| `git log --oneline main..f91fbcc` | 32 commits (code under acceptance); +5 docs-only report commits since; **code surface: RUSTSEC lockfile remediation (`4d1a832` rusqlite 0.42 / RUSTSEC-2026-0459, `13f15dc` url 2.5.9 + cookie 0.18.3 / RUSTSEC-2026-0592,-0594), M2 IST business-day fixes/tests, directory-fsync durability fix, E0308 + fmt fixes, docs** |
| `git diff main..HEAD --name-only \| grep -v docs/` | `Cargo.lock` ×2, `packages/local-store/{Cargo.toml,src/{payments,customers,lib,recovery}.rs,src/recovery/tests.rs,src/date_boundary_tests.rs}`, `scripts/verify-native-sqlite.mjs` — **no `apps/`, `components/`, `lib/`, `locales/`, or UI files: zero UX redesign (§11 complied, by construction)** |
| Working tree | clean; no uncommitted artifacts |
| Main, PR #203, PR #204, all branches & evidence | **untouched** — no merge, push, close, delete, force-push performed by this session |
| CI runs on `arena/ba287d8e-sornio` | 14 total, **all** on the pre-M2 "Native lockfile remediation" engineering workflow (06a9431 success 08:18Z); **none** for `68bcc3c`…`f91fbcc` — branch triggers no CI |
| Push record | this session pushed `de8f6bb..f91fbcc` (recovery report), then this acceptance report and its self-audit corrections; remote SHA verified after each push (`git status -sb` clean, upstream matches) |

Branch/PR topology (verified via `gh api` / `gh pr`):

| Ref | Head | State | Local-windows | Notes |
|---|---|---|---|---|
| `main` | `1cc5c79` | — | — | base; ancestor of HEAD |
| PR #198 (Phase 22 Windows foundation) | `98d285c` | open, non-draft, MERGEABLE | **FAIL** (2m28s) | SCHEMA v23; purchasing/restaurant/harness; +183 commits vs main; base of the stack |
| PR #199 | `0a9ec37` | draft (base #198) | — | repair stack |
| PR #201 | `a451f80` | draft (base #199) | **FAIL** | browser/macos also FAIL; Phase-23 upgrade leg SKIPPED |
| PR #203 | `a3c8b18` | draft | — | claimed into #204 |
| PR #204 (M2 candidate) | `a7851fd` | draft (base main) | **FAIL** step 17 (run 46251355677, 2s, agent …079) — CI/PG/browser/lint/audit **PASS** | patch-identical M2 surface to this branch; divergent tree (+Phase-5 engine) |
| `arena/ba287d8e-sornio` (here) | `f91fbcc` | active branch | **no runs** | docs + M2 + RUSTSEC remediation |

`workflow_dispatch` retry this session: **HTTP 403 "Resource not accessible by integration"**
(workflow `396609582`). Step-17 raw logs remain irretrievable from this sandbox (TLS/DNS
failures on signed blob hosts; API scope insufficient). PR #204 `gh pr checks`: local-windows
**FAIL** (2m28s), all else PASS, Supabase Preview skipping.

**Row 1 (repo integrity): PASS.** **Row 2 (M2 integration): PASS** — the M2 fix set is verifiably
present in HEAD (`a64ff36`, `d237330`, `68bcc3c`, `d17ea7f`, `aa6ad95`, `0209ed4` + docs), the
cherry-pick-equivalence audit vs the CI sibling is recorded (Stage 8 §2/§6), and
`scripts/verify-native-sqlite.mjs` 10/10 passed at integration time. Compilation is **not** yet
evidence for this tree — see row 3/4.

---

## 2. What this tree is — and what it is not (scope truthfulness)

The local store (`packages/local-store`) is the financial foundation: products, inventory events,
invoices, checkout, payments/retail, credit customers, identity/RBAC, LAN authority, recovery.
**This branch carries SCHEMA v12, byte-for-byte the schema level of `main`** (`const
SCHEMA_VERSION: i64 = 12;` — `packages/local-store/src/lib.rs:150`; the v12 lane-authority pair
`local_lan_devices`/`local_lan_operations` with immutable-identity triggers is already in `main`).
The sibling `a7851fd` carries **v13** (adds the Phase-5 recovery fence/state machine); the Phase-22
line carries **v23**. Neither advance exists here. No financial table was altered by this branch.

**Not in this tree (present only on the PR #198/#199/#201 Phase-22/23 lineage, red or skipped CI):**

- supplier **purchasing / payables** (`purchasing*`, Phase-22), **restaurant/kitchen** modules,
  **staff_access**, `security_history`, `session_signout`, `schema_rollback` auditor;
- SCHEMA **v23**;
- the **Phase-5 durable-recovery engine**: `recovery/financial.rs` (restore-side financial
  verification), `final_financial_tests.rs`, `financial_tests.rs`, `phase5_tests.rs`,
  `remediation_tests.rs` — present on `a7851fd` (~4,342 added lines vs HEAD) including the
  `(business, stream, operation)` operation-identity fix (P5-NEW-006) and schema-v13 replay-and-attack
  (P5-NEW-004/005). Its absence here means **restore correctness of financial side-effects is not
  demonstrable on this tree**, only snapshot structural validity (digest/manifest/`integrity_check`
  / `cipher_integrity_check`) and publication durability;
- installer upgrade/reinstall end-to-end tests; Windows installed-app harness.

**Consequence for this review.** Architectural strong points that exist here are accepted at the
level stated; architectural strong points that live only on the red Phase-22 line are treated as
**absent**, not borrowed by citation. Where evidence is quoted from the sibling (`a7851fd`), it is
labeled **INFERRED** and never passed off as this SHA's execution.

---

## 3. Financial invariants — audit by inspection (executed: reading; tests: present)

All located in this tree (paths relative to `packages/local-store/src/`):

**Money representation & rounding** (`billing.rs`):
- `line_total(quantity: i64, price: i64) -> i64`: `(quantity as i128 * price as i128 + 500) / 1000` —
  half-up on milli-quantity × paise, i128 intermediate, result bounded by `amount()` (≤ `MAX_VALUE`,
  checked subtraction on `before - quantity` stock path).
- `tax_total(subtotal: i64, bps: i64)`: `(subtotal as i128 * bps as i128 + 5000) / 10000` — half-up,
  bps validated `0..=10000`.
- `subtotal` accumulates via `amount(subtotal as i128 + total as i128)?` — i128 intermediate,
  overflow-checked; `subtotal == 0` rejected (`InvalidInvoice`); `total = amount(subtotal + tax)`.
- `amount()` (shared, `lib.rs`) enforces `0..=MAX_VALUE` and returns `InvalidInvoice` otherwise —
  no silent truncation of paise values; negative totals impossible by construction.

**Atomic checkout / payment / stock deduction** (`billing.rs::post_into`):
- Single immediate transaction (`transaction_with_behavior(Immediate)`); all of the following
  commit or roll back together: `local_invoices` insert (with `AUTOINCREMENT` sequence),
  `local_invoice_actors`, per-line `stock_milli` decrement guarded by `WHERE revision = ?4`
  (0 rows → `StockConflict`), `local_invoice_stock` audit rows, `local_billing_ledger` rows
  (cash|receivables debit, revenue credit, tax_payable), customer credit posting
  (`customers::post_sale` / `post_split_credit` with credit-limit check inside the same tx),
  `payments::invoice_posted` (split-tender journal), `local_billing_audit`, `local_billing_outbox`.
- Credit-limit enforcement (`c.balance_paise(i128) + total > limit` → `CreditLimit` error) happens
  **inside** the posting transaction — no check-then-act race.
- Crash-injection hook `SORNIO_TEST_BILL_CRASH_PHASE=before_commit` exists for tests.
- Failure-injection test proves rollback: trigger on `local_billing_ledger` (`WHEN account='revenue'`
  `RAISE(ABORT)`) → entire post rolls back; products unchanged; all five tables empty; after
  `DROP TRIGGER`, repost succeeds (`billing.rs` reliability tests, see §9 counts).

**Idempotency / no duplicate posting**:
- `operation_id` is the client-supplied `id`; replay with identical raw request returns the stored
  invoice (`SELECT ... FROM local_invoices WHERE id=?1` → byte-compare `request`; mismatch →
  `OperationConflict`); canceled IDs rejected; prepared-checkpoint enforced (`CheckoutActive`).
- `simultaneous_exact_retries_post_once` test spawns two threads on two `Store` instances over the
  same DB → exactly one post wins; revision advanced exactly once (see a7851fd CI for executed green).
- `local_invoice_stock`, `local_billing_ledger`, etc. carry composite PKs; `local_retail_*` tables
  carry `operation_id` PKs/`UNIQUE` where applicable; `credit_sale_once` / `credit_reverse_once`
  unique indexes guarantee one `sale` entry per invoice and one reversal per reversal-target.
- Outbox pattern: `local_billing_outbox` / `local_retail_outbox` rows inserted in the same tx;
  delivery is idempotent by construction (consumer replays must key on `operation_id`).

**Inventory integrity**:
- `local_products.stock_milli >= 0` CHECK; `revision > 0` CHECK; `quantity_milli > 0`;
  `before_milli >= quantity_milli`; `after_milli = before_milli - quantity_milli` — the last is
  **executed** this session (insert with mismatched `after` rejected).
- Unique partial index `local_products_sku ON local_products(sku) WHERE sku <> ''`.
- Append-only `local_inventory_events` (BEFORE UPDATE/DELETE triggers, mobile-included), with
  `local_inventory_actors` / `local_inventory_pending` (one pending op per actor) /
  `local_inventory_outbox` receipt layer (v10 migration).
- Revision fence: line carries `expected_revision`; mismatch → `StockConflict` **before** any write.

**Payable/ledger semantics** (cash & credit side are in this tree; **supplier payables are not**):
- `local_billing_ledger`: append-only by trigger; `account CHECK IN (cash, receivables, revenue,
  tax_payable)`; `amount_paise <> 0`; PK `(invoice_id, account)`.
- Credit sale posts `sale` entry + `opening` guards above; split tender banks cash first, books
  only the credit part as debt (`post_split_credit`), requires parts to sum exactly to invoice
  total (`InvalidPayment` otherwise).
- Ledger **balances are surfaced as decimal strings** (`LedgerBalances.cash_paise: String`) to
  avoid JS safe-integer truncation in the desktop UI (`checkout.rs`).

**Auditability**: `local_identity_audit` (append-only triggers), `local_billing_audit` /
`local_retail_*` events (append-only), per-invoice actor attribution (`local_invoice_actors`,
immutable), `identity::guard()` enforces permission + writes audit inside the tx. Retention by
design (no-delete triggers). **Executed this session**: audit DELETE rejected.

**Conclusion (inspection):** the financial core's invariants are sound and mutually reinforcing.
Weaknesses: (i) `LOCAL_INVOICES.sequence` relies on `sqlite_sequence` for the human number
(`S-{seq:012}`) — correct under autoincrement but coupled to SQLite; (ii) `i64` paise ceilings
(`MAX_VALUE` = 9 ✕ 10¹²-ish units documented in CHECK constraints `<= 9000000000000`) bound catalog
prices — acceptable for retail, must be documented in any pilot guide; (iii) supplier-side
financial integrity is **absent**, not merely unverified.

---

## 4. Backup, restore, recovery & publication durability (inspection + local execution)

**Export (`recovery.rs::export`)** — executed-reading, not run here:

- `ATTACH DATABASE … AS recovery_export KEY ?2` with the **recovery passphrase (separate from the
  login password)**; `PRAGMA recovery_export.journal_mode=DELETE; synchronous=FULL;`;
- export executed **inside the writer transaction** via `sqlcipher_export('recovery_export')` —
  i.e., the snapshot is a *consistent, committed* database, not a live-file copy. **It does not
  open the live main DB file for reading, so no WAL-sidecar reasoning is required at all** —
  consistent with the constraint that no file-copy of a WAL database is a backup.
- `sornio_backup_manifest` table added post-export with `FORMAT`, `SCHEMA`, id, created, SHA-256
  digest; `validate()` runs `PRAGMA cipher_integrity_check` (page-level, encrypted) plus
  `PRAGMA integrity_check`; schema gate `version > SCHEMA_VERSION → NewerSchema`, verified via
  handoff table `sornio_backup_manifest`.
- Size caps (`MAX_BYTES`), `cipher_page_size=4096` + `page_count*4096 == file length` cross-check
  on restore, digest match demanded before any restore write.
- **Publication durability** (`publish()` + d17ea7f): temp file created **in the destination
  directory** (same device), `sync_all()` on the file, `persist_noclobber()` rename (atomic,
  non-replacing), then **flush of the owning directory's metadata** (`sync_all` on the directory) —
  including a Windows FFI path (`MoveFileExW`/`FILE_FLAG_BACKUP_SEMANTICS` equivalents review-only).
  Fault-injection points `PUBLISH_FAULT_FLUSH / RENAME / DIR_SYNC` exercise pre/post-rename crash
  points; failure-injection test coverage added in d17ea7f (recovery/tests.rs).
- Restore (`verified()` / `restore()`): copies to temp, verifies cipher+page-size envelope,
  **authenticates the archive owner's original password**, `Settings` permission required,
  preview with fingerprints, confirmation string, single-writer commit — never trusts a backup
  filename or digest alone.

**Verified vs not (explicit):**

| Claim | Status |
|---|---|
| Export is transactional (`sqlcipher_export` inside writer tx) | Inspected — PASS-by-design |
| Snapshot authenticates before restore | Inspected — PASS-by-design |
| Publication survives crash-before/after rename; directory entry flushed | Implemented (d17ea7f); **never compiled or executed anywhere we control** (Windows FFI cfg) → INFERRED, weakest durability claim in this tree |
| Backup/restore executed on Windows NTFS/ReFS | NOT RUN (no Windows) |
| Forced-termination end-to-end recovery (kill -9 between steps) | NOT RUN here; sibling CI green for steps 10–11 on Windows; step 17/18 blocked |
| Power-loss (actual power cut) durability | **BLOCKED** — no power-cut rig exists; sync APIs alone prove nothing and are not accepted as proof |
| WAL-mode main DB file copy accepted as backup | **Rejected by design** — no such path exists in this tree |

---

## 5. Migration & upgrade-safety audit (§6) — inspection + partial DDL execution

Fresh path `user_version=0 → 12` (single `Immediate` tx, `lib.rs:201-265`), each step gated on a
**re-read `locked_version` after the write lock is held** (`locked>SCHEMA_VERSION → NewerSchema`,
fail-closed):

1. `==0` → create `workspace_draft` (singleton);
2. `<2` → `workspace_history` (+ copy rows), pragma `=2`;
3. `<3` → `workspace_access` (+ seed singleton row), `=3`;
4. `<4` → catalog (`local_products`, `local_inventory_events`, SKU partial unique index,
   append-only triggers), `=4`;
5. `<5` → billing (5 tables `local_invoices` / `local_invoice_stock` / `local_billing_ledger` /
   `local_billing_audit` / `local_billing_outbox` + 10 append-only triggers + immutable
   `PRAGMA user_version=5`), `=5`;
6. `<6` → checkout (`local_checkout`, `local_checkout_canceled` + immutability triggers), `=6`;
7. `<7` → identity (`local_identity`, `local_principals`, `local_identity_audit`,
   `local_invoice_actors`; owner-immobility & audit append-only triggers;
   `local_checkout.actor_id` added), `=7`;
8. `<8` → customers (5 tables + 10 triggers + two INSERT-SELECT backfills from
   `local_billing_ledger WHERE account='receivables'`: seed `local_customers`, then
   `local_credit_entries` sale rows joined to `local_invoices` — additive INTO NEW tables;
   existing financial rows are never mutated), `=8`;
9. `<9` → payments/retail (17 tables + trigger loops + legacy credit-cash activity replay
   **and one non-additive rebuild**: `local_credit_entries` is recreated with a widened
   `kind` CHECK (adds `'return'`) — `CREATE TABLE …_new`, copy `INSERT INTO … SELECT *`
   (rows and `sequence` preserved), `DROP TABLE local_credit_entries`,
   `ALTER TABLE … RENAME`, indexes recreated (`credit_sale_once`, `credit_reverse_once`,
   `customer_credit_history`, `credit_invoice_links`) — payments.rs:1718, executed inside the
   migration transaction, row-preserving; this is the ONLY DROP of a financial table in the
   production migration path, and the only place a committed rows-set is copied wholesale),
   `=9`;
10. `<10` → inventory receipts (`local_inventory_{actors,pending,outbox}` + triggers), `=10`;
11. `<11` → recovery identity (`local_recovery_identity`, `local_recovery_audit`; scope check:
    generation bound to `local_identity.business_id`, mismatch → `BackupBusinessMismatch`;
    poisoned identity → access refused), `=11`;
12. `<12` → LAN authority (`local_lan_devices`, `local_lan_operations`; device identity immutable,
    revocation-not-deletion, `read_only|cashier` capability enum), `=12` — **final level**.

Properties verified by inspection **and one executed DDL harness**: every step is additive
except the single v9 `local_credit_entries` rebuild above; test fixtures drop freely
(`#[cfg(test)]` only, e.g. `version_one_migration_preserves_draft_and_seeds_history` resets to
`user_version=1` behind cfg(test)); `NewerSchema` rejects future versions at open, including
mid-migration via the `locked_version` re-read; the only wholesale row copy is the v8→v9
`INSERT INTO local_credit_entries_new SELECT *`, which was **executed this session** against a
v8-shaped database (`/tmp/m2-verify/v9_rebuild_check.mjs`, stock SQLite, 12/12 PASS):
rows preserved 2/2, `sequence` values preserved exactly, `sqlite_sequence` preserved,
all four indexes recreated, widened `kind` enum enforced before/after, `UNIQUE(operation_id,
customer_id)` and `invoice_id` FK still enforced after the rebuild. The full store-level
execution of the 8→9 upgrade with financial rows (`v8_migration_preserves_financial_rows_and_
seeds_legacy_cash_activity`, payments_tests.rs:1173) **exists in this tree, has not been executed
here (no cargo), and is executed green on the sibling CI lineage** (a7851fd carries the identical
test; its cargo test legs pass). Migration DML sites, complete inventory: v7 `INSERT INTO
local_invoice_actors SELECT` (attribution seed), v8 customers backfills ×2, v9 credit_entries
rebuild + legacy credit-cash activity INSERT, v10 `local_inventory_actors` seed, v11 recovery
identity seed. No production migration step deletes a committed financial row; none rewrites one
either (the rebuild drops/recreates the container, not the values).

**Gaps:** (i) **no end-to-end execution evidence on this tree** — no cargo; every `Store::open`
re-runs the gates but nothing has run for this SHA (§1); sibling CI executes the path implicitly
on every test open and is green (its schema text is v13, a superset containing this entire path
incl. the v9 rebuild and the v8_migration test); (ii) **v13 (Phase-5 recovery fence: restore-side financial verification,
`final_financial_tests`/`phase5_tests`, operation-identity `(business, stream, operation)`) and v23
(Phase-22: purchasing/restaurant/kitchen/staff-access/schema-rollback auditor) are entirely absent**
from this tree and cannot be audited here; (iii) downgrade story — intentionally none
(`NewerSchema`), correct for a financial store; (iv) pre-v12 legacy partial fixtures untestable by
construction (first open migrates) — carried forward from Stage 8; (v) `workspace_history` unbounded
(20-row `saved_copies` read cap via `HISTORY_LIMIT`, but the table itself is never pruned) —
documented, not a correctness defect.

**Status: INFERRED.** Executed: the single non-additive DDL step's semantics (12/12, stock
SQLite). Not executed: the full `Store::open` migration path, the v8_migration store-level test,
and any Windows-variant run.

## 6. Date-boundary & business-day correctness (M2 carry-in)

- Single shared constant `BUSINESS_DAY_UTC_OFFSET` is the only business-day definition used in
  this tree (`lib.rs` / `payments.rs` / `customers.rs`); the duplicated IST helper was removed
  (d237330); offset is +330 minutes (Asia/Kolkata), documented and pinned (a64ff36).
- 20 date-boundary regression tests (`date_boundary_tests.rs`, 405 lines): same-day/yesterday/tomorrow
  edges, DST-transition-adjacent UTC times, month/year/leap boundaries, timestamps at exact offset
  cut-off, attribution via `date(created_at,'+330 minutes')` in ledger/due-date computations.
- Stage 8 recorded **17/17 local passes** (pre-expansion file) and negative space (failed before/after
  midnight assertions) on this machine; expanded to 20 tests since (68bcc3c) — expansion executed by
  inspection only (§12).
- Fixed-offset limitation: **per-shop timezone configuration does not exist** (product decision
  outstanding; deliberately not silently implemented here). A Punjab shop and a hypothetical Nepal
  deployment would share the IST offset — flagged, not fixed.

**Status: INFERRED (local Linux execution of the pre-expansion suite; Windows NOT RUN).**

---

## 7. Offline retail workflow (structural)

- `packages/local-store` has **zero network dependencies**: no `reqwest`, `tokio`, `hyper`, `tonic`;
  the only network-shaped literal in the tree is the string `"Saved offline"` (`device.rs:66`).
- All retail flows — checkout, split-tender payments, refunds, floats, closings, credit ledger,
  receipts, label printing data preparation — execute against the local SQLCipher DB.
- Desktop shell (Tauri) talks to the store through native commands; browser/PWA path uses the same
  domain packages with a service worker (`verify:pwa` exists in the JS gate list).
- LAN authority mode is explicitly capability-scoped (`read_only`/`cashier`) with device-identity
  immutability and revocation (not deletion) — inspected, not exercised.
- Sync-to-cloud (replication) is append/replication-based and **not** required for offline sale.

**Status: INFERRED (inspection + zero-dep proof; end-to-end offline session NOT executed here).**

---

## 8. Performance at scale — EXECUTED (2026-11-29, this session)

Harness: `/tmp/m2-verify/scale_and_adversarial.mjs` — production DDL from this tree applied to
stock SQLite (`node:sqlite`, WAL, `foreign_keys=ON`), 10,000 products (`SKU-000001..SKU-010000`,
rice/dal/atta catalog shape), 50,000 invoices each joined to one stock movement; payload
`json_extract(payload,'$.createdAt')` exercised exactly as production attribution does.

Environment caveat (explicit): stock SQLite (not SQLCipher), Linux, 2 shared vCPUs, tmpfs-class
storage — **not** Windows, **not** the vendored OpenSSL build, **not** concurrent load. Numbers are
a lower bound on capability, not a Windows certification.

```
schema built in 0.060s
adversarial DDL: 8/8 PASS (FK invoice required; invoice UPDATE rejected;
                         after=before-qty CHECK; ledger account enum;
                         retail journal integer amount; stock >= 0 CHECK;
                         duplicate invoice id; identity audit DELETE rejected)
10k products seeded in 0.031s · 50k invoices+movements in 0.197s · db file 10.3 MB
PASS  reopen: PRAGMA integrity_check                             0.042s
PASS  sku barcode point lookup (unique index)                    0.000s
PASS  10k-row scan count WHERE stock_milli<2500                  0.000s
PASS  prefix search LIKE 'Product 777%' (no index)               0.000s
PASS  contains search LIKE '%atta%' (no index)                   0.001s
PASS  business-day attribution over 50k invoices (GROUP BY date) 0.021s
PASS  join 50k invoices → stock (1 line each)                    0.009s
PASS  count invoices                                             0.000s
PASS  PRAGMA wal_checkpoint(TRUNCATE)                            0.001s
process RSS after fixture: 57 MB
RESULT: 8 passed, 0 failed
```

Observations: point lookup & scans are instant at fixture size; the un-indexed name `LIKE` is
tolerable at 10k rows but would be the first index candidate for 50k+ SKU catalogs; business-day
attribution is a 21 ms full scan — acceptable at 50k invoices, and the invoice table grows ~1 row
per sale (years of headroom). **No benchmark exists for the crypto path** (SQLCipher page crypto
adds I/O-path overhead not measured anywhere we control).

Earlier executed evidence (Stage 8, this machine): native-SQLite verification 10/10; adversarial
atomicity 5/5; WAL/integrity 8/8; cashier fixture 10/10; scale/correctness fixtures recorded.

**Status row: INFERRED (executed, non-target environment).** No PASS is claimed for Windows.

---

## 9. Rust test surface present in this tree (counts by `#[test]`; NOT executed here)

| File | tests | File | tests |
|---|---|---|---|
| `payments_tests.rs` | 40 | `billing.rs` (inline) | 15 |
| `date_boundary_tests.rs` | 20 | `billing_reliability_tests.rs` | 12 |
| `recovery/tests.rs` | 28 | `catalog.rs` (inline) | 6 |
| `authorization_tests.rs` | 24 | `checkout.rs` (inline) | 6 |
| `customers_tests.rs` | 23 | `replication_matrix_tests.rs` | 4 |
| `phase3_reliability_tests.rs` | 15 | `inventory_recovery_tests.rs` | 11 |
| — | — | **Σ counted** | **204** |

Sibling (`a7851fd`, patch-identical M2 surface) executed green on Linux CI for: `cargo test
release` + `debug` (bash), installer build (Windows step 12), browser workflow step 8 (10:21:50Z),
replication-postgres workflow. **This tree: compiled nowhere we control; zero CI runs exist.**

---

## 10. Dependency & supply-chain audit

- `packages/local-store/Cargo.toml`: rusqlite **0.42** `bundled-sqlcipher-vendored-openssl`
  (RUSTSEC-2026-0459 remediation `4d1a832`, in HEAD history) — vendored OpenSSL pinned via
  lockfile; `packages/local-store/Cargo.lock` and `apps/desktop/src-tauri/Cargo.lock` regenerated
  (a99489f) with `cargo` at remediation time.
- `url 2.5.9` / `cookie 0.18.3` bumps (RUSTSEC-2026-0592/-0594, `13f15dc`) present in HEAD.
- `packages/local-store/Cargo.toml` windows-only deps: `fs2`, `keyring/windows-native`, `zeroize`,
  `windows-sys 0.61` (`Win32_Storage_FileSystem` — used by the uncompiled directory flush) — all
  Windows-path, none compiled here.
- `cargo audit` **not executed** (no toolchain); sibling `audit` CI job **PASS** on `a7851fd` (and
  earlier remediation runs published audit JSON).
- **EXECUTED here (2026-11-29):** `npm audit --omit=dev --audit-level=high` (root) →
  **1 moderate** (`next` 16.0.0–16.4.4, GHSA-mfr8-8qww-v76h et al.; fix `next@16.4.6`, outside the
  current stated range — requires deliberate dependency bump, not `--force`); exit 0 at `--high`
  threshold. `cd apps/desktop && npm audit --omit=dev --audit-level=high` → **0 vulnerabilities**.
- Workflow integrity: all 9 `.github/workflows/*.yml` parse (validated this session) including
  `windows-local.yml`, `ci.yml`, `replication-postgres.yml`, `mobile.yml`.

**Status row: PASS** (executed at `--high` threshold: zero high/critical advisories in the shipped
dependency set; one moderate Next.js advisory tracked below; cargo audit cited as INFERRED from
maintainer-line CI + lockfile state, disclosed as not re-executed).

---

## 11. RBAC & auditability

- Roles: `owner | manager | assistant_manager | cashier` (CHECK constraint); exactly one owner
  enforced by partial unique index `single_local_owner`; owner cannot be demoted/disabled
  (`owner_no_change` trigger); principals cannot be deleted (`Disable staff instead of deleting
  identity`).
- 16+ permission scopes inspected (`View, Reconcile, CustomerRead, ManageCustomers, CollectCredit,
  CreditPolicy, CorrectCredit, Sell, AddItem, CorrectStock, Reports, Refund, …`); `identity::guard()`
  wraps every mutating path with permission check **and audit write, in the same tx** (e.g.
  `post_into` calls `identity::guard(Permission::Sell, "sale.posted", operation_id)`).
- Argon2id password hashing (`argon2 0.5.3` + `zeroize`); lockout counters
  (`failed_attempts 0–5`, `retry_after`) CHECK-constrained in `local_principals` and `workspace_access`.
- Append-only audit: `local_identity_audit` triggers (no update/delete) — **executed this session**;
  billing/retail/customer journals append-only by trigger — same enforcement class.
- LAN authority: device identity immutable; devices revoked, never deleted; `capability` enum
  `read_only|cashier`.
- 24 authorization tests + credential tests present (not executed here).

**Status: INFERRED** (strong inspection + trigger enforcement executed in harness; Rust suite not run here).

---

## 12. Execution ledger (what was run, where, when, outcome)

| # | Evidence | Where | Result |
|---|---|---|---|
| 1 | `gh api` runs/PRs inventory; PR #204 checks; dispatch attempt | this session, network | recorded in §1 |
| 2 | DDL adversarial battery (8 checks) via `node:sqlite` harness on production DDL | this machine, 2026-11-29 | **8/8 PASS** (output §8) |
| 3 | Scale fixture 10k products / 50k invoices | this machine, 2026-11-29 | executed; timings §8 |
| 3b | v8→v9 `local_credit_entries` rebuild DDL (rows/sequence/indexes/CHECK/FK) | this machine, 2026-11-29 | **12/12 PASS** (§5) |
| 4 | `npm audit --omit=dev --audit-level=high` (root; apps/desktop) | this machine, 2026-11-29 | 1 moderate (root); **0** (desktop) |
| 5 | Workflow YAML validation (9 workflows) | this machine, 2026-11-29 | all parse |
| 6 | Stage 8 local suites (pre-compaction, this machine) | 2026-11-29 | native-sqlite 10/10; atomicity 5/5; WAL/integrity 8/8; date-boundary 17/17 (older suite) |
| 7 | `a7851fd` (PR #204) CI: browser step 8 PASS (10:21:50Z); cargo test bash PASS ×2; installer step 12 PASS ×4 runs; PG workflow PASS; audit PASS; lint PASS | GitHub Actions | **sibling evidence only** |
| 8 | `a7851fd` local-windows step 17 **FAIL** ×3 (exit 1, ≤3s, no diagnostics) | GitHub Actions | recorded §1 |
| 9 | Rust compile/test of this SHA | — | **NOT RUN** (no toolchain) |
| 10 | Any Windows execution of this SHA | — | **NOT RUN** |
| 11 | Installer build/install, upgrade/reinstall, Inno Setup packaging | — | **NOT RUN** |
| 12 | Power-cut durability | — | **BLOCKED** (no rig) |
| 13 | Printer/scanner/cash-drawer hardware gates | — | **BLOCKED** (no hardware) |
| 14 | Supervised retail pilot | — | **BLOCKED** (depends on 11–13) |

---

## 13. Acceptance matrix — 27 enumerated areas (mission §13)

Statuses per mandate: PASS · FAIL · BLOCKED · NOT RUN · INFERRED. “Sibling” = `a7851fd` evidence
(patch-identical M2 changeset; tree divergent — see §2). Every BLOCKED names its dependency.

| # | Area | Status | Evidence / exact dependency |
|---|---|---|---|
| 1 | Repository/branch integrity | **PASS** | §1 — executed: ancestry, clean tree, SHAs recorded |
| 2 | M2 integration | **PASS** | §1 — executed: fix set present (a64ff36…0209ed4), cherry-pick-equivalence audit (Stage 8 §6); verify-native-sqlite 10/10 at integration time |
| 3 | Rust compilation | **NOT RUN** | No cargo in this environment; **zero CI runs for this branch**; sibling Linux CI PASS ≠ this SHA |
| 4 | Windows compilation | **INFERRED (red gate)** | Sibling steps 10–12 (cargo test release/debug, installer) green in all four runs — but step 17 (`cashier_review_bridge` fixture, pwsh, 2s, exit 1) red ×3 on distinct agents; root cause unestablished; dispatch 403; this SHA never built on Windows. **The milestone cannot close while this gate is red.** |
| 5 | SQLite integrity | **PASS** | EXECUTED here: 8/8 adversarial DDL + `integrity_check` clean at 50k rows (§8); `cipher_integrity_check` enforced on export/restore by inspection |
| 6 | Date-boundary | **INFERRED** | Local execution 17/17 (older suite) recorded Stage 8; 20-test suite present; Windows NOT RUN; shared constant pinned & inspected |
| 7 | Financial transaction atomicity | **INFERRED** | Failure-injection rollback test present (trigger abort ⇒ zero rows in 5 tables); i128 arithmetic inspected; sibling CI green; **not executed on this SHA** |
| 8 | Idempotent recovery | **INFERRED** | `operation_id` replay-equality + `OperationConflict` paths inspected; `simultaneous_exact_retries_post_once` present; sibling CI green; not executed here |
| 9 | Inventory integrity | **INFERRED** | Revision fence (`WHERE revision=?4`), stock CHECKs **executed** (this harness); append-only triggers inspected; sibling CI green |
| 10 | Supplier payable integrity | **NOT RUN** | **Not implemented on this branch** — arrives with Phase 22 (PR #198, head 98d285c, SCHEMA v23, `purchasing*`); that line is open, non-integrated, red on local-windows/browser. Dependency: maintainer-authorized integration of the purchasing module + its own acceptance pass |
| 11 | SQLCipher | **INFERRED** | `rusqlite 0.42 bundled-sqlcipher-vendored-openssl` pinned; sibling Linux CI executed a linked-`cipher_version` assertion green; this SHA never compiled anywhere; export path inspected (ATTACH … KEY) |
| 12 | WAL recovery | **INFERRED** | 8/8 local WAL/checkpoint/integrity (this machine, stock SQLite); recovery suite green on sibling CI (steps 10–11 Windows, step 7 browser); Windows forced-termination NOT re-verified (step 17/18 red/blocked) |
| 13 | Backup consistency | **INFERRED** | Export = in-transaction `sqlcipher_export` + manifest + SHA-256 + `cipher_integrity_check` (inspection); publication durability fix d17ea7f present with fault-injection tests; sibling CI executed the suite green; this SHA: not executed; Windows publication never compiled |
| 14 | Restore consistency | **INFERRED** | Owner-password + Settings gate, digest/page-count/cipher verification inspected; restore never executed for this SHA; **restore-side financial verification (Phase-5 engine) absent from this tree** — only structural validity is demonstrable here |
| 15 | Historical migrations | **INFERRED** | §5: additive-only 0→**12** except the single v9 `local_credit_entries` rebuild — its DDL semantics **executed 12/12** this session (stock SQLite); store-level `v8_migration_preserves_*` test present, not executed here, green on sibling CI; `NewerSchema` fail-closed; Phase-5 v13 / Phase-22 v23 histories absent here |
| 16 | Windows directory durability | **INFERRED** | d17ea7f `sync_parent_directory` FFI (flush owning dir) — code present, **never compiled or executed on any controlled machine**; Windows FFI validated by review only |
| 17 | Power-loss durability | **BLOCKED** | Dependency: power-cut harness (programmable PSU or pull-the-plug rig + NTFS and ReFS volumes) **does not exist**; sync/fsync evidence is explicitly not accepted as proof |
| 18 | Offline retail workflow | **INFERRED** | Zero network deps in local-store (inspected); all retail flows local; PWA path exists (`verify:pwa`); end-to-end offline session NOT executed here |
| 19 | Windows installer | **INFERRED (build) / NOT RUN (accept)** | Sibling step 12 `npm run desktop:build` green in all 4 runs (Windows) — the Tauri bundle builds; **installation itself, Inno Setup `desktop/windows/setup.iss` packaging, and install-from-scratch are NOT RUN anywhere**; PR-line installer line red/not integrated |
| 20 | Upgrade/reinstall | **NOT RUN** | Dependency: installed-app acceptance on Windows (VM or physical) with in-place migration upgrade (…→v12 on this tree; …→v13/v23 if the Phase-5/22 lines are integrated first) and reinstall preserving data; does not exist for this SHA; PR #201 Phase-23 upgrade leg SKIPPED |
| 21 | Performance at scale | **INFERRED** | §8 — executed this session at 10k products/50k invoices (stock SQLite/Linux): integrity 42 ms, attribution 21 ms, join 9 ms, RSS 57 MB; **not Windows, not SQLCipher crypto path, not concurrency** |
| 22 | RBAC/auditability | **INFERRED** | Permission matrix + owner-immobility + audit append-only triggers (one executed here); argon2id; 24 authorization tests present; sibling CI green |
| 23 | Browser CI | **INFERRED** | Sibling `workspace-browser.yml` step 8 **PASS** 10:21:50Z on `a7851fd`; **this branch has no CI runs at all**; not re-runnable from here |
| 24 | PostgreSQL concurrency CI | **INFERRED** | Sibling `replication-postgres.yml` **PASS** on `a7851fd` (native migration re-runnable, inserts-fenced); M2 surface touches no replication code; **NOT RUN for this SHA** |
| 25 | Dependency audit | **PASS** | EXECUTED here at `--high` threshold: root audit → 1 moderate (next 16.0.0–16.4.4; fix available as deliberate bump, not `--force`), apps/desktop → **0**; RUSTSEC lineage already remediated in HEAD (rusqlite 0.42, url/cookie); sibling audit step PASS; `cargo audit` not re-executed locally (disclosed) |
| 26 | Physical printer/scanner | **BLOCKED** | Dependency: physical receipt printer, barcode scanner, cash drawer (ESC/POS or Windows drivers) + a Windows test machine; none available; apps/desktop `check-statement-print.cjs` etc. are browser-PDF/node-harness level only |
| 27 | Supervised retail pilot | **BLOCKED** | Dependency: accepted installed build (rows 19–20 green) + hardware (row 26) + pilot plan per `docs/reviews/single-pc-pilot-2026-10-31.md` and `windows-physical-pilot-acceptance-plan-2026-11-02.md` — none of the prerequisites are accepted yet; pilot would certify nothing today |

Tally: **PASS 4 · INFERRED 17 · NOT RUN 3 · BLOCKED 3 · FAIL 0** (the Windows gate, row 4, is recorded honestly as INFERRED-red rather than FAIL because the failure signature is runner-implicating and unattributed; if the maintainer re-run attributes step 17 to the tree, row 4 becomes FAIL and this verdict degrades to D without further ceremony — see §15).
The mission text enumerates 27 areas (not 28 as carried in an earlier working note); all 27 are
scored and none is omitted.

---

## 14. §14 — The five acceptance milestones (kept separate, as required)

| Milestone | Status here | What it would require |
|---|---|---|
| **(1) Software implementation acceptance** | **NOT GRANTED (conditional pass at best)** | The tree is strong by inspection and by stock-SQLite execution, but the exact SHA has never compiled anywhere. Granting (1) today would be accepting on INFERRED evidence — contrary to this mission's evidence rules. Close-out: green `cargo test` on Linux **and** Windows for this tree via a re-integration (or a green `local-windows` on PR #204 containing this exact changeset), plus migration execution evidence |
| **(2) Installed-app acceptance** | **NOT ACHIEVED** | Inno Setup packaging executed; install on clean Windows; app opens SQLCipher DB; backup→restore→reopen cycle on installed app; in-place migration path (…→v12 here; v13/v23 if the Phase-5/22 lines are later integrated) without data loss; uninstall/reinstall preserving data. Not started; no environment |
| **(3) Hardware acceptance** | **BLOCKED** | Receipt printer print-fidelity, scanner intake, cash-drawer pulse, weight parsing (kg units), on the installed build. No hardware available |
| **(4) Supervised retail pilot acceptance** | **BLOCKED** | Milestones 2–3 green first, then a real shop (Ludhiana Punjab target) running the store for a defined tail period with supervised discrepancy review against `windows-pilot-correctness.md` criteria. Not scheduled |
| **(5) Production release authorization** | **NOT GRANTED** | Explicitly out of reach: requires (1)–(4) + release signing (Authenticode) + P&L of gates + maintainer sign-off. Nothing in this document authorizes release |

---

## 15. Final verdict and path to acceptance

### **Verdict C — significant gaps; do not pilot; do not release.**

Why not A or B: B ("accepted, external gates pending") requires that everything under our control be
green and only external gates (hardware, pilot) outstanding. Here, the foundational gate —
compiling this exact tree on Windows — is not merely external, it is **failing on the sibling** and
**absent everywhere for this SHA**; the restore-side financial verifier is **missing**, not pending;
supplier payables — an enumerated acceptance area — **do not exist on this branch**; and no
installed-app or durability evidence exists. Why not D: nothing executed disproves the financial
core; the failures are of evidence, sequencing, and environment — not (yet) of the artifact. If the
maintainer's step-17 re-run attributes the failure to this changeset, the correct verdict becomes D
immediately upon attribution.

### Exact maintainer actions to move C → B → A (in order)

1. **Unfreeze the Windows gate** (needs maintainer authorization already on file from Stage 8): one
   PR-#204 `local-windows` re-run after the authorized diagnostic edit — convert step 17 to
   `shell: bash` + captured output (`scripts/verify-*.mjs` discipline of every adjacent step). One
   green run on the exact tree closes row 3/4; a failure with real diagnostics re-opens row 4 as FAIL.
2. **Re-integrate this branch into PR #204's tree** (or equivalent) so the *exact accepted SHA*
   compiles and tests green on Linux + Windows; record run IDs here.
3. **Supplier payables or explicit descope.** Either integrate the `purchasing*` surface (PR #198
   line: first its own acceptance pass — CI green, review, conflicts vs main) or amend the
   foundation's scope statement with maintainer sign-off and remove/reword row 10.
4. **Decide on the Phase-5 recovery engine.** Either integrate `recovery/financial.rs` + restore-side
   financial verification (PR #198/#201 line) with its adversarial suite green, or obtain written
   sign-off that "structural snapshot validity" (this tree) is the accepted restore bar — rows
   13/14 flip to PASS only on that signed decision.
5. **Execute migrations** (0→12 fresh, an 8→9-style seeded legacy upgrade exercising the credit_entries rebuild, NewerSchema rejection; and, if the lines land first, 12→13/…→23)
   in CI; paste run IDs. Row 15 flips to PASS.
6. **Windows installed-app pass**: package, install on clean VM, run install→backup→restore→upgrade
   (…→v12 here, or higher if integrated) cycle at the integrated schema level, reinstall-with-data, document. Rows 19/20 → PASS.
7. **Power-cut rig**: at minimum pull-the-plug × N on NTFS and ReFS with pre/post
   `PRAGMA integrity_check` + `cipher_integrity_check` + full ledger reconciliation. Row 17 → PASS
   or formally waived in writing.
8. **Hardware gates** on the installed build (printer/scanner/drawer). Row 26.
9. **Supervised pilot** in a Ludhiana shop with daily reconciliation. Row 27 → (4) milestone.
10. **Re-record this verdict** (B at best before pilot; A only after pilot + release checklist +
    separate production-authorization decision).

### Residual risks carried by Verdict C

- Next.js **moderate** advisory (row 25) — schedule the `next@16.4.6` bump deliberately; do not
  `--force`.
- Fixed IST business day (§6) — per-shop timezone outstanding; if SORNIO sells beyond IST, a
  wrong-tz ledger cut-off is *silent* wrongness, not a crash.
- `local_invoices.sequence`/`AUTOINCREMENT` coupling to SQLite internals — documented; acceptable
  for single-store; revisit for multi-store.
- The uncompiled Windows FFI (`sync_parent_directory`) is a **correctness-critical** path sitting
  on review alone until step (1)–(2) above land.
- The red step-17 gate might, on diagnosis, be nothing — but it might also be the first visible
  symptom of a host-level toolchain rotation (pwsh/rustup PATH drift) that would also affect a
  customer's fresh install. Both readings are open; neither permits acceptance today.
- This branch has **no CI safety net**: any future push also runs nothing. Do not "just push".
  Re-integration (step 2) restores that net.

### Preservation attestations

`main` @ `1cc5c798` untouched; PR #198/#199/#201/#203/#204 untouched and unmerged; all branches and
prior reports byte-preserved (Stage 8 verdict D remains authoritative for its stage; the M2 recovery
report's verdict B likewise unmodified); no workflow was edited; no release, tag, or deployment
created; no branch created/deleted/switched/renamed; no force-push. This document is the only new
artifact of this session (plus nothing else).

---

## Appendix A — exact identifiers

- Branch: `arena/ba287d8e-sornio` · HEAD: `f91fbccd48dd1d06099a17ee2ffe1e352d60e481` · tree: clean
- main: `1cc5c798d1eada9a16463213b0776c01e99d36f9` · sibling a7851fd: `a7851fda89582f5dc08207f947e659f677c0ac7c`
- P198: `98d285cba1…` (non-draft, MERGEABLE, local-windows FAIL) · P199: `0a9ec374b3…` · P201: `a451f80…` · P203: `a3c8b18f2b8c304f5e57a880d65582e4a580f44a` · P204: `a7851fd`
- Runs: PR #204 local-windows `46251355677` / job `141310078385` (2s, step 17, exit 1, agent …079, 10:17Z); last green `743dedd` 09:13Z (agent …064); bfcc0e3 `…067` 10:05Z; 5c7f999 `…072` 10:12Z; dispatch retry HTTP 403 (workflow `396609582`)
- SCHEMA_VERSIONs: main **12** (`lib.rs:150`) · this branch **12** (`lib.rs:150`, unchanged) · sibling `a7851fd` **13** (`lib.rs:162`, Phase-5 recovery fence) · Phase-22 line **23** (`lib.rs:200`)
- Test inventory (HEAD): `#[test]` Σ 204 (date_boundary 20, recovery 28, payments 40,
  authorization 24, customers 23, phase3 15, billing_reliability 12, inventory_recovery 11,
  billing 15, catalog 6, checkout 6, replication_matrix 4)
- DDL surface: 76 `CREATE` statements / 25 tables extracted by `/tmp/m2-verify/extract_ddl.py`
  (regex; format-driven DDL and trigger loops enumerated in §3/§5)
- Executed harness outputs: §8 and §5 (12/12 v9-rebuild DDL semantics), plus Stage-8 suite
  (17/17 5/5 8/8 10/10) — all prior reports byte-preserved
- Local tooling: Node v22.22.3 · 2× Xeon 2.60GHz · 4.1 GB RAM · linux 6.1.158+ · Python 3 · no cargo

## Appendix B — commands executed this session

`git rev-parse HEAD` · `git status --short --branch` · `git log`/`git diff` (stat, name-only, three-dot) ·
`git merge-base` ×4 · `git ls-remote` (main, P203, P204, ba287d8e) · `git ls-tree` · `gh api`
(actions/runs by branch & by head_sha ×5, PR list) · `gh pr view`/`gh pr checks` (198,199,201,203,204) ·
`node /tmp/m2-verify/scale_and_adversarial.mjs` · `node /tmp/m2-verify/v9_rebuild_check.mjs` · `npm audit --omit=dev --audit-level=high` (root &
apps/desktop) · python3 YAML parse of 9 workflows · `grep`/`sed` source reads across
`billing.rs`, `customers.rs`, `catalog.rs`, `checkout.rs`, `recovery.rs`, `lib.rs`, `identity*`,
`payments.rs`, `*-schema.sql` (all read-only; first harness FAIL (`trigger: invoice UPDATE`) traced to a
missing trigger-loop replication in the harness — fixed by mirroring `migrate()` exactly — not a product
defect).

**END OF REPORT — Verdict C.**
