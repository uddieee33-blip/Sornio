# Sornio — financial integrity acceptance
## Stage D/E of the whole-application recovery — 2026-11-29, candidate HEAD `c0710da` (code `93b767f`)

> **Revision 2026-11-29 (Stage 3, branch `arena/ba287d8e-sornio`):** F3 (discounts) is now **IMPLEMENTED on this branch, NOT proven** — see revised F3 below and the updated §5 table row. Native compile/tests for it have **not** been executed (no Rust toolchain on this machine); JS contract/verifier evidence is recorded as EXEC. Nothing in this file claims Windows/CI proof for Stage-3 code.

Honest ledger of financial verification. Evidence classes: **EXEC** = executed this session on this machine (Linux) · **INSP** = source-inspected · **CI-WIN** = executed on a Windows runner (sibling line, recorded with run IDs) · **NOT RUN** = not executed for this SHA anywhere. Nothing below claims an A or B. Financial invariants were never relaxed to make anything pass.

## 1. Headline findings

| # | Finding | Status |
|---|---|---|
| F1 | `lib/financial-engine.ts` fabricated financials (0.42 cost ratio; clamped profits; hardcoded ₹18,000/₹12,000 receivables/payables) — **fixed** `1f23276`, regression pin `48050a6` (`npm run verify:financial-shim`, 10/10) | **FIXED, verified** |
| F2 | Restore path cannot identify financial corruption today (structural validation only; FKs OFF during import; no ledger/sequence verification) | **Confirmed gap; operational verifier shipped (F5); native wiring specified** |
| F3 | **Discounts do not exist** (original finding) — now **implemented on branch `arena/ba287d8e-sornio` (Stage 3)**: bill-level flat markdown in integer paise, tax computed on the pre-discount subtotal, net revenue posted, returns prorate merchandise net of the discount | **IMPLEMENTED, NOT RUN (native CI pending); owner sign-off required** |
| F4 | Migration-chain harnesses must re-create credit-history triggers after the v9 rebuild exactly as production does; prior harness copy lagged (production `payments::migrate` is correct) | **Harness corrected; chain re-run 22/22; no product defect** |
| F5 | New read-only restored-store verifier `scripts/verify-restored-store.py` — 35 checks, read-only, tamper-proven | **SHIPPED, executed** |
| F6 | Sequence conservation catches mid-gaps; **sqlite_sequence high-water mark** catches deletion of the *highest*-numbered invoice/khata rows — added during tamper testing | **Implemented + proven** |
| F7 | Next.js moderate advisory bundle — upgraded `16.4.3 → 16.4.6`, `npm audit --omit=dev` = **0 vulnerabilities** | **FIXED** |
| F8 | `Math.random` in 3 non-financial paths (scan ticket ids, WebAuthn challenge fallback, PIN salt fallback) — reviewed; none are financial/idempotency-critical; left unchanged to avoid blind churn | **Reviewed; accepted with note** |

## 2. Executed this session, on `93b767f` (Linux; the same `npm run verify` chain CI does not run on Windows — recorded as such)

`npm run verify` **exit 0** — includes: accounting **64/64** (credit sales, dues collection, opening balances, goods-received-on-credit, supplier payment, tax paise exactness, half-paise rounding, oversold-stock alert & rollback via repeated-line grouping, settlement-commit idempotency, sub-paise/cap rejection, **no float-money fallback**) · money **12/12** (4,820 randomized invoices match the native paise formula incl. overflow refusals) · business-domain (45 invoice + 13 money fixtures) · local-schema **92/92** (append-only/FK checks at DDL level) · billing **25/25** · inventory 9 groups · desktop-contract **37/37** (F8/retry operation-id reuse, single-sale-under-busy) · reliability 15 · operating-database 59 · workspace 33 · onboarding 66 · profile 48 · security 53 · recovery 24. `npm run build` exit 0 (Next 16.4.6) · typecheck clean (typescript 6.0.3) · lint 0 errors/2 pre-existing warnings · `npm audit --omit=dev` 0.

