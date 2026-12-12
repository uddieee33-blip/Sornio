# Sornio R28.5 — operational product experience: delivery report

**Disposition:** R28.5 has implemented and verified desktop usability work on top
of the R28.4.9 candidate, and **the installed-Windows qualification covers the
R28.5 code directly and repeatedly**. Run `48947205144` at the R28.4.9 candidate
`5b47e90` completed `success` with all three release gates green; run
`48960400783` at head `aeeb346` and run `48976155846` at head `8f966f9` — both
containing the R28.5 code commit — **each completed `success` with all three
gates green** (`local-windows` 52/52, Phase 23 upgrade/offline/scale 26/26,
installed nonzero GST 15/15; zero non-success, non-skipped steps). R28.5 is
published as a separate draft continuation.

This is **not** a release approval: do not merge to `main`, distribute an
installer, or describe the product as pilot-ready without founder authorization.
No installer checksum is quoted (the artifact host is unreachable from this
sandbox) and no founder commercial-distribution authorization is recorded.

**Branch:** `arena/11e110cf-sornio`
**Base:** `arena/bd9a9649-sornio` (via PR #230's base); branch note base
`6f655490c2d41aeb4e361d4e6ddccf94824c20b9` of `main`.
**R28.4.9 candidate:** `5b47e900a411373f9e440d03b7ab438f1d0c2596` (PR #230, draft).
**R28.5 code commit:** `f07fcfe` — "R28.5: readable type floor, disclosed
discounts, denser finance/settings".
**Head:** see `git log origin/arena/11e110cf-sornio -1`; this report does not
name a final head, because record commits after the qualification run are
expected. Lineage: `f07fcfe` (R28.5 code) → `34e2869` (finance strip no-wrap) →
record commits → **`aeeb346`, one of the two heads the green Windows runs
tested** → further record/trigger commits. **Every commit after `aeeb346`
changes only `docs/reviews/R28-5-DELIVERY.md` and `.github/workflows/*.yml`** —
check with `git diff --stat aeeb346..HEAD`. So the native binaries the
qualification runs exercised are exactly the R28.5 binaries.
**PR:** [`#231`](https://github.com/uddieee33-blip/Sornio/pull/231) — draft,
open, mergeable, `arena/11e110cf-sornio` → `codex/r28-4-8-qualification`
(stacked on the R28.4.9 candidate so the diff is R28.5 only). Published after
the native prerequisites passed.

---

## 1. Native qualification (authoritative gate)

Run [`48947205144`](https://github.com/uddieee33-blip/Sornio/actions/runs/48947205144)
at candidate `5b47e90`.

| Job | Result | Notes |
|---|---|---|
| `local-windows` | **PASS — 52/52 steps** (verified from the run's job record) | Encrypted storage (release + debug profiles), Windows vault and restart, independent installer build, Authenticode fail-closed contract, signing manifest, installer identity staging, native accessibility tooling, ciphertext-preservation helper, Windows artifact evidence contract, synthetic scale fixture, read-only 0.3.0 audit bridge, schema-23 auditor, purchasing audit on a disposable SQLCipher workspace, independent synthetic GST expected values, native scale + damaged-return recovery, OS Save/Open dialog driver, native accessibility focus + button invocation, wrong-password refusal, installer identity chain, native-check argument forwarding, installed offline app + recovery + lifecycle preservation, persisted purchasing audit, native screenshots + checksum + lifecycle evidence, engineering installer upload, native screenshot upload. |
| `Installed nonzero GST and persisted financial audit` | **PASS — 15/15 steps** | Installed-app GST reconciliation and persisted financial audit. |
| `Phase 23 upgrade (0.3.0 -> 0.4.0), offline install & 10k/50k scale` | **PASS — 26/26 steps** | Baseline 0.3.0 source checkout, reproducible 0.3.0 installer build + verify, read-only overlay, baseline audit bridge, native audit bridge + release benchmark build, **genuine 0.3.0 → 0.4.0 Windows in-place upgrade with vault preservation, instance lock and downgrade refusal**, **offline install + WebView2 runtime behaviour**, **10,000-product / 50,000-invoice SQLCipher workload**, evidence upload. |
| CI / dependency audit / lint-types-build / historical SQLCipher | **PASS** | `actions/checkout` pinned; historical SQLCipher 4.6.1 → 4.20.0 compatibility job passed. |
| macOS | not run for R28.5 | Not used as native evidence; no macOS claim is made here. |
| Workspace browser review `48956456586` / `48960395868` | **PASS** | Rendered/bridge checks against synthetic IPC. Explicitly **not** native evidence. |
| Real PostgreSQL concurrency `48962750980` | **PASS** | Fresh run at the R28.5 head `d213699`, triggered by draft PR #231 (see the trigger-gap note below). Also previously green at `48564215286` (`10d84b9c`, lineage base). |

**This is the first run of the R28.4.9 fix** ("bind Phase 23 upgrade script
arguments by name"). The prior run `48781799721` failed on exactly this Phase 23
job; run `48947205144` is green end to end, including the previously failing
step 17 (the genuine 0.3.0 → 0.4.0 upgrade). All three release gates named by
`scripts/render-windows-qualification.py` — `local-windows`, the installed GST
audit, and the Phase 23 upgrade/offline/scale job — are **Passed**.

### Installer artifact identity

The run produces an engineering installer and records its checksum in the
`Sornio-Local-Workspace-Review` artifact (step 44 verifies "native screenshots,
installer checksum and lifecycle evidence"). **No checksum or byte count is
quoted in this report**: the artifact and job logs live on
`*.blob.core.windows.net`, which this sandbox cannot reach (both
`gh run download` and the job-log API return `EOF`). Quoting a value that was
not read would be fabrication. The identity is verifiable from the run's own
evidence artifact by anyone whose network can reach it.

### The stacked-PR Windows trigger gap (found and closed this round)

`.github/workflows/windows-local.yml` filters `pull_request` by **base** branch.
PR #231 is stacked on `codex/r28-4-8-qualification`, and `codex/*` was absent
from that list — so the draft produced **no Windows result at all**, silently.
That is the same class of gap the existing base entries were added to close, and
it would have left R28.5 without native evidence even though every other check
was green. `codex/*` is now listed with the reasoning recorded in the workflow
comment. The change broadens trigger coverage only: no assertion, signing
requirement or evidence path was weakened or bypassed. With it in place the PR
triggered `48960400783`.

`replication-postgres.yml` had the same defect and no `push` trigger at all, so
a stacked draft on a `codex/*` base could never produce a replication result
even when it changed replication paths; `codex/*` was added there too. That
workflow lists its own file under `paths`, so editing it made PR #231 match and
the run fired — [`48962750980`](https://github.com/uddieee33-blip/Sornio/actions/runs/48962750980)
**completed `success`** at head `d213699`, giving the R28.5 head fresh
replication evidence rather than a carried-forward one.

`workspace-browser.yml` is the third: its `pull_request` base filter also lacked
`codex/*`, so a stacked draft that changed `apps/desktop/**` would silently
produce no browser-suite result. `codex/*` was added there as well, because the
browser acceptance suite (including the modified `check-checkout.cjs`) is one of
the qualification gates.

Other workflows carry the same base-filter shape and, for `android-review`,
`mobile` and `macos-desktop`, no `push` trigger at all — so they share the
defect. They are **not** changed here: R28.5 is a Windows desktop presentation
change, and none of the three is a gate this report claims (the report
explicitly makes no macOS claim). `r17-historical-sqlcipher` and
`r17-native-verify` have the same filter but *do* have an `arena/*` push trigger,
so they are reached when their paths change. Recorded as a known inconsistency
for a future hardening pass rather than silently ignored.

---

## 2. R28.5 implemented improvements

All changes are presentation-only. No Rust authority, integer-paise arithmetic,
transaction atomicity, idempotency, SQLCipher encryption, audit append-only
log, RBAC, stock consistency, GST snapshot, credit limit, offline-first or
backup-compatibility behaviour was changed.

### 2.1 Readable type floor (all desktop workspaces)

- Every `font-size` declaration across the desktop CSS is now **≥ 11px**; the
  previous floor was 9–10px in chrome (rail labels, topbar, chips, eyebrows,
  review labels, status copy, hints).
- `--text-3xs` = 11px, `--text-2xs` = 12px. Working content (hints, notes,
  status, table cells) sits at 12px.
- New `scripts/verify-type-floor.mjs`, wired as `verify:type-floor` into the
  `verify` chain. It fails on any CSS `font-size` below 11px, a `--text-3xs`
  below 11px, a `--text-2xs` below 12px, or a missing floor block in
  `quiet-precision.css`.

Measured (1365×1000): minimum type rose from 10px → 11px on overview, stock and
settings; sub-12px text counts fell (overview 20 → 9, settings 20 → 8,
operations 3 → 0).

### 2.2 Counter: discount progressive disclosure

- The optional discount form is **collapsed by default**. One quiet
  "Add discount" action reveals it; "Apply discount" and "Cancel" act on it.
- It resets/collapses on sale release, `emptyBill`, and after apply.
- `native_gst_scenario.py` opens the disclosure before `select_discount_type()`;
  `check-checkout.cjs` asserts collapsed → open → cancel;
  `test-commercial-workspaces.mjs` pins the contract.
- Counter panel height at 1365×1000: **1091 → 782** (was 1091; the discount
  fieldset is now disclosed on request).

### 2.3 Finance: one tab strip instead of nine boxed buttons

- Nine reports were nine equal boxed buttons that wrapped "Export" onto a
  second row (tab strip 976×92). They are now one underline tab strip:
  `role="tablist"`, `aria-selected`, roving `tabIndex`, arrow/Home/End keys
  retained, selected state = accent underline + weight + colour.
- All nine labels on one 38px row; the report panel starts at a stable y.
- The strip is a real no-wrap flex row (`display:flex; flex-wrap:nowrap;
  overflow-x:auto`). At 1024×768 the labels stay on one row and the strip
  scrolls horizontally (scrollWidth 758 vs clientWidth 710, document overflow
  0) instead of wrapping to a second row and moving the report panel. Verified
  with the Assamese catalogue, whose labels are the longest
  (`লাভ আৰু লোকচান`, `দেনা আৰু ধাৰ`); a regression test pins the no-wrap rule.
- Deleted the stale `.finance-tabs button.selected{background:var(--accent)}`
  rule, which out-specified the strip and produced **dark text on dark green at
  2.22:1**. Finance is now clean in the rendered audit.

### 2.4 Settings: no empty categories, derived selection

- A category whose panel does not render no longer renders a heading either.
  `hasVisibleSettingsCategory()` hides "Billing and taxes" until a shop profile
  exists, and hides language/devices/staff/backup/advanced until a draft is
  saved. Nothing is deleted; a category reappears when its panel is available.
- The rendered category is **derived state** (`effectiveSettingsCategory`), so
  a selection that becomes unreachable reads as the full list rather than a
  hidden panel. This removed a `setState`-inside-effect lint error and a
  `useMemo` dependency warning.
- The redundant "SORNIO FOR WINDOWS" eyebrow above the page heading was removed
  (the heading leads); its now-unused locale key was deleted from `en.json` and
  `as.json`.

### 2.5 Shell

- `.rail`, `.topbar`, `.heading`, `.status-panel` audited: minimum 11px, no
  contrast failure, no horizontal overflow.
- 25 real-keyboard Tab samples: **0 without an outline or shadow**.

---

## 3. Skills: verified, installed, applied

Full record: [`R28-5-SKILLS.md`](R28-5-SKILLS.md).

| Skill | Upstream (verified revision) | Installed |
|---|---|---|
| UI/UX Pro Max | `nextlevelbuilder/ui-ux-pro-max-skill` @ `ad81b313` | `.claude/skills/ui-ux-pro-max/` |
| React best practices | `vercel-labs/agent-skills` @ `5a37a632` | `.claude/skills/react-best-practices/` |
| Web design guidelines | `vercel-labs/agent-skills` @ `5a37a632` | `.claude/skills/web-design-guidelines/` |
| Frontend design | `anthropics/skills` @ `c82f95bc` | `.claude/skills/frontend-design/` |
| Webapp testing | `anthropics/skills` @ `c82f95bc` | `.claude/skills/webapp-testing/` |

Applied: UI/UX Pro Max accessibility/navigation/empty-state rules (focus on
every control, active state by colour + underline, empty state = message +
action); frontend-design restraint rules (no new decoration, no new ambient
motion, structural numbering only for real sequences); React best practices
(derived state instead of effect-corrected state).

**Unavailable, with fallbacks:** no verified upstream accessibility/keyboard
skill and no verified desktop-usability skill could be found; the fallbacks are
the repository's own `verify-appearance.mjs` token contrast checks, the rendered
focus audit, and the existing Windows UIA/native accessibility contracts.
Rendered visual inspection was programmatic (no vision in this session), which
is stated as a limit, not a pass.

---

## 4. Rendered evidence

- `docs/reviews/r28-5-evidence/rendered-audit-before.json` and
  `rendered-audit-after.json` — programmatic audit at 1365×1000 and 1024×768
  across overview, stock, customers, suppliers, operations, finance, settings
  and counter, plus shell chrome and a real-keyboard Tab focus audit.
- `docs/reviews/r28-5-evidence/before/` and `after/` — 45 screenshots per cycle.
- `docs/reviews/r28-5-evidence/index.html` — before/after gallery with the
  measured table.
- `apps/desktop/audit-rendered.mjs` — the reusable audit.

**These are browser renders against `mock-review-bridge.cjs` (synthetic data).
They are not installed-Windows captures and prove nothing about SQLCipher,
native permissions, persisted accounting or durability.**

A tab sweep of all nine finance reports at 1365×1000 (overview, profit, expenses,
cashbook, inventory value, parties, reconciliation, GST, export) found no
document overflow, no element past the viewport and a minimum computed type of
11–12px on every tab. Expenses/cashbook (1683/1178px) and Reports are reached
from this strip; returns/refunds are reached from Payments & closing, which the
area audit covers.

| Workspace (1365×1000) | min type before → after | panel height before → after |
|---|---|---|
| overview | 10 → 11 | 1470 → 1491 |
| stock | 10 → 11 | 1069 → 1069 |
| customers | 12 → 12 | 452 → 452 |
| suppliers | 12 → 12 | 491 → 491 |
| operations | 11 → 12 | 1831 → 1853 |
| finance | 12 → 12 | 1287 → 1218 |
| settings | 10 → 11 | 4815 → 4779 |
| counter | 11 → 11 | 1091 → 782 |

---

## 5. Verification results (this environment)

| Check | Result |
|---|---|
| `npm run typecheck` (typescript 6.0.3) | **PASS** — no type errors |
| `npm run lint` | **PASS** — 0 errors, 9 warnings (pre-existing unused-import warnings) |
| `npm run build` | **PASS** |
| `node --test apps/desktop/test-commercial-workspaces.mjs` | **PASS 8/8** |
| `apps/desktop npm run test:split-payments` | **PASS 65/65** |
| `verify:type-floor`, `verify:quiet-precision`, `verify:appearance`, `verify:motion`, `verify:desktop-contract`, `verify:r28`, `verify:desktop-i18n`, `verify:desktop-copy` | **PASS** |
| `check-ui.cjs`, `check-r28-workspace.cjs`, `check-focus.cjs` (mocked IPC) | **PASS** |
| CI at `34e2869` (`48956456617`) and at every later head through `8f966f9` (`48960395888` at `aeeb346`, `48974904201` at `1d6e89f`, `48976152514` at `8f966f9`) | **PASS** — lint/types/build, dependency audit, historical SQLCipher. |
| Browser run `48956456586` at `34e2869` | **PASS** — Rust regressions, native fixtures, browser acceptance incl. `check-checkout.cjs` |
| **Windows runs `48960400783` at `aeeb346` and `48976155846` at `8f966f9`** | **PASS — all three release gates, both runs** (§9.1) |
| Replication PostgreSQL `48962750980` at `d213699`, `48975513559` at `7a22395`, `48976155860` at `8f966f9` | **PASS** — real PostgreSQL concurrency at each head |
| `check-finance.cjs` | **FAIL — pre-existing**, reproduced identically on the stashed baseline at the same line (waits for `Monthly electricity bill · Ref EB-101`). Not caused by R28.5. |
| `check-checkout.cjs` | **FAIL — pre-existing**, reproduced identically on the stashed baseline (waits for `Cash recorded: ₹55.79`). Not caused by R28.5. |
| `check-authorization.cjs`, `check-customers.cjs`, `check-suppliers.cjs` | **FAIL — pre-existing**, reproduced identically on the stashed baseline. Not caused by R28.5. |
| Rust tests | **NOT RUN** — no Rust toolchain in this sandbox. No Rust code was changed. |
| Negative-control probes on the two new guards | **Both fire.** Injecting `font-size: 9px` into `style.css` makes `verify:type-floor` exit 1 naming the offender; deleting `display:flex; flex-wrap:nowrap` from `.finance-tabs` makes `test-commercial-workspaces.mjs` fail 1/8 (7/8 pass). Both files were restored and re-verified clean afterwards, so neither guard is vacuous. |

Performance: no new renders, subscriptions or native calls were added. The
settings readiness list is a small array filter computed per render; the finance
tab strip is the same number of buttons in a different layout. Build output is
unchanged in character (js ≈ 866 kB).

---

## 6. Accessibility findings

- **Positive:** 25 real-keyboard Tab stops, 0 without a visible outline or
  shadow; shell and workspace contrast clean; finance's 2.22:1 selected-tab
  defect found and fixed.
- **Remaining:** no automated screen-reader test, no human accessibility audit,
  and no vision-based visual inspection were performed. The audit measures
  computed style, not perceived readability. Assamese/Hindi/Punjabi catalogues
  are partial and unvalidated by a fluent reviewer.
- Owner/staff visibility still depends on native role enforcement; the mock
  bridge is never used to infer authorization.

---

## 7. Remaining defects / open work

1. ~~Phase 23 qualification job unfinished~~ — **resolved**: run `48947205144`
   completed `success` with all three release gates passed, and the R28.5-commit
   run `48960400783` repeated that result.
2. ~~No Windows run of the R28.5 commit~~ — **resolved**: `48960400783` at head
   `aeeb346` and `48976155846` at head `8f966f9` (both contain the R28.5 code)
   each completed `success`, all three gates.
3. ~~A stacked draft on a `codex/*` base silently produced no Windows or
   replication result~~ — **resolved**: `codex/*` added to the `pull_request`
   base filters of `windows-local.yml`, `replication-postgres.yml` and
   `workspace-browser.yml`.
4. Settings "all" view is still ~4.8k px tall. The native suite reads controls
   across every category immediately after `activate_work_area("settings")`, so
   the default cannot be changed to a single category without changing the
   native harness. Left as-is rather than risking the qualification gate.
5. `check-finance.cjs`, `check-checkout.cjs`, `check-authorization.cjs`,
   `check-customers.cjs`, `check-suppliers.cjs` fail in this sandbox for
   pre-existing environmental reasons (verified against the stashed baseline).
6. No vision-based rendered review; no human usability study. The rendered
   findings are programmatic measurements, not a fluent-reader judgement of the
   Assamese/Hindi/Punjabi catalogues.
7. Record commits after `aeeb346` are Markdown/workflow text only (see the
   `git diff --stat aeeb346..HEAD` invariant above), so they cannot change the
   native result. Two heads have now been run green (`aeeb346`, `8f966f9`); any
   later record commit is covered by that invariant rather than by its own run,
   and this report does not claim a run it does not name.
8. `android-review.yml`, `mobile.yml` and `macos-desktop.yml` still lack
   `codex/*` and have no `push` trigger, so a stacked draft on a `codex/*` base
   would silently produce no result from them either. Out of scope for a Windows
   desktop presentation change and not a gate this report claims; recorded for a
   future hardening pass.

---

## 8. Honest release readiness

**Qualified, not released.** `releaseReady` remains false. The installed-Windows
qualification gate passes in full both at the R28.4.9 candidate (run
`48947205144`) and at the R28.5 code (runs `48960400783` at `aeeb346` and
`48976155846` at `8f966f9`). That is
not a release approval:

- No installer checksum is quoted here — the artifact host is unreachable from
  this sandbox, and quoting an unread value would be fabrication.
- No founder commercial-distribution authorization is recorded.
- The R28.5 changes are presentation-only, and the Windows qualification now
  covers them directly and reproducibly: runs `48960400783` (`aeeb346`) and
  `48976155846` (`8f966f9`) each completed `success` with all three release
  gates green (§9.1). Later branch commits are Markdown/workflow text only.
- The rendered evidence in §4 is browser simulation against the synthetic
  review bridge, not an installed-Windows capture.

## 9. R28.5 native re-run

Runs triggered on the R28.5 branch, in order:

| Run | Workflow | Result |
|---|---|---|
| [`48956456617`](https://github.com/uddieee33-blip/Sornio/actions/runs/48956456617) | CI | **PASS** — lint/types/build, dependency audit, historical SQLCipher 4.6.1 → 4.20.0 |
| [`48956456586`](https://github.com/uddieee33-blip/Sornio/actions/runs/48956456586) | Workspace browser review | **PASS** — rustfmt, R28.4 exact-once recovery and conflict regressions, native billing/inventory in debug and release, cashier integration fixture, synthetic native scale and damaged-return recovery, native customer-data workload, purchasing crash/acknowledgement session, npm build, **browser acceptance** (includes the modified `check-checkout.cjs` with the new discount-disclosure assertions), local desktop access UI |
| [`48953617604`](https://github.com/uddieee33-blip/Sornio/actions/runs/48953617604) | Windows local workspace | ran at head `f07fcfe` (R28.5 code commit); steps 1–20 succeeded (dependencies, type check, frontend build, Node receipt/allocation tests, encrypted storage + Windows vault + restart, overflow/debug storage) before the run was superseded |
| [`48956456623`](https://github.com/uddieee33-blip/Sornio/actions/runs/48956456623) | Windows local workspace | **cancelled** (superseded by the PR-triggered run below); its per-ref concurrency had queued it behind `48953617604` |
| [`48960400783`](https://github.com/uddieee33-blip/Sornio/actions/runs/48960400783) | Windows local workspace (triggered by draft PR #231) | **COMPLETE `success` at head `aeeb346`** — the R28.5 code commit `f07fcfe` + strip fix `34e2869` + record commits. See §9.1. |
| [`48976155846`](https://github.com/uddieee33-blip/Sornio/actions/runs/48976155846) | Windows local workspace (triggered by draft PR #231) | **COMPLETE `success` at head `8f966f9`** — same code, later record commits. See §9.1. |

The browser run passing is meaningful: it exercises the R28.5 presentation
commit against the real Rust review bridge, including the discount disclosure
contract.

### 9.1 R28.5 native result — runs `48960400783` (`aeeb346`) and `48976155846` (`8f966f9`)

**Both Windows runs completed `success`.** All three release gates named by
`scripts/render-windows-qualification.py` passed on the R28.5 code, with **zero
non-success, non-skipped steps anywhere in either run**:

| Job | `48960400783` @ `aeeb346` | `48976155846` @ `8f966f9` |
|---|---|---|
| `local-windows` | **PASS — 52/52 steps** | **PASS — 52/52 steps** |
| `Phase 23 upgrade (0.3.0 -> 0.4.0), offline install & 10k/50k scale` | **PASS — 26/26 steps** | **PASS — 26/26 steps** |
| `Installed nonzero GST and persisted financial audit` | **PASS — 15/15 steps** | **PASS — 15/15 steps** |

Step 17 — **the genuine 0.3.0 → 0.4.0 Windows in-place upgrade with vault
preservation, instance lock and downgrade refusal**, the step that failed in the
prior run `48781799721` — **passes in both runs**. Step 18 (offline install +
WebView2) and step 19 (10,000-product / 50,000-invoice SQLCipher workload) also
pass in both.

This closes the evidence gap in §8: the R28.5 commit is no longer qualified only
by proxy, and the qualification is reproducible across two heads. Both heads
contain the R28.5 code commit `f07fcfe` and the strip fix `34e2869`; every
commit after `aeeb346` is a Markdown/workflow-text change
(`git diff --stat aeeb346..HEAD` shows `docs/reviews/R28-5-DELIVERY.md` and
`.github/workflows/*.yml` only), so the native binaries under test are the R28.5
binaries in both runs.

## 10. Next step

1. Obtain founder review of the rendered before/after gallery
   (`docs/reviews/r28-5-evidence/index.html`) and the `audit-rendered.mjs`
   findings.
2. Obtain founder authorization before any merge, commercial release or pilot
   claim.
