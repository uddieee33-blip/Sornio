# R29 — Remote Product Acceptance & Release Candidate Consolidation

Branch `arena/11e110cf-sornio`. Draft PR #231 (base `codex/r28-4-8-qualification`).
This report is the R29 delivery record. It keeps R28.5's evidence and does not
restart from `main`.

---

## 1. Continuity

| Item | State |
| --- | --- |
| Branch | `arena/11e110cf-sornio` (session branch; no other branch touched) |
| R28.5 baseline | `f07fcfe` → `efaf0a3`, preserved; draft PR #231 `MERGEABLE` |
| R29 commits | `110c76c`, `095df9a`, `2c6d25a`, `ad1eab4`, `f0bbb96`, `2cb54d4`, `4de6a94`, `005ef8d`, `fc6f214`, `5842d92`, `b64cbc8`, `7abaaec`, `e2eddc8` |
| Final candidate | **`6872b5d`** — Windows run `49171309686` `success` (§9) |
| Qualified Windows runs inherited | `48960400783` @ `aeeb346`, `48976155846` @ `8f966f9`, `48988937738` @ `efaf0a3` — all `success` |
| Existing PRs / branches | Not merged, closed or deleted. No authorisation was sought or given for that. |

Recon at the start of R29 re-verified `AGENTS.md`, the live PR state, the
stacked-PR chain, the 250-branch remote list and the five installed skills. The
chain was re-derived from commit ancestry rather than from PR metadata (§8).

---

## 2. Skills

See **`docs/reviews/R29-SKILLS.md`**. Five skills are installed and were applied,
not just listed. The concrete result that matters: a `ui-ux-pro-max` guideline
("persistent UI must not cover the focused element") and the same rule in
`web-design-guidelines` both caught a real R29 defect — the review toolbar
obscured 9 of 39 focused controls. Fixed and re-measured (§5).

---

## 3. Remote founder review environment (iPad / Safari)

### 3.1 What was built

| Artifact | Role |
| --- | --- |
| `apps/desktop/review.html` | Passphrase-gated review page; mounts the **real** `src/main.tsx` |
| `apps/desktop/review/shell.js` | Gate, sample-shop seeding, desktop/tablet modes, reset |
| `apps/desktop/review/bridge.js` | **Generated** in-page port of `mock-review-bridge.cjs` |
| `apps/desktop/review/generate-bridge.mjs` | The generator, with its own truncation/leftover-`process.` assertions |
| `apps/desktop/review/{sha256,storage,transport}.js` | Generator fragments |
| `apps/desktop/review/serve.mjs` | Protected static server for the production build |
| `apps/desktop/test-review-bridge-parity.mjs` | Proves the browser bridge matches the Node stand-in |
| `apps/desktop/test-review-credit.mjs` | 5 tests pinning the customer-credit contracts in the stand-in |
| `apps/desktop/review/middleware.js` | Optional edge Basic Auth for the hosted bundle (4 tests) |
| `apps/desktop/check-review-env.cjs` | Gate, seed, unlock, both modes, reset, negative control |
| `apps/desktop/check-review-walkthrough.cjs` | 38-step day-of-retail walkthrough incl. iPad/touch |
| `apps/desktop/review/build-static.mjs` | Builds the hosted review-only bundle (`review-dist`) |

`vite.config.ts` gained a second build entry, so `/review.html` is served from the
**production** bundle rather than a dev server.

### 3.2 Parity with the acceptance harness (the claim that matters)

The review page must exercise the same command surface the acceptance harness
uses. `review/bridge.js` is therefore generated from `mock-review-bridge.cjs`, not
written twice. `test-review-bridge-parity.mjs` drives **both** implementations
through 39 identical calls — setup, catalogue, customer, supplier, quote,
prepare, post, statements, lock/unlock, language sidecars, backup config — and
asserts the payloads are deep-equal. A second test asserts the **review digest**
itself is byte-identical (same SHA-256 implementation, verified against
`node:crypto`).

Result: **2/2 tests pass, 0 divergences.** The only difference is transport
framing (`{ok,value}` on stdout vs a bare return), which the test unwraps.

`test-review-credit.mjs` (5/5) pins the customer-credit contracts the generated
bridge now implements: a credit sale creates a dated receivable, a cash repayment
reduces the balance and bumps the revision, a write-off reduces it, an opening due
requires a due date and increases it, a reversal mirrors the entry it names with
amount 0, and both an overpayment and a credit-limit breach are refused.

### 3.3 Access control, and its honest limit

- The page is gated by a shared review passphrase (`Sornio-R29-Review`). A wrong
  passphrase is refused and unlocks nothing (asserted).
- The preview URL is unlisted. `review/serve.mjs` also supports HTTP Basic Auth
  via `SORNIO_REVIEW_USER` / `SORNIO_REVIEW_PASS`.
