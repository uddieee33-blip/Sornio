# Sornio R28.4 delivery and qualification — INCOMPLETE

**Disposition:** R28.4 has a reviewed UI candidate and new source-level recovery coverage, but the release/qualification gates remain open. Do not merge to `main`, distribute an engineering installer, or describe this candidate as Windows-qualified or financially qualified. No founder commercial-distribution approval is recorded.

**Lineage:** integrated PR #226 remains preserved at `eee1876b09dc30522877934c274cd58b7e310717`. R28.4 implementation commit: [`e2b7951`](https://github.com/uddieee33-blip/Sornio/commit/e2b7951) (`Improve commercial workspace usability and recovery coverage`). This report is authored against that code commit; the documentation follow-up is a separate commit. Working branch: `arena/5e7bcffe-sornio`. No PR is open for the current branch, and `gh run list --branch arena/5e7bcffe-sornio` returned no runs at inspection; therefore there is no candidate GitHub Actions result to report.

## What changed

- Customer and supplier profile creation/edit forms now use native disclosure controls and stay collapsed until requested. Editing opens the appropriate section and moves focus into the first editable field; save/cancel collapses it. This reduces directory clutter without removing the workflows.
- Customer account rows no longer expose the overdue amount in an extra screen-reader-only field outside the selected-account workflow. Role checks remain in the existing native/store flow; no claim is made that UI concealment itself authorizes access.
- Supplier/customer selection and empty states, payment headings/status text, accessible names, and English/Assamese wording were refined. Existing payment settlement and native purchasing commands were retained.
- Commercial-workspace styles adjust summaries, directory forms and mobile text sizing; retain visible focus, token-based colors and reduced-motion behavior. No architecture, database schema, native command, GST, or accounting authority was changed.
- Static workspace checks are included in `test:split-payments`. The mock review bridge was extended only to render a synthetic supplier directory/profile in browser captures. It remains explicitly non-native and is not used as financial, authorization, SQLCipher, or durability evidence.
- `payments_tests.rs` adds a committed split-sale lost-response/restart test with a test-only SQL trigger for a pre-commit failure and a valid conflicting replay payload. The existing conflicting-payload assertion now requires `OperationConflict` for a request that remains balanced. These Rust changes have **not** been compiled or run in this environment.

## Build, tests and rendered inspection

| Check | Result | Limits |
|---|---|---|
| `npm run build` (`apps/desktop`) | **PASS** — TypeScript and Vite build succeeded; Vite emitted its existing >500 kB chunk advisory. | Desktop web build only; not an installed Tauri package. |
| `npm run test:split-payments` (`apps/desktop`) | **PASS, 62/62**. Includes payment, checkout, receipts, scan/import/tax and commercial-workspace static contracts; English/Assamese parity and selected translations are checked. | Node static/unit tests; not native IPC, store, authorization or financial persistence. Existing Node module-type warnings appeared. |
| Chromium rendered review (`capture-previews.mjs`, cycle scenario) | **PASS for the scripted mock review** — 45 captures completed, including selected customer/supplier profiles, payment register, dark/light surfaces and Checkout. | Vite renderer using `mock-review-bridge.cjs` and synthetic data. Not native IPC, installed Windows, genuine device scaling, or evidence of persisted accounting. No human task study or independent accessibility audit. |
| `cargo test -p local-store payments_tests -- --nocapture` | **BLOCKED** — `cargo: command not found`. | Newly added Rust tests are uncompiled/unrun. No pass is inferred. |
| Candidate GitHub Actions / installed Windows qualification | **BLOCKED / no current-branch runs** — no PR and no Actions runs were returned for this branch at inspection. | No genuine Windows screenshots, install/upgrade, DPI scaling, offline run, or candidate installer is qualified. |

A headless Chromium runtime was made usable by loading the bundled Amazon Linux 2023 libraries from the temporary `@sparticuz/chromium` package. The browser screenshots are genuine rendered DOM captures, but the bridge is synthetic; they are deliberately categorized as **mock review**. The checkout screenshots at 1024, 1280, 1366 and 1920 are viewport-emulation captures only, not Windows scaling evidence.

Selected visual evidence is in [`r28-4-evidence/mock-review/`](r28-4-evidence/mock-review/):

- `customer-directory-before.png` is the initial R28.4 renderer capture before the profile form was collapsed; `customer-directory-after.png` is the corresponding final mock directory. Both use the synthetic review bridge. This documents the progressive-disclosure change, not a production/native comparison.
- `customer-profile-after.png` and `supplier-profile-after.png` show selected synthetic records; no real customer, supplier, or financial information is present.
- `payment-register-after.png` shows the payment/closing workspace and the explicit unverified/manual-match distinction. It does not verify an external payment or reconciliation.

## Counter business-scenario matrix

These statuses are **candidate-level** and must not be promoted based on mock or earlier-source evidence. The source lineage and prior detailed observations remain in [R28-3-2-QUALIFICATION.md](R28-3-2-QUALIFICATION.md). For this R28.4 candidate, the relevant browser gallery still uses synthetic IPC; the new native recovery test is not executed.