**Scale re-measured beyond the earlier XL fixture** (stock SQLite, single connection, WAL — not Windows/SQLCipher): checkout-shaped transaction (invoice + stock deduction + revision fence + 2 ledger legs + audit) ×100 = **0.022 s (~0.22 ms/checkout)** · newest-50-invoices pagination ×100 = 0.005 s · SKU unique-index lookups ×500 = 0.405 s · contains-search 100k invoices attribution unchanged from prior run (37 ms) · `wal_checkpoint(TRUNCATE)` = 0.003 s · 22 MB file copy = 0.014 s. These are capability evidence, **not** Windows/SQLCipher/concurrency figures.

## 3. Migration & recovery verification (this session; executable, DDL-faithful)

**Harness:** `/tmp/m2-verify/migration_chain.mjs` — fresh 0→12; seeded v7 (real receivable ledger row, IST-shifted payload `createdAt`) upgraded 7→12; deliberate mid-chain failure → **full rollback (nothing committed, products intact) → re-run reaches 12**; `user_version=13` NewerSchema detection. Result **22/22 PASS** (re-confirmed after the F4 fidelity fix). **v9 `local_credit_entries` rebuild executed**: rows/sequence/AUTOINCREMENT hi-water/uniques/`kind` enum preserved; `return` accepted; shipped in the v12 chain. **Financial-row preservation under upgrade: seed rows untouched (3 ledger rows before = after).** **No historical DB fixture exists in-repo** — fixtures are synthetic-but-realistic (flagged; generator to be promoted into-repo per roadmap). **No destructive financial data rewrite was applied to any fixture**; `invoicevoid`/`seqgap`/`maxinvdelete` tampering is confined to throwaway copies.

## 4. The Phase-5 restore-side financial verifier — investigation result

**Question:** can the current restore path identify (a) missing financial records, (b) inconsistent ledger balances, (c) missing inventory movements, (d) broken FK relationships, (e) invalid operation references?

**Answer, from source (`recovery.rs`):** (a) NO · (b) NO · (c) NO · (d) NO (FKs deliberately OFF during the post-wipe `sqlcipher_export` import; not re-checked) · (e) partially — operation references are checked structurally for *pending* state but not reconciled after import. `validate()` enforces: file is a SQLCipher DB with 4096-byte pages and `pages × 4096 == len`, `user_version` in a known range, **schema object fingerprint equal to a reference store** (or a pinned fixture for v5/v6/v11) — i.e., *structural identity*, never financial truth. The restore is atomic (single writer tx after a pre-export safety copy + fingerprint + confirmation phrase + owner-Settings RBAC), which protects consistency **of structure**, not of **content**.

**Implemented now (operational):** `scripts/verify-restored-store.py` (committed, `npx`-free, stdlib-only) — read-only, opens a plain SQLite store (`mode=ro`), runs 35 checks (§F5), **fails closed**, and on any violation says so with row-level evidence and instructs to restore from a different backup. **Tamper-proven this session:** journal amount flip → caught (journal balance); invoice deletion → caught (FK + 2 orphans); khata amount flip → caught (credit↔invoice reconciliation); mid-sequence deletion → caught (sequence conservation); highest-row deletion → caught (AUTOINCREMENT high-water); missing append-only trigger → caught (trigger presence). Healthy fixture: 35/35 ok. **Cannot open SQLCipher productions backups** (stdlib limit) — it gates *decrypted exports* and fixtures today.

**Native wiring that closes the gap in-product (designed, not blindly implemented):** in `verified()` (recovery.rs:648) after `validate(&db)?` succeeds and before `restore()` drops any live object, add `verify_financial_consistency(&db) -> Result<(), StoreError>`: the same 35 checks as SQL through rusqlite against the staged, already-digest-verified snapshot; new error variant `StoreError::RecoveryFinancialInconsistent`; fail-closed before the destructive stage; the fixture-pin path (v5/v6/v11 legacy) runs the same checks behind version-aware enums. **Digest binding:** extend `sornio_backup_manifest` payload at backup time with `journal_digest` (sum of per-operation balanced journal checksums), `high_water` (`sqlite_sequence`), and `fk_count`; restore then *distinguishes* "legitimately older snapshot" from "tampered/broken snapshot" instead of refusing every honest old backup. Estimated scope: one PR, one native test module mirroring `verify-restored-store.py`, zero changes to restore UX. **Not implemented here:** no cargo toolchain; any code written blind would ship unexecuted to the only branch that compiles it — the definition of an unverified financial mutation.