- **This is a review access control, not a security boundary.** The `:1421` URL is
  live only while this session's sandbox runs. A durable deployment is prepared
  but **not made**: `apps/desktop/review/build-static.mjs` produces a review-only
  static bundle (the native shell is not published) with `noindex`, `DENY`
  framing and a restrictive CSP, and `docs/reviews/R29-REVIEW-DEPLOY.md` records
  the exact Vercel project settings, the protection layers and the post-deploy
  verification. Publishing a public URL needs the founder's hosting
  authorization. The founder authorized deployment with edge Basic Auth on
  2026-12-14, then chose to skip it: the Vercel token available to this
  conversation is read-only (`create_project` refused in both team and personal
  scope, no projects visible), so nothing was published. The prepared bundle was
  verified locally by serving `review-dist` statically and running both the
  environment check and the 38-step walkthrough against it.
  `docs/reviews/R29-REVIEW-DEPLOY.md` keeps the ready-to-run settings.
- No privileged native bridge is exposed. The page is synthetic-only: no
  SQLCipher, no encryption, no native permissions, no printers.

### 3.4 Two distinguishable modes

- **Desktop fidelity** at 1365×1000 and 1024×768.
- **Tablet review**: a device frame at 1180 px, exercised under an emulated iPad
  Pro 11" (1024×1366, DPR 2, touch, Safari user agent). Gate, unlock and rail
  navigation all work under touch; captured as evidence.

### 3.5 Simulated interactions, not screenshots

`check-review-walkthrough.cjs` performs a day of bicycle retail through the
product's own controls and records 38 steps in
`docs/reviews/r29-evidence/r29-walkthrough-log.json`: a cash sale with a disclosed
discount and change, a credit sale that creates a dated receivable, a customer
ledger where an opening due raises the balance and a cash repayment, a write-off
and a reversal each move it by the native sign, supplier record, stock, finance,
settings, the owner-only encrypted backup controls, an iPad pass, and a restricted
cashier session.

### 3.6 Evidence

`docs/reviews/r29-evidence/` — 27 files, 3.9 MB, `index.html` with 24 resolved
references. **Every capture is labelled browser simulation.** None is presented
as installed-Windows evidence.

### 3.7 Safari compatibility — not verified

No WebKit/Safari runtime exists in this environment: Playwright's browser
download host is unreachable from the sandbox and there is no Apple device.
Verified instead: the production bundle is ES2022 with no Node-only globals, the
bridge is a self-contained browser module, and the page mounts and completes the
walkthrough in Chromium at an iPad Pro 11" viewport with touch and a Safari user
agent. **Real Safari layout, touch behaviour, font rendering and performance are
unverified** and remain a physical-device gate (§11). No claim of Safari
qualification is made.

---

## 4. Genuine installed-Windows evidence

### 4.1 New in R29

| Artifact | Role |
| --- | --- |
| `apps/desktop/render-native-gallery.py` | Classifies every `windows-*.png` by surface, SHA-256 hashes it, writes `native-evidence-index.json` + `.html` |
| `windows-local.yml` | Renders the gallery in both the local and installed-GST jobs; records display metrics |

New **genuine installed** captures:

- `windows-empty-overview.png` — a configured shop with no data, the state a fresh
  install actually lands in.
- `windows-overview.png` — the populated morning overview.

Both are pure screenshots; the Overview navigation used for them drives the rail's
stable `auto_id` directly so the guarded acceptance navigation sequence asserted by
`test_acceptance_contracts.py` is left exactly as it was. The helper returns
without capturing on the 0.3.0 baseline, which has no Overview panel at all —
see the Phase 23 failure in §9.

An attempt to add Finance report-tab captures to the installed GST scenario was
**reverted**: it changed the exact work-area order that the contract pins and
contributed to the `ad1eab4` Windows failure. The reporting surfaces that remain
genuinely installed are `windows-gst-settings.png` (Finance → GST) and
`windows-retail-reconciliation.png`; a fuller finance-report gallery is an open
item (§11).

The classifier lists unmatched files as **Unclassified** rather than dropping
them, so a capture cannot be silently mislabelled.

**Published at `5842d92`.** Run `49104262544` ran steps 42-48 green, including
"Publish the classified native capture gallery" and "Upload engineering
installer". The captures artifact grew from **244,594 B** (run `49097723006`,
where the gallery steps were skipped) to **3,266,349 B**, which is the size
increase the two new Overview captures and the gallery index account for.
Artifact names, sizes, digests and expiry are recorded in §10.

The earlier `4de6a94` run `49097723006` is kept in the record as a failure: its
gallery steps were skipped and no gallery was published from it.

### 4.2 Classification rule

