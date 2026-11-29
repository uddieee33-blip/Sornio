# Sornio — Supplier payables & PR #198 integration audit
## Stage C deliverable — 2026-11-29, HEAD `271f688` (code-under-review `93b767f`)

**Decision: purchasing/supplier-payables is NOT integrated into `arena/ba287d8e-sornio`.** It exists only on PR #198 (`98d285c`). A same-environment port is unverifiable and the change-control boundary forbids landing unverified financial mutations. Everything below is evidence for that decision, the business consequence, the exact integration procedure, and the minimal repair plan if an earlier integration is unavoidable.

---

## 1. PR #198 — live profile (verified 2026-11-29)

| | |
|---|---|
| State | **OPEN**, ready (not draft), base `main`, head `arena/9bbe1260-sornio` @ `98d285c` — MERGEABLE |
| Title direction | Phase 22 purchasing stack, branched from an already-red Windows state |
| SCHEMA_VERSION | **23** (verified from `packages/local-store/src/lib.rs` @ 98d285c) |
| Checks (2026-11-16, re-verified this session) | Contracts/types/security **PASS** · Dependency audit **PASS** · Real PostgreSQL concurrency **PASS** (historical evidence for the sibling line, §4) · SQLCipher 4.6.1→4.20.0 **PASS** · iOS/Android compile **PASS** · **local-windows FAIL** (44m47s, runner …739) at step 23/24 — see §5 · **browser FAIL** (10m27s job, step 9, 2m36s) |
| Code size | `purchasing.rs` 2,792 lines (21 pub items, 6 post/reverse paths) · `purchasing_hub.rs` 734 L · `purchasing_tests.rs` 1,143 L (**26 test/check fns**) · `purchasing-schema.sql` 16 tables · `purchasing-contract.ts` 644 L · `purchasing-outbox.ts` 520 L · mobile screens + 2 runtime test files · `SupplierPanel.tsx` + `supplier-types.ts` (desktop) · `check-purchasing-{soak,store}.py` soak/store auditors |
| Last head commit | `98d285c` 2026-11-16 12:24:29Z ("docs(phase22): Windows foundation execution report at ab6b5a6") |
| Lineage | main `1cc5c79` → … → `a7851fd` is *not* its ancestor of the purchasing work; `98d285c` carries v13–v22 that **no other branch carries** (held_bills v13 → session_signout v22 → purchasing v23) |

## 2. Implementation inventory (from source, 98d285c)

**Authority and completeness of the sibling implementation — what it actually is:**

- **Atomic postings** — every posting is a single immediate transaction: supplier master upsert (revision-fenced), operation-id-idempotent replay with byte-identical request comparison, journal-balanced legs (debit/credit account pairs summing to zero per operation), append-only `local_supplier_entries` + `local_supplier_journal`, outbox row in the same commit, native RBAC gate, and audit.
- **State machine** — PurchaseOrder lifecycle: `draft → submitted → approved/rejected → partial/received/closed`; damaged goods explicitly excluded from stock and payables.
- **Exactly-once receiving** — idempotent goods receipts under retry/reopen; payment allocation is exactly-once; advances are the explicit unallocated-payment workflow; reversal of a payment restores the payable and audits once.
- **Payable mechanics** — singles ledger with `kind ∈ (opening_due, goods_received, invoice_variance, payment, return_credit, adjustment, reversal, supplier_invoice)`; CHECK-enforced non-zero integer paise, ±9e12 cap; `supplier_reverse_once` unique index; `UNIQUE(operation_id, supplier_id, account)` journal.
- **RBAC** — 7 new capabilities (`SupplierRead`, `ManageSuppliers`, `ManagePurchaseOrders`, `ApprovePurchaseOrder`, `ReceiveStock`, `PaySuppliers`, `CorrectPayables`) gating every wrapper.
- **Migration** — purchasing enters strictly as **v23** via `purchasing::migrate(&tx)`; a pre-existing experimental v13-preview purchasing database is detected **and refuses** to open (fails closed) unless it matches exactly; `migration_to_v23_preserves_existing_data_and_enables_purchasing` is a committed test; restore-side `legacy_v22_archive_remains_verifiable_and_restorable_after_purchasing_migration` test exists in recovery/tests.rs.
- **Callers** — desktop: ~19 Tauri commands (`save_supplier`, `find_suppliers`, `supplier_statement`, `create/update/submit/decide/cancel/close_purchase_order`, `post_goods_receipt`, `post_supplier_invoice`, `post_supplier_payment`, `post_supplier_opening`, `reverse_supplier_entry`, `post_purchase_return`, `list_*`) wired into `generate_handler!` and rendered by `SupplierPanel.tsx`; mobile: purchasing UI + runtime tests; LAN: `/v1/purchasing/*` routes via `purchasing_hub` (opt-out candidate for minimal scope).

**Whether its tests ever executed:** YES — **on Windows, on 2026-11-16, against this exact head (`98d285c`)**: local-windows run `43866309734` (job 133330756898, runner `1000002739`) steps 12 & 13 (cargo test release + debug) **SUCCESS** 13:33→14:02Z, including `purchasing_tests.rs` (`migration_to_v23…`, `native_roles_gate_every_purchasing_capability`, `receiving_is_exactly_once_under_retries_and_reopen`, `every_operation_journal_balances_and_statements_reconcile`, …). **This corrects the prior report's "never executed" inference.**

**What is red on #198 today:** step 23 (`Verify installed offline app, recovery and lifecycle preservation` — FAIL, 7m23s, 14:08→14:15:36) and step 24 (`Audit the persisted purchasing state the installed app left behind` — FAIL, 1 s). I.e., the **installed-app lifecycle** acceptance fails, NOT the purchase ledger itself. Browser CI also FAIL (10m27s run). The purchasing code has never been accepted end-to-end as an *installed Windows app* anywhere.

