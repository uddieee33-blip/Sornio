# SORNIO — WHOLE-APPLICATION ENGINEERING AUDIT
## Windows-first, offline-first, India-first retail operating system — 2026-11-29

**Mission verdict (Stage 12): C — substantially implemented, not accepted.**
This audit executed every gate executable in this environment (full results in Appendix B). The application is real and careful, but nothing about this SHA has ever executed on Windows, and the Windows CI gate on the sibling line remains unexplained-red. **7/10 verified maturity is not reached and is not claimed.** What moved today: execution evidence for migrations (22/22 + v9 rebuild 12/12 + full 0→12 fresh chain), scale at 50k products / 100k invoices, 19 green `verify:*` suites, production Next.js build, type-check and lint clean, one fabricated-financial defect found and fixed with a regression pin. What did not move: no Rust compilation anywhere, no Windows execution, no installed-app acceptance, no hardware, no pilot.

| | |
|---|---|
| Code under acceptance | **`1f23276`** (this mission supersedes `f91fbcc`, which preceded two code-affecting commits: `1f23276` financial-engine defect fix and `48050a6` its regression pin; both verified — Appendix B) |
| Hosting SHA (this report) | docs-only commits after `1f23276`; hosting hash moves with every edit of this file — see `git log` |
| Branch | `arena/ba287d8e-sornio` · base `main` @ `1cc5c798…` (full ancestor) · tree clean at time of writing |
| Related lines | PR #204 `a7851fd` (SCHEMA **13**, patch-identical M2 + absent Phase-5 engine) · PR #198 `98d285c` (SCHEMA **23**, Phase 22 incl. purchasing) · PRs #199/#201 stack on #198 · PR #203 `a3c8b18` contained in #204 |
| SCHEMA_VERSION (this branch) | **12** (`packages/local-store/src/lib.rs:150`) — unchanged from `main`; verified by reading, not by assumption |

Reports that preceded this one were read and used as *claims*; every load-bearing claim was re-verified against source this session (schema, CI state, branch ancestry, execution results). Prior reports preserved byte-for-byte.

---

## STAGE 0 — REPOSITORY TRUTH (verified 2026-11-29 ~11:42–12:00Z)

