# R16 Windows integration

The candidate starts at `254e0e19bd57366428d90abaccf88606d261863f`, the open draft head of [PR #211](https://github.com/uddieee33-blip/Sornio/pull/211). The 64-PR inventory below compares Git refs and source against that starting commit. Main was `1cc5c798d1eada9a16463213b0776c01e99d36f9`. The candidate starts 238 commits ahead of main.

| Parent | Verified head | Ancestry and historical CI |
| --- | --- | --- |
| [#208](https://github.com/uddieee33-blip/Sornio/pull/208) | `28dafc50c38e773aa41bad6c92b81097e5ba954d` | Ancestor of #209. Seven listed workflows passed. |
| [#209](https://github.com/uddieee33-blip/Sornio/pull/209) | `79983c3a8efcfb844ef818ca9a66d1a6aa072a50` | Ancestor of #210. Seven listed workflows passed. |
| [#210](https://github.com/uddieee33-blip/Sornio/pull/210) | `e1446958572e67c809bbff537c9b8032c65ee610` | Ancestor of #211. Five workflows passed, mobile was cancelled, and Windows was in progress at intake. |
| [#211](https://github.com/uddieee33-blip/Sornio/pull/211) | `254e0e19bd57366428d90abaccf88606d261863f` | R16 base. Windows, browser, macOS and replication checks failed on this head. [Windows job](https://github.com/uddieee33-blip/Sornio/actions/runs/46923314148/job/143610882773), [browser run](https://github.com/uddieee33-blip/Sornio/actions/runs/46923313962). |

## PR disposition

| PRs | Disposition | Evidence and decision |
| --- | --- | --- |
| #147–152, #154–184, #188, #190, #196–199, #201, #208–210 | Ancestors already incorporated | Each live head is reachable from R16. This includes hold and resume, barcode lookup, split tenders, purchasing, Windows upgrade infrastructure, mobile and restaurant foundations. The range lists the PRs returned by the open queue. |
| #211 | Candidate parent | Uses the preserved R16 branch as the review base. |
| #185, #186, #189 | Documentation or evidence | Their sole remaining commits are `49a244a`, `8515830` and `c59affa`. The prior test reports describe older SHAs. |
| #191, #192, #193, #194, #195 | Superseded or unresolved acceptance work | Earlier picker, fixture and workflow variants. Current Windows flow already contains a staged installer lifecycle, scoped native-dialog harness and persisted purchasing audit. Their individual harness changes were deferred pending candidate-specific Windows results. |
| #187 | Independent purchasing and verification variant | `ef913ce` diverges from the lineage that contains `c5eb40b`. The native retry and reversal implementation and the hardening harness require a differential behavior check before integration. |
| #126 | Conflicting LAN implementation | Earlier bundled TLS and checkout branch. Current product carries a different shared-stock, LAN authority and pairing lineage, so this branch was deferred. |
| #127 | Conflicting GST implementation | `345cd2b` has a different GST module and cumulative-return design. R16 keeps one authoritative implementation and reverses recorded line components. |
| #203 and #204 | Independent hosted reader and publisher work | #203 is an ancestor of #204. Their heads diverge from R16. #204 adds the cashier-safe SQL projection in `bbc527c` and builds on reader grants and publisher changes missing from the candidate. Applying that commit alone conflicts in the migration and Postgres adapter and requires the absent reader acceptance harness. Deferred as a hosted replication integration with its own permission and data-isolation tests. |
| #205 | Independent recovery repair, partly incorporated | Ported the per-operation billing/customer/retail journal checks from `bc9af57` and the Windows parent-directory flush semantics of `d17ea7f` plus `9ee3b86`. V26 compatibility and frozen schema shape drove the adaptation. Deferred blanket sequence and trigger-name assumptions, earlier alternative invoice discount logic, and overlapping CI changes. |
| #206 | Conflicting dependency refresh | `7a86d6dc` changes only root package files on main. #208 carries a newer ESLint version and a different audited lockfile. Deferred the bulk update. |
| #207 | Independent localization and native coverage, deferred | Contains Assamese catalogue, font and preference work, plus a separate financial patch and Windows Tauri test changes. Its reported latest Windows, browser, replication and CI conclusions were failures. Requires native language review and isolated financial comparison. |

## Implementation and review boundaries

- Checkout uses checked integer paise, an authenticated quote for GST-enabled sales and an optional expected total on the durable checkout request. Older requests retain their serialized form. The native posting transaction verifies the total and rejects changed inputs.
- Both sale entry points calculate prices from the same catalogue and use the same native financial posting path. Dedicated GST details are part of replay identity. A failed or retried transaction cannot leave staged tax behind. The v27 staging table remains in the frozen schema for compatibility.
- GST returns use the original line quantities, tax breakdowns and discount allocations. Supplier tax uses the existing immutable gross and a namespaced snapshot. The input tax memo leaves the payable journal unchanged. Historical component totals remain unknown when no snapshot was saved.
- Owner GST setup and checkout controls have English and Punjabi text. Shop onboarding supplies the GSTIN and state for enabling component capture. The ordinary cart adds piece quantity controls, pre-tax line subtotals and confirmation before clearing an unheld cart.
- Restore validation checks journal balance after SQLCipher archive integrity and schema checks. Windows publication attempts a directory flush after persisting the encrypted backup. A published backup remains available if the subsequent directory flush errors.
- Open review areas include supplier return and debit-note GST, formal statutory review, product-tax and discount editor access from ordinary checkout, receipt-level presentation of saved GST components, broader restore reconciliation, accounting and cost coverage, large-catalog Windows timings, the native linguistic review, Authenticode and physical device acceptance.

## Follow-up: discount authorization containment (2026-12-02)

This session fast-forwarded its assigned branch from `1cc5c798d1eada9a16463213b0776c01e99d36f9` to the preserved #213 head `a767a5248231e5feede7dfc11269f9670c71eef3`, without resetting the workspace. A principal ID selected by a cashier was not authenticated consent. New discounted sales now require the authenticated selling actor to have Discount permission, and reject attribution to a different principal. The UI no longer presents a manager dropdown as approval. This is a temporary refusal, not countersigning; a manager must sign in and complete the sale. Existing posted-sale replay retains its identity and reader checks before returning the recorded result, without requiring a new discount authorization. Held drafts are not approvals.

A native authorization regression was added but **has not been executed**: Rust and Cargo are absent in this environment. Direct IPC and held-bill authorization/recovery coverage remains outstanding. Product GST configuration in inventory, snapshot-based GST receipts and supplier-return accounting review and acceptance remain outstanding. No claim of statutory or production readiness is made.

Local evidence: desktop TypeScript `tsc --noEmit` succeeded; 30 desktop CSV, scan, payment allocation and receipt tests passed on Node 22 (the desktop package specifies Node 24). An initial run had one test-file failure due to missing TypeScript dependency; after `npm ci --ignore-scripts`, the complete 30-test rerun passed.

Admission is no longer absent: PR-event runs for `a767a5248231e5feede7dfc11269f9670c71eef3` were admitted. Browser run 46947783232 failed Rust formatting; its check annotation lists 22 native files needing formatting. Windows run 46947783186 failed encrypted-storage and persisted-purchasing audit steps; replication run 46947783145 failed native SQLCipher outbox export. Other runs were queued or in progress at inspection. These are results for the **prior** head, not this follow-up. Raw logs could not be downloaded in this environment. PR #214 remains verification-only; this session's assigned branch is different from the shared #213/#214 head, so it cannot update those PRs under the branch restriction. Exact-follow-up-head native CI is not yet available on #214. No quota-exhaustion conclusion is supported.

Windows installed-upgrade, offline installation, SQLCipher/vault, physical printer and scanner, signing/Authenticode, real device and linguistic acceptance remain required. Consult the existing physical acceptance and blocker registers; do not infer acceptance from these local checks.

## Native compilation repair and follow-up (2026-12-02)

The assigned `arena/e0df4e7f-sornio` branch was checked against the fetched #213 head: `a767a5248231e5feede7dfc11269f9670c71eef3` is an ancestor. The security containment is preserved. Commit `7bc8b81d9177357a95f11dfe159e3a62b78bcf62` clones the submitted purchase-order ID instead of moving it, scopes the supplier journal helper's workspace borrow, and formats the affected native files. The assertions are retained. Rustfmt 1.10.0-stable (Rust 1.99.0, npm-distributed tool binary) was run over Rust sources in the local-store and desktop native source trees; the corresponding direct rustfmt `--check` passed. This is not evidence of `cargo fmt --check` on the CI toolchain.

Commit `c2bf9ca2585b48ca9a94a6fd78c9aab3126ca918` adds the same discount authorization check before staging a new split-tender operation, after the existing operation replay checks. Posting still independently rechecks authorization. Tests were added for held-draft recovery, split-tender forgery and exact replay, changed request, and a revoked manager session; **none of the Rust tests has been run**. Direct Tauri IPC tests and actual native execution remain outstanding. No authenticated manager countersigning is claimed.

Exact-head CI could not be started: `gh workflow run` for browser, Windows, macOS and PostgreSQL against `arena/e0df4e7f-sornio` each returned HTTP 403 `Resource not accessible by integration`; no workflow-dispatch run IDs were created. Local native execution remains blocked because the Rust dependencies are not available and `index.crates.io` cannot be reached from this environment. No new debug, release, GST reconciliation, SQLCipher, RBAC or recovery test counts are claimed. The account-level quota is not known and is not asserted to be exhausted.

Earlier-head evidence only: Windows run 46947783186 / job 143700704814 reported E0382 and E0502 in GST tests (the failures addressed above); its purchasing audit also reported that no installed workspace was left at its expected path. Browser run 46947783232 failed the formatting gate. macOS run 46947783058 failed native debug tests. These results are not results for this follow-up and their fixes need a fresh run. The earlier CI and Android runs 46947783120 and 46947783427 succeeded at `a767a5248231e5feede7dfc11269f9670c71eef3` only.

PRs #213 and #214 still point to `a767a5248231e5feede7dfc11269f9670c71eef3`. This session may push only its assigned branch and cannot fast-forward their different head branch. A maintainer must verify the remote heads and non-force fast-forward the shared #213/#214 branch to the latest `arena/e0df4e7f-sornio` head before using #214 to verify that exact SHA and checkout tree. Until native compilation and acceptance execute, inventory GST integration, snapshot-based receipts and supplier-return reconciliation remain uncompleted, and Windows installed-app, physical device, signing and linguistic acceptance remain required.

## GST continuation: receipt integrity, item GST editor and product-tax coverage (2026-12-02)

### Preservation and SHAs

The workspace was re-materialised before this session. The branch was inspected, not reset: `arena/78bcfbe7-sornio` was already at the published candidate `1160b1aa8f11c24d3b2aad16c4898c0f18a29c0f`, a strict descendant of both `1cc5c798d1eada9a16463213b0776c01e99d36f9` (main) and `a767a5248231e5feede7dfc11269f9670c71eef3` (the #213/#214 head). All remote heads, PR refs `refs/pull/213/head`, `refs/pull/214/head` and 805 unreachable objects were searched for the previously described uncommitted work. **No copy of a tax-aware CSV import or an item GST editor existed in any ref, dangling object or stash, and none was recreated as "recovered" work.** `git diff --check` was clean before the checkpoint.

| Item | SHA |
| --- | --- |
| Published checkpoint on arrival | `1160b1aa8f11c24d3b2aad16c4898c0f18a29c0f` |
| Review/repair commit | `7aaa47191bfefa9dc61715ce733da7b3cbc6daa5` |
| Main base | `1cc5c798d1eada9a16463213b0776c01e99d36f9` |
| Shared #213/#214 head | `a767a5248231e5feede7dfc11269f9670c71eef3` |
| Verified merge-base with the shared head | `a767a5248231e5feede7dfc11269f9670c71eef3` |
| Ahead / behind the shared head | 6 ahead, 0 behind (fast-forwardable, **not pushed**) |

Changed files in `7aaa4719`: `apps/desktop/src/receipt-gst.tsx`, `apps/desktop/src/SavedInvoice.tsx`, `apps/desktop/src/InventoryPanel.tsx`, `apps/desktop/src/main.tsx`, `apps/desktop/src/finance-types.ts`, `apps/desktop/src/locales/pa.json`, `apps/desktop/test-payment-receipt.cjs`, `packages/local-store/src/gst_tests.rs`. No generated artifact, secret or dependency directory was staged.

### Receipt integrity repair

`SavedInvoice.tsx` previously read the saved GST document with a single `catch` that produced `null`, so a storage failure or permission refusal rendered identically to a historical receipt with no GST, and printing proceeded. It now classifies the actual outcome: `absent` (confirmed null), `unreadable` (read failed), `inconsistent` (snapshot present but not this sale) and `valid`. A sale snapshot must match the invoice identity and line identities, its stored `gross_paise` must still equal the invoice total, and its components must still sum to that gross; the native tables are append-only, so a mismatch is evidence of tampering or corruption rather than history. Printing is disabled for `unreadable`/`inconsistent`, the snapshot is re-read and re-classified immediately before printing, and a blocked print reports its own recovery step instead of the generic printer message. Confirmed absence still prints the legacy receipt, and no historical tax is reconstructed from the current catalogue. The receipt also stopped falling back to the current shop profile for GSTIN, which had leaked today's registration onto old receipts.

### Item GST editor

`save_product_tax`/`list_product_tax` existed natively with no caller anywhere in the renderer — the reported "product GST management" had no UI. `InventoryPanel.tsx` now provides it: persisted rows are loaded, the shop pricing mode and default rate are displayed, an item with no row is labelled as inheriting the default, an explicit zero is distinct from inheritance, the expected revision is sent, a revision conflict reloads the authoritative row and asks for re-review, and a refused save stays on screen. Reads use `FinanceRead`; saves use the native `Settings` permission. Manager does **not** hold `Settings`, so the editor is rendered only for the owner (`canManageGst`) rather than shown as a dead form, and no permission was widened to display it. Unauthorized direct IPC remains refused by the existing capability matrix.

### Remaining gate classification

| Gate | Result | Evidence |
| --- | --- | --- |
| Existing work published | PASS | `1160b1a` verified on the remote assigned branch before this session; `7aaa4719` pushed after review |
| Item GST management (persisted load, switch/stale guard, zero vs inherited, revision, conflicts, restart) | PASS (source), BLOCKED (native run) | New editor; `tsc --noEmit` and the production bundle succeed; no native execution |
| Tax-enabled product creation is atomic with tax | FAIL | `AddProduct`/`add_local_product` and `save_product_tax` are separate native operations; no single atomic tax-enabled creation exists, so product, stock, metadata, tax and audit cannot commit as one unit |
| Tax-aware CSV import | FAIL | `ImportCatalogItem` has no tax fields and `csv-import.ts` parses none. 5-column and 7-column formats still import atomically (20 import checks, desktop CSV tests) — the tax columns simply do not exist and were not invented |
| Checkout tax integration | PASS (source), BLOCKED (native run) | Native GST quote/post with expected-total validation and revision-checked lines; overrides, defaults, mixed rates, inclusive/exclusive, fractional quantity, discounts and cess are covered by native tests that **were not executed** |
| Receipt authorization and print-time verification | PASS (source + node) | Kind-based native permission with unknown-ID probing guarded; new classification and 7 receipt tests pass |
| Sales-return / reprint presentation | PASS (source), BLOCKED (native run) | Persisted reversal documents are read, not recomputed; layouts and both languages exercised only at render level |
| Supplier-return accounting | PASS (source), BLOCKED (native run) | Proportional input-tax reversal, cumulative accumulation across two partial returns and a no-snapshot case are asserted in `gst_tests.rs`; not executed, and input GST remains `unverified`, never confirmed ITC |
| Native command contract | PASS | 41 desktop contract checks, including registration, manifest, capability and Punjabi phrase coverage for the new receipt text |
| Native financial execution | BLOCKED | No Rust toolchain in this environment |

### Executed verification

`npm run verify` (the full root chain) exited 0 with no failing step: 214 local-schema checks, 41 desktop-contract checks, 43 Windows release-identity checks, 12 native-money checks (4820 random invoices), 20 import checks, 9 inventory groups, 116 replication checks, 63 mobile-contract checks, plus the theme, motion, security, auth, render, recovery, database, reliability, workspace, copy and business-domain chains. Desktop: `tsc --noEmit` clean, `vite build` succeeded, and 34 Node tests passed (`test-payment-allocation.mjs`, `test-payment-receipt.cjs`, `test-scan.mjs`, `test-csv-import.mjs`), up from 32 with two new receipt tests.

The bundle reports one 584.19 kB chunk (163.64 kB gzip) above Vite's 500 kB advisory. It is a single entry chunk for a local-only renderer; no code-splitting change was made, because the warning reflects a size heuristic rather than a measured behaviour defect and any split would alter loading for no functional gain. Recorded, not "fixed".

### Limitations and required Windows acceptance

Two regression tests for product-tax revision conflicts and validation refusals were added to `gst_tests.rs`; like every other native assertion here they are **source-only**. Rust and Cargo remain unavailable, `cargo fmt --check` could not be run, and no native, debug, release, SQLCipher, RBAC or GST reconciliation result is claimed for this head. Native financial correctness is unverified until genuine native execution occurs.

This branch is 6 commits ahead of the shared branch `arena/ec3c2d64-sornio` and 0 behind, with merge-base `a767a5248231e5feede7dfc11269f9670c71eef3`. Arena restricts this session to its assigned branch, so it was not moved and no PR was created or merged. A maintainer may fast-forward it non-forced to this head. Still outstanding: exact-head CI on Windows/macOS/browser, installed-upgrade and offline installation, SQLCipher and vault behaviour, physical printer and scanner acceptance, 58 mm/80 mm/A4 paper reality, Punjabi linguistic review, and Authenticode signing. Tax-aware CSV import and a single-transaction tax-enabled product creation were unimplemented at that checkpoint; see the later assigned-branch continuation below.

## GST continuation: atomic item setup and tax-aware catalog import (2026-12-02)

The current assigned branch `arena/012d4b53-sornio` continues from main commit `1cc5c798d1eada9a16463213b0776c01e99d36f9`. Inspection found the published history through `3317b73168cdd444b7741496b9e80c0694d8e8fd` and a valid, uncommitted working diff; no file reset was needed. The checked-in implementation now extends product-tax setup in these areas:

- Manual product creation accepts optional category, purchase price and product tax in one `AddProduct` request. The native transaction persists product, inventory recovery/audit, details, tax and opening-stock cost together. A `Settings` check protects supplied tax fields while tax-free manager item creation remains permitted. Native tests cover exact replay, mismatched replay, invalid-tax rollback, permission refusal, and restart recovery, but Rust tests have not been run here.
- CSV parsing recognizes optional HSN/SAC, classification, GST %, cess %, and fixed cess columns with common header aliases. Empty tax cells mean “inherit shop defaults”; explicit zero is a product override. Rates are never inferred from HSN. Invalid, missing-rate, out-of-range and malformed tax fields are blocking errors. Tax-bearing batch imports pass those inputs to the native atomic import; native authorization requires `Settings` if any row includes tax. Headerless 5- and 7-column formats remain supported, with an optional tax-aware 12-column format.
- Inventory preview distinguishes inherited defaults from explicit tax overrides, and the Indian retail sample remains tax-inheriting by default. The existing item tax editor stays available under the owner-only native Settings boundary.
- `read_gst_document` now authorizes historical absence and existing snapshots using the owning invoice/return receipt boundary, while unknown identifiers remain behind `FinanceRead`. Added native tests cover own/other cashier sales, historical absence and return absence; these are source assertions only until native execution.

A stale `check-ui.cjs` assertion was also corrected to match the product's current failed-refresh alert (“Item changes were saved, but the latest counts could not be opened.”); the broad desktop-copy verifier then passed.

### Verification at this checkpoint

| Check | Result |
| --- | --- |
| `npm run verify` | PASS, exit 0 after correcting the stale UI expectation |
| `apps/desktop: npm run build` | PASS: TypeScript no-emit and Vite production build (Vite reports a >500 kB advisory chunk) |
| `apps/desktop: npm run test:split-payments` | PASS: 38 Node tests, including CSV tax semantics and receipt/payment coverage |
| `python3 -m unittest test_acceptance_contracts.py` | PASS: 13 checks |
| `git diff --check` | PASS |
| Rust/Cargo tests and `cargo fmt --check` | BLOCKED: `rustc` and `cargo` are absent |
| Browser acceptance scripts (`check-retail.cjs`, etc.) | BLOCKED: Playwright dependency is absent |
| Windows installed app, exact-head CI and physical acceptance | NOT RUN / still required |

No native financial, SQLCipher, RBAC, recovery, GST reconciliation, Windows installer, signing, statutory or production acceptance is inferred from the frontend/static checks. The initial root verification attempt exposed the stale UI assertion and failed; after updating the assertion, the full root verification succeeded. Node 22.22.3 ran these checks although the desktop package declares Node 24.x. The workspace changes remain subject to native compilation and native test execution before the GST checkpoint can be called fully accepted.

## Master integration execution (2026-12-03, Asia/Kolkata)

Starting checkout: fresh clone of `arena/012d4b53-sornio` at `9e592843c3e62975e0f56f9e4c624947f31d0476`; its no-checkout clone state was materialized before inspection. The supplied shared head `a767a5248231e5feede7dfc11269f9670c71eef3` was verified locally with `git merge-base --is-ancestor` and `git rev-list --left-right --count`: 0 behind, 10 ahead. The shared branch was updated using a guarded, non-forced fast-forward. PR #213 is the integration PR; #214 is verification-only and must not be merged. No main merge or force push occurred.

Published repair commits on `arena/ec3c2d64-sornio`:

- `96a7ebe75067c0fc02c2a6dc4779e8473e0bd1e3`: GST editor waits for conflict reload, reports failure, offers retry, blocks stale saves, and directs settings refusals to the owner.
- `6483fba5a17c16d0cb582072e7e71a3305185375`: restore missing rusqlite imports in catalog and use error-pattern assertions in native tests. Initial locked all-target compilation had failed with 11 production and 18 test compilation errors.
- `2e0fed97b1538c17b0ef3b4a13e00af75d99a08c`: nullable blank shop GSTIN no longer fails document persistence; invoice discount request validation enforces actual line bounds and appropriate fields.
- `6f45c77cc34e286fb4df597b2055ed5ab88a7912`: new imported inventory events include category, cost and tax in their product-creation payload; mismatched manual replay is refused. Existing historical event rows are not rewritten; their older semantics require further review. Fix a receipt authorization test fixture that attempted to log in as a manager it had not created.
- `115870bdf1ea0b5f16aa5ac88d4f9aee4f16d06b`: accept a GST-disabled legacy scalar-tax snapshot only when the recorded snapshot subtotal, invoice subtotal, tax and total reconcile. This does not infer tax components.

All commands below ran from the repository root unless otherwise stated, under Linux, Node `v24.22.3` / npm `11.19.1`, Rust `1.100.1` / Cargo `1.100.1`, against the named tree or its identical relevant files. `npm ci --ignore-scripts` succeeded at root and desktop. The official stable Rust toolchain and locked crates were restored.

| Gate | Result / evidence |
| --- | --- |
| Native fmt | PASS: `cargo fmt --manifest-path packages/local-store/Cargo.toml -- --check` and same with `apps/desktop/src-tauri/Cargo.toml`; exit 0, tree `115870b`. |
| Native test-target and example compilation | PASS: `cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml --no-run`; exit 0 at `6483fba`; subsequent targeted native tests compile the changed source at `6f45c77`. |
| Native GST suite | PASS: built lib test executable run with `gst_tests:: --test-threads=4`, 19 passed, exit 0, code tree `6f45c77` (same native source as `115870b`). Covers only the specific tests, not all statutory or financial scenarios. |
| Native targeted authorization and recovery | PASS: discount authenticated-actor and split-discount replay tests each passed; shared request validation passed; simulated-v26 encrypted archive restore test passed (the fixture is made by downgrading a current archive, not by running a historical v26 release); new import identity/permission test passed; sale receipt access test passed. Individual runs each had one test. |
| Root verification | PASS: `npm run verify`, exit 0 at tree `96a7ebe`; this is static, Node and SQLite verification, not native financial acceptance. |
| Desktop | PASS: in `apps/desktop`, `npm run build` and `npm run test:split-payments`, exit 0, 39 tests, code tree `115870b`. Vite reported a large-chunk advisory. |
| Browser | BLOCKED locally: Playwright 1.62.1 installed but its Chromium download returned HTTP 403; `/usr/bin/chromium` exists only as a launcher and its binary `/usr/lib/chromium/chromium` is missing. `check-ui.cjs` exited 1 on launch, before UI assertions. |
| Tauri Linux | BLOCKED: pkg-config reports missing GTK 3, WebKitGTK 4.1 and JavaScriptCoreGTK 4.1 development libraries. |
| Full native debug/release | IN PROGRESS at time of this entry for native tree `6f45c77`; an earlier debug suite was interrupted after source repairs. Do not count the interrupted run as a completed pass. |
| Windows CI | The earlier `9e59284` Windows run 46985300224, job 143837261324, failed native encrypted-storage step and skipped the installer; the later candidate has its own queued/pending workflow. Earlier-head outcomes do not validate later candidates. |

Known unresolved financial risk: checkout sends `expectedTotalPaise`, while native posting recomputes tax and only compares the gross total. A same-gross change to tax allocation or classification is not bound to the reviewed quote; product revision checks and total equality do not prove full quote identity. This needs an authoritative, compatibility-preserving quote identity and native tests before readiness.

Historical SQLCipher binaries and fixture comparison, all financial and rollback matrices, print-time real-app behavior, desktop UI race testing, actual Windows installer/upgrade/offline/scale and hardware acceptance, signed release, linguistic review and qualified statutory review remain incomplete. The source-level receipt compatibility case is tested with a representative Node fixture; it has not yet been checked end-to-end through the printed Windows app. Do not claim commercial readiness.


### Security harness and completed first native runs

At native source `6f45c77`, both `cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml -- --test-threads=4` and the same command with `--release` exited 101. In each run the library result was 394 passed, 0 failed, 9 ignored; two SQLCipher integration tests passed using a current-build fixture, not a historical fixture. Each all-target run then failed one example security-harness test: 8 passed and 1 failed because the registered `read_discount_approvers` command was absent from the review bridge and negative-case registry. The rest of each all-target command did not complete.

`f379b8931f3e4386bd005af646b0dd6bd3928d6f` adds the real `Workspace::discount_approvers` bridge dispatch and a Sell-permission case, exercising the existing wrong-scope, disabled-session and locked-session checks. `cargo test --locked --manifest-path packages/local-store/Cargo.toml --example cashier_review_bridge -- --test-threads=4`, and the same with `--release`, each passed 9/9 at that code tree. Both complete all-target commands were restarted at `f379b89`; their results are not yet available in this entry. Historical SQLCipher 4.6.1 fixture generation from commit `614bd29a565427e5c0588dbe9719f34a37ee403a` was started; no result is claimed until the historical writer and current reader complete.

## R17 authoritative checkout review identity (2026-12-02, Asia/Kolkata)

The assigned branch is `arena/2ebabd25-sornio`, recovered by direct exact-object
fetch to canonical candidate `30279b4859c9bd00c67043c4d4fc735ece70a2a5` (the
#213/#214 candidate), not to `main`. The implementation checkpoint is
`1707248aee597559e7a1eb863251c544cba97a18` and was pushed to
`origin/arena/2ebabd25-sornio`.

### Implemented identity and enforcement

- `quote_invoice` now returns a versioned SHA-256 `reviewDigest` over a
  canonical, integer-only financial representation: request lines and expected
  revisions, quantities, scalar tax basis, discount inputs, shop/GST config
  state, per-product tax state, priced lines, computed tax components,
  discount allocations, subtotal, tax, total and line totals. Tender, customer,
  operation identity, payment references and authorization attribution are
  deliberately excluded; the digest is financial consistency, not a credential.
- `post_into` recomputes the same authoritative representation inside the
  immediate posting transaction and returns `StaleReview` on any mismatch.
  Gross-total equality alone can no longer hide a price, GST rate,
  classification, cess, discount/allocation, line-order or tax-config change.
  Legacy requests without a digest skip the new lookups and keep their existing
  posting/replay path.
- Exact committed retries still short-circuit on the persisted request before
  writes. Changed committed replays remain `OperationConflict`. Stale reviews
  roll back the transaction, including audit/inventory/GST/payment/journal work.
- New production staging is review-bound: Tauri `prepare_local_checkout`,
  `prepare_local_held_checkout` and split-tender sale staging call the
  `*_reviewed_*` Workspace methods, which require a well-formed native quote
  digest. The desktop quote is now used for both GST and scalar-tax sales; the
  renderer no longer substitutes its own financial review when a quote fails.
  Native Owner/Manager discount authorization is unchanged and still rejects a
  cashier-supplied principal as approval.
- A pre-review pending checkout remains recoverable: the UI retries that exact
  durable legacy request without re-staging it through the reviewed boundary.
  New requests always carry a digest, so this compatibility path cannot become
  a new unreviewed checkout route.
- `review_tests.rs` contains the A–M regression matrix source: unchanged sale,
  price change, same-gross GST/classification/cess/discount changes, line
  changes, split tender, historical/changed replay, authorization, GST-disabled
  scalar/discounted checkout, production staging refusal, legacy staging, and
  restart/lost-acknowledgement recovery with invoice/inventory/GST/payment/
  journal snapshots. These are source assertions until compiled and run.

### Evidence at this checkpoint

| Check | Result |
| --- | --- |
| `npm run verify` | PASS, exit 0 at `1707248`; includes native-invoice contract 61 request fixtures, checkout display, desktop contract/copy, Windows identity, mobile and replication static checks |
| Root TypeScript `npm run typecheck` | PASS, exit 0 |
| Desktop `npm run build` | PASS, `tsc --noEmit` and Vite build; only the existing >500 kB chunk advisory |
| Desktop `npm run test:split-payments` | PASS: 39 tests, 0 failures |
| Rust formatting | PASS for all changed `.rs` files using the npm-distributed rustfmt 1.99.0 binary. This is not `cargo fmt --check` on the CI toolchain |
| Native compilation and `cargo test` | BLOCKED: `rustc`/`cargo` are available only as the npm-distributed 1.99.0 tools, and the crates.io index/dependency download fails in this network-limited environment. No native compile or test result is claimed |
| Browser/native acceptance scripts | NOT RUN: Playwright/Chromium and the native review-bridge binary are unavailable |
| GitHub Actions | No branch-push run was admitted. `gh workflow run workspace-browser.yml --ref arena/2ebabd25-sornio` returned HTTP 403 `Resource not accessible by integration`; no temporary CI PR was created |
| Windows installed app, historical-binary SQLCipher, physical printer/scanner/cash drawer, signing and linguistic acceptance | NOT RUN / still required |

The prior full native 394-pass library result belongs to the earlier Codex
candidate and is not claimed for this checkpoint. The new review identity and
regression matrix require native compilation/execution before readiness. Open
P0 follow-ups remain sales-return authoritative reversal receipts, native
financial reconciliation, historical SQLCipher compatibility, backup
hardening, Windows acceptance evidence and the manifest handoff.

## R17 native verification, reconciliation and SQLCipher follow-up (2026-12-03)

This follow-up continues from the same recovered candidate on
`arena/2ebabd25-sornio`; it does not restart from `main`. The native work that
was previously blocked is now executed by branch-scoped GitHub-hosted Ubuntu
workflows. These runs are native compilation/tests, not Windows installed-app
acceptance.

### Additional implementation checkpoints

- `5537334` binds native sales returns to an authoritative reversal review:
  `ReturnQuote.reviewDigest` covers the original invoice financial lines,
  requested return lines/dispositions, refund allocations, payment state and
  the computed reversal including GST components. `prepare_reviewed_retail`
  requires it for new production returns; historical requests without it keep
  the legacy replay path. `2458a8a` retains authoritative totals after review
  verification, `8ed44f9` keeps the one-pending-per-cashier test lifecycle
  honest, and `26d8f82` asserts the persisted receipt/replay effects.
- `0a238ac` adds native financial reconciliation evidence for a reviewed
  GST-exclusive sale followed by an authoritative reversal: unbalanced
  operations, cash difference, inventory difference and payables difference
  are zero; cash, inventory and payables statuses are `reconciled`; output GST
  is 2250 paise, return GST is 900 paise and net payable is 1350 paise.
- `80ba39d` adds the genuine historical SQLCipher compatibility job. The
  historical writer is built in a detached worktree of
  `614bd29a565427e5c0588dbe9719f34a37ee403a`, whose manifest is checked for
  the old rusqlite/SQLCipher dependency. The current writer must report the
  current version. The current reader then opens the historical file and the
  job asserts its SHA-256 is unchanged.
- `032b4d4` makes the shared fixture writer source-compatible with both trees.
  The historical `AddProduct` has only six fields and no `Default`; the writer
  now deserializes those six historical fields through serde instead of using
  a struct literal. This changes neither tree's schema nor any historical
  record. Earlier runs failed at that compile step; those failures are not
  counted as compatibility results.

### Exact-head verification

All native runs below used `cargo test --all-targets --locked` with
`--test-threads=4`, both debug and release, after `cargo fmt --check` on the
local-store and Tauri manifests. Counts are library tests unless stated.

| Head | Workflow run | Result |
| --- | --- | --- |
| `26d8f82117ddfb4e28d940b0e853269ce06f8deb` | [47035460147](https://github.com/uddieee33-blip/Sornio/actions/runs/47035460147) | PASS. Debug 414 passed, 9 ignored; release 414 passed, 9 ignored. Two current-build SQLCipher integration tests passed and the nine-case review bridge passed in each profile. |
| `032b4d4cbeed12c5723701b3edccad9b27f4bb47` | [47037521689](https://github.com/uddieee33-blip/Sornio/actions/runs/47037521689) | PASS. Debug 414 passed, 9 ignored; release 414 passed, 9 ignored; the same integration/security counts. |
| `0a238ac48cef726f6c3d67efacb397e4e3b8cdd6` | [47038783079](https://github.com/uddieee33-blip/Sornio/actions/runs/47038783079) | PASS. Debug 415 passed, 9 ignored; release 415 passed, 9 ignored; two current-build SQLCipher integration tests and the nine-case review bridge passed in each profile. This is the first run including the native reconciliation regression. |

The successful all-target runs include the existing backup/recovery cases,
including valid-checksum unbalanced-journal refusal, finance identity and
pending-work restoration, damaged-return restoration without duplicate
refunds/restock, and restart replay. They do not replace physical Windows
backup-media or power-loss acceptance.

### Genuine historical-binary SQLCipher result

[Run 47037522318](https://github.com/uddieee33-blip/Sornio/actions/runs/47037522318)
at `032b4d4cbeed12c5723701b3edccad9b27f4bb47` passed all steps:

- historical writer: commit `614bd29a565427e5c0588dbe9719f34a37ee403a`,
  reported SQLCipher `4.6.1`;
- current writer: reported SQLCipher `4.20.0`;
- current reader against the historical-binary fixture: 2 passed, 0 failed
  (`encrypted_store_survives_the_upgrade_with_its_financial_balances_intact`
  and wrong-key/corruption refusal without destroying the file);
- fixture SHA-256 before/after:
  `f19a1b49e9128283aeee06e79295598bd8f6acb91194d8bbc156d350882848c7`,
  unchanged.

This is a real historical-binary fixture, not a current fixture with a
downgraded `user_version`. It covers one synthetic historical store shape; it
is not a claim about every released schema or every shop database.

### Static, desktop and Windows evidence at this checkpoint

| Check | Result |
| --- | --- |
| `npm run verify` at `032b4d4` | PASS, exit 0; includes 61 native-invoice fixtures, checkout display, desktop contract/copy, 43 Windows release-identity checks, mobile and replication static checks |
| Native formatting at `0a238ac` | PASS in run 47038783079 for both Rust manifests |
| Historical SQLCipher compatibility at `032b4d4` | PASS in run 47037522318 as itemized above |
| Desktop TypeScript/build and split-payment tests | PASS at the earlier R17 checkpoint `1707248`; no desktop source changed in this follow-up |
| Windows installed app, upgrade/offline/scale, physical printer/scanner/cash drawer, Authenticode and linguistic acceptance | NOT RUN. The temporary native and SQLCipher workflows are Ubuntu only; no Windows acceptance is inferred |

The earlier R17 statement that no branch-push run was admitted is superseded
for this branch by the runs above. No temporary CI pull request was created.
Windows acceptance remains outstanding and requires the real installed
application and physical devices.

## R18 release-candidate stabilization and verification (`arena/7db8ba38-sornio`)

Starting from the PR #215 head (`02b6124a053fa66b922ac17d753d49b48d39aeea`),
the `arena/7db8ba38-sornio` branch resolved the checkout/receipt browser
failures, added persisted printable EN/PA return receipts, uncovered and fixed
a purchase-return GST inventory reconciliation bug, and hardened the Windows
installed-app acceptance harness.

### Commits on `arena/7db8ba38-sornio`

| Commit | Summary |
| --- | --- |
| `60f3872` | Freeze reviewed checkout snapshot identity (`apps/desktop/src/checkout-review.ts`, `CheckoutPanel.tsx`), surface recoverable native quote errors with inline refresh, defer `F4` keyboard review until quote settles, add `test-checkout-review.mjs`, add `prepare_reviewed_retail` bridge action, expand `check-checkout.cjs` (scenarios A–E) and `check-receipts.cjs` (F4/quote races) |
| `cc2a197` | Add standard PR/`workflow_dispatch`/`arena/*` branch triggers across native, historical SQLCipher, browser, Windows, and CI workflows |
| `c34a932` | Remove trailing blank line in `packages/local-store/examples/security/tests.rs` for `rustfmt` |
| `143932a` | Add persisted printable EN/PA 58mm/80mm/A4 return/credit-note receipts (`apps/desktop/src/return-receipt-helpers.ts`, `SavedReturnReceipt.tsx`, `test-return-receipt.mjs`, 24 Punjabi phrases in `pa.json`, `RetailPanel.tsx`, `verify-desktop-contract.mjs`, `check-retail.cjs`) backed strictly by persisted `sales_return` GST reversals and native re-verification before `window.print()`, and complete `ipc_prepare_boundaries_refuse_missing_review_digest` |
| `11e1fbe` | Add verified UIA `set_focus()` fast-path, cached wrapper lookup, and `wait_enabled("Review sale")` guards in `apps/desktop/check-native.py`; raise `windows-local.yml` job timeout to `180` minutes; add cross-domain GST/split-payment/returns/purchasing/unknown-cost/backup reconciliation test `combined_gst_split_returns_purchasing_unknown_cost_and_backup_reconcile` in `packages/local-store/src/gst_tests.rs` |
| `64261dc` | Fix P0 purchase-return GST costing reconciliation drift (`packages/local-store/src/finance.rs`, `purchasing.rs`): `post_purchase_return` credited `local_supplier_journal.inventory` by `-(goods_total + tax_relief)` while `finance::purchase_return_costs` only offset `goods_value_paise`, leaving a permanent `-tax_relief` paise `inventory_difference_paise` drift (`-1080` paise in the new Section 13 test); passing `tax_relief` into `purchase_return_costs` restores exact `0`-paise reconciliation |

### Verification evidence at code head `64261dc`

| Check / Workflow | Run / Scope | Result |
| --- | --- | --- |
| Local desktop checks (`lint`, copy contract 439/439, desktop contract 42/42, Windows release identity 43/43, `tsc && vite build`, `test:split-payments` 47/47, `py_compile check-native.py`) | Local sandbox (`143932a` / `11e1fbe`) | PASS |
| `CI` | Run `47075104532` (`64261dc`) | PASS (14/14 steps) |
| `R17 native verification (temporary)` | Run `47075104354`, job `144144168135` (`64261dc`) | PASS — debug `416 + 2 + 10 = 428` passed, `0` failed, `9` ignored; release `416 + 2 + 10 = 428` passed, `0` failed, `9` ignored (includes `combined_gst_split_returns_purchasing_unknown_cost_and_backup_reconcile`) |
| `Workspace browser review` | Run `47075104381`, job `144144168338` (`64261dc`) | PASS (23/23 steps — debug + release native suites, scale workload, crash/ack session, browser acceptance, and all 14 desktop Playwright scripts including `check-checkout.cjs` A–E, `check-receipts.cjs` F4/quote races, and `check-retail.cjs` EN/PA `SavedReturnReceipt`) |
| `R17 historical SQLCipher compatibility (temporary)` | Run `47069140187` (`cc2a197`; no `Cargo.toml`, `Cargo.lock`, or SQLCipher fixture changes since) | PASS (`4.6.1` -> `4.20.0`, 2/2 passed) |
| `Windows local workspace` (`143932a`, pre-`11e1fbe` UIA focus fix) | Run `47070761620`, job `144131518485` | IN PROGRESS at Step 28 — Steps 1–27 passed (Windows release & debug native test suites, NSIS installer build, fail-closed Authenticode signing contract, scale fixture, damaged-return recovery, OS dialog and UIA button contracts) |
| `Windows local workspace` (`64261dc`, includes `11e1fbe` UIA fix and `64261dc` reconciliation fix) | Run `47075104377` | PENDING (queued behind `47070761620` on the branch concurrency group; full Step 28–32 pass on `64261dc` is not claimed until completed) |
| Physical Windows printer / barcode scanner / cash drawer / production Authenticode certificate signing | Out of CI scope | NOT RUN — signing remains fail-closed (`signingState: BLOCKED` without configured certificate secrets) and physical hardware acceptance requires a real shop bench |

### Historical open PR disposition audit (read-only)

No historical PRs were merged or closed during this pass:

- `#187` (`hardening/phase22-correct-stack`): Phase 22 purchasing hardening and executable acceptance — superseded/integrated into the current Phase 22/23 stack (`phase22_inspect.rs`, `check-native-scale.py`).
- `#203` (`arena/475a4866-sornio`) and `#204` (`arena/7a055bf0-sornio`): earlier remediation and cashier-safe hydration stack — already integrated in R16/R17.
- `#205` (`arena/ba287d8e-sornio`): fail-closed restore verifier and discounts — already integrated in R16/R17.
- `#207` (`arena/5a84dfd6-sornio`): Assamese desktop localization (`NotoSansBengali`) — deliberately deferred from the R18 EN/PA Windows release candidate to avoid unverified third-language copy/font drift.
- `#213`, `#214`, `#215`: preserved untouched.

## R19 Windows release qualification, accounting assurance & pilot preparation (`arena/b1e41402-sornio`)

### Candidate identity

| Field | Value |
| --- | --- |
| Starting SHA | `d23c15fe14c373cd32daab6affa3163ad4547b67` (`origin/arena/7db8ba38-sornio`, fast-forwarded from `main` `1cc5c798d1eada9a16463213b0776c01e99d36f9`) |
| Final production-code SHA | `96102402e14e978c58892791201b5dcee698fa07` |
| Final branch | `arena/b1e41402-sornio` (pushed to `origin/arena/b1e41402-sornio`; PR #213, #214, #215 preserved untouched under Arena single-branch rules) |
| Ancestry | Strict fast-forward descendant of `d23c15fe` (R18) and `02b6124a` (PR #215); 0 commits behind |
| Working-tree status | Clean after commit & push |

### Windows evidence

- **Installed-application lifecycle (`47070761620`, job `144131518485`, head `143932a2b42fa72fa7f724a111191e8c27dcb1af`): `PASS` (37/37 steps).**
  - Verified stages: `install`, `installed offline fixture`, `snapshot stopped application data`, `uninstall and data preservation`, `same-version reinstall`, `reinstalled offline reopen with original credentials`, `final uninstall`.
  - Signing contract: `WINDOWS_SIGNING_TESTS_PASSED 11/11`; fail-closed `signingState: BLOCKED`, `releaseReady: false`, `authenticodeStatus: NotSigned` (no production Authenticode certificate secrets configured).
  - Installer artifact: `Sornio Local Review_0.4.0_x64-setup.exe` (`305,114,889` bytes / `290.98 MB`), SHA-256 `0434da443ccbeb46a07a8a8728489af278bef8b1c7d53fe9d9ad403ebfa861eb`, GitHub artifact `Sornio-Local-Workspace-Review` (ID `15709230609`, URL `https://github.com/uddieee33-blip/Sornio/actions/runs/47070761620/artifacts/15709230609`), captures artifact `Sornio-Local-Native-Captures` (ID `15709445808`).
- **Phase 23 upgrade (`0.3.0 -> 0.4.0`), offline install & 10k/50k scale (`47070761620`, job `144181777473`): `IN PROGRESS`** at step 14 (`Build native audit bridge and Phase 23 release benchmark binary`; 0.3.0 baseline installer rebuilt and verified).
- **Exact-code-head Windows runs:** `47075104377` (`64261dc`, `arena/7db8ba38-sornio`) is queued behind `47070761620`; `47087440828` (`9610240`, `arena/b1e41402-sornio`) is `in_progress`. Neither is counted as passed until completed.

### Financial evidence (P0 purchase-return GST assurance)

- Independently traced `64261dc` across `purchasing.rs`, `finance.rs`, `finance_costing.rs`, and `finance_reports.rs`:
  - Goods receipt (`+goods_value`) + supplier invoice variance (`+input_gst`) capitalizes input GST into carrying inventory (`state.value_paise = goods + tax`).
  - `post_purchase_return` credits `local_supplier_journal.inventory` by `-(goods_value + tax_relief)` and relieves `payables` (or debits `cash` on refund) by `+(goods_value + tax_relief)`.
  - `costing::purchase_return` + `finance::purchase_return_costs` sets `legs.purchase_variance = -((goods_value + tax_relief) - carrying)`. When returning at original carrying cost, `purchase_variance == 0` (tax relief is neither duplicated nor recognized as operating profit or other income). When weighted-average cost differs from original purchase price, `purchase_variance` equals the exact economic difference between carrying value relieved and supplier credit/refund received, and consolidated inventory reconciles to `0` paise.
- Added native regression `purchase_return_gst_ledgers_weighted_avg_replay_and_restore` in `packages/local-store/src/gst_tests.rs` asserting individual ledger balances (`operating_profit_paise`, `other_income_paise`, `other_expenses_paise`, `net_profit_paise`, `inventory_subledger_paise`, `supplier_balances_paise`), partial supplier payment, supplier credit, exact operation replay idempotency, weighted-average cost variance across two batches, cash refund, and encrypted backup/restore.

### Acceptance matrix

| Gate | Status | Evidence |
| --- | --- | --- |
| General CI (`Lint, types, build`, `Dependency audit`, `Historical SQLCipher`) | **PASS** | Run `47087440854` at `9610240` |
| Native formatting + debug all-target suite (`417 + 2 + 10 = 429` tests) | **PASS** | Run `47087440391` steps 5–6 at `9610240` (includes new purchase-return GST ledger test) |
| Native release all-target suite | **NOT RUN** (in progress) | Run `47087440391` step 7 (`in_progress` at `9610240`); prior `64261dc` passed 428/428 in `47075104354` |
| Workspace browser review (14 Playwright scripts) | **NOT RUN** (in progress) | Run `47087440833` (`in_progress` at `9610240`); prior `64261dc` passed 23/23 in `47075104381` |
| Windows `local-windows` (installer + installed offline app lifecycle) | **PASS** (on `143932a`) / **NOT RUN** (in progress on `9610240`) | `47070761620` job `144131518485` passed 37/37; `47087440828` (`9610240`) `in_progress` |
| Windows Phase 23 upgrade (`0.3.0 -> 0.4.0`), offline install & 10k/50k scale | **NOT RUN** (in progress) | `47070761620` job `144181777473` at step 14 |
| Authenticode production signing | **BLOCKED** | No `WINDOWS_SIGNING_CERT_PFX_BASE64` / `WINDOWS_SIGNING_CERT_PASSWORD` secrets configured; fail-closed contract verified (`11/11`) |
| Physical Windows bench (printer 58mm/80mm/A4, USB/BT scanner, cash drawer, power-loss) | **BLOCKED** | Physical hardware unavailable in hosted CI; procedures documented in `docs/reviews/windows-physical-acceptance-and-signed-pilot-handoff.md` |

### Remaining commercial gates

1. Completion of in-progress Windows Phase 23 upgrade/offline/scale (`144181777473`) and exact-code-head `Windows local workspace` (`47087440828`) runs.
2. Physical shop bench acceptance on real Windows hardware (thermal 58mm/80mm & A4 printers, USB/Bluetooth barcode scanner, cash drawer, external backup media, disposable power-loss recovery).
3. Production Windows Authenticode code-signing certificate provisioning and signed release build.
4. Native Punjabi linguistic review of receipt and UI copy.
5. Qualified Indian GST and statutory accounting review (input GST remains `unverified`, never confirmed ITC).

### Final verdict

**`PARTIALLY COMPLETE — WINDOWS ACCEPTANCE REMAINS`**


## R20 engineering freeze and physical pilot handoff — 2026-12-03 UTC

The R20 evidence-only continuation is `arena/4884aa8c-sornio`, based on published R19 `255a763224b3371ac9981a24799a0ad046beda96`. The verified code identity is `96102402e14e978c58892791201b5dcee698fa07`; differences from that SHA in this continuation are documentation only. The published R20 documentation SHA is the tip of the R20 branch (reported separately to avoid a self-referential commit hash). Canonical integration remains PR #215, `arena/2ebabd25-sornio`; its remote tip was checked at `02b6124a053fa66b922ac17d753d49b48d39aeea`, a strict ancestor of R20. PRs #213–#215 were not modified.

| Gate | Status | Evidence and scope |
| --- | --- | --- |
| Native debug and release | PASS | [47087440391](https://github.com/uddieee33-blip/Sornio/actions/runs/47087440391), exact code SHA: 417 library + 2 SQLCipher integration + 10 security harness = 429 passed per profile, zero failures, nine ignored library entries per profile. Includes the new GST weighted-average replay/restore regression. |
| Browser | PASS | [47087440833](https://github.com/uddieee33-blip/Sornio/actions/runs/47087440833), exact code SHA, 14 Playwright scripts. |
| CI and historical SQLCipher | PASS | [47087440854](https://github.com/uddieee33-blip/Sornio/actions/runs/47087440854), exact code SHA: lint/types/build, dependency audit, SQLCipher 4.6.1 → 4.20.0. |
| Earlier installed lifecycle | PASS | [47070761620 job 144131518485](https://github.com/uddieee33-blip/Sornio/actions/runs/47070761620/job/144131518485), `143932a`; not acceptance of later accounting changes. |
| Earlier Windows upgrade and offline install | PASS (steps only) | [47070761620 job 144181777473](https://github.com/uddieee33-blip/Sornio/actions/runs/47070761620/job/144181777473): historical build/staging, genuine in-place upgrade including vault continuity, instance lock and downgrade refusal, and separate offline/WebView2 audit all report success. The script checks persisted application data and automatic encrypted pre-migration backup; detailed before/after inventory, invoices and customer/supplier reconciliation must be checked in uploaded evidence, not inferred from step names. Historical compatibility CI is separate from restoring any specific physical-shop backup. |
| Earlier complete Phase 23 / performance | IN PROGRESS | Windows 10k products / 50k invoices benchmark running at inspection; evidence upload pending. No actual Windows benchmark measurements verified. |
| Corrected R18 Windows | IN PROGRESS | [47075104377](https://github.com/uddieee33-blip/Sornio/actions/runs/47075104377), `64261dc`, pending. |
| Final Windows debug/release, NSIS, startup/authentication, installed offline purchasing/sales/returns, backup/restore, restart, uninstall preservation, reinstall and original-credential reopen | IN PROGRESS | [47087440828](https://github.com/uddieee33-blip/Sornio/actions/runs/47087440828), `9610240`, job `144189626402` at Windows debug storage tests at inspection. No final installer or screenshot evidence yet. |
| Final Windows upgrade, offline setup and performance | IN PROGRESS | Phase 23 depends on the exact-head installed job; not yet accepted. |
| Installed GST-specific acceptance | NOT RUN | Installed `check-native.py` enters 0% tax in exercised fixtures; ordinary sale/return and purchasing persistence checks do not establish GST configuration, nonzero GST receipt or purchase-return GST ledger parity. Native and browser results do not substitute for installed GST evidence. Add a targeted disposable installed/bench case, not a rewrite of the lifecycle harness. |
| Final installer binary and manifest identity | NOT RUN | Await final installed artifact; no eligible binary SHA-256, size, ID, expiry or screenshot recorded yet. |
| Production Authenticode | BLOCKED | No authorized certificate configuration. Earlier evidence records `NotSigned`, `releaseReady: false`, and the fail-closed contract passing 11/11. No bypass, secrets changes or commercial release. |
| Physical Windows, native Punjabi, qualified Indian GST/statutory review | NOT RUN | Separate operator and reviewer gates; no commercial readiness claim. |

**Artifact fallback, not the preferred pilot binary:** R18, source `143932a2b42fa72fa7f724a111191e8c27dcb1af`, version 0.4.0, x64, `Sornio Local Review_0.4.0_x64-setup.exe`, 305,114,889 bytes and installer SHA-256 `0434da443ccbeb46a07a8a8728489af278bef8b1c7d53fe9d9ad403ebfa861eb` per the previous record. [Artifact 15709230609](https://github.com/uddieee33-blip/Sornio/actions/runs/47070761620/artifacts/15709230609) expires `2026-12-10T10:25:04Z`; API artifact size is 305,190,446 bytes, not EXE size. Earlier installed acceptance passed; complete upgrade qualification is pending as above. Download and direct log retrieval attempted; redirected Actions blob storage is not reachable from this sandbox, so the EXE hash and artifact manifest were not independently reverified. Do not use any outer ZIP digest as the installer checksum.

**Ignored native test audit** (standard suite does not launch these as standalone tests):

| Ignored test | Purpose / disposition |
| --- | --- |
| `phase22_crash_worker` | Purchasing payment committed before hub journal; exercised by `committed_payment_survives_process_exit_before_hub_journal`. |
| `crash_worker` (`recovery::tests`) | Killed backup/restore worker; exercised by `forced_termination_does_not_publish_partial_backup_or_commit_partial_restore`. |
| `split_sale_crash_worker` | Split-sale commit boundaries; exercised by `split_sale_process_death_before_and_after_commit`. |
| `refund_crash_worker` | Refund atomicity and exact retry; exercised by `refund_process_death_preserves_atomicity_and_exact_retry`. |
| `inventory_crash_worker` | Inventory transaction termination; exercised by `process_termination_preserves_inventory_atomicity`. |
| `requested_synthetic_dataset_reconciles_after_restart_and_backup_restore` | Explicit Phase 22 disposable scale fixture, invoked by `run-phase22-workload.py` in browser workflow; not part of the 429 native count. |
| `phase23_ten_thousand_products_and_fifty_thousand_invoices_benchmark` | Explicit disposable Phase 23 scale fixture, invoked by `run-phase23-workload.py`; Windows measurements outstanding. |
| `native_sqlcipher_export_pipeline` | Native outbox fixture export for separate replication/PostgreSQL acceptance; workflow explicitly runs it, result not established by these runs. |
| `native_sqlcipher_apply_https_acks` | Applies the external replication acknowledgments to a disposable SQLCipher workspace; runs in the separate replication workflow, not established here. |

No entry is ignored solely for a platform restriction. The crash workers deliberately require parent-provided disposable paths; leave their attributes in place. The replication fixtures require their workflow infrastructure/evidence and are not standalone Windows local-pilot regressions. No new security or financial correctness failure was demonstrated; incomplete Windows and GST evidence is not a clean bill of health.

### Physical cycle-store bench — disposable only (NOT RUN)

Before starting, obtain the qualified artifact, record source SHA, installer hash/signature, Windows build and device models, and use an isolated Windows account or spare machine with no shop records. Follow normal Windows security policy. Record pass/fail by step, timestamps, synthetic transaction IDs and expected/observed values; retain redacted captures and paper samples, not passwords, keys or real UPI details.

1. Install on actual Windows and sign in as test owner and cashier. Check version, role boundaries and reopening as the same users; capture version and login outcome.
2. Seed 10 tubes and 5.000 m of cable with unique test barcodes. Repeatedly scan the same tube and alternate both codes using the physical scanner; count accepted/rejected scans, confirm no dropped or doubled units, and sell 1.250 m to verify 3.750 m remains before other stock movements. Save the scan tally and stock ledger.
3. Configure test GST with a reviewer-approved synthetic tax worksheet. Post cash, recorded UPI (no live transfer), customer credit and split-tender sales as separate cases. Test refusal of unauthorized discounts and successful authorized discount. Compare tax base, tax, discount, tenders and customer balance to the worksheet at paise precision; retain invoices/payment references and ledger snapshots.
4. Print thermal receipts and A4 invoices; reprint an earlier invoice after changing test shop settings. Check clipping, legibility, GST/tender totals and unchanged historical transaction values. Label and retain originals/reprints with printer model and paper width.
5. Post a sales return and record its refund or credit; receive a supplier purchase, record an invoice and partial payment, then post a return against it. Compare stock, payable/credit, tax relief and inventory/variance against the worksheet. Save before/after balances and IDs; explicitly test nonzero GST on the installed product.
6. Disconnect networking (without disabling security); post a disposable sale, perform daily closing against expected tender totals and cash count, exit normally, restart offline and reconcile stock, invoice counts and balances. Save closing evidence and timestamps; confirm recorded UPI is not treated as network settlement.
7. Export encrypted backup; restore with test credentials into a separate disposable workspace, never over the source. Compare stock including fractions, invoices/reprints, returns, customer/supplier balances, tender totals and closing against the backup cutoff. Record backup hash, restore receipt and reconciliation. Stop on any unexplained discrepancy. No destructive power-loss tests on real shop data.

### Maintainer actions and verdict

Finish the existing runs without cancellation or redundant dispatch. Review job logs and the Phase 23 evidence JSON (including timings and reconciliation) for both the earlier and exact-head candidate. Download the final installer and screenshot artifacts before expiry from a network that can reach Actions storage. Match the manifest source SHA to `9610240` (or a separately justified and verified descendant), verify the EXE byte count and `Get-FileHash -Algorithm SHA256` on the extracted EXE, and record `Get-AuthenticodeSignature` status, artifact ID/URL/expiry, and acceptance results. Do not substitute earlier evidence for exact-head results.

After qualification, an authorized maintainer can fast-forward #215 without updating main. Recheck that `gh pr view 215 --json headRefName,headRefOid` matches the remote head and stop for review if it has moved from the audited SHA. From a maintainer checkout with the same origin:

```sh
git fetch origin arena/2ebabd25-sornio arena/4884aa8c-sornio &&
  test "$(git rev-parse origin/arena/2ebabd25-sornio)" = 02b6124a053fa66b922ac17d753d49b48d39aeea &&
  git merge-base --is-ancestor origin/arena/2ebabd25-sornio origin/arena/4884aa8c-sornio &&
  git push origin origin/arena/4884aa8c-sornio:refs/heads/arena/2ebabd25-sornio
```

**PARTIALLY COMPLETE — WINDOWS QUALIFICATION REMAINS.**

## R21 targeted installed GST acceptance and installer qualification — 2026-12-03 UTC

### Candidate identity and scope

- Recovered and verified baseline: `35a0f49e157cbe0f8e05424489297db0593cc39f` on `arena/4884aa8c-sornio`. Before changes, ancestry was verified against main `1cc5c798d1eada9a16463213b0776c01e99d36f9`, verified code `96102402e14e978c58892791201b5dcee698fa07`, and PR #215 head `02b6124a053fa66b922ac17d753d49b48d39aeea`.
- R21 code-bearing continuation: `84b4a0bacb7d0afe9fc63099fe83b67737f4a0bc` on current session branch `arena/1ec3e5ec-sornio`. This is a strict descendant of the recovered baseline. The following review update is documentation-only; no production product or financial-engine code changed.
- The existing `check-native.py` fixtures still use explicit 0% tax. This continuation does **not** claim that the installed GST gap is closed.

### R21 expected-value worksheet (not transaction evidence)

`apps/desktop/gst-acceptance-math.py` independently derives a synthetic exclusive-price scenario in integer paise. It explicitly marks its output `EXPECTED_ONLY`, identifies rates as synthetic, and says statutory classification is false. Four local tests cover its expected arithmetic; a Windows workflow step now emits `dist/native-review/gst-expected.json` and runs those tests. This worksheet creates no sale, return, supplier entry, UI evidence, or persisted native row.

| Synthetic calculation (paise) | Expected | Status |
| --- | ---: | --- |
| Two-item shelf subtotal | 30,000 | PASS — independent arithmetic only |
| ₹3.00 invoice discount allocation (P1 / inherited P2) | 100 / 200 | PASS — proportional integer allocation |
| Taxable base after discount | 29,700 (P1 9,900; P2 19,800) | PASS — arithmetic only |
| Synthetic P1 12% override and P2 5% inherited GST | 1,188 / 990 | PASS — half-up integer arithmetic |
| CGST / SGST; IGST | 1,089 / 1,089; 0 | PASS — arithmetic only |
| Sale total and split tenders (cash / UPI / customer credit) | 31,878; 12,000 / 10,000 / 9,878 | PASS — sums reconcile |
| Half-unit P1 return taxable base, CGST, SGST and refund | 4,950; 297 / 297; 5,544 | PASS — derived from original line allocation |
| 2-unit supplier purchase, 18% synthetic input GST, invoice | 10,000; 1,800; 11,800 | PASS — arithmetic only |
| ₹40.00 partial payment; half-unit purchase return goods / GST | 4,000; 2,500 / 450 | PASS — arithmetic only |
| Supplier closing payable / inventory carrying amount / purchase variance / journal imbalance | 4,850 / 7,500 / 0 / 0 | PASS — arithmetic only |

No installed screen, persisted receipt/document, authorization boundary, supplier journal, inventory subledger, or reconciliation was observed for these amounts. Do not present this worksheet as acceptance evidence.

### Windows workflow recheck

Neither useful run was cancelled.

| Workflow | Source | Observation at recheck |
| --- | --- | --- |
| [47075104377](https://github.com/uddieee33-blip/Sornio/actions/runs/47075104377) | corrected R18 head `64261dc13ad2b1c711a20b7f3981d21217e23e6a` | **IN PROGRESS**; Windows job still executing encrypted-storage/restart tests; installer, installed UI and final artifacts had not completed. |
| [47087440828](https://github.com/uddieee33-blip/Sornio/actions/runs/47087440828) | R19 verified head `96102402e14e978c58892791201b5dcee698fa07` | **IN PROGRESS**; Windows job had reached installer construction; no completion, installed GST result, or final binary artifact was available. |
| [47070761620](https://github.com/uddieee33-blip/Sornio/actions/runs/47070761620) | earlier R18 source `143932a2b42fa72fa7f724a111191e8c27dcb1af` | **PASS** for its earlier lifecycle and Phase 23 Windows jobs only; not qualification of later source or GST. |

No actual failure was observed in the two in-progress runs at inspection; no repair was made. Their final conclusions and artifacts remain unverified.

### Requirement-by-requirement disposition

| R21 requirement | Status | Evidence / boundary |
| --- | --- | --- |
| Preserve 429 native debug + release, 14 Playwright, SQLCipher and audit milestones | PASS (historical) | Exact-code records cited in R20; not relabeled as installed GST evidence. |
| Preserve R18 lifecycle/upgrade/offline/credential/lock/downgrade and 10k/50k benchmark | PASS (historical R18 only) | `47070761620`; benchmark values retain R18 source attribution. |
| Corrected R18 and R19 Windows results | NOT RUN TO COMPLETION | `47075104377` and `47087440828` were both still in progress. |
| Independent synthetic GST expected values in integer paise | PASS | Four new local tests; expected-only worksheet, not transaction evidence. |
| Installed 20-step GST workflow: disposable shop/registration, override/default product, CSV, mixed-rate sale/discount/native quote/split tender, saved receipt and historical immutability | NOT RUN | No nonzero GST transaction executed through the packaged Windows app. Existing GUI fixtures remain 0%. |
| Installed sales return and persisted GST reversal/refund | NOT RUN | No GST return committed or audited in installed workspace. |
| Installed input-GST supplier purchase, partial payment, purchase return and inventory/liability/variance/journal audit | NOT RUN | No GST supplier workflow committed or independently opened by the OS-credential-backed bridge. |
| GST-related access control, discount refusal, review digest, stale-review refusal and exact retry | NOT RUN for proposed GST scenario | Existing native/browser/security results remain historical; no installed GST transaction exercised these boundaries. |
| Nonzero-GST English/Punjabi receipt; 58 mm/80 mm/A4 layouts | NOT RUN for GST receipt | Existing captures do not show new GST documents. No physical printer is claimed. |
| Final installer exact source/version/architecture/EXE bytes and SHA/artifact ID+URL+expiry/Authenticode/lifecycle/upgrade/GST result | NOT RUN for R21 | This candidate has no final installer artifact. R18 fallback below is not an R21 candidate. |
| PR #215 consolidation | NOT RUN | The older PR head was verified before work; no fast-forward is appropriate before full review/qualification. No force push, main merge, close, or replacement PR. |
| Physical scanner, printer, cash drawer, authorized signing, Punjabi linguistic and qualified Indian GST/statutory gates | BLOCKED / NOT RUN | Separate acceptance gates; none are claimed satisfied. |

### R21 disposition

The test-only continuation is deliberately not represented as completing installed GST acceptance or final installer qualification. The overall task remains **PARTIALLY COMPLETE — installed GST scenario and final installer qualification remain**. Do not use the earlier R18 artifact as an R21 pilot candidate. A follow-up must execute the real packaged-app GST scenario, inspect the quiescent installed workspace through the OS-credential-backed audit bridge, and record a qualified final artifact before consolidation. Commercial readiness remains blocked by physical peripherals, authorized Authenticode signing, Punjabi linguistic review, and qualified Indian GST/statutory review.


## R22 worksheet correction and current qualification

The R21 table above incorrectly reports 7,500 paise carrying value. With unverified input GST capitalized, the expected remaining value is **8,850 paise** (11,800 less 2,950). This is expected arithmetic only; no installed GST scenario was executed. Four worksheet unit tests passed locally.

Windows run 47087440828 failed at installed lifecycle: keyboard focus did not reach Workspace note after 600 tabs; the following purchasing audit found no supplier because its fixture was not completed. Run 47099326866 and browser run 47099326685 were in progress at inspection. Installed GST acceptance, the GST settings and supplier tax interfaces, and qualification of this continuation remain NOT RUN or incomplete. The present environment had no repository checkout or Cargo; no native verification is claimed.


## R22 follow-up: accessibility focus candidate

The installed lifecycle run 47087440828 at 9610240 failed while focusing Workspace note after 600 Tabs. The log does not establish whether stale UIA wrappers or another focus condition caused it. A candidate helper re-resolves the target after attempts and Tab traversal, verifies name, control type, visibility, enabled state and keyboard focus, and reports target and foreground status without reading control values. Three local simulated tests passed. This is not a real Windows UIA execution; the root cause remains unproven and installed lifecycle/GST acceptance remain NOT RUN for this change. Shop-default GST editing and supplier GST recording are still incomplete.


## R23 Windows failure recovery, GST qualification & release stabilization — 2026-12-03 UTC

### Candidate identity and scope

- Exact starting head (recovered through verified Git ancestry, non-forced fast-forward): `5865a15b684028a3e2b49ab57773e7b4d8bde9de` on PR #215 branch `arena/2ebabd25-sornio`. `git merge-base --is-ancestor` confirmed the session base `1cc5c798d1eada9a16463213b0776c01e99d36f9` is a true ancestor of `5865a15`, so the recovery was a fast-forward, not a restart from main.
- R23 code-bearing implementation commit: `7e80cfd0a07d982ff2550e0de8f81427420fccf2`.
- Published branch: `arena/b379363c-sornio` (the assigned session branch). This head is a strict descendant of `5865a15`. Per the Arena single-branch rule this session pushes only to its assigned branch; an authorized maintainer can fast-forward PR #215 without a force push using verified ancestry:

```sh
git fetch origin arena/2ebabd25-sornio arena/b379363c-sornio &&
  test "$(git rev-parse origin/arena/2ebabd25-sornio)" = 5865a15b684028a3e2b49ab57773e7b4d8bde9de &&
  git merge-base --is-ancestor origin/arena/2ebabd25-sornio origin/arena/b379363c-sornio &&
  git push origin origin/arena/b379363c-sornio:refs/heads/arena/2ebabd25-sornio
```

- This section is a documentation-only follow-up; it does not create a new release identity. The release candidate is the code commit `7e80cfd`. No production financial-engine or native Rust source changed; Codex's completed GST implementation is preserved.

### Actual modified files (code commit 7e80cfd)

- `apps/desktop/check-retail.cjs` — browser return-print synchronization + refusal/recovery coverage.
- `apps/desktop/native_auth.py` (new), `apps/desktop/test_native_auth.py` (new) — diagnosing wrong-password refusal state machine + 9 regression tests.
- `apps/desktop/check-native.py` — `launch()` uses the diagnosing refusal helper with non-sensitive adapters.
- `scripts/record-gst-installer-identity.ps1` (new) — packaging-stage NSIS payload executable identity.
- `apps/desktop/check-installer-gst.ps1` — installed-vs-packaged SHA-256 guard + structured FAIL evidence.
- `apps/desktop/test_installer_identity.py` (new) — identity-chain reference validator + static guards (17 tests).
- `apps/desktop/native_gst_scenario.py`, `apps/desktop/check-gst-store.py` — historical receipt reopen/immutability coverage.
- `apps/desktop/test_acceptance_contracts.py` — auth wiring + historical receipt contract tests.
- `.github/workflows/windows-local.yml` — payload-identity packaging step; auth + identity contract test steps.

### Root cause and repair of each demonstrated failure

| Failure | Root cause (established) | Repair |
| --- | --- | --- |
| Browser return-print `0 !== 1` (check-retail.cjs:108, job 144260751438) | Test race, not a production defect. The print root is appended after the FIRST native authorization; the shared job then awaits font readiness and a SECOND authorization before registering `afterprint` and calling `window.print()`. Waiting for DOM content and dispatching `afterprint` immediately raced the actual invocation. `check-receipts.cjs`/`check-statement-print.cjs` already wait on `__printCalls` and pass. | Wait for `window.__printCalls === 1` (the real invocation) before `afterprint`; assert Punjabi content at print time, exactly one open job, afterprint cleanup, no extra financial post; add a print-time GST-verification refusal (no invocation, no root) and a recovery reprint. Production print job unchanged. |
| Installed restart wrong-password timeout (check-native.py:302 via :474, job 144260752129) | The Unlock button was focused and enabled, but the first post-restart submit keypress was dropped by a WebView still wiring input handlers, so no native authentication response rendered; a single opaque `wait_until` could not distinguish the cause. The earlier focus problem is NOT assumed to be the cause. | `native_auth.expect_wrong_password_refusal` verifies account initialization and button readiness, observes whether a submission starts, recovers a dropped press with ONE verified Enter-in-password gesture, and names every other outcome (readiness / submission-stuck / native-auth-error / wrong-password-accepted) in `native-auth-diagnostic.json`. No password value is read or logged; wrong-password refusal, locked persistence and original-account authentication are preserved; the timeout was not merely increased. |
| Installed GST executable checksum mismatch (check-installer-gst.ps1:28, job 144286892802) | The expected installed hash was computed from the loose build output `target/release/sornio-desktop.exe`, which differed from the bytes NSIS actually installed. The Tauri NSIS template embeds the staged binary verbatim, so the trustworthy expectation must come from the genuine payload, not the loose file. | `record-gst-installer-identity.ps1` extracts the main executable from the generated NSIS installer with 7-Zip on the trusted build runner and records its SHA-256 as `packagedExeSha256` (the expected installed identity); the loose hash is retained as `looseBuildExeSha256` with `packagedMatchesLoose` so the transformation is observable. `check-installer-gst.ps1` verifies installed == packaged, fail-closed, SHA-256 only (never a version string, never the loose hash, never a hash of the same installed file). The checksum guard is preserved. |
| GST evidence not uploaded (`dist/native-review/` absent) | The evidence directory was only created by the audit, which never ran because identity verification failed first. | `check-installer-gst.ps1` creates `dist/native-review/` before verification and writes a structured `gst-install-identity.json` (source SHA, installer/packaged/installed hashes, stage, command status, failure stage, version, signing state) in a `finally` even on failure. The acceptance result stays FAIL; a successful diagnostic upload never converts a failed acceptance into a pass. |

### Executed local verification (this environment)

Environment: Node v22.22.3, npm 10.9.8, Python 3.11.2, `gh` 2.23.0. **No Rust/Cargo, no Windows, no Playwright/Chromium, no pywinauto, no prebuilt review bridge.** Native Windows/UIA and the bridge-backed retail integration therefore cannot run locally and are not claimed.

| Command | Result |
| --- | --- |
| `python -m unittest test_native_auth test_native_focus test_native_activation test_gst_acceptance_math test_acceptance_contracts test_installer_identity test_install_data` (apps/desktop) | PASS — 62 tests, exit 0 |
| `node --test test-payment-allocation.mjs test-payment-receipt.cjs test-scan.mjs test-csv-import.mjs test-checkout-review.mjs test-return-receipt.mjs test-held-bills.mjs test-desktop-shortcuts.mjs` (apps/desktop, after `npm ci --prefix apps/desktop`) | PASS — 54 tests, exit 0 |
| `apps/desktop/node_modules/.bin/tsc --noEmit` | PASS — exit 0 |
| `node --check apps/desktop/check-retail.cjs` | PASS — exit 0 |
| `python -m py_compile` of changed Python; YAML parse of windows-local.yml | PASS |
| Focused `check-retail.cjs` integration run | BLOCKED locally — requires the Rust `cashier_review_bridge` and Playwright; deferred to hosted `workspace-browser.yml`. |
| Installed Windows lifecycle / GST UIA run | BLOCKED locally — no Windows/pywinauto; deferred to hosted `windows-local.yml`. |

### Preserved native guarantees (unchanged source)

No `packages/local-store/**` or `apps/desktop/src-tauri/**` source changed, so the exact-head native result for `5865a15` continues to apply to the unchanged native code: workflow 47108542428 / job 144260751542 — 420 library + 2 SQLCipher + 10 security-harness = **432 tests passed per profile (debug and release), zero failures, nine ignored library entries**, including `r22_exclusive_discounted_split_sale_and_partial_return_match_independent_paise` and `r22_supplier_gst_credit_retains_capitalized_cost_and_balances_payable`. General CI, PostgreSQL, historical SQLCipher, Android, macOS and mobile passed at that head. These are historical exact-code records, not re-run here.

### Acceptance status for the R23 candidate

| Gate | Status | Evidence / boundary |
| --- | --- | --- |
| Browser return-print acceptance (workspace-browser.yml) | IN PROGRESS | Repair published in `7e80cfd`; hosted run triggered by the branch push. Not yet observed to completion here. |
| Windows installed lifecycle (windows-local.yml local-windows) | IN PROGRESS | Restart-auth repair published; hosted run triggered. Earlier R18 results do not qualify this source. |
| Installed nonzero-GST scenario + persisted audit (windows-local.yml installed-gst) | IN PROGRESS | Identity-chain + evidence repairs published; the actual packaged-app scenario runs only after installed == packaged verifies. |
| Historical 0.3.0 → 0.4.0 upgrade / offline install / 10k-product 50k-invoice scale (phase23-upgrade-offline-scale) | IN PROGRESS | Re-qualified on this source by the same hosted workflow; not yet observed to completion. |
| Independent expected GST values (integer paise) | PASS (arithmetic only) | `gst-acceptance-math.py` + 4 worksheet tests; EXPECTED_ONLY, not transaction evidence. |
| Physical printer/scanner/cash drawer, authorized Authenticode signing, Punjabi linguistic review, qualified Indian GST/statutory review | BLOCKED | Separate acceptance gates; none claimed satisfied. Signing remains fail-closed BLOCKED (no certificate secret). |

### Observed financial values

No installed GST transaction has been observed for the R23 candidate yet (the hosted installed-gst job must first pass the repaired identity guard). The independently derived expectations the installed scenario and persisted audit will be checked against are, in paise: sale shelf subtotal 30,000; discount 300 (P1 100 / P2 200); taxable 29,700; CGST 1,089; SGST 1,089; gross 31,878; cash 12,000; UPI 10,000; customer credit 9,878. Return: reversed taxable 4,950; CGST 297; SGST 297; gross 5,544; remaining P1 stock 1.500. Supplier: gross invoice 11,800; input GST 1,800; payment 4,000; gross supplier credit 2,950; closing payable 4,850; remaining inventory carrying value 8,850; economic purchase variance 0. These are EXPECTED_ONLY until the installed run records observed native rows; the audit compares observed persisted records against them and requires zero unexplained reconciliation differences.

### Installer checksums and artifact identity

The R23 candidate's installer SHA-256, packaged executable SHA-256, installed executable SHA-256 and `packagedMatchesLoose` will be recorded by the hosted `local-windows` job in `gst-installer-manifest.json` and by the `installed-gst` job in `gst-install-identity.json`. They are NOT RUN locally (no Windows build). The identity chain enforced is: exact source SHA → actual installer SHA-256 → genuine packaged executable SHA-256 (7-Zip payload extraction) → installed executable SHA-256, with installed required to equal packaged.

### Disposition

**PARTIALLY COMPLETE — HOSTED WINDOWS QUALIFICATION IN PROGRESS.** The three demonstrated failures are repaired in code with focused local regression coverage, the completed Codex GST implementation and the 432-test native guarantee are preserved, and the repairs are published on `arena/b379363c-sornio` (code commit `7e80cfd`). Genuine installed/browser qualification of this exact source is deferred to the triggered hosted workflows because this environment has no Rust, Windows, Playwright or pywinauto. Do not represent the historical R18/R22 results as qualification of this candidate. Commercial readiness remains blocked by physical peripherals, authorized Authenticode signing, Punjabi linguistic review and qualified Indian GST/statutory review.


### R23 hosted verification — round 1 (published head 42cb2fb) and round-2 repairs

The first push triggered exactly one run per workflow at head `42cb2fbb8cae0d3f3a4302ffb051632affce0dfd`:

| Workflow / run | Result | What it proved |
| --- | --- | --- |
| CI (47125994707) | PASS | General CI green on this source. |
| Workspace browser review (47125994817) | PASS | **P0-1 verified.** The desktop-UI step ran `check-retail` (return-print synchronization) to success; native billing/inventory tests re-passed. |
| Windows local workspace (47125994777), local-windows job | FAIL (downstream) | Native encrypted-storage tests passed in **both** profiles (432 tests each, freshly re-verified on this source). Authenticode fail-closed 11/11. **P0-3 packaging verified:** "Record installer identity" (7-Zip NSIS payload extraction), "Test installer executable identity-chain contract", and "Test native wrong-password refusal contract" all passed. **P0-2 verified:** the wrong-password refusal passed and the lifecycle progressed past the former line-302 timeout through sales, lock/unlock, restart and two backup exports. It then failed at a *later, previously masked* point: the export-after-restart action stayed disabled (a credential keystroke dropped while the freshly loaded WebView settled). |
| Windows local workspace, installed-gst job | FAIL (downstream) | **P0-3 identity guard verified:** installed == packaged SHA-256 passed and the GST scenario started. It then failed at its first field: `fill("State / UT")` timed out because the shop-profile State / UT field is an `<input list="indian-states-list">`, which Chromium/WebView2 exposes as a UIA **ComboBox**, not an Edit. |
| Windows local workspace, phase23-upgrade-offline-scale job | SKIPPED | Gated behind local-windows, which failed downstream. |

Round-1 release manifest (local-windows): `Sornio Local Review_0.4.0_x64-setup.exe`, 305,115,665 bytes, SHA-256 `04974a788d589f3c36773a06693335fd32622a42ccb5a1cee6af5afd61c08029`, NotSigned / BLOCKED, releaseReady false, sourceCommit `42cb2fb`. Signing remains fail-closed (no certificate secret).

**Round-2 repairs (code commit `ca7581fea0b0961563820836b681c811199d586c`):**

- `apps/desktop/check-native.py` `fill()` probes the control type and fills the datalist ComboBox through real keyboard input (the app's only datalist field is State / UT); every other field stays an Edit.
- `apps/desktop/check-native.py` `export_backup()` verifies the export action enabled before invoking it (`export_action_enabled()` reads only `is_enabled()`, never a value) and re-enters the credentials once if a field did not register; the existing credential-order contract is preserved.
- `apps/desktop/test_acceptance_contracts.py` adds `InstalledFormReadiness` (4 tests): the datalist probe, the single-datalist invariant, the export readiness gate, and its no-value-read guarantee.

Local verification after round 2: **66 Python tests pass** (was 62; +4), `py_compile` clean. The 54 desktop JS unit tests and `tsc --noEmit` are unchanged from round 1 (no TS/JS source changed in round 2). Native Rust source remains unchanged, preserving the 432-test guarantee.

**Status after round 2:** the three named P0 repairs are each verified effective hosted (print PASS; wrong-password refusal PASS; installer identity guard + packaging + contracts PASS). The two downstream form defects they exposed are repaired in `ca7581f` and await hosted re-verification of the full installed lifecycle and installed GST scenario. Acceptance remains IN PROGRESS until those hosted runs complete; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 2 (head 04c7916) and round-3 repairs

Round 2 confirmed the round-2 form repairs and exposed two further downstream defects:

- **Installed GST scenario (job 144437325590):** the State / UT ComboBox repair **worked** — the scenario ran past the shop profile, GST settings, the three items and into catalog setup — then timed out at `wait("GST CSV sample")`. Root cause: the headerless 12-column CSV row placed the unit (`pcs`) in column 4, where `csv-import.ts` reads `purchase_price`; `pcs` failed price validation and blocked the atomic import. The parser's order is `name,sku,category,purchase_price,selling_price,opening_stock,unit,hsn_sac,tax_classification,gst_rate,cess_rate,cess_fixed_rupees`.
- **Installed lifecycle (job 144406812316):** the wrong-password refusal failed at the *readiness* stage. The gate was fully rendered ("Welcome back.", account `owner`, idle "Unlock workspace" button) but the password fill keystroke was dropped before the WebView wired its input handlers, so the Unlock button never enabled. This is the dropped-*fill* counterpart of the dropped-*submit* case the state machine already recovered.

**Round-3 repairs (code commit `7b7d144d913902d6ffedd03795199e40ceb78036`):**

- `apps/desktop/native_auth.py` re-enters the password once when the button does not enable after the first fill; the enabled button (never a read password value) is the verification, and the wrong password is still refused. `refillUsed` is recorded; no password value reaches the evidence.
- `apps/desktop/native_gst_scenario.py` CSV row now follows the parser's 12-column order (`…,2.00,3.00,1,pcs,1006,taxable,0,0,0`), preserving the `GST-CSV` SKU and explicit zero rate the persisted audit pins.
- Tests: `test_native_auth.py` adds a dropped-first-fill recovery test (10 total); `test_acceptance_contracts.py` adds `CsvImportRow` (2) pinning the row order against the parser. **69 Python tests pass** locally; native Rust source unchanged.

**Status after round 3:** P0-1 (print) PASS; P0-3 (installer identity guard, packaging extraction, identity-chain and refusal contracts) PASS; the State / UT datalist repair is verified effective hosted. The dropped-password-fill recovery and the CSV column-order repair await hosted re-verification of the full installed lifecycle and installed GST scenario. Acceptance remains IN PROGRESS; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 3 (head a08acd5): lifecycle PASS, and round-4 repair

Round 3 was a major milestone:

- **`local-windows` job: SUCCESS.** The full installed lifecycle passed — restart wrong-password refusal (with the dropped-fill recovery), backup export → export → restart → export → open, restore, the persisted purchasing audit (the earlier "supplier count 0" failure is gone), installer checksum and lifecycle-evidence verification, the 7-Zip payload identity recording, and the identity-chain / refusal / Authenticode fail-closed contracts. Native encrypted-storage tests passed in both profiles (432 each).
- **Round-3 release manifest:** `Sornio Local Review_0.4.0_x64-setup.exe`, 305,121,606 bytes, SHA-256 `4319fec2acd293565fef2f01c0a6245d6d30fe46edaaab6f3f087ceb8f1d2e4d`, sourceCommit `a08acd5`, NotSigned / BLOCKED, releaseReady false.
- **Installed GST scenario:** the CSV column-order repair **worked** — the scenario ran past catalog setup into the sale — then timed out at `fill("Find credit customer")`. For a retail/split tender, `CheckoutPanel` renders the credit-customer lookup only when `allocation.creditPaise > 0` (`needsCreditCustomer`); selecting the customer before entering the credit split waited for a field not yet on screen.
- **Phase 23 upgrade/offline/scale job:** progressed through the reproducible 0.3.0 baseline build and benchmark binary into the genuine in-place upgrade verification (no failure observed at publication).

**Round-4 repair (code commit `318a9059f59eeb908d92717f6cbacd9acd0c2b22`):** `native_gst_scenario.py` enters the three split tenders (cash 120 / UPI 100 / credit 98.78) before searching for and selecting `gst-review-customer`, then waits for "Review sale" to enable. `test_acceptance_contracts.py` adds `CreditSplitOrder` (2) pinning the split-before-lookup order and the `needsCreditCustomer` guard. **71 Python tests pass** locally; native Rust source unchanged.

**Status after round 4:** P0-1 print PASS; P0-2 restart auth PASS (full installed lifecycle green); P0-3 installer identity PASS; native 432-test guarantee preserved and freshly re-verified. The installed GST scenario's sale-entry ordering is repaired and awaits hosted re-verification of the full scenario (sale, historical receipt, return, supplier GST credit, restart persistence) and the persisted audit. Acceptance remains IN PROGRESS until that run completes; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 4 (head 4213edd) and round-5 keystroke-reliability repairs

- **Installed GST scenario:** the credit-split reorder **worked** — the scenario completed the split sale (cash 120 / UPI 100 / credit 98.78 → ₹318.78) and reached the item rate-change — then timed out at `wait("GST details saved")`. Root cause: the ComboBox type-ahead `keys("%{DOWN}GST P1{ENTER}")` used pywinauto's default `with_spaces=False`, sending `GSTP1`, which matches no option (`GST P1 sample`); the wrong/no item was configured.
- **Installed lifecycle:** failed at a later, previously-passing point (`activate("Cancel credit review")`) — a dropped fill keystroke left the credit amount empty, so `buildRequest()` returned null and the review never opened. This is the general dropped-keystroke race, not an ordering bug; the same lifecycle passed in round 3.

**Round-5 repairs (code commit `ce65dae51668b78bd7373444292afc9b1de6e82d`):**

- `apps/desktop/check-native.py` `fill()` reads a plain edit's UIA value after typing and re-enters the text once when it differs. Password inputs expose no UIA ValuePattern (`get_value()` raises) so they are skipped — no password value is read; the enabled submit action remains their verification. None of the filled Edit fields normalize their controlled value, so the exact comparison is safe.
- `apps/desktop/native_gst_scenario.py` both ComboBox item selections (`GST P1`, `GST vendor`) now pass `with_spaces=True`.
- `apps/desktop/test_acceptance_contracts.py` adds `KeystrokeReliability` (3). **74 Python tests pass** locally; native Rust source unchanged.

### Phase 23 qualification figures (round 3, head a08acd5 — PASS)

The `phase23-upgrade-offline-scale` job passed on this source lineage (its scripts are unchanged by the GST-scenario repairs):

- **Upgrade:** genuine 0.3.0 → 0.4.0 in-place upgrade; offline reopen with original credentials; all data preserved; automatic pre-migration safety backup; independent OS-vault store & v24 workstation-settings audit; single-instance workspace lock; downgrade refusal (0.3.0 binary vs v24 database).
- **Offline install:** PASS with WebView2 removed (`cleanNoWebView2InstallStatus` PASS) and firewall-blocked install PASS; offline first launch passed; uninstall preserved data; duration 98.69 s; installer SHA-256 `4319fec2acd293565fef2f01c0a6245d6d30fe46edaaab6f3f087ceb8f1d2e4d`.
- **Scale (10,000 products / 50,000 invoices / 5,000 customers / 1,000 suppliers):** financial reconciliation PASS — 950,000,000 milli-stock and 500,000,000 paise cash reconciled after reopen; schema 27; final database 181,362,688 bytes; wall 960.19 s; peak RSS 31.34 MB; native postings 64.88/s; checkout post median 6.88 ms / p95 76.00 ms / max 256.10 ms (200 samples); catalog search median 4.29 ms; receipt read median 0.18 ms; reopen-with-unlock 153.76 ms; startup-with-setup 420.13 ms.

**Status after round 5:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (round 3); Phase 23 upgrade/offline/scale PASS (round 3); native 432-test guarantee preserved. The installed GST scenario's remaining dropped-keystroke and ComboBox type-ahead defects are repaired and await a clean hosted re-verification of the full scenario and persisted audit. Acceptance remains IN PROGRESS until that run completes; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 5 (head 5753440) and round-6 Invoke activation

Round 5 isolated the last recurring cause as dropped SPACE keystrokes on buttons (not ordering):

- **Lifecycle:** the correct-password unlock left "Welcome back." on screen — `activate("Unlock workspace")` dropped its SPACE. The wrong-password refusal already had a submit fallback; the correct unlock did not.
- **GST scenario:** the split sale and the rate-change form were reached, but `activate("Save GST details")` dropped its SPACE, so "GST details saved" never rendered. The `with_spaces=True` ComboBox repair and the fill verify-and-reenter were confirmed working (the scenario progressed past them).

**Round-6 repair (code commit `c4c44bb046644a77c920abcfd39f0e3b9d55cad0`):** `activate()` now prefers the button's genuine UIA Invoke pattern (already proven for the export action) over a synthetic SPACE, falling back to verified keyboard focus + SPACE only for controls without an Invoke pattern. Invoke is a real accessibility action — not IPC, JavaScript injection or a mocked result — and the dialog/file/encrypted-data checks remain mandatory. `launch()` additionally verifies the workspace unlocked and recovers one dropped submit with the implicit Enter-in-password gesture. `test_acceptance_contracts.py` pins the Invoke-first preference and the unlock verification. **76 Python tests pass** locally; native Rust source unchanged.

**Status after round 6:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (round 3); Phase 23 upgrade/offline/scale PASS (round 3). The systemic dropped-SPACE activation defect is repaired for both the lifecycle and the GST scenario and awaits a clean hosted re-verification. Acceptance remains IN PROGRESS until that run completes; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 6 (head 6922ac8) and round-7 item selection

- **Lifecycle: PASS again.** The Invoke activation repair held — the full installed lifecycle (restart auth, export/restore, purchasing audit, checksum/evidence) passed.
- **GST scenario:** still timed out at the rate-change `wait("GST details saved")`. The config form was absent at failure, so the "Item to configure" ComboBox had not settled on P1: the `Alt+Down` dropdown + type-ahead + `Enter` sequence was unreliable on WebView2 (and `Enter` inside the form risks submitting it).

**Round-7 repair (code commit `7c624b664917fe5c96e43f31d19c5884dbf3c0b9`):** `choose_item()` type-aheads the option name on the CLOSED select (after `{HOME}`), firing the change event per keystroke so the dependent GST form renders, and verifies the selection by prefix (the supplier "Item" option appends stock/unit). It replaces the fragile dropdown sequence for both the P1 rate-change and the supplier PO line; a failed selection raises a named error. `test_acceptance_contracts.py` pins it. **76 Python tests pass** locally; native Rust source unchanged.

**Status after round 7:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (rounds 3 and 6); Phase 23 upgrade/offline/scale PASS (round 3). The GST item-selection defect is repaired and awaits a clean hosted re-verification of the full scenario and persisted audit. Acceptance remains IN PROGRESS; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 6 Phase 23 regression and round-8 offscreen Invoke

Round-6 Phase 23 (which passed in round 3) failed at `activate("Start next sale")`: the button was enabled but below the fold (`visible=False`), so `invoke_button` refused it and the keyboard fallback could not Tab to it after 600 tabs. This is the offscreen-action problem the export case was designed around; UIA Invoke reaches an offscreen button once it is scrolled into view.

**Round-8 repair (code commit `9ce61d3658b407de7261ec2b51a5dc617bb0dfc9`):** `activate()` calls the button's real UIA `ScrollItem.ScrollIntoView()` before Invoke, so offscreen actions (export, "Start next sale") become visible and invoke reliably. A genuinely hidden control stays invisible and Invoke still refuses it (`test_hidden_button_is_not_invoked` unchanged). The scroll-before-Invoke ordering is pinned. **76 Python tests pass** locally; native Rust source unchanged. Round 8 also carries the round-7 verified item selection (`choose_item`). The superseded round-7 run (which lacked the scroll repair) was cancelled to avoid a redundant qualification cycle.

**Status after round 8:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (rounds 3 and 6); Phase 23 upgrade/offline/scale PASS (round 3). The offscreen-button activation and GST item-selection defects are repaired and await a clean hosted re-verification of the full GST scenario, lifecycle and Phase 23 on one head. Acceptance remains IN PROGRESS; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 7 results and round-9 offscreen focus repair

Round 7 (head `a413e51`, run 47228639126) carried the verified closed-select item selection (`choose_item`) but not the offscreen scroll repair. Results: **local-windows SUCCESS** (installed lifecycle PASS a third time); **GST FAILURE** at an earlier point than item selection — `launch(setup=True)` → `fill("Confirm password")` → `native_focus.py:73` "Keyboard focus did not reach Edit: Confirm password after 600 tabs. target visible=False enabled=True keyboard_focus=False; application_active=True". The setup form's confirm-password field is below the fold (`visible=False`), and `native_focus` only acts on a visible control, so neither SetFocus, the pointer fallback nor Tab could reach it. The item-selection path was never reached, so `choose_item` remains unverified on the host. This is the same offscreen root cause as the round-6 "Start next sale" button, but on a form field; the round-8 button-only scroll (`9ce61d3`) did not cover edits.

**Round-9 repair (code commit `ff39285e2a2c68b9f1bb5a509e7a976afe771129`):** the `focus_control` wrapper scrolls the target into view through the real UIA `ScrollItem.ScrollIntoView()` before delegating to `native_focus`, for every control type (setup fields, receipt actions, buttons). `native_focus.py` and its bounded-focus tests are unchanged; a genuinely hidden control stays invisible and focus still fails closed. A contract pins the scroll-before-focus ordering. **77 Python tests pass** locally; native Rust source unchanged. Round 9 carries both the round-7 item selection and the round-8/9 offscreen scroll repairs and supersedes rounds 7 and 8.

**Status after round 9:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (rounds 3, 6, 7); Phase 23 upgrade/offline/scale PASS (round 3). The offscreen-activation defect (buttons and form fields) and the GST item-selection defect are repaired and await a clean hosted re-verification of the full GST scenario, lifecycle and Phase 23 on one head (round 9). Acceptance remains IN PROGRESS; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.

**Round-7 final (run 47228639126):** local-windows SUCCESS, **Phase 23 SUCCESS**, GST FAILURE (offscreen confirm-password edit). Phase 23 passing in round 7 *without* the button scroll — after failing on the offscreen "Start next sale" button in round 6 — shows the offscreen condition is intermittent (window size / render timing dependent), not deterministic. The ScrollItem scroll-into-view repair (rounds 8–9) makes activation and focus robust to both states rather than relying on the control happening to be on-screen. Round 8 (button-only scroll) was cancelled by concurrency when round 9 queued; round 9 (head `b52cd38`, run 47244567286) carries item selection + button scroll + edit scroll and is the clean re-verification head.


### R23 hosted verification — round 9 results and the round-10 verified-save / decisive-diagnostics repair

Round 9 (head `b52cd38`, run 47244567286) carried the verified item selection (round 7), the button scroll (round 8) and the offscreen focus scroll (round 9, `ff39285`). Results: **local-windows SUCCESS** (installed lifecycle PASS a fourth time), **Phase 23 SUCCESS**, CI SUCCESS, browser SUCCESS; **GST FAILURE** (job 144781716084) at `native_gst_scenario.py:151 wait("GST details saved")`. The offscreen focus repair worked: setup, shop profile, CSV import, customer and the split sale all passed, and `choose_item` verified P1 — the config form rendered ("HSN / SAC…" and "Item to configure" are present in the dump). The rate-change save itself never confirmed.

**Corrected diagnosis.** The failure annotation was an unreliable middle slice: `Invoke-NativeCheck` kept only the last 40 lines of the merged stream, and Python's block-buffered stdout flushed after the unbuffered stderr traceback, reordering the product-copy dump. The visible G–L window hid "GST rate (%)" (alphabetical head) and "Save GST details" (tail). This is why round 6 wrongly concluded the config form was absent and discarded the duplicate-label theory on bad evidence; the form was in fact rendered in round 9. The add-item override form resets after save (`setForm(empty)`, `taxEnabled:false`), so there is no duplicate "GST rate (%)" at rate-change time. The backend revision contract (new→1, existing R→R+1) and `validate_product_tax` (18%→1800 bps, taxable, HSN 1006) are sound, so a refusal was not expected from validation.

**Round-10 repair (code commit `968856439da68560b6738cb81e31791cb869b237`):**
- `lib/invoke-native-check.ps1` sets `PYTHONUNBUFFERED` (the forwarded argv is unchanged, so the argument-forwarding contract holds) and widens the annotation tail to 200 lines, so the full ordered dump and the editor's status message survive.
- `native_gst_scenario.save_tax_details()` activates "Save GST details", then verifies the durable "GST details saved" message. A terminal refusal (revision conflict / forbidden / validation) is named in the raised error and never retried; an in-flight save is waited out; only a genuinely dropped submit is re-activated once. The success assertion stays mandatory — no relaxed check, no bare sleep, no business-logic change.

**79 Python tests pass** locally (2 new contracts pin the verified save and the ordered full dump); native Rust source unchanged.

**Status after round 10:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (rounds 3, 6, 7, 9); Phase 23 upgrade/offline/scale PASS (rounds 3, 7, 9). The remaining open item is a clean hosted pass of the installed nonzero-GST rate-change save and the persisted audit. Round 10 either confirms the save (recovering a dropped submit) or names the exact refusal in the annotation, making the next outcome decisive rather than blind. Acceptance remains IN PROGRESS; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — round 10 decisive diagnosis and the round-11 product repair

Round 10 (head `9688564`, run 47272786575) carried the verified tax save and the ordered, full-width failure dump. Results: **local-windows FAILURE** (a restart-unlock race, below), Phase 23 skipped, **GST FAILURE** (job 144860437509) — but the improved diagnostics finally named the exact refusal instead of an opaque timeout:

> `GST details save was refused: … Saved revision 1 · Taxable | Save GST details | Enter percentages to 2 decimals and the fixed cess in rupees. Use 0 for an explicit zero.`

**Root cause — a genuine product defect in the item GST editor.** `InventoryPanel.draftFromRow` derived `cessFixedRupees` with `formatPaiseInput(row.cessFixedPaise)`, whose default `zeroText` is `''`. A saved row whose fixed cess is 0 therefore loaded a **blank** "Fixed cess per unit (₹)" field, while `saveTax` requires a parseable explicit zero (`parseFixedDecimal('') === null`). Loading P1 (revision 1, zero fixed cess) and pressing Save failed its own validation. `ratePercent`/`cessPercent` already render `"0"` via `String(.../100)`; only fixed cess used the blank-for-zero default. A real operator changing just the rate would hit the same refusal — the acceptance scenario exposed a true round-trip bug, not a harness artifact. The earlier "form absent" (round 6) and duplicate-label theories were artifacts of the truncated annotation and are retired.

**Round-11 repair (code commit `6b47f3773eea6e38c7af0529a5bff9fea81b8b4d`):**
- `draftFromRow` passes `formatPaiseInput(row.cessFixedPaise, '0')`, pre-populating an explicit zero so a saved row round-trips unchanged. `saveTax`'s strict explicit-zero validation is **unchanged** — no guard weakened, no business rule relaxed.
- The round-10 lifecycle regression is also fixed: `launch()`'s unlock recovery fired blindly after a 20 s poll and timed out focusing "Local password" on a workspace that had already opened (or was still decrypting a large SQLCipher database after the purchasing/retail lifecycle). The recovery is now guarded on the field still existing and the gate still being locked, with a 40 s unlock window; `submit_unlock_via_password` no-ops when already unlocked.

**Tests:** `test-tax-draft.mjs` (5 runtime tests) proves the zero/non-zero fixed-cess round-trip through `saveTax`'s parse, wired into the browser `node --test` gate and `test:split-payments`; 2 static contracts pin the explicit-zero pre-population and the guarded unlock recovery. **81 Python tests, 52 desktop node tests, `tsc --noEmit` clean**; native Rust source unchanged.

**Status after round 11:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (rounds 3, 6, 7, 9); Phase 23 upgrade/offline/scale PASS (rounds 3, 7, 9). The GST rate-change refusal is now repaired at the product source and the lifecycle unlock race is guarded; a clean hosted pass of the full installed nonzero-GST scenario, persisted audit, lifecycle and Phase 23 on one head is the remaining gate. Acceptance remains IN PROGRESS; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.


### R23 hosted verification — rounds 11–14: the full GST GUI scenario passes

The decisive diagnostics (round 10) turned each subsequent failure into a named, repairable defect rather than a blind timeout. Four genuine defects were repaired and hosted-verified in sequence:

- **Round 11 (`6b47f37`):** the explicit-zero fixed-cess product fix worked — the rate-change save succeeded. local-windows SUCCESS (the guarded unlock recovery also fixed the round-10 restart race), Phase 23 SUCCESS. GST advanced to the historical-receipt check and failed on stale needles `₹1.00`/`₹2.00` (per-line discounts render inside a UIA Group `<span>`, not the Text-only capture).
- **Round 12 (`c49a809`):** the corrected net-line-total needles (`₹99.00`/`₹198.00`) worked — historical immutability passed. local-windows SUCCESS, Phase 23 SUCCESS. GST advanced through the return flow to the supplier PO and timed out on the "Item" ComboBox.
- **Round 13 (`6b2bc41`):** the SupplierPanel catalogue-refresh fix worked — **the entire installed GST GUI scenario ran to completion** (sale, split tenders, return, rate change, historical receipt immutability across layouts/languages, supplier PO, approval, goods receipt, invoice GST recording, payment, purchase return and restart persistence). local-windows SUCCESS. The job failed only in the **persisted audit** (`check-gst-store.py`), which emitted no annotation.
- **Round 14 (`fb5053b`):** the audit's top-level handler now prints `::error::GST persisted audit failed: <reason>`, so the exact observed-vs-expected comparison is visible in the check record (the structured report only lives in the expiring artifact). No assertion weakened.

**Status after round 14:** P0-1 print PASS; P0-2 restart auth PASS; P0-3 installer identity PASS; installed lifecycle PASS (rounds 3, 6, 7, 9, 11, 12, 13); Phase 23 upgrade/offline/scale PASS (rounds 3, 7, 9, 11, 12); **the full installed nonzero-GST GUI scenario PASS (round 13)**. The remaining gate is the persisted financial audit reconciliation on the stopped workspace. Acceptance remains IN PROGRESS until that audit passes on one head; no physical-printer, Authenticode, Punjabi-linguistic or statutory GST claim is made.