## 5. Invariant-by-invariant verdict (Stage D)

| Invariant | Verdict | Evidence |
|---|---|---|
| Integer paise everywhere; no authoritative float money | **PASS (exec, JS contract) / INSP (native)** | JS money engine 4,820-case property run ✓; `cashBalance`/ledger paise rendering exact ✓; native paths i64/i128 (grep-clean, ceiling 9e12) — **native compile NOT RUN here** |
| One clear transaction boundary per mutation | **INSP + DDL EXEC** | invoice+actor+stock+ledger+audit+outbox in one immediate tx (billing.rs `post_into`); rollback drill at DDL level ✓; full-disk rollback test (Rust) **NOT RUN here** (CI-WIN sibling green) |
| Retry ≠ double-charge/double-decrement | **EXEC (JS/desktop-contract)** | op-id replay equality (raw request byte compare, INSP); F8 retry op-id reuse 37/37 ✓; `credit_sale_once`/`credit_reverse_once` unique indexes executed ✓; native retry storms CI-WIN sibling green |
| Stock decrement consistency | **EXEC** | `after == before − qty` identity executed (fixture + verifier check 8); repeated-lines grouping executed (accounting 64) |
| Negative-stock policy | **PASS** | revision-fence decrement + non-negative CHECK executed 8/8 battery; oversold alert fires, none false-positive ✓ |
| Discounts | **Implemented Stage-3 (2026-11-29), JS EXEC / native INSP only — native compile NOT RUN here, CI evidence pending** | Contract: `discountPaise` optional integer paise (`validateNativeInvoiceRequest`, Rust `PostInvoice`), native `post_into` nets `total` and posts revenue net of discount, receipt/CSV/posting/return-proration updated; fixtures pinned in `native-invoice-contract.json` (both suites); see Stage-3 design note in §7 |
| Tax | **PASS (paise-exact)** | half-paise line rounding ✓; invoice tax keeps paise ✓; slab/HSN config absent (scope, Stage G) |
| Split tender / UPI | **INSP + DDL EXEC / native NOT RUN** | sums-exact parts check (INSP); retail settlement tables + triggers executed; JS tender checks ✓ |
| UPI / cash partial payments | **EXEC (JS) / native NOT RUN** | "only successful payments reduce bill", "collection limit leaves payments untouched", "settling part-paid bill records remaining cash" ✓ |
| Customer credit (khata) & settlement | **EXEC (JS accounting + DDL) / native NOT RUN** | credit sale/collection/opening/due tracking ✓; v8 backfill + v9 rebuild executed ✓; duplicate settlement prevented by uniques ✓ |
| Returns/refunds | **partial** — native return+reversal implementation present (`local_retail_returns`, `quote_local_return`, refund_reason wording suite 16 groups ✓ at browser level); refund-vs-sale revenue netting executed in JS ✓; native return posting tests **NOT RUN here** |
| Cancelled checkout | **INSP** — F8 recovery discards/replays via canceled table; uniques executed; native 12 checkout tests unexecuted here |
| Concurrent stock updates | **NOT RUN here** | DDL constraints hold under executed battery; true race = native suite (unexecuted) + SQLite single-writer design |
| Invoice↔payment consistency | **EXEC** | per-invoice credit reconciliation **inside the restore verifier** now; accounting suite ✓ |
| Audit consistency | **EXEC** | append-only audit trigger executed; actors seeded from inventory events (chain B) |
| Historical financial integrity | **PASS under executed upgrade** | seed rows byte-identical after 0→12→seeded-upgrade (chain B) |
| GST / GSTIN | **honest capture only** (shape-validated, labeled unverified); no invoice-level slab | documented limit, Stage G |
| Supplier payables | **FAIL — absent on this branch** | Stage C audit (`…supplier-payables-integration-audit.md`) |

## 6. What still blocks "financial complete"