## 3. Compatibility with THIS branch — measured, not guessed

| Dimension | Result (evidence) |
|---|---|
| Table-name collisions | **None** — 16 purchasing tables, zero names exist in `arena/ba287d8e-sornio` (probe: `sqlite_master` scan) |
| DDL applies additively on the 0→12 chain | **Yes** — `purchasing-schema.sql` executed clean on the seeded v12 base (executed probe, this session) |
| FK targets | All exist here (`local_principals`, `local_products`, `local_invoices`…) — probe diff clean |
| Integer-money invariants | Enforced by CHECK `typeof(amount_paise)='integer'` + ±9e12 caps; heavy tests green on sibling CI |
| **SCHEMA numbering** | **Hard conflict**: purchasing is v23 with v13–v22 occupied by held_bills…session_signout **on #198's own tree**. This branch is v12; #204 (`a7851fd`) claims **v13 = held_bills**. Re-numbering purchasing into v13 here forks the lineage permanently and breaks two committed migration tests (preview-adoption, v23 upgrade) and every recorded v23 constant |
| **RBAC** | This branch's `Permission` enum lacks all 7 capabilities → the authorization boundary would need extension with zero native execution ability here; `lib/security/rbac.ts` (web) parity would be a manual edit with no native check |
| **Workspace/command glue** | ~19 permission-gated wrappers to re-create in `access.rs` + registration in Tauri handler + renderer panel vs native commands (or the UI lies about capabilities — prohibited placeholder pattern) |
| **Outbox/replication** | This branch's replication matrix has no `local_supplier_outbox` handling; merged events would accumulate unreplicated; cloud has no supplier RPCs/endpoints → silently stuck or dead-lettered events — an unacceptable silent data path for payables |
| **Execution ability** | No cargo/rustc; this branch triggers no CI at any SHA; `windows-local` needs a base-match or workflow_dispatch (403). Any ported code ships unexecuted — violates “never claim unexecuted tests passing” and “do not introduce an unverified financial mutation merely to claim feature completeness” (mission §3/C) |
| **Ledger interplay** | Receiving must decrement stock via the same revision fence (compatible); payables↔khata style isolation is fine, but partial-payment and return flows share no harness with our JS contract layer |

## 4. Business consequence (exact, quantified)

Without this work, Sornio (as accepted for this branch today) **cannot**: record a goods receipt on credit, post supplier invoices or match receipt→invoice variance, pay suppliers partially or fully, carry an outstanding-payable balance or statement, post purchase returns (stock back, payable reduced), tolerate damaged goods without inflating payables, cancel a purchase cleanly, or prevent double-receipt/duplicate-payment of the same operation. The Suppliers screen renders the aggregate goods-received-on-credit exposure with the literal note “per-supplier split not tracked yet”, and Profitability ignores supplier cost truth beyond sale-line COGS. A kirana/cycle-shop pilot run on this branch would keep working capital in **manual udhaar books** — the single highest-friction daily reality this product claims for its segment. This is precisely why the acceptance matrix keeps the purchasing row FAIL.

## 5. Integration procedure (the only sanctioned route — outcome groups)

1. **[Maintainer]** Fix #198's two red legs: step 23 (installed-app lifecycle, 7m23s — investigate; it failed inside `check-installer.ps1` after everything else green; the failing step-24 purchasing audit is a *consequence* of no lifecycle state to audit) and the browser leg. Re-run until green at `98d285c` or its successor; **record run IDs**.
2. **[Maintainer]** Merge #198 to `main`. I was not asked to merge anything and will not.
3. **[Engineering]** Rebase/merge this branch onto main; resolve schema lineage: SCHEMA stays exactly what merged `main` says (v23); no re-numbering, no duplicated migrate blocks; confirm `Store::open` on a v12 fixture migrates 12→…→23 clean (the `experimental_v13_purchasing_database…` and `migration_to_v23…` tests MUST pass in the receiving tree).
4. **[Engineering]** `cargo test --workspace --locked` green on Linux+Windows; `verify:local-schema` extended by the purchasing group; purchasing adversarial suite re-run; outbox replication matrix extended to supplier events or documented as intentionally local-only with maintainer sign-off; SupplierPanel parity check (web RBAC `ManageSuppliers` etc. added with labels in `lib/security/rbac.ts` + `PERMISSIONS`, `verify:team` green).
5. **[Engineering]** Re-accept: this audit's §6 rows flip only after steps 1–4 have run and their evidence is committed as `phase-purchasing-acceptance` docs with run IDs; the whole-application matrix re-issued.

**Minimal repair plan if the maintainer wants purchasing sooner than the merge order:** do **not** port to this branch. Instead, take the already-green parts of the sibling line and make #198 mergeable: (a) reproduce step-23 locally on any Windows box (the environment is exactly the same class of machine GitHub uses — the failure reproduces deterministically or not at all), (b) if it is runner-flake/agent instability, re-run until green and record the three-agent pattern, (c) if genuinely red, fix the installer lifecycle under #198 with its own review. Only then (1).

## 6. Acceptance rows this document changes / confirms

- Purchases/supplier payables: **FAIL remains** on this branch; now with sibling evidence that native purchasing works and an executable adoption DDL-compatibility probe (this session) confirming the additive apply is safe for the rebase path.
- Restore-side financial verifier: a separate gap (Stage E / financial-integrity report) — the sibling also lacks it; both lines need it.
- Upgrade path v12→v23: verified present and green on sibling CI (migration tests) — will be re-executed post-merge by §5.3.

**Preservation attestation:** nothing was modified on GitHub; no merge; no new purchasing code introduced on this branch. The probe script was exploratory and lives outside the repo.