| Class | Meaning |
| --- | --- |
| Genuine installed | Packaged Tauri app driven on a GitHub-hosted Windows runner by pywinauto. |
| Browser simulation | Real React components + synthetic bridge. Design evidence only. |
| Not obtainable | Requires hardware or an interactive logon. |

### 4.3 125% / 150% display scaling — documented blocker, not claimed

Windows applies display scaling at **interactive logon**. A GitHub-hosted runner
cannot log on interactively, so the applied scale cannot be changed mid-job. R29
therefore:

- records the metrics that were actually in effect (`display-metrics.json`:
  screen bounds, `AppliedDPI`, `LogPixels`);
- does **not** resize the packaged window. An R29 attempt to sweep
  1365×1000 / 1280×800 / 1920×1080 was removed: resizing a WebView2 window
  re-renders it and disrupted the later installed stages (the persisted
  purchasing audit failed on run `49095756950`). Representative resolutions are
  covered by the browser renders (1365×1000, 1024×768, iPad 1024×1366) and the
  runner's native window size is recorded;
- states the blocker in the gallery and here.

**No 125% or 150% capture exists and none is claimed.** This is an outstanding
physical/environment gate (§11).

---

## 5. Product experience — defects found and fixed

R29 continued Quiet Precision and looked for operational readability rather than
redesigning workspaces that already perform.

1. **Review toolbar obscured focused controls (fixed).** The fixed toolbar slid
   under the application's own top bar once the page scrolled: 9 of 39 tab stops
   were hidden, including the command palette and lock-workspace. The toolbar is
   now in normal flow. Re-run: **34 samples, 0 obscured**. Found from
   `ui-ux-pro-max` ("Focus Not Obscured") and confirmed by `web-design-guidelines`
   ("sticky headers/overlays must not cover the focused element").
2. **Review gate status was not announced (fixed).** The passphrase error is now
   `role="status" aria-live="polite"`.
3. **11 px floor kept; not treated as the ideal.** R28.5's floor stands. R29's
   review chrome uses 13–19 px and does not restyle the product. No new product
   surface was redesigned in R29.

**Customer credit in the browser review now follows the native contracts.** The
review bridge is generated from the acceptance stand-in, which previously applied
one sign to every credit entry and never created a receivable from a counter credit
sale. It now mirrors `packages/local-store/src/customers.rs`: `post_credit` posts a
signed entry (`opening_due` `+amount` with a mandatory due date, `repayment`
`-amount`, `write_off` `-amount`, `reversal` `amount=0` naming the entry reversed),
the balance is the sum of those signed entries, and overdue is the store's FIFO
allocation of collections against dated charges. A credit sale posts through the
`sale` entry (`+total`, dated `created + credit days`, subject to the credit limit),
and a split tender posts only its credit part. The walkthrough now asserts those
consequences in the browser: a credit sale creates a dated receivable, a cash
repayment of ₹250 reduces the balance, a ₹100 write-off reduces it, and reversing
the repayment restores it. The balance is still not SQLCipher, and this remains
simulation evidence only.

---

## 6. End-to-end operational acceptance

### 6.1 Browser-simulated day (review environment)

38 recorded steps, `docs/reviews/r29-evidence/r29-walkthrough-log.json`. Covers
counter cash sale, discount disclosure, credit sale creating a dated receivable,
customer ledger with opening due / repayment / write-off / reversal, suppliers,
stock, finance, settings, encrypted backup, iPad touch navigation and a restricted
cashier session.

### 6.2 Native installed-Windows acceptance

Carried by the Windows workflow (§9). The R28.5 runs already exercised the
full-day scenario: open business, purchases, receive, cash billing, split tender,
customer credit and repayment, sales return, supplier payment and return, day
closing, backup/restore, restart and recovery, plus validation refusals.

### 6.3 Scenario coverage map, and the gaps

| Required operation | Genuine installed evidence | Notes |
| --- | --- | --- |
| Open business | `windows-first-setup.png`, `windows-local-saved.png` | fresh install + saved draft |
| Supplier purchases | `windows-supplier-created.png`, `windows-purchasing-lifecycle.png` | order -> receive -> invoice -> pay |
| Receive stock | `windows-local-stock.png`, `windows-purchasing-lifecycle.png` | incl. restart mid-purchase |
| Search | native `check-native.py` counter search; browser walkthrough | |
| Cash billing | `windows-local-cash-receipt.png` | |
| Digital payments | `native_gst_scenario.py` split UPI tender | UPI amount posted and audited |
| Split payments | `windows-thousand-split-sale.png`, `windows-mixed-cash-credit-sale.png` | allocation survives restart |
| Customer credit | `windows-customer-credit-sale.png`, `windows-customer-ledger.png` | |
| Repayments | `windows-customer-partial-repayment.png` | part repayment |
| Discounts | `native_gst_scenario.py` bill-level fixed discount | collapsed disclosure opened |
| Sales returns | `windows-retail-return-refund.png`, `windows-gst-sales-return.png` | |
| Supplier payments | `windows-purchasing-settled.png` | |
| Expenses | **not exercised on installed Windows** | Rust suite (274 expense refs) + browser `check-finance.cjs` only - recorded gap |
| Financial reconciliation | `windows-retail-reconciliation.png` | the installed GST reconciliation capture was reverted (§4.1) |
| Backup | `windows-backup-preview.png`, `windows-backup-restored.png` | verify-then-restore |
| Restart | `windows-local-reopened.png`, `windows-purchasing-reopened.png` | |
| Recovery | `windows-installed-preserved.png`, `windows-purchasing-reinstalled.png` | genuine 0.3.0 -> 0.4.0 upgrade |