1. Windows exact-SHA native compile/test (Stage B) — no toolchain; CI trigger absent for this branch; step-17 diagnostic awaits authorization (`…windows-ci-step17-diagnostic.md`).
2. Installed-app acceptance & power-cut durability — needs Windows hardware/VM (`…windows-installed-app-readiness.md`); `kill -9` WAL test executed and passing here is **not** a power-cut test.
3. Purchasing/supplier payables — merge-order integration (Stage C).
4. Native restore-verifier wiring (§4 plan) + digest binding.
5. Discounts — **implemented on this branch (Stage 3), not yet proven**: native compile/tests outstanding; **owner scope decision still required** (bill-level flat markdown vs per-line; tax-on-subtotal vs tax-on-discounted base; confirmation of the existing `Sell` permission covering discounted sales; GST tax-invoice wording). See §7.
6. Historical DB fixtures in-repo + SQLCipher-path test matrix — toolchain/runner required.

## 7. Stage 3 — discount design (branch `arena/ba287d8e-sornio`, 2026-11-29)

**Mechanism implemented.** A *bill-level* markdown field `discountPaise` (optional, integer paise, `0..=NATIVE_INVOICE_MAX`; absent = 0) on the shared invoice contract:

- `packages/business-domain/src/native-invoice.ts` — `NativeInvoiceRequest.discountPaise?: number`; `calculateNativeInvoice(lines, taxBasisPoints, discountPaise = 0)` returns `discountPaise`; **a discount ≥ the merchandise subtotal is refused** (leaves ≥ 1 paise net merchandise, matching the native writer's `subtotal > 0` rule); tax is computed on the **pre-discount subtotal** (the existing tax engine is unchanged; GST-on-discounted-base is an owner/GST decision, not decided here).
- `packages/local-store/src/billing.rs` — Rust mirror (`#[serde(default)] discount_paise`, omitted from serialization when 0 so prepared-checkpoint bytes stay compatible); `validate()` bounds it; `post_into` refuses `discount >= subtotal`, posts `total = subtotal + tax − discount`, posts the **revenue ledger leg net of discount** (`-[subtotal − discount]`); `local_invoices.payload` (trigger-immutable) stores `discountPaise`.
- Returns (`payments.rs`) prorate **merchandise net of discount**: full return refunds exactly what the customer paid; partial returns prorate `round(net × cumulative / subtotal)`; tax prorates on the full pre-discount base (unchanged rule). Refund can never exceed money collected.
- Web accounting path (`lib/accounting-posting.ts`) accepts optional integer `discountPaise`, books revenue net, settlement at full total, replay comparison uses net revenue; no web UI calls it (unchanged behaviour for existing callers).
- UI (desktop `CheckoutPanel.tsx`): `Discount (₹)` input on the checkout screen; preview/review/confirm render discount when > 0; request carries `discountPaise` only when > 0; recovery/F8 checkpoint round-trips the discount; receipt (`SavedInvoice.tsx`) shows the stored discount (legacy invoices without the field keep the honest “Discounts: not recorded” line); Punjabi `pa.json` + `pa` locale catalogues updated.
- Fixtures: `native-invoice-contract.json` gained 9 request fixtures + 5 calculation fixtures (round-trips and refusals pinned for both TS and Rust suites); `verify-native-money.mjs` random property run now includes random discounts; `verify-accounting.mjs` gained a discount scenario (net revenue, settlement, replay idempotency, over-discount refusal).

**Honest limits.** (a) Native Rust compile/tests for this code are **NOT RUN** on this machine — `npm run verify` exit 0 covers the JS/TS slice and the fixtures; the Rust suite runs only in CI (`local-windows` / sibling lanes) or on a Rust-equipped machine. (b) Cloud replication stores only `totalPaise` (net of discount) and has no discount column — **cloud/mobile analytics cannot report discount volume**; that is a reporting gap, not silently filled (see Stage 5). (c) CSV exports carry no discount column — documented; no fabricated column was added. (d) No separate permission was introduced — discounted sales use the existing `Sell` permission; if the owner wants a discount-authorisation role, that is a new permission + native guard (owner decision). (e) Web invoice composer (`lib/invoices.ts` / `invoice-composer.tsx`) is a parallel authority and was deliberately **not** extended with UI; only the shared math and the accounting posting path changed. (f) GST tax-invoice wording/ledger treatment of discounts (pre- vs post-supply) remains an open compliance question; the receipt does not claim GST-invoice compliance.

**Attestation:** no financial invariant was weakened, skipped, or bypassed anywhere in this work; the two financial-code edits made this session strictly remove fabricated behavior (F1/F5/F6 add checks; F7 patch-only). All tamper experiments ran on throwaway copies under /tmp; original fixtures untouched.