| # | Scenario | R28.4 status | Remaining gate |
|---:|---|---|---|
| 1 | Bicycle cash sale; invoice, inventory and cash persist with change transient | **PARTIAL — mock/UI only** | Execute on native SQLCipher store; reconcile invoice, inventory, tender and journals; prove received/change did not alter settlements or revenue. |
| 2 | Several accessories in one correct sale | **PARTIAL — mock/UI only** | Native persisted invoice/stock and totals. |
| 3 | Cash + UPI split and unverified digital tender | **PARTIAL — mock/UI only** | Native payment rows/journal, replay behavior and explicit pending-unverified status. |
| 4 | Authorized customer credit and limit/balance | **PARTIAL — mock/UI only** | Native role/RBAC, credit limits, statement and durable ledger. |
| 5 | Cashier discount denial with no financial mutation | **BLOCKED** | Native denied-action test plus before/after durable snapshots. |
| 6 | Correct quantity; quote equals reviewed and persisted sale | **PARTIAL — mock/UI only** | Native revision/stock guard and persisted totals. |
| 7 | Insufficient stock prevents sale without mutation | **PARTIAL — earlier renderer evidence only** | Re-run against this candidate’s native store and assert persisted invariance. |
| 8 | Switch work with unsaved cart; return to the same draft | **PASS — mock UI contract only** | Native desktop/Rust-backed draft persistence and human workflow check. |
| 9 | Lost response; same operation recovers one durable transaction | **BLOCKED — test added, not run** | Compile and run new Rust/SQLCipher test; inspect all durable rows and restart/retry behavior. |
| 10 | Reopen saved receipt with identical recorded sale | **PARTIAL — mock rendering only** | Native receipt retrieval after restart and exact persisted snapshot match. |
| 11 | Start next sale clears transient cash but preserves prior sale | **PARTIAL — mock UI only** | Native prior invoice/tender durability and pending-operation cleanup. |
| 12 | Supported return with correct reversal and receipt | **BLOCKED** | Native return/reversal, stock/payable/journal and receipt assertions. |

The new native test includes isolated temporary database data, a trigger used only by the test to abort before commit, a deliberately discarded successful response, request replay, valid conflicting replay, persisted table checks, and restart recovery assertions. Because it did not compile or run, this describes **test intent**, not an observed native result.

## Localization, accessibility and boundaries

- English/Assamese key parity and selected commercial-workspace translations passed the static regression suite. This is not a complete human translation review; Assamese strings have not been validated by a fluent reviewer.
- Punjabi remains incomplete/partial in the broader application; R28.4 does not claim Punjabi completeness.
- Keyboard focus behavior and disclosure interaction were inspected in rendered Chromium. Focus-visible and reduced-motion CSS contracts are statically checked. No automated screen-reader test, contrast audit, or accessibility certification was run.
- Owner/staff visibility still depends on native role enforcement. No native authorization test was run here. Never use the mock bridge to infer protection of customer PII or financial statements.
- Cash received/change remains a transient till aid. It is not added to a native sale/payment request and must not mutate settlements, revenue, or persisted accounting.
- No changes were made to the grouped Overview-first navigation, Quiet Precision identity, or “Small business, big numbers.” tagline.

## Skills and methods actually applied

- Reviewed UI/UX Pro Max (`ad81b313fe9708039bde40a286605540bab736e9`) guidance for readable mobile text, keyboard focus, contrast and error feedback; applied progressive disclosure, visible focus and compact responsive summaries. Contrast guidance was reviewed, but no full automated contrast audit was completed.
- Reviewed Vercel React best practices (`5a37a6329fbad3666c3207392a6a7c0110e92efb`) and avoided moving accounting or derivable business state into the renderer; no unrelated state refactor was made.
- Reviewed Anthropic frontend-design/webapp-testing references (`c82f95bc9d46711013adb11f692bcd915f559ce0`) and used Playwright-rendered Chromium captures against the existing preview harness. This is mock visual review, not native app testing.
- Inspected the existing Rust payment/store tests and added test-only recovery/conflict coverage without introducing production fault-injection code.

## Required continuation / release gates

1. Run the focused Rust payment/store suite and relevant full local-store tests on a toolchain-capable runner. Fix compile/test failures without relaxing assertions; report exact output and source SHA.
2. Run the bounded real-native browser suite and prove the twelve scenarios against synthetic isolated SQLCipher data. Include role checks, lost-response recovery, before-commit rollback, replay conflict, cash transience, persisted state/journals, receipt reload and return reversal.
3. Re-run CI, GST, RBAC/audit, historical database compatibility and genuine 0.3→0.4 migration gates on this candidate; inspect actual run logs rather than infer from prior source.
4. Install the exact candidate on supported Windows; capture and inspect actual native screenshots at 1280×720, 1366×768, 1920×1080 and supported 100/125/150% display scales. Browser viewport emulation cannot satisfy this gate. Include offline/upgrade checks and actual installer hash/size only if all gates pass.
5. Complete a fluent Assamese review and truthful Punjabi coverage report; conduct native permission/PII review and a realistic staff/customer task walkthrough.
6. Obtain explicit founder approval before any commercial distribution or main merge. Even if Windows qualification succeeds, an unsigned engineering installer must remain `releaseReady: false`.

**Current decision: INCOMPLETE.** No installer is generated or shared. No merge or commercial-release authorization is implied.