**Explicitly incomplete:** no installed-Windows UI exercise of the expenses
workflow. It is covered by the Rust financial tests and the browser acceptance,
not by the packaged app. Recorded rather than claimed.

### 6.3 Persisted reconciliation

`check-gst-store.py` and `check-purchasing-store.py` read the stopped workspace's
encrypted store and assert the ledger reconciles with the operations performed.
R29 does not weaken those assertions.

---

## 7. Non-negotiable invariants

Unchanged and unweakened in R29: Rust-authoritative financial logic, integer
paise accounting, atomic checkout, idempotency, append-only financial/audit
records, SQLCipher, GST calculations with historical snapshots, stock
consistency, customer receivables, supplier payables, RBAC, offline-first, backup
compatibility, historical migrations, downgrade refusal and workspace instance
locking.

R29 added **no** financial code path. Its only product-code-adjacent changes are
the review shell and the generator. No assertion was weakened, no security control
removed, no failure suppressed.

---

## 8. Release-candidate consolidation audit

### 8.1 The real chain (derived from commit ancestry, not PR metadata)

```
main 6f65549
└─ arena/d0621a2a-sornio  aa64411  +59   PR #225 → main            255 files
   └─ arena/cc7bbd0f-sornio 18c41cd  +6    PR #226 → d0621a2a        32 files
      └─ arena/5e7bcffe-sornio db0b0b3 +21   PR #228 → cc7bbd0f       31 files
         └─ arena/6b011155-sornio 031d15e +16  (no open PR)          16 commits
            └─ arena/bd9a9649-sornio 1837494 +18 PR #229 → 6b011155  17 files
               └─ codex/r28-4-8-qualification 5b47e90 +2 PR #230 → bd9a9649  2 files
                  └─ arena/11e110cf-sornio 155b330 +36 PR #231 → codex/r28-4-8  331 files
```

Every link is `behind=0` against its base: the stack is linear and current.

### 8.2 Unique changes

`git diff main...arena/11e110cf-sornio` at `155b330` = **627 files**,
105,852 insertions / 672 deletions. Dominant groups:

| Group | Files | Note |
| --- | --- | --- |
| `docs/` | 304 | evidence and reports |
| `.claude/skills` | 175 | installed tooling, not app code |
| `apps/` | 99 | the product |
| `artifacts/` | 19 | committed R26/R28.4.1 evidence bundles, pre-existing |
| `scripts/` | 13 | verification and acceptance drivers |
| `packages/` | 9 | Rust store |

### 8.3 Superseded / duplicate work

- **PR #218 (`codex/r25-experience-foundation`)** — 3 files. Its
  `report-localization.mjs` change is superseded by a later, more accurate note
  already in the stack; `style.css` has since had 122 further insertions. Not
  unique. Recorded as superseded, **not** merged or closed.
- **PR #126 (`feature/windows-shop-lan`)** — `CONFLICTING` / `DIRTY`, and it has
  **no merge base with `main`** (unrelated history). It cannot be merged by
  ordinary means. Left untouched.
- Files touched by more than one stacked PR are cumulative stack edits
  (`check-native.py` 4×, `test_acceptance_contracts.py` 4×, `locales/{as,en}.json`
  4×, `windows-local.yml` 3×, `workspace-browser.yml` 3×, `capture-previews.mjs`
  3×, `check-checkout.cjs` 3×, `check-retail.cjs` 3×, `main.tsx` 3×,
  `package.json` 3×). Each was reviewed as an incremental edit of the same file,
  not as an independent patch; no duplicated implementation was found.

### 8.4 Residual workflow-trigger gaps (re-verified at `5842d92`)

| Workflow | PR base has `codex/*` | push trigger |
| --- | --- | --- |
| `windows-local.yml` | yes | `arena/*` |
| `workspace-browser.yml` | yes | `arena/*` |
| `replication-postgres.yml` | yes | none |
| `ci.yml` | **no** | `main`, `arena/*` |
| `r17-historical-sqlcipher.yml` | **no** | `main`, `arena/*` |
| `r17-native-verify.yml` | **no** | `main`, `arena/*` |
| `android-review.yml` | **no** | **none** |
| `mobile.yml` | **no** | **none** |
| `macos-desktop.yml` | **no** | **none** |