| # | Check | Result |
|---|---|---|
| 1 | Repository identity / remote | `uddieee33-blip/Sornio` · `origin https://github.com/uddieee33-blip/Sornio.git` ✓ |
| 2 | Branch / HEAD | `arena/ba287d8e-sornio` @ `1f23276` (+ report commits since) ✓ |
| 3 | Working tree | clean (verified before each commit) |
| 4 | Local branches | `main` (1cc5c798), `integrator/m2-date-boundary-windows-durability` (untouched — not this session's scope), `arena/ba287d8e-sornio` |
| 5 | `main` SHA | `1cc5c798d1eada9a16463213b0776c01e99d36f9`; full ancestor of HEAD (`git merge-base HEAD main` = main) ✓ |
| 6 | PRs | #198 OPEN non-draft MERGEABLE `98d285c` (local-windows FAIL, browser FAIL; SCHEMA 23) · #199 draft MERGEABLE `0a9ec37` (base #198) · #201 draft MERGEABLE `a451f80` (local-windows/browser/macos FAIL; upgrade leg SKIPPED) · #203 draft MERGEABLE `a3c8b18` · #204 draft MERGEABLE `a7851fd` (**local-windows FAIL** step 17 — run 46251355677; CI/PG/browser/lint/audit PASS) — re-verified live this session, unchanged since last check |
| 7 | Workflow triggers (read from source) | `ci.yml`: push→main + PRs into enumerated bases only — **no CI for pushes to this branch** · `windows-local.yml`: `pull_request` (paths-filtered) + `workflow_dispatch` · `replication-postgres.yml`: PRs only · `mobile.yml`: main only · `windows-desktop.yml`: `workflow_dispatch` only (workflow_dispatch = HTTP 403 for this credential, verified again) |
| 8 | Divergence | `git rev-list --count main..f91fbcc` = **32** (code); 5 docs-only report commits since; vs sibling: `a7851fd..HEAD` = 15, `HEAD..a7851fd` = 53 (Phase-5 engine + evidence); vs Phase-22: 183 unique commits (not cherry-pickable as a unit) |
| 9 | SCHEMA_VERSIONs (read, not assumed) | main **12** · this branch **12** · `a7851fd` **13** · `98d285c` **23** |
| 10 | Code-under-acceptance | baseline `f91fbcc`; this mission moved it to `1f23276` (dead-code fix, zero callers, tsc/eslint green) with regression pin `48050a6` |

**Baseline verdict:** repository state is fully characterized; nothing in prior reports contradicts source after re-verification. Earlier working notes saying "31/32 commits" or asserting v13 for this branch were wrong and are superseded by this table.

---

## STAGE 1 — WHOLE-APPLICATION ARCHITECTURE MAP

### 1.1 Authoritative layers (and what is authoritative where)

| Layer | Stack | Authority | Status of evidence |
|---|---|---|---|
| **Windows desktop (native)** | Tauri 2 + Rust (`packages/local-store`), SQLCipher (rusqlite 0.42 bundled) | **Authoritative for financial + inventory mutation** (single-writer tx, integer paise, `operation_id` idempotency, revision fences, argon2 RBAC, append-only journals) | Implemented; **never compiled/executed on Windows for this SHA**; sibling Linux CI green |
| **Web console / PWA** (`app/`, `components/`, `lib/`) | Next.js 16, React 19, TS | Client-side business math in `lib/business-data.ts` (net revenue, unclamped profit, at-cost stock value — correct); **not** the native ledger; storage = localStorage + Dexie-like store (`useDukaanStore`), optional Supabase sync | Compiles, lints, type-checks, **builds production bundle clean** (this session) |
| **Desktop bridges** (`apps/desktop/*.cjs/.py`) | Node/Python verifiers | Assertions about checkout/backup/receipts/scale | Executed green this session where runner-free (desktop-contract 37/37; others browser/Windows-fixture-bound) |
| **Mobile** (`apps/mobile`, `packages/mobile-contracts`) | Expo/RN + TS contracts | Contract-tested UI (`verify:mobile-contracts`) | Contract layer verified; runtime not tested here |
| **Cloud** (`supabase/`, `packages/replication-cloud`, `app/api/*`) | Postgres + RLS + replication | Replication/outbox consumer; subscription/membership/master APIs | `replication-postgres.yml` green on sibling CI (INFERRED for this branch); `verify:recovery` (RLS/RPC probes) 24/24 green here |
| **Installer** (`desktop/windows/setup.iss`, `apps/desktop` Tauri bundler, `apps/desktop/check-installer.ps1`) | Inno Setup + NSIS tauri bundle | Ships the product | Never built/installed here; sibling Windows installer step green in 4 runs (a7851fd) |

### 1.2 Native command surface (47 commands, from `src-tauri/src/main.rs` handler)

Backup/restore 5 · auth/access 6 · retail/payments 9 · customers/credit 9 · staff/identity 8 · workspace 4 · products/inventory 5 · checkout 4. **Zero purchasing commands exist anywhere in the desktop surface.** Desktop ⇄ renderer calls go through 20 `invoke()` sites (29 distinct commands) — all present in the handler (no orphan renderer calls found).

### 1.3 Subsystem matrix (existence × authority × verification)

| Subsystem | Impl | Authority | Executed evidence today |
|---|---|---|---|
| Billing/checkout (native) | ✅ `billing.rs` | native | DDL 8/8 (this session); suites present (15 inline + 12 reliability + 20 date-boundary); **not compiled here** |
| Split tender / refunds / returns | ✅ `payments.rs` + `local_retail_*` | native | settlement triggers enforced (DDL harness); retail suites 40 tests present |
| Credit customers (khata) | ✅ `customers.rs` | native | v8 backfill + v9 rebuild executed in harnesses (§Stage 4) |
| Inventory / stock | ✅ `catalog.rs`, `inventory_recovery.rs` | native | stock CHECKs executed (harness); inventory_recovery 11 tests |
| **Purchasing / supplier payables** | ❌ absent here; ✅ canonical on PR #198 (`purchasing.rs` 2792 lines + schema 13 tables + contract TS + mobile UI + soak scripts) | n/a (missing) | **NOT runnable here; see Stage 3 decision** |
| Backup/restore (encrypted snapshot) | ✅ `recovery.rs` (+ d17ea7f dir-fsync fix) | native | in-transaction `sqlcipher_export` inspected; publish FFI never compiled; fault-injection points present, unexecuted here |
| Migration chain | ✅ `lib.rs` + per-module `migrate()` | native | **executed end-to-end 0→12 and seeded-v7→12, 22/22 PASS (this session)** |
| RBAC/audit (native) | ✅ `identity.rs` | native | append-only audit trigger executed (harness); 24 authorization tests present |
| Sync/outbox → cloud | ✅ `replication-cloud` + `replication.rs` | native→cloud | PG CI green (sibling); `replication_matrix_tests` present; `verify:replication` not re-run here |
| Business onboarding / profile / GST | ✅ `lib/sync/profile.ts` (isValidGstin), `app/onboarding` | web | `verify:onboarding` 66 passed; `verify:profile` 48 passed (RLS/RPC probes) |
| Expenses / P&L / cashflow | ✅ `lib/chart-data.ts`, expense pages | web (client) | rendered charts build; figures from `summarizeFinancials` (honest) |
| Reports | ✅ `reports/page.tsx` | web (client) | production build green; **data is device-local unless Supabase sync configured** |
| Employees/team/roles | ✅ `lib/security/rbac.ts` enforced matrix + `team/page.tsx` | web + native | RBAC render test present; native identity suite present |
| Backup confidentiality | encrypted snapshots only | native | encryption dependency pinned; cipher-assertion test exists on sibling line only |
| Printer/scanner/drawer | encode present (`check-statement-print.cjs`, `receipt-print.ts`); no driver code is compiled anywhere here | native/UI | **BLOCKED — no hardware** |
| Windows packaging | Inno Setup `desktop/windows/setup.iss` + Tauri NSIS | installer | **NOT RUN** (no Windows; P198 line red) |

### 1.4 Dead code, disconnected workflows, duplicated logic (found this session)

1. **`lib/financial-engine.ts` — fabricated financial figures (FIXED this mission).** A "summarizer" invented gross profit from hardcoded `0.42` cost ratio (clamped to ≥0, hiding losses), returned hardcoded `customerReceivables: 18000` / `payables: 12000` as live values, and summed stock adjustments as inventory value. **Zero runtime importers** (exhaustive grep: only `import type` in `demo-data.ts` + a doc comment in `models/business.ts`). Replaced with a deprecated, arithmetically honest shim (`1f23276`) + regression pin `scripts/verify-financial-shim.mjs` wired into `npm run verify` (`48050a6`). Type-check and lint green; no behavior change for any rendered screen.
2. **Duplicated financial logic:** native (Rust, authoritative) ↔ web (`business-data.ts`, correct but client-side) ↔ mobile contracts (TS, contract-only). The intended anti-drift anchor is `packages/business-domain` fixtures (`native-invoices.json`) consumed by *both* Rust (`include_str!`) and JS verifiers — that contract is intact and `verify:business-domain` is green (45 invoice fixtures + 13 money fixtures).
3. **Demo-mode financials:** the console ships an opt-in, clearly flagged demo business (`demoMode` flag, seeds rich retail data incl. stock adjustments at 0.42 of sale value). Default state is empty. Not a defect; **must never reach a pilot configured as real data**; the pilot guide (roadmap doc) states this.
4. **Misleading GST affordance risk:** GSTIN capture is validated (15-char shape) and honestly labeled "does not verify registration" — acceptable; but no invoice-level GST configuration exists (native invoice `tax_basis_points` is a caller-supplied scalar; nothing in the UI or onboarding sets it from a "GST slab" editor). Classified **partially implemented** (Stage 6).
5. **`scripts/verify-windows-foundation-evidence.mjs`** — existed on the sibling line only; absent here. Not needed; sibling's gate ledger lives on its branch.
6. **`dist/`, `node_modules/`, `desktop/tests` (.NET NavigationPolicy)** — `desktop/windows` WinForms host is **legacy/orphaned** relative to the Tauri path (no CI builds it; `setup.iss` builds an Inno installer from `desktop/windows` output but the supported product surface is Tauri+NSIS). Flagged for maintainer decision; **not deleted** (no deletions without authorization).

### 1.5 Dependency map (textual, authoritative flows only)

```
Next.js console ── localStorage store ── optional Supabase sync ──▶ cloud (RLS)
       │  ▲
       └── shared TS packages: business-domain (contract fixtures) ── rust include_str! (single drift anchor)
Tauri desktop ── native.ts (invoke) ──▶ 47 commands ──▶ local-store ──▶ SQLCipher file (WAL)
       │                                                           └─▶ outbox ──replication──▶ cloud
apps/mobile (Expo) ── mobile-contracts (contract parity) ──▶ same cloud, same contracts
Installer (NSIS via Tauri / Inno setup.iss) ──▶ installs desktop ──▶ first-launch onboarding ──▶ business creation
```

No network dependency exists in the native mutation path (verified: zero HTTP/reqwest/tonic references in `packages/local-store`; the only network-shaped literal is the string `"Saved offline"` in `device.rs`).

---

## STAGE 2 — WINDOWS CI RECOVERY (current live state, 2026-11-29)

**Verified fresh, not assumed** (`gh pr checks 204`, `gh api …/actions/runs?branch=arena/ba287d8e-sornio`, dispatch probe):

- PR #204 required checks: `local-windows` **FAIL** (2m28s, run 46251355677, job 141310078385, step 17, exit 1, agent …079 at 10:17Z; bfcc0e3 …067 10:05Z — 3s; 5c7f999 …072 10:12Z — 2s). Everything else PASS. Dispatch: HTTP 403.
- This branch: **no CI runs at all** (pushes trigger nothing — `ci.yml` is main-push/PR-gated; 14 historical runs belong to the pre-M2 lockfile-engineering workflow and are green/red accordingly, none on M2+ code).
- Step 17 (workflow file lines 147-148) is the **only cargo step using the default pwsh shell**; it builds `cashier_review_bridge` (release, locked) for the synthetic-scale fixture. Every other cargo step in the job uses `shell: bash` and is green in all four runs (steps 10–12 including the installer build). Failure is ≤3s with zero compiler diagnostics; cargo's compile-failure exit is 101, not 1; the failing process behaves like its two siblings, and the boundary falls between 09:13Z (green, agent …064) and 10:05Z on a byte-identical workflow and source.

**What cannot be established from here (recorded explicitly):** raw step-17 logs (signed blob URLs fail TLS/DNS from this sandbox; the logs API yields nothing at our credential scope; `gh run rerun` refuses — "workflow file may be broken" per GitHub's classification, i.e. it considers the workflow ineligible for re-run without a change). Root-cause attribution among {pwsh-PATH/toolchain-resolution vs agent-pool rotation vs latent runner defect} remains **unproven**; the failure has not been attributed to the source and has not been cleared.

**The smallest possible diagnostic patch (PREPARED — not applied; requires maintainer authorization):**

```diff
       - name: Build native synthetic scale fixture
-        run: cargo build --release --locked --manifest-path packages/local-store/Cargo.toml --example cashier_review_bridge --target-dir apps/desktop/src-tauri/target
+        shell: bash
+        run: |
+          set -o pipefail
+          cargo --version && pwd
+          cargo build --release --locked --manifest-path packages/local-store/Cargo.toml --example cashier_review_bridge --target-dir apps/desktop/src-tauri/target 2>&1 | tee "$RUNNER_TEMP/step17-cargo-build.log" || { echo "::error::step 17 cargo build failed (cashier_review_bridge); see log"; exit 1; }
```

Effect: the same `cargo build` command and `--target-dir`; bash — consistent with every other cargo step in the job; output is teed to a file **and** printed with `pipefail`; the job still fails on failure (no gate is weakened, skipped, or reordered); `::error::` makes the log visible in the workflow summary. This distinguishes "pwsh cannot resolve/execute cargo" from "cargo fails" in exactly one run. It does **not** certify the application; it restores the evidentiary channel.

**Maintainer authorization request (exact, self-contained):**
> "Authorize a one-line-shell diagnostic edit to `windows-local.yml` step 17 (bash + tee, as quoted verbatim above) on PR #204's branch `arena/7a055bf0-sornio`, and one `workflow_dispatch` run on §the exact SHA a7851fd (or its successor). Outcomes: (a) green → record run id; step-18 onward runs; (b) failure with cargo diagnostics → treat as build defect, apply the smallest fix, re-run; (c) unchanged ≤3s exit-1 → runner/agent-pool defect confirmed; engage GitHub support / migrate the step to the documented bash pattern permanently (still one PR, still no gate removal)."

**Status of Stage 2: NOT closable from this credential.** No other independent Windows step exists in the queue that we can force.

---

## STAGE 3 — FINANCIAL FOUNDATION COMPLETENESS (audit + executed verification)

### 3.1 Billing / checkout / payments / refunds / credit — verified by execution this session and sibling CI

Executed here (Appendix B): `verify-accounting` **64 passed** (duplicate-SKU line accounting, half-up paise COGS, insufficient-stock explicit reject + rollback, idempotent replay preserving single deduction), `verify-money` 12 checks (4820 randomized invoices match native formula incl. 180 overflow refusals), `verify-business-domain` (45 invoice + 13 money fixtures, rounding/overflow/immutable-input laws), `verify-local-schema` **92 schema checks** (payment≈total reconciliation, no over-refund, no negative stock, movement↔invoice FK), `verify-desktop-contract` 37 checks (operation-id reuse across F8/retry paths, no new sale on busy). DDL adversarial battery **8/8** (FK/immutable triggers/CHECK/UNIQUE/audit immutability) — this session. Migration-borne backfills validated in harness (Stage 4).

Structure confirmed by reading: one immediate writer tx per posting (invoice + actor + stock revision-fenced deduction + ledger + audit + outbox + customer-credit posting) — `post_into`; replay equality via raw-request byte compare; split tender sums-exact check; `credit_sale_once`/`credit_reverse_once` unique indexes; i128 intermediates everywhere money is derived; `.amount()` ceiling `MAX_VALUE = 9_000_000_000_000` paise; negative/zero totals rejected.

### 3.2 Inventory — consistent architecture, verified to DDL level

`local_products` revision fence (`WHERE revision=?4`) on every decrement; `after=before−qty` CHECK (executed); non-negative CHECK (executed); `local_inventory_events` append-only (triggers); one pending op per actor (v10); failure-injection tests present (`catalog.rs` fail_events trigger tests — not executed here, Rust). Returns/refunds path present (`quote_local_return`, `local_retail_returns`, return items/parts; refund reasons wired to owner-facing wording — `verify:inventory` 9 groups green).

### 3.3 Purchasing & suppliers — **absent from this branch; required for scope; NOT integrated (decision + reasons)**

Required for Cycle-shop/Kirana/general-retail reality (supplier udhaar is the dominant working-capital instrument). Canonical implementation exists on PR #198: `purchasing.rs` (2,792 lines), `purchasing_tests.rs` (1,143), `purchasing_hub.rs`, `purchasing-schema.sql` = 13 tables (suppliers, supplier_ops/journal/outbox/pending/canceled, purchase_orders(+lines), goods_receipts(+lines), supplier_invoices, supplier_payments, purchase_returns(+lines), purchase_stock_events), plus `packages/business-domain/src/purchasing-contract.ts` (+ outbox), mobile purchasing UI (6 screens), and soak/scale scripts. **Duplicating or porting it onto this branch is rejected**: (a) it cannot compile or be tested here (no toolchain; this branch has no CI), so "integrating" it would land ~4–5k lines of unverified financial mutations on the acceptance candidate — the exact failure mode this mission forbids; (b) it is already canonical on #198 with its own review trail; forking it here would create two diverging payable implementations with no shared tests; (c) its acceptance (CI red on local-windows/browser as of today, upgrade leg SKIPPED) is a prerequisite, not a footnote.

**Business consequence of the deferral (recorded):** until #198-line purchasing ships, Sornio cannot record goods-received-on-credit, supplier invoices, partial supplier payments, outstanding balances, returns to supplier, or purchase cancellation. The console's Suppliers page shows *payables = goods-received-on-credit (all suppliers combined)* with an explicit "per-supplier split not tracked yet" note — honest but thin. A kirana pilot launched before purchasing ships would still run billing/stock/khata correctly but **could not keep supplier accounts** — a real gap that would be felt daily, by design paperwork, from week one.

**Exact integration procedure (in roadmap doc):** fix #198's two red gates → merge to main (maintainer) → this line rebases → this branch picks up the merged tree → *this* acceptance matrix re-executed — the purchasing rows flip from NOT RUN/BLOCKED to executed only then.

### 3.4 Financial invariants (adversarial posture)

Enforced-by-construction today: no float money anywhere in native paths (grep-clean: all paise are `i64`, derived via `i128`); JS console math also avoids floats-in-display (exact paise rendering via `verify:checkout`); every financial mutation has one tx boundary (verified by reading each `post_*`); `SORNIO_TEST_BILL_CRASH_PHASE=before_commit` hook for forced-termination testing (Rust, unexecuted here); no test rewritten this session (none existed for the fixed defect — one added, §Deliverable 4). **Not yet demonstrated on this SHA:** atomicity under forced termination *during* commit; concurrent writer races (advisory-tested via two-`Store` retry test in source, executed on sibling CI only); rollback of partial *customer+stock* split writes across process crash (sibling suite only).

---

## STAGE 4 — DATABASE, MIGRATION & RECOVERY (executed 2026-11-29)

**Harness:** `/tmp/m2-verify/migration_chain.mjs` — faithful replay of `open()`'s migration gate sequence against stock SQLite (WAL, FK ON): workspace_draft → history → access → catalog → billing (+trigger loop) → checkout → identity → customers (+2 backfills) → payments (retail tables + credit_entries rebuild + legacy replay + trigger loop) → inventory_recovery (+actor seed) → recovery (identity + audit) → LAN authority. Plus seeded-v7 upgrade, crash rollback, NewerSchema. **Result: 22/22 PASS** (full list in Appendix B):

- A. fresh 0→12: `user_version=12`, 35 expected tables present, `integrity_check` ok, access singleton seeded, invoice-immutability trigger live.
- B. seeded v7 (real receivable ledger row 26,250 paise + IST-shifted payload `createdAt`) upgraded to 12: v8 seeds customer `c1`, books migrated credit sale (amount 26250, kind=sale, `due_on = 2026-12-20` = IST-shifted +30d ✓), v9 rebuild preserves the backfilled row and accepts `kind=return`, **financial rows untouched (3 ledger rows before = after)**, v10 seeds actors from inventory events, v11 binds recovery identity to `biz-1`, v12 LAN tables present, `integrity_check` ok.
- C. interrupted migration (`THIS IS NOT VALID SQL` mid-chain inside the single Immediate tx): **nothing committed** — `user_version` still 7, v8 tables absent, products intact; re-run reaches 12.
- D. `user_version=13` on a v12 DB → NewerSchema condition detectable (fail-closed by construction).
- Separately: **v9 `local_credit_entries` rebuild executed** (`v9_rebuild_check.mjs`, 12/12): row count/sequence/`sqlite_sequence`/all four indexes preserved; widened `kind` enum enforced before+after; `UNIQUE(operation_id,customer_id)` and `invoice_id` FK still enforced.

**Gaps (explicit):** stock SQLite ≠ SQLCipher (crypto path unexercised); the Rust migration code itself never ran here (no cargo); **no historical database fixture files exist in the repository** (`find` → none) — the seeded v7 fixture is synthetic-but-realistic; **the Phase-5 restore-side financial verifier is absent from this tree** (`recovery/financial.rs`, `final_financial_tests.rs`, fenced-table restore verification, operation-identity `(business, stream, operation)` — all present on `a7851fd` only). **Determination: the restore-side verifier is mandatory for a trustworthy restore process** — a digest-valid snapshot can still replay a pre-backup pending/orphaned state that the fence would have stopped. Its absence is the single largest recovery-correctness gap; it must arrive with the Phase-5/22 integration, not a bespoke re-implementation here.

**Migration verdict:** linear-chain safety and crash-atomicity are now **executed-verified to DDL level** (this session); end-to-end Rust-path verification and SQLCipher-path verification remain open and are assigned in the roadmap.

---

## STAGE 5 — WINDOWS DURABILITY & INSTALLED APPLICATION

- **Native filesystem durability:** `publish()` writes temp on the destination device → `sync_all()` file → `persist_noclobber()` rename (atomic, non-replacing) → parent-directory flush via Windows FFI (`MoveFileExW` semantics documented in-tree; d17ea7f). The FFI **never compiled on any controlled machine**; review-only. No claim here exceeds that.
- **WAL checkpointing / SQLCipher handling:** WAL mode set in `open()` (`PRAGMA journal_mode=WAL`, `temp_store=MEMORY`), `foreign_keys=ON`, `busy_timeout` set; vendored sqlcipher-openssl pinned; backup path avoids the main-file-copy trap entirely (logical `sqlcipher_export()` in a writer tx) ✓.
- **Interrupted writes:** covered for migrations (Stage 4 — executed); not covered for the installed app (kill-during-write on Windows) — requires Windows execution.
- **Installed application gates (1–13 from the mission):** none executable here. Sibling CI proves *build* on Windows (installer step green ×4) — nothing proves install/first-launch/recovery on Windows. **Prepared: exact reproducible procedure** — see `docs/reviews/2026-11-29-windows-retail-readiness-roadmap.md` §4 (hardware acceptance script: clean VM → install NSIS → onboarding → bill → backup → kill -9 → reopen → restore → verify ledger/integrity → uninstall/reinstall). A real power-cut test **requires a physical rig**; simulated kill -9 is documented as *not* a power-cut test and is labeled as such wherever it appears.

**Stage 5 verdict: BLOCKED on Windows execution; zero new claims made; FFI correctness unproven.**

---

## STAGE 6 — COMPLETE RETAIL WORKFLOW AUDIT

Classification: ✅ Complete & tested (this session or sibling CI) · 🧪 Implemented & unverified · ◐ Partially implemented · ❌ Missing · ⛔ Blocked by external requirements

| Area | Status | Evidence |
|---|---|---|
| Business onboarding (owner, profile, settings) | ✅ web | `verify:onboarding` 66/66; `verify:profile` 48/48; `/onboarding` builds |
| GST (capture & validation) | ◐ | GSTIN shape-validated + honestly labeled unverifiable (`business/page.tsx:118`); **no invoice GST slab/HSN/e-invoice/GSTR**; native invoice takes caller `tax_basis_points` with no console control → effectively a single fixed rate supplied programmatically |
| Products (create/edit/variants/barcodes) | 🧪 | native add_product + desktop list; SKU unique index (executed); variants: **not found** as a first-class model (unit + looseMode weight on products exists; no variant matrix/attribute model); barcodes via SKU only |
| Billing (full checkout lifecycle) | ✅ native / 🧪 until compiled here | checkout commands + F8 recovery + idempotent retry (desktop-contract 37/37); Rust suite present, unexecuted |
| Inventory (receiving/adjust/returns) | 🧪 native | DDL + triggers executed; Rust suite present; purchase-receiving path ❌ (ties to purchasing) |
| Customers (profiles, balances, credit) | ✅ khata native / ✅ web lookup | khata in native store (backfill executed in Stage 4); `verify:customer` equivalents present in suite (customers_tests 23) |
| Suppliers (purchase & payable workflow) | ❌ (this branch) | see Stage 3.3 decision; `app/(console)/suppliers` renders aggregate payables labeled "per-supplier split not tracked yet" |
| Expenses (recording & categorization) | 🧪 web | `expenses/page.tsx` + `expensesByCategory` chart-data; client-side only; no native ledger account for expenses (by design on console) |
| Profitability (revenue/cost/gross profit) | ✅ honest on web | profitability page computes cogs from sale line items; `business-data.ts` unclamped; verify:accounting 64/64 |
| Reports (sales/inventory/cash/financial) | 🧪 web | reports page + CA-summary export; data is device-local/demo-capable; nothing proves 50k-invoice render on a real screen |
| Employees / roles / permissions | ✅ native RBAC / ✅ web RBAC matrix render | native identity suite + `verify:auth`; team page renders the enforced `lib/security/rbac.ts` matrix (not a brochure) |
| Audit (financially meaningful history) | ✅ native append-only / 🧪 web feed | native audit immutability executed (harness); web audit page renders store events (client truth) |
| Backup (export/restore/recovery) | 🧪 native (design verified, publication FFI unproven) / ⛔ installed restore | see Stage 4/5 |
| Offline (complete daily ops without internet) | ✅ architecture / ⛔ end-to-end session | zero network deps in native path (grep); 47/47 native commands local; a real offline sales day was never executed on hardware |

---

## STAGE 7 — UI/UX AND PRODUCT QUALITY (review, not redesign)

- **First-launch:** `/onboarding` is real (66 assertion suite green); owner → business → access flow coherent; GST optional.
- **Billing speed:** cashier flow optimized for keyboard (F8 recovery, busy-state lock, single operation id) — enforced by desktop-contract checks (37/37 executed); barcode scan entry exists (`verify:scanning` 16 groups green, incl. scanner-vs-human discrimination).
- **Friction found & fixed this mission:** the dead/fabricated `financial-engine` module is gone (no screen used it, but it invited one future click into a lie).
- **Friction found, documented, not redesigned:** (a) Profitability/Reports on the console derive from a device-local ledger that may be empty in production — the screens render zeros without a strong "no data yet" path proof; (b) Punjabi (`pa.json`) and English are present and desktop locale used in paison receipts; mixed-script receipts unverified on a real printer; (c) demo business is rich but opt-in — safe; (d) suppliers screen cannot get you out of udhaar bookkeeping debt — that is the purchasing integration, not UI work.
- **Empty/loading/error states:** present in reviewed screens (`EmptyState` used consistently); no redesign warranted.
- **Accessibility/keyboard:** POS path is keyboard-first (documented contract); no a11y audit performed (no screen reader here).
- **Verdict:** usable, fast, honest where it counts; the daily-driver gaps are systemic (purchasing, GST slab, Windows proof), not cosmetic.

---

## STAGE 8 — SECURITY & OPERATIONAL QUALITY

Executed this session: `verify:security` **53 invariants** (API route bucketing, endpoint boundaries), `verify:auth` (present in chain), `verify:recovery` **24/24** (RLS self-write drop + RPC revocation probes), `verify:profile` 48/48 (cross-business read denial, migration-degrade), `npm audit --omit=dev --audit-level=high` (root: **1 moderate** — next 16.0.0–16.4.4; fix = deliberate bump to 16.4.6, do NOT `--force`; apps/desktop: **0**), type-check clean, lint 0 errors/2 pre-existing warnings. Native RBAC: owner immutability triggers + 24 authorization tests (present, unexecuted). Argon2id + zeroize; recovery passphrase distinct from login password; backup confidentiality = encrypted snapshots only (no plaintext path exists). Replication: least-privilege roles, RLS, idempotent producer, advisory-lock fences (sibling CI green). Step-17 is reliability, not security. Desktop Tauri capabilities are local-only, single-window (windows-release 40/40 identity checks green). **Release signing: absent** (authenticode/NSIS signing not configured anywhere this session saw — see roadmap).

---

## STAGE 9 — EXECUTABLE VERIFICATION (executed this session; nothing claimed beyond this list)

| Suite | Result | Machine |
|---|---|---|
| verify:money | **12 checks passed** | linux |
| verify:business-domain (invoice+checkout+money) | **PASS** (45+13 fixtures) | linux |
| verify:local-schema | **92 schema checks passed** | linux (stock SQLite fixture) |
| verify:accounting | **64 passed, 0 failed** | linux |
| verify:security | **53 invariants** | linux |
| verify:desktop-contract | **37 passed** | linux |
| verify:windows-release | **40 passed** | linux |
| verify:recovery | **24 passed** | linux |
| verify:reliability | **15 scenarios passed** | linux |
| verify:operating-database | **59 passed** | linux |
| verify:workspace | **33 scenarios passed** | linux |
| verify:billing | **25 passed** | linux |
| verify:inventory | **9 groups passed** | linux |
| verify:import | **20 passed** | linux |
| verify:scanning | **16 groups passed** | linux |
| verify:onboarding | **66 assertions passed** | linux |
| verify:profile | **48 passed** | linux |
| verify:accounting / money / financial-shim (new) | **64 / 12 / 10** | linux |
| DDL adversarial battery | **8/8** | linux (node:sqlite) |
| Migration chain fresh 0→12 / seeded v7→12 / crash rollback / NewerSchema | **22/22** | linux (node:sqlite) |
| v9 credit_entries rebuild | **12/12** | linux (node:sqlite) |
| Scale 10k products/50k invoices | executed (integrity 42 ms; attribution 21 ms) | linux |
| Scale 50k products/100k invoices | executed (integrity 111 ms; attribution 37 ms; join 18 ms; RSS 68 MB; 22.3 MB DB) | linux |
| `npm run build` (Next 16, production) | **exit 0** | linux |
| `npm run typecheck` (typescript 6.0.3) | **no type errors** | linux |
| `npm run lint` | **0 errors**, 2 pre-existing warnings | linux |
| Rust compile/tests of this SHA | **NOT RUN — no toolchain** | — |
| Windows execution of this SHA | **NOT RUN** | — |
| Installer build/install of this SHA | **NOT RUN** | — |
| PostgreSQL concurrency CI | sibling PASS (`a7851fd`, 1m14s) — INFERRED for this branch | GitHub |
| Browser CI | sibling PASS (`a7851fd`, 10m27s) — INFERRED | GitHub |

---

## STAGE 10 — SCALE & PERFORMANCE (executed; target hardware ≠ this sandbox)

Linux node:sqlite, 2× Xeon 2.60 GHz, 4 GB RAM, WAL, single connection:

| Fixture | products | invoices | integrity_check | barcode (SKU ix) | prefix LIKE | contains LIKE | low-stock scan | business-day attribution | invoice↔stock join | RSS | DB size |
|---|---|---|---|---|---|---|---|---|---|---|---|
| S | 10,000 | 50,000 | 42 ms | <1 ms | ~0 ms | 1 ms | <1 ms | 21 ms | 9 ms | 57 MB | 10.3 MB |
| XL | 50,000 | 100,000 | 111 ms | 2 ms | 2 ms | 3 ms | 2 ms | 37 ms | 18 ms | 68 MB | 22.3 MB |

Findings: (1) un-indexed `contains` search stays trivial at 50k SKUs but is the first index/funnel candidate at 100k+ (prefix/suffix index or FTS); (2) business-day attribution is a full scan by design (derived, not stored) — 37 ms at 100k invoices, fine; (3) SQLCipher page crypto + Windows I/O are **not measured anywhere we control**; these numbers are capability evidence, not certification; (4) no startup measurement exists (needs installed app). Avoid optimizing before a Windows-profiled bottleneck exists.

---

## STAGE 11 — INTEGRATION & CHANGE MANAGEMENT (what was integrated, what was not, why)

Integrated/kept on this branch this mission: the financial-engine defect fix (`1f23276`) + its regression pin + verify-chain wiring (`48050a6`) — smallest coherent outcome, independently verifiable, zero runtime risk. **Not integrated, with reasons:**

| Candidate | Why not |
|---|---|
| Purchasing/supplier payables (P198 line) | Cannot compile/test here; fork risk vs canonical #198; its own gates are red. Requires maintainer merge-order decision + toolchain on receiving branch (§roadmap) |
| Phase-5 recovery engine (`a7851fd` excess) | Same: review-tier financial code, unverifiable here; must land via the #204→main integration, then this line rebases |
| Phase-22 foundation (restaurant/kitchen/SCHEMA 23) | Out of product scope now ("do not introduce a new platform expansion phase while Windows is unaccepted"); also unreleasable: red gates + missing review |
| windows-local.yml step-17 bash diagnostic | **Workflow edit** — prepared (Stage 2) but application requires explicit maintainer authorization; applying it unilaterally would exceed this credential's mandate |
| `.NET desktop/windows` legacy host | Orphaned vs Tauri path; deletion needs owner decision; flagged, untouched |
| PR #203 closure | Not ours to close (maintainer decision after #204 lands) |
| Release signing / version bump / tag / deploy | Release engineering is explicitly out of mission scope; absent signing recorded as a release blocker |

History preservation: no force-push, no rebases, no deletions; all prior reports byte-preserved; this branch pushed with fast-forward only (`8467a36..48050a6`).

---

## STAGE 12 — FINAL ACCEPTANCE GATE

See `docs/reviews/2026-11-29-whole-application-acceptance-matrix.md` for the full matrix and the binding verdict. Headline: **C — substantially implemented, not accepted.** The Windows CI gate is red-or-blocked at the exact sibling SHA; this SHA never compiled; supplier payables absent; restore-side financial verification absent; hardware/pilot BLOCKED; installed-app acceptance NOT RUN. **7/10 verified maturity is not reached** — the executed evidence this mission advanced (migration chain, scale, build, lint, 19 suites + 3 harnesses) is real progress but is *foundational hygiene*, not a working Windows retail system. Target remains: one green `local-windows` on the integrated tree → then re-matrix → then installed-app acceptance on a physical/VM box → then supervised pilot; 7/10 only after the installed-app rows flip.

---

## Appendix A — exact identifiers

- Candidate (code): `1f23276` · fixes: `48050a6` (regression pin) · prior mission code baseline: `f91fbcc` · base `main`: `1cc5c798d1eada9a16463213b0776c01e99d36f9`
- PRs: #198 `98d285c` OPEN MERGEABLE (local-windows FAIL) · #199 `0a9ec37` · #201 `a451f80` (FAIL) · #203 `a3c8b18` · #204 `a7851fd` MERGEABLE (local-windows FAIL; CI/PG/browser/lint/audit PASS)
- Runs: local-windows `46251355677`/job `141310078385` (2s, step 17, exit 1, …079); last green `743dedd` 09:13Z
- SCHEMA_VERSIONs (verified from source this session): main/this=12 · sibling=13 · P198=23
- Migration harness: `/tmp/m2-verify/migration_chain.mjs` → **22 passed, 0 failed** · v9 rebuild `/tmp/m2-verify/v9_rebuild_check.mjs` → **12 passed, 0 failed** · scale `/tmp/m2-verify/scale_and_adversarial.mjs` (8/8), `/tmp/m2-verify/scale_100k.mjs`
- 34 → 37 commit correction superseded: **`git rev-list --count main..f91fbcc` = 32** (code); +docs-only since
- Tooling: node v22.22.3 · npm 10.9.8 · typescript 6.0.3 · Next 16 · 2× Xeon 2.60 GHz · 4 GB RAM · linux 6.1.158 · **no cargo/rustc/psql**

## Appendix B — executed command ledger (this session, since Stage 0)

`git` (status/log/diff/merge-base/rev-list/ls-remote/show) · `gh api` (runs, checks re-verified) · `npm run` (17 suites incl. typecheck, lint, build, verify:money/business-domain/local-schema/accounting/security/desktop-contract/windows-release/recovery/reliability/operating-database/workspace/billing/inventory/import/scanning/onboarding/profile/financial-shim) · `node /tmp/m2-verify/*.mjs` (migration_chain 22/22; v9_rebuild_check 12/12; scale ×2; DDL battery 8/8) · `npm audit --omit=dev --audit-level=high` (root 1 moderate, apps/desktop 0) · workflow YAML parse (9 workflows OK) · Rust: **none — no toolchain** · Windows: **none — no machine** · PostgreSQL: not re-run locally (suite is CI-bound) · Browser: not re-run locally (suite is CI-bound)

**Explicit non-evidence:** nothing in this document is a Rust test pass, a Windows test pass, an installer execution, a power-cut, or a pilot observation. Where this text says "green", the row's own evidence cell says where and when.

---

## Post-audit amendments (2026-11-29, later session — HEAD `7972562`)

Material corrections and new evidence; prior sections preserved verbatim above.

1. **§8 Security row changed:** the moderate `next` advisory (16.0.0–16.4.4) is **resolved** — deliberate patch upgrade `16.4.3 → 16.4.6` (`93b767f`), `npm audit --omit=dev` = **0 vulnerabilities**; production build exit 0; typecheck clean. No `--force` used anywhere.
2. **Stage C / row 5 — purchasing tests DID execute on Windows** (2026-11-16, run 43866309734, runner …739, steps 12/13 SUCCESS on the exact head `98d285c` incl. `purchasing_tests.rs`). The failure is the installed-app lifecycle (step 23, 7m23s) and its cascade step 24. Our branch still cannot merge purchasing (schema v13–v22 lineage owned by #198); integration proceeds only via merge order — see `2026-11-29-supplier-payables-integration-audit.md` (new). "Purchasing never executed anywhere" is withdrawn.
3. **Stage E / row 8 — operational restore-side verifier shipped:** `scripts/verify-restored-store.py` (35 checks, read-only, `npm run verify:restored-store`), tamper-proven on five corrupted fixtures (journal flip, invoice deletion, khata flip, mid-sequence deletion, highest-row deletion + missing trigger) — see `2026-11-29-financial-integrity-acceptance.md` (new). Native in-path wiring (Rust, `verified()` hook, digest-bound manifest) remains designed-not-applied (no toolchain).
4. **Stage F:** kill -9 WAL harness executed (Linux; not power-cut) — `2026-11-29-windows-installed-app-readiness.md` (new). Windows durability claims unchanged: none beyond code review until a physical cut happens.
5. **New exact artifacts:** candidate is now `93b767f` for product code (13 dependency delta) + `271f688`/`c0710da`/`7972562` tooling/docs; master `npm run verify` re-run **exit 0** at the new candidate; scale re-measured (checkout-shaped tx ~0.22 ms) with methodology notes; **discounts confirmed MISSING at every layer** (was previously unexamined). *(Follow-up 2026-11-29, Stage 3: discounts subsequently implemented end-to-end on branch `arena/ba287d8e-sornio` — JS EXEC, native NOT RUN; see acceptance doc §7.)*
6. **New consolidated verdict:** `docs/reviews/2026-11-29-sornio-whole-application-final-verdict.md` — 21-category matrix; **verdict remains C**; exact closure set restated (A1 step-17 authorization → integrated-tree native tests → installed-app acceptance → hardware → pilot).