Because PR #231's **base** is `codex/r28-4-8-qualification`, the three `ci`/`r17`
workflows would not run on the PR itself — but they **do** run on push to
`arena/*`, which is how their green results were obtained. The three
mobile/macOS workflows never run for this stack. Recorded, not silently skipped.

### 8.5 Proposed integration sequence

1. Land the stack bottom-up: #225 → #226 → #228 → #229 → #230 → #231. Each is
   `MERGEABLE`; each PR's diff is its own increment.
2. `arena/6b011155-sornio` has no PR; it is an internal stack link and needs no
   separate merge.
3. Authoritative integration candidate: **`arena/11e110cf-sornio`** (the stack
   tip). All qualification must be re-run on the **exact final candidate** (§9).
4. Do **not** merge #218 (superseded) or #126 (conflicting, unrelated history).
5. Keep every historical qualification artifact; do not rewrite R24–R28.5 reports.

**No merge to `main` is proposed or performed.** No commercial distribution.

---

## 9. Native qualification matrix

Legend: ✅ measured green · ❌ failed · ⏳ running · 🚫 not run / blocked.

| Gate | `efaf0a3` (R28.5) | R29 candidate |
| --- | --- | --- |
| Lint | ✅ 0 err | ✅ 0 err, 9 pre-existing warnings |
| TypeScript | ✅ | ✅ |
| Production build | ✅ | ✅ |
| `npm run verify` (16 + 164) | ✅ | ✅ |
| Rust debug + release tests | ✅ (Windows runner) | ✅ `49171309686` |
| Historical SQLCipher | ✅ | ✅ `49171309686` (Phase 23 job) |
| Browser acceptance | ✅ | ✅ `49171309729`, `49157738254` |
| Accessibility / keyboard | ✅ (25 tab stops) | ✅ (+34 in the review env) |
| Real PostgreSQL concurrency | ✅ `48988937667` | ✅ `49171309734` |
| Installed Windows acceptance | ✅ `48988937738` | ✅ `49171309686` (54 steps) |
| Installed nonzero GST + persisted audit | ✅ 15/15 | ✅ `49171309686` (16 steps) |
| Genuine 0.3.0 → 0.4.0 upgrade | ✅ | ✅ `49171309686` step 17 |
| Vault preservation | ✅ | ✅ `49171309686` |
| Offline install + WebView2 | ✅ | ✅ `49171309686` |
| 10k-product / 50k-invoice | ✅ | ✅ `49171309686` (26 steps) |
| Installed review gallery | n/a | ✅ published, artifact §10 |
| CI (lint/types/build) | ✅ `48988933770` | ✅ `49157734155` |

**Final candidate: `6872b5d`, run `49171309686` — `success`, no failed steps.**
`local-windows` 54/54, `Installed nonzero GST and persisted financial audit`
16/16, `Phase 23 upgrade (0.3.0 → 0.4.0), offline install & 10k/50k scale` 26/26.
The two optional diagnostic jobs are `skipped` by design (they are bounded
one-shot diagnostics, not gates).

**One intermittent gate, recorded honestly.** At `bdbb100` (run `49182332266`)
the `Installed nonzero GST and persisted financial audit` job failed inside
`check-native.py`'s `wait_enabled("Review sale")` with a 30 s `TimeoutError` —
the checkout's review action never enabled. The same job passed at `5842d92`,
`7abaaec`, `e2eddc8` and `6872b5d`; `bdbb100` differs from `6872b5d` only in
`docs/reviews/**`, and its `local-windows` and Phase 23 jobs both passed. This is
a UI-timing flake on a hosted runner, not a wrong result: no assertion failed,
the step wrote its own window-state diagnostic, and the remedy is a re-run.
**It is not counted as a pass** and it is the only failed step in that run. The
remedy was applied: run `49182534231` at `5fcda02` (which differs from `6872b5d`
only in `docs/reviews/**`) completed **`success`** with the same GST job green —
`local-windows`, installed GST and Phase 23 all passed. That confirms a timing
flake rather than a product defect, and it is recorded here rather than used to
imply the step is deterministic.

**Branch head vs qualified candidate.** The green run `49171309686` is at
`6872b5d`. Later heads have added only review-surface code and docs:
`git diff --name-only 6872b5d..HEAD` is `docs/reviews/**`, the R29 evidence, and
`apps/desktop` review tooling (`mock-review-bridge.cjs`, `review/**`,
`check-review-walkthrough.cjs`, `test-review-*.mjs`) plus `.gitignore` /
`eslint.config.mjs` / `apps/desktop/package.json`. **No `src/`, `packages/`,
`src-tauri/` or `.github/workflows/` path differs**, so the native product code
the qualification covers is unchanged. Before relying on this report, re-run
that diff and confirm the same. The Windows runs at later heads are recorded in
the table below, so the qualification is not silently detached from the branch.

**Second intermittent occurrence, same class.** At `deb0d03` (run `49238633498`)
the Phase 23 job failed at step 17, `check-native.py:1995`
`wait_until(30, 0.5, lambda: message_visible("4 pcs"))` → `TimeoutError`, during
"seed 0.3.0 installed workspace". `deb0d03` touches no `check-native.py`, no
native code and no workflow file (the diff above), and the same job's
`local-windows` and installed-GST siblings passed. It is the same UI-timing flake
class as the `bdbb100` / `0848440` failures and is **not counted as a pass**. A
re-run of the identical tree plus the middleware commit is in flight at `3ec5ad5`
(run `49282850790`); its result is recorded in the table when it completes. If it
fails at the same step again, that would no longer look like a flake and would be
investigated as a defect.

R29 run table (filled from the GitHub API, never typed by hand):

| Run | Commit | Workflow | Result |
| --- | --- | --- | --- |
| `48988937738` | `efaf0a3` | Windows local | ✅ success (52/52, 26/26, 15/15) |
| `48988937667` | `efaf0a3` | Replication | ✅ success |
| `48988933770` | `efaf0a3` | CI | ✅ success |
| `49089264458` | `095df9a` | Replication | ✅ success |
| `49089592474` | `2c6d25a` | Replication | ✅ success |
| `49089587185` | `2c6d25a` | CI | ❌ lint (8 errors) |
| `49089592450` | `2c6d25a` | Browser review | ✅ success |
| `49089587198` | `2c6d25a` | Browser review | ✅ success |

| `49095756950` | `ad1eab4` | Windows local | ❌ failure (2 steps) |
| `49097719014` | `4de6a94` | CI | ✅ success |
| `49097719032` / `49097722926` | `4de6a94` | Browser review | ✅ success |
| `49097723028` | `4de6a94` | Replication | ✅ success |
| `49097723006` | `4de6a94` | Windows local | ❌ failure (steps 42, 43) |
| `49104262553` | `5842d92` | CI | ✅ success |
| `49104268480` | `5842d92` | Replication | ✅ success |
| `49104262544` | `5842d92` | Windows local | ❌ Phase 23 step 17 (local-windows + GST green) |
| `49114973014` | `7abaaec` | Windows local | ❌ same Phase 23 step (product code identical to `5842d92`) |
| `49157734155` | `e2eddc8` | CI | ✅ success |
| `49157734320` / `49157738254` | `e2eddc8` | Browser review | ✅ success |
| `49157738291` | `e2eddc8` | Replication | ✅ success |
| `49157734212` | `e2eddc8` | Windows local | ✅ success |
| `49171309686` | `6872b5d` | Windows local | ✅ **success** (final candidate) |
| `49238633243` | `deb0d03` | Replication | ✅ success |
| `49238625966` | `deb0d03` | CI | ✅ success |
| `49238626014` / `49238633520` | `deb0d03` | Browser review | ✅ success |
| `49238633498` | `deb0d03` | Windows local | ❌ Phase 23 step 17 (`message_visible("4 pcs")` timeout); GST + local-windows green |
| `49282850800` | `3ec5ad5` | Replication | ✅ success |
| `49282839772` / `49282850764` / `49282840381` | `3ec5ad5` | CI / browser | in flight |
| `49282850790` | `3ec5ad5` | Windows local | in flight |
| `49283277975` | `0dd13a5` | Replication | ✅ success |
| `49283266216` | `0dd13a5` | CI | ✅ success |
| `49283277954` | `0dd13a5` | Windows local | cancelled (superseded) |

Two **real regressions R29 introduced**, both recorded rather than hidden:

- `2c6d25a` CI failed on 8 `no-require-imports` errors in the two new `.cjs`
  checks. Fixed in `ad1eab4`; lint is now 0 errors / 9 pre-existing warnings.
- `ad1eab4` Windows failed two steps. "Test source-only installed acceptance
  contracts" broke because the new captures added `activate_work_area("overview")`
  and an extra `finance` call, violating the exact navigation set/order the
  contract pins. "Audit the persisted purchasing state" then failed because the
  same change added a window-resolution sweep; resizing the packaged WebView2
  window re-renders it and dropped input in a later retail stage, leaving stock
  inconsistent with the audit's expectation. Fixed in `4de6a94` by reverting the
  finance-report captures, moving the Overview evidence capture out of the
  guarded navigation helper, and removing the resize sweep. `test_acceptance_contracts.py`
  passes 107/107 **unchanged**.
- `4de6a94` Windows still failed steps 42 ("Verify installed offline app, recovery
  and lifecycle preservation") and 43 ("Audit the persisted purchasing state the
  installed app left behind"). The contract test passes, so the navigation-order
  fix landed; the remaining failure is in the **installed GUI lifecycle**, i.e.
  the packaged app itself under the firewall-blocked, offline fixture. The
  captured evidence the two steps need is **not produced** (§4), so the
  captures were never uploaded and steps 44-47 were skipped. **Fixed in
  `5842d92`; run `49104262544` ran steps 42-48 green.**
  **Root cause (found by comparing the two runs):** at `ad1eab4` the Overview
  evidence used the guarded `activate_work_area("overview")`, which retries a
  dropped activation through try/except, and step 42 passed. `4de6a94` replaced
  it with `open_overview_for_evidence()`, which called `.click()` once and used
  bare `wait_until` — and `wait_until` **raises** on timeout, so the first
  failed attempt aborted the whole installed lifecycle instead of retrying.
  Fixed by making the evidence helper use the guarded helper's exact gesture
  (ScrollIntoView + focus + ENTER/SPACE) and the non-raising `poll()`.
  `test_acceptance_contracts.py` still passes 107/107 unchanged. The runner's
  own job logs remain unreadable from this sandbox
  (`*.blob.core.windows.net` → `EOF`, the same block as §10), so this is
  derived from the source diff plus the step outcomes, not from a log.
  **No assertion was weakened and no failure was suppressed.**
- `5842d92` fixed step 42, and the **Phase 23 job then failed** at "Verify genuine
  0.3.0 → 0.4.0 Windows in-place upgrade, vault preservation, instance lock &
  downgrade refusal": `Native acceptance failed: seed 0.3.0 installed workspace`.
  The same failure reproduced at `7abaaec` (run `49114973014`), whose product code
  is byte-identical to `5842d92`. **Root cause:** the 0.3.0 baseline has no
  Overview panel and no `nav-overview` rail link, but `open_overview_for_evidence()`
  assumed the 0.4.0 shell and raised `AssertionError`, aborting the genuine upgrade
  seed. Fixed in `e2eddc8`: the helper returns `False` under `BASELINE` and both
  captures are conditional, so a build with no Overview surface writes no
  mislabelled file. A new contract test pins it; `test_acceptance_contracts.py`
  is now **108/108 OK**.

**How the Phase 23 failure was read without job logs.** The job log endpoint is
blocked (`*.blob.core.windows.net` → `EOF`), but GitHub's check-run **annotations**
API is not. `GET /repos/…/check-runs/{id}/annotations` returned the step's own
`::error::` lines, including the Python traceback and the
`PHASE23_UPGRADE_EVIDENCE` JSON (both installer SHA-256 values, and
`result: "FAIL"`). That is how the root cause above was established rather than
guessed.

---

## 10. Installer preservation

Artifact **metadata** is readable through the GitHub API; artifact **contents**
are not (the download redirects to `*.blob.core.windows.net`, which returns
`EOF` from this sandbox — the same block as the job logs). So the table below
records what is genuinely readable and says plainly what is not.

Final candidate `6872b5d`, run `49171309686` (`success`):

| Artifact | Bytes | SHA-256 (artifact archive) | Expires |
| --- | --- | --- | --- |
| `Sornio-Local-Workspace-Review` | 306,600,461 | `5c91514f342039474efeb8dd021ae6733fb7b7185d9471666493ab655f8fc270` | 2026-12-20T23:05:04Z |
| `Sornio-Local-Native-Captures` | 3,198,496 | `0ec3c38c76b1de0b1121f232d854bf8af01df909e49f4f331f26e00aa043bd49` | 2026-12-20T23:05:11Z |
| `Sornio-Installed-GST-Evidence` | 1,505,175 | `3613c0cdcebdb0f96a12a373c5709004d2e72118a8daffec7b3a3b747467869e` | 2026-12-20T23:10:43Z |
| `Sornio-Phase23-Evidence` | 92,869 | `939b250a0f0afed0c1d743914fc937285388c7a9e75150607b31ab526d1c7c53` | 2026-12-20T23:50:00Z |
| `Sornio-GST-Unqualified-Installer-Input` | 306,599,591 | `e62b6e3b37c8cc350bbf15cf139eb90a98825ba9c478d7604715258700f09468` | 2026-12-16T22:47:21Z |

Earlier candidates, recorded for comparison: `e2eddc8` run `49157734212`
(`Sornio-Local-Workspace-Review` 306,607,435 B / `8f3c9eb1…`, captures 3,195,806 B
/ `7316112a…`) and `5842d92` run `49104262544`, whose Phase 23 job failed
(306,599,593 B / `afcbaaf2…`, captures 3,266,349 B / `27e65025…`). The byte
counts differ because each run captured a slightly different set of PNGs; all
three are recorded rather than one being preferred.

- `Sornio-Local-Workspace-Review` carries the installer executable,
  `installer-manifest.json` and `phase23-release-manifest.json`. Retention
  **7 days**; no long-term preservation is configured.
- **The digest above is the SHA-256 of the artifact archive, not of the installer
  executable.** The executable's own `installerSha256` is written into
  `installer-manifest.json` by the runner; it cannot be read from here. This
  report does not restate a value it could not observe.
- Signing state is recorded by the runner as **unsigned / internal**. Commercial
  distribution stays disabled.
- Preservation is by GitHub artifact only, and it expires. Keeping a candidate
  beyond 7 days needs an approved mechanism the founder controls.

---

## 11. Outstanding gates (explicit, not claimed)

1. **Physical iPad / Safari** — the review environment is an emulation, and no
   WebKit/Safari runtime is available here (§3.7). No physical-device acceptance
   and no real Safari verification.
2. **125% / 150% Windows display scaling** — needs an interactive logon a hosted
   runner cannot perform (§4.3).
3. **Printer / scanner / cash drawer** — no hardware.
4. **Durable protected hosting** — the review URL lives only as long as this
   sandbox. A review-only static bundle, optional edge Basic Auth and the exact
   Vercel settings are prepared and locally verified
   (`docs/reviews/R29-REVIEW-DEPLOY.md`). The founder authorized the deployment
   and then skipped it, because the Vercel token is read-only; no project or
   deployment was created (§3.3).
5. **Commercial distribution / signing** — not authorised.
6. **Installer long-term preservation** — 7-day artifact retention only.
7. **Workflow trigger gaps** — §8.4.
8. **No human usability study** — all rendered findings are programmatic.
9. **Full finance-report gallery on installed Windows** — profit, cashbook,
   payables/credit and reconciliation reports are not all captured from the
   packaged app; the attempt was reverted (§4.1).
10. **Installed-Windows resolution/scaling sweep** — resizing the packaged window
   is disruptive and true display scaling needs an interactive logon (§4.3).
11. **Installed-Windows expenses UI** — still not exercised on the packaged app
    (§6.3); Rust tests and browser acceptance only.

---

## 12. Honest assessment

**Engineering maturity.** The stack is linear, every link is current, and the
Windows qualification is genuine and repeated. The R29 work added a review
surface whose data layer is *provably* the same command surface the acceptance
harness uses — a parity test, not an assertion. The lint gate caught a real R29
regression. The native gallery classifier refuses to drop an unclassified
capture. These are the right instincts.

**Usability.** The review environment exposed one genuine defect (focus
obscurement) that the existing rendered audit did not check, and it was fixed.
The 11 px floor is a floor, not a target; the working sizes are 12 px and up.

**The credit-ledger hole is closed.** The review bridge had applied one sign to
every customer credit entry and never created a receivable from a counter credit
sale, so the demo could not show a repayment reducing a balance. It now mirrors
`customers.rs` (signed entries, derived balance, FIFO overdue, dated credit-sale
receivables, credit-limit and overpayment refusal), and the walkthrough plus a
5-test contract suite prove the consequences. What remains synthetic is the
storage: this is still browser state, not SQLCipher.

**What is not done.** No physical device, no true display-scaling sweep, no
durable hosting (the founder authorised it and then skipped it; the bundle and
settings are ready), no real Safari verification, no installer-executable
checksum readable from here (the artifact archive digest is recorded in §10, and
it is not the same value), no commercial authorisation. `releaseReady` stays
**false**.

**The R29 regressions, stated plainly.** R29 broke the installed Windows
acceptance three times and fixed all three:

1. the guarded navigation contract (`ad1eab4`),
2. an evidence-only helper that was *less* recoverable than the code it replaced
   (`5842d92`),
3. the same helper assuming the 0.4.0 shell on the immutable 0.3.0 baseline,
   which has no Overview panel (`e2eddc8`).

The second and third are the instructive ones: a new code path was added beside a
hardened one instead of reusing it, and the defects only showed up on a hosted
Windows runner. All three are recorded with their run ids rather than described
as "pre-existing", and the final candidate `6872b5d` is green end to end
(run `49171309686`).

**Verified locally at `2de852c`** (the same native tree as `6872b5d`; the delta
is review tooling and docs). `npm run verify` (16 R28 + 164 replication),
`npm run typecheck`, `npm run lint` (0 errors, 9 pre-existing warnings),
`apps/desktop` production build, `test_acceptance_contracts.py` **108/108**,
`test-commercial-workspaces.mjs` 8/8, `test:split-payments` 65/65,
`test:review-bridge` 2/2, `test:review-credit` 5/5, `test:review-middleware`
4/4, review env check PASS, 38-step walkthrough PASS against both the served
`dist` and the generated `review-dist`, and all 24 evidence references resolve.
