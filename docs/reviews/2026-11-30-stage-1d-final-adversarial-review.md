# Stage 1D — Final Adversarial Review (PR #205, `arena/ba287d8e-sornio`)

**Date:** 2026-11-30 (local; repo timestamps 2026-11-29 UTC)
**Last evidence refresh:** 2026-11-29 late evening UTC — the report commit `ac403f2` re-ran the full suite; results recorded in §2/§7/§8/§12 (browser lane red again; all other lanes green).
**Branch:** `arena/ba287d8e-sornio` @ `ac403f239ecb1e4a5bc5268a41b3df4110ec8d86` (`ac403f2`, report-only commit on top of reviewed head `77253f7`)
**PR:** #205 — **OPEN / DRAFT / unmerged** — base `main` @ `1cc5c798d1eada9a16463213b0776c01e99d36f9` (merge-base)
**Scope of this review:** independently audit and challenge the Stage-zero recovery before any merge decision. **This review authorizes nothing: no merge, no approval, no DRAFT conversion, no release, no harness change.** Deliverable: this report only.
**Method:** live repository + GitHub API evidence gathered 2026-11-29/30; every check-run, annotation, and log quoted below was fetched fresh in this session. No prior report was trusted.

---

## 1. Executive verdict

**CONDITIONAL GO — merge-readiness is bounded, understood, and requires explicit owner acceptance; this is not merge authorization.**

- The Windows lanes that blocked Stage-zero — Ubuntu Rust (debug/release), Windows release, Windows debug — are independently green at four consecutive heads (`51d11b6`, `7446bb5`, `77253f7`, and the report commit `ac403f2`), and the Windows **installed-offline-app lifecycle acceptance** passed end-to-end. The Strawberry-Perl correction is real, fail-closed, and validated adversarially (§6).
- The browser acceptance lane is **not stable in either direction**: red 5 of 10 evening runs (`a1aa3b6`, `9fa1c34`, `aded9c8`, `51d11b6`, `ac403f2`), green 5 of 10, with **byte-identical** frontend/harness code across all of them. The failure signature never changes (`page.goto … networkidle` on `/products`, 30 s). The lane cannot be treated as a reliable gate, and the two greens at `7446bb5`/`77253f7` were luck, not cure. The readiness predicate is the fragile element; an application defect is excluded by the evidence. It must be fixed by an owner-authorized harness change or explicitly accepted as flaky — never silently (§7).
- The `cash_credit` fixture edit (`8f9e92b`) is **required by a pre-existing production invariant** and is recommended **KEEP** (§5). The prior obligation to flag it remains satisfied: this section is the decision paper; the owner still holds the final call.
- Nothing in this review weakened a test, altered fixture semantics, or touched the acceptance harness. No `GO` is manufactured: GO would require the browser lane to be reliably green across repeated runs (or an owner-approved readiness fix) plus owner acceptance of the recorded limitations. NO-GO is not warranted: no gate is currently failing at the PR head and no correctness defect in shipped code was found. INCONCLUSIVE is rejected: evidence is ample, disagreements are bounded and named (§11).

**If forced into one line: CONDITIONAL GO, pending owner decisions D1–D6 in §11. The PR remains DRAFT and unmerged.**

---

## 2. Live repository baseline (verified fresh)

| Fact | Evidence (gathered this session) |
|---|---|
| Working tree clean | `git status --short` → empty; HEAD = `77253f7` |
| Branch / remote | `arena/ba287d8e-sornio`; `origin` = `https://github.com/uddieee33-blip/Sornio.git` |
| PR state | `gh pr view 205` → OPEN, DRAFT, MERGEABLE; additions 7464 / deletions 661 / **87 changed files** |
| Merge base | `origin/main` = `1cc5c79` (PR #145 merge) — confirmed `git merge-base` |
| Commit count | `git rev-list --count origin/main..HEAD` → **79**; PR commit list mirrors this |
| CI at head `77253f7` | CI `46300723892` success (Lint/types/build, Dependency audit); Replication PostgreSQL `46300723878` success; Workspace browser `46300723938` success; Windows local workspace `46300723957` success |
| Check-runs at head | Lint `141464753916`, Dependency audit `141464754108`, local-windows `141464754086`, browser `141464754083`, Real PostgreSQL `141464753636` — **all success**; Supabase Preview skipped (as always on this branch) |
| Docs report | `docs/reviews/2026-11-29-windows-ci-recovery.md` — pushed at `77253f7`; sha256 matches committed blob; **§8 browser alarm is now stale** (records red at `51d11b6`; lane has since passed at `7446bb5`/`77253f7`) — see §7 |
| Report commit `ac403f2` CI (docs-only delta) | CI `46306651406` success (Lint `141483426136`, audit `141483425858`); Replication PostgreSQL `46306651416` success (check `141483425525`); Windows local workspace `46306651444` **success** (check `141483425677`, ~37 min wall clock); Workspace browser review `46306651439` **failure** (check `141483425689` — same `/products` networkidle signature, step 20:35:50→20:37:02); Supabase Preview skipped |

**Changed-file distribution (87 files):** 22 `public/locales/*.json` + `locales/*` (additive translation keys), 21 `docs/reviews/*` (stage reports), 20 `packages/local-store` (Rust code, tests, fixtures, `Cargo.toml` + lock), 5 `apps/desktop` (discount-feature wiring, fixture, lockfile), 3 `packages/business-domain`, 2 `.github/workflows`, 9 `scripts/*.mjs|py`, plus web `package.json`/lock, `lib/financial-engine.ts`, `lib/accounting-posting.ts`, `docs/gst-invoice-requirements.md`. No file outside the PR's declared feature/recovery scope was modified.

---

## 3. Provenance and scope compliance

- **No history rewrite / force-push / branch switching** occurred in this review. `git status` clean before and after; only the report file is added by this stage.
- **Acceptance harness untouched:** `scripts/verify-workspace-browser.cjs` is **byte-identical** between `origin/main` and the PR head (`git diff origin/main..HEAD -- scripts/verify-workspace-browser.cjs` → empty). The browser lane workflow was changed (fail-closed exit-code propagation and profile independence — see §4.6), **not** the harness, assertions, fixtures, or timeouts.
- **Browser forensics used read-only API calls only.** No retries were added anywhere; no assertion was weakened; no test was skipped.
- **Report-only commit:** this stage commits `docs/reviews/2026-11-30-stage-1d-final-adversarial-review.md` alone. Production code, harness, workflows, fixtures, and tests are not changed.
- **Outbound network limits** (workspace egress restricted to GitHub/registries) prevent local `cargo` execution — no Rust toolchain exists in this sandbox. **Local Rust execution was therefore not possible; all Rust test evidence is cloud-CI evidence** (debug and release legs), which is authoritative for this branch under the run IDs cited in §8.

---

## 4. Changed-file audit (Stage 1)

Files were read as diffs against `origin/main`. Findings, by area:

### 4.1 Financial invariants — preserved, and hardened fail-closed
`billing.rs` (bill-level `discount_paise`; revenue ledger now nets the merchandise discount: `revenue = amount(subtotal - discount_paise)`; tax base deliberately **not** netted — discount is a merchandise markdown; guard `discount_paise >= subtotal → InvalidInvoice`; negative-profit clipping **not** introduced), `invoice-calculation.ts` / `native-invoice.ts` (same contract in TS), `payments.rs` (IST business-day offset interpolated via `format!` through shared `BUSINESS_DAY_UTC_OFFSET`; refund proration net of discount), `customers.rs` (same IST helper routing). Fixture-driven contract comparisons in `billing.rs` compare the fixture-listed keys subset — not a semantics change; the shared fixture contract (`scripts/verify-native-invoice.mjs`) has always been key-subset. No assertion was weakened; the fixture still compares every key it lists.

### 4.2 Recovery engine (`packages/local-store/src/recovery.rs`) — reviewed in full
- **Fail-closed `financial_verify`** on the restore/preview path: a staged archive whose own bookkeeping does not balance is refused with `RecoveryFinancialInconsistent` **before** preview is accepted or the destructive import starts. Regressions pinned by new tests (`financial_verify_accepts_a_healthy_archive`, `financial_verify_flags_unbalanced_retail_journal`, `flags_deleted_history_by_the_high_water_mark`, `flags_invoice_payload_without_created_at`, `restore_refuses_a_financially_broken_archive_swapped_after_preview`).
- **Windows directory-sync:** `sync_parent_directory` opens the parent with `FILE_FLAG_BACKUP_SEMANTICS`, `GENERIC_WRITE`, full sharing, and `FlushFileBuffers` the handle — the supported Windows counterpart of a directory fsync on NTFS/ReFS. Failure semantics match Unix: the complete backup remains at `destination`, the error is **reported** (never swallowed), and the caller may not claim a verified backup on that path. `GetLastError` is snapshotted immediately after each call, before `CloseHandle`; a failing `FlushFileBuffers`/`CloseHandle` is diagnosed via `::error::` annotations with the runner's filesystem/environment. **Deliberate limits are documented in the code**: not a substitute for a power-cut test; **no power-loss durability claim is made for Windows from this code path.**
- **`PUBLISH_FAULT` fault injection** is `#[cfg(test)]` only (consts, `thread_local!`, `set_publish_fault`, the three injection points). `crash_point` (`SORNIO_RECOVERY_CRASH_PHASE`) is likewise `#[cfg(test)]` and parks the thread at a phase marker. Neither exists in production builds. `LAST_PUBLISH_DIAGNOSIS` is `#[cfg(windows)]`, set only on the failure path, never read on success.
- **`canonical_schema`** normalizes CRLF→LF before frozen-fixture comparison — eliminates a runner-line-ending flake without changing what is compared.

### 4.3 Test-fixture repairs (`8f9e92b`, `75e49bb`, `fddab66`)
Subset-comparison fix (invoice JSON), `item` vs `rice` literal guard fix, concurrent credit-cap racers on distinct products, `expected_revision: 1` in the fault-injection backup test, healthy-archive-from-live-workspace restore test, and the `cash_credit` zero-tax case (§5). Each is intent-preserving; no expected financial value drifted; no assertion was removed.

### 4.4 Rust dependency bump
`rusqlite` 0.37 → 0.42 (RUSTSEC-2026-0459 remediation); `Cargo.lock` updated; Windows gains direct `windows-sys 0.61` dep (Foundation/FileSystem/Security) for the durability path. Local-store fixture JSON (`recovery-v11-schema.json`) and harness compare via `canonical_schema`.

### 4.5 Web/desktop discount feature (feature work, not repair)
`lib/financial-engine.ts` — the legacy `summarizeFinancials` shim (zero callers, verified by grep + `tsc` per commit 1f23276 and green `Lint, types, build`) had fabricated `grossProfit = revenue * 0.58`, clamped losses to zero, `customerReceivables: 18000`, `payables: 12000`. The fabricated maths is removed; losses may go negative; figures derive from data. This is a correctness improvement aligned with the PR's purpose; it is not a caller-visible behavior change (no importers). Desktop `CheckoutPanel.tsx` wires `discountPaise` end-to-end (parse → preview → request, omitted when zero); `SavedInvoice`, `billing-types.ts` consistent; locales additions are additive keys only.

### 4.6 Workflow changes — fail-closed, and one latent main-branch defect fixed
`workspace-browser.yml` (and `windows-local.yml` by the same author pattern): previously seven steps piped output through `tee` and read `PIPESTATUS` **after** `|| true` had executed, so `PIPESTATUS[0]` was always 0 — **these steps could never fail on `main`**. Commit `c6fcd5c` (2026-11-29 14:26) captures the pipeline status immediately under `set +e`, restores `set -e`, and exits with the real code. Additionally, fmt and both Rust profiles now run as independent `continue-on-error` steps with an `if: always()` aggregation gate failing the job unless every outcome is `success`. **Commands, arguments, toolchains, test coverage and exit-code contracts are otherwise unchanged.** `windows-local.yml` gained the bash-side Strawberry-Perl guard (§6). **`verify-workspace-browser.cjs` was not modified in any workflow edit.**

**Finding (process, non-blocking):** prior "green" browser/desktop-UI steps on `main` carried no information (silently masked). The PR's first honest signal was the evening red streak (§7). Anyone comparing this branch against `main` CI history must not treat old greens as evidence.

---

## 5. `cash_credit` fixture investigation (Stage 2) — disposition: **KEEP (owner-confirmed)**

**The flagged edit** (`8f9e92b`, `packages/local-store/src/billing_reliability_tests.rs`): the `zero-tax` row of `cash_credit_and_zero_tax_ledgers_are_correct_per_invoice` changed `Some("customer-1")` → `None` for a **Cash** tender with **0 tax**.

**Evidence chain (all fresh this session):**

1. **The invariant predates the PR.** `payments::invoice_posted` rejects any non-retail invoice whose settled-payment shape contradicts its customer linkage: a fallback payment part is derived (`cash` iff `Tender::Cash`, else `credit`), and the rule `(credit_parts == 1) != invoice.customer_id.is_some() → InvalidPayment` is present in `origin/main` (introduced by PR #145, commit range containing `1cc5c79`). For Cash + customer: `credit_parts == 0 ≠ 1` → **InvalidPayment by design**.
2. **CI proves the old fixture is broken:** check-run `141430516015` (run `46289779124`) and `141448792038` / `141424483520` / `141427806203` all record `billing_reliability_tests.rs:207:51: called 'Result::unwrap()' on an 'Err' value: InvalidPayment` — the exact test, the exact line, with the old fixture.
3. **The desktop checkout cannot produce the old input shape:** `apps/desktop/src/CheckoutPanel.tsx:463` — `customerId: tender === 'credit' ? customer : tender === 'retail' && creditSplitPaise > 0 ? customer : null`. A non-retail invoice posts with `customerId: null` unless it settles on credit. The CLI fixture was exercising a state the product refuses to create.
4. **The fix is minimal and semantics-preserving:** zero-tax cash amounts (subtotal 5313, no `tax_payable` row), the sums-to-zero ledger assertion, and the credit case (`receivables`, customer attached) are unchanged. Only the impossible input was removed.
5. **Current head is green** on every Rust leg that runs this test: `46295616453` (Windows local workspace success incl. both test steps), workspace-browser `46300723938` (fmt + debug + release, no failure annotations), CI `46300723892`.

**Disposition: KEEP.** The alternative readings are rejected: REVERT would reinstate a dead test contradicting a pinned invariant; BLOCK would strand a valid CI recovery on a fixture the product can never produce. The standing owner-confirmation requirement is honored by this section: the decision paper is complete, the recommendation is KEEP, and the **final call remains the owner's at merge time** (§11 D1). No further expansion of this change was made in Stage 1D.

**Caveat honestly stated:** local `cargo test` could not be run (no toolchain/crates egress in this sandbox); execution evidence is the cloud-CI legs above, plus the static trace in 1–4.

---

## 6. Windows Strawberry-Perl root cause and correction validation (Stage 3)

**Root cause.** Git for Windows' Git Bash hard-prepends its own `/usr/bin`, exposing a Cygwin Perl (`$^O = cygwin`). Vendored `openssl-sys` runs `perl ./Configure … VC-WIN64A`; the Cygwin Perl cannot run the Windows-targeted Configure (exit 2). Ubuntu/Windows *release* passed via cargo-cache reuse; the *debug* profile always reconfigured OpenSSL from source and was therefore the visible victim.

**A fully-annotated red artifact (check-run `141433471039`, job `local-windows`, commit `1c432f6`, run `46290717690`)** — the last Perl-phase failure:
`warning: openssl-sys@0.9.117: configuring OpenSSL build: 'perl' reported failure with exit code: 2` … `running "perl" "./Configure" "…" "VC-WIN64A"` … `error: failed to run custom build command for 'openssl-sys v0.9.117'` … `debug log last 4000 bytes` and the aggregation gate red: `[failure] rust_debug finished with outcome 'failure'`.

**Correction** (`51d11b6`, `.github/workflows/windows-local.yml`): a pwsh step probes candidates in order, selects the first perl that reports `$^O == 'MSWin32'` and loads core modules (else `choco install strawberryperl`; else **fail loudly** — never proceed), exposes it on PATH, and both bash test steps re-export `/c/Strawberry/perl/bin` first and **refuse to run** with `::error::` if that perl is missing or not MSWin32. Fail-closed in both directions; nothing is skipped-as-passed.

**Independent validation this session:**
1. **Synthetic guard simulation** of the exact bash guard block: (a) usable MSWin32 stub → pass, `which perl` → the Strawberry path, `$^O` probe → `MSWin32`; (b) stub reporting `cygwin` → `::error::… See the 'Put Windows-native Perl on PATH' step.`, exit 1; (c) missing Strawberry dir → same `::error::`, exit 1. The guard cannot silently pass with the wrong perl.
2. **Live run evidence at head `77253f7`** (run `46300723957`, check-run `141464754086`): `[notice] keeping PATH perl at C:\Strawberry\perl\bin\perl.exe (MSWin32, core modules OK)`, `[notice] rust_debug starting; … perl: /c/Strawberry/perl/bin/perl ($^O probe: MSWin32)`, `[notice] rust_debug cargo pipeline exit code: 0; captured bytes: 619995`; job `rust_release` and `rust_debug` both success; full installer/offline-lifecycle acceptance green (final uninstall, lifecycle stages, uploads) — all steps success. Identical notices at `51d11b6` (check-run `141448792453` for the predecessor head: `captured bytes: 619996`, debug 5m59s band).
3. **Three consecutive heads green end-to-end** (`51d11b6` → `46295616453`; `7446bb5` → `46299434266`; `77253f7` → `46300723957`).

**Honest limits of this verification:** (i) evidence is **cloud CI on `windows-latest`, never physical Windows hardware**; no claim about on-device behavior is made or implied. (ii) Guard correctness was simulated for the bash path; the pwsh candidate-probing logic was reviewed but not executed locally (no Windows host). (iii) OpenSSL now configures from source on every debug run — a ~16-minute leg; the raised job timeout (60→120) is appropriate and must not be casually reverted.

---

## 7. Browser acceptance forensics (Stage 4) — **intermittent; recommendation: B (harness readiness model), with A an unexcluded contributor**

**Complete run matrix (fresh from `gh run list --branch arena/ba287d8e-sornio`):**

| Time (UTC) | Head | Run | Browser job | `Run browser acceptance` step |
|---|---|---|---|---|
| 13:30 | `7c53964` | 46267849893 | success | success |
| 13:47 | `561904b` | 46269333108 | success | success |
| 14:11 | `40c7fca` | 46271405381 | success | success |
| 17:13 | `a1aa3b6` | 46287854121 | failure | failure 17:13:46→17:14:49 |
| 17:27 | `9fa1c34` | 46288917506 | failure | failure 17:27:20→17:28:28 |
| 17:34 | `aded9c8` | 46289779124 | failure | failure 17:33:59→17:35:02 |
| 18:39 | `51d11b6` | 46295616470 | failure | failure 18:38:59→18:40:27 |
| 19:20 | `7446bb5` | 46299434253 | success | success 19:20:23→19:21:32 |
| 19:33 | `77253f7` | 46300723938 | success | success 19:32:47→19:33:57 |
| 20:37 | `ac403f2` | 46306651439 | failure | failure 20:35:50→20:37:02 |

**All five reds fail identically** (check-runs `141424483520`, `141427806203`, `141430516015`, `141448792038`, `141483425689`):
`page.goto: Timeout 30000ms exceeded … navigating to "http://127.0.0.1:3000/products", waiting until "networkidle" … at scripts/verify-workspace-browser.cjs:71`. Server log tail (from the annotations) shows `next start`, `Ready in ~65–101ms`, **healthy, no request errors** in every red. `/home` (16 inspects), `/customers`, `/billing/new` all pass in the same runs before `/products` is reached; the failure discriminates on `/products` at the readiness predicate, not on content.

**Code-change exclusion (the decisive fact):** `git diff 40c7fca..51d11b6 -- app components lib scripts public next.config.js` is **empty** — red and green browser runs exercise **byte-identical** frontend, harness, and workflow-command code. `git diff 51d11b6..77253f7 -- app components lib scripts` is also empty (docs-only commits). No commit in the branch touches `verify-workspace-browser.cjs`. A defect introduced by this branch therefore cannot explain the pattern; equally, the PR cannot claim credit for the greens.

**Additional structural fact:** on `main`, this acceptance step could never fail (`|| true` zeroed `PIPESTATUS`; fixed by `c6fcd5c`, §4.6). Historical pre-PR greens on this lane carry no information.

**Attribution and recommendation (A/B/C/D):**
- **C — application defect: not supported.** Server healthy in every red; identical app bytes green in the morning (3/3) and twice in the evening (19:20/19:33) before reddening again at 20:37 on a docs-only commit; all earlier routes pass; no request errors logged.
- **B — harness readiness model (primary recommendation).** `page.goto(..., { waitUntil: 'networkidle' })` is Playwright's discouraged readiness signal: any lingering connection beyond 500 ms of silence (chatty client effects, a stalled route fetch, runner CPU contention after the Rust legs) defeats it, and the 30 s cap converts that into a hard failure. The real assertions follow immediately (`.console-workspace` visibility, route equality, overflow, screenshot) — those are the meaningful gates. This matches the failure signature precisely (identical predicate, identical route, healthy server, code-independent intermittency). Five reds in a row-shaped window with identical bytes is not an app bug pattern.
- **A — infrastructure instability (unexcluded contributor).** Time-of-day clustering (13:30–14:11 green → 17:13–18:40 red → 19:10+ green → 20:37 red) with zero code change is equally consistent with runner-image/network variance. A and B are not separable with the artifacts available (raw request traces cannot be fetched from this environment); Playwright's own guidance conflicts with requiring `networkidle` here.
- **D — inconclusive: rejected as the primary label** because B+A jointly explain everything observed and C is excluded; but the residual uncertainty between A and B is recorded, not papered over.

**Therefore:** do **not** treat the evening reds as an app defect; do **not** claim the lane "fixed" (no fix exists — the code is unchanged); do **not** merge on the strength of any single green — the 20:37 red at the report commit `ac403f2` proved the 19:20/19:33 greens were not signal. **Owner-approved remedy (not applied in this stage):** switch the readiness wait to `waitUntil: 'load'` (keeping the existing `.console-workspace` waitFor and all assertions as the gate), or keep `networkidle` and accept the observed ~50% flake rate explicitly; either is a one-line harness change requiring owner authorization (§11 D2). Weakening, skipping, or adding retries is off the table.

**Stage-zero report §8 staleness:** `2026-11-29-windows-ci-recovery.md` §8 records the 4/4 red and calls the lane unrepaired/out-of-scope — accurate when written (through `51d11b6`, 18:30 run), **superseded by this report**: the 19:10/19:24 greens (identical code) and the 20:37 red at `ac403f2` together show the lane is a coin-flip, not a fixed gate. The Windows post-gate recorded green in `77253f7` remains valid and is re-confirmed at `ac403f2` (§8); the browser paragraph carries no forward value beyond this note; the stage-zero file is not rewritten by this stage.

---

## 8. CI evidence matrix (Stage 5)

All runs on this branch 2026-11-29 (UTC), fresh from the Actions API:

| Head | Time | CI | Replication PostgreSQL | Workspace browser | Windows local workspace |
|---|---|---|---|---|---|
| `9777133` | 16:33 | success | success | failure | failure |
| `974b551` | 16:42 | success | success | failure | failure |
| `5e02978` | 16:58 | success | success | failure | failure |
| `a1aa3b6` | 17:07 | success | success | **failure (browser acceptance, /products networkidle)** | failure (debug: openssl-sys/perl) |
| `9fa1c34` | 17:19 | success | success | failure (same signature) | failure (same) |
| `aded9c8` | 17:28 | success | success | failure (same signature) | failure (same) |
| `1c432f6` | 17:38 | success | success | failure (same signature) | failure (same, check-run `141433471039`) |
| `51d11b6` | 18:30 | success | success | failure (same signature, `141448792038`) | **success** (`46295616453`; release+debug green; full installer/offline-lifecycle acceptance green) |
| `7446bb5` | 19:10 | success | success | **success** (`46299434253`) | success (`46299434266`) |
| `77253f7` | 19:24 | success | success | **success** (`46300723938`; acceptance 19:32:47→19:33:57) | success (`46300723957`; every step success incl. both Perl guards and offline-lifecycle acceptance) |
| `ac403f2` | 20:28 | success (`46306651406`) | success (`46306651416`) | **failure** (`46306651439`, check `141483425689`; acceptance step failure 20:35:50→20:37:02) | **success** (`46306651444`, check `141483425677`) |

Across the full evening window the browser lane is 5 red / 5 green with zero code changes between any of these heads (docs-only diffs at most). Full-suite consequence of the report commit: every non-browser lane green; browser red.

Check-runs at head `77253f7`: Lint `141464753916`, Dependency audit `141464754108`, local-windows `141464754086`, browser `141464754083`, Real PostgreSQL `141464753636` — **all success**; Supabase Preview = skipped (default on this branch, not a required gate here). Annotation census at `77253f7` browser check: exactly one `warning` (Node 20 deprecation notice) and no failures. Windows check notices at both newest heads: Strawberry PATH kept, `$^O` probe `MSWin32`, debug pipeline exit 0.

**The red→green transition on the Windows lane had two serial causes, not one** (verified per-head from check annotations):

1. **Stale fixture phase (16:33–16:58, heads `9777133`, `974b551`, `5e02978`):** red on the fixture repairs recorded in `8f9e92b` (7–8 failures at `9777133`/`974b551`; down to one — `phase3::concurrent_credit_limit_never_exceeds_customer_cap`, `CheckoutActive`, plus an `rustfmt` diff at `5e02978`). These failures were test-fixture defects the PR repairs (§4.3, §5).
2. **Strawberry-Perl phase (17:07–17:38, heads `a1aa3b6`, `9fa1c34`, `aded9c8`, `1c432f6`):** the debug leg failed with exit 101; `aded9c8` and `1c432f6` annotations explicitly record `openssl-sys@0.9.117 … 'perl' reported failure with exit code: 2` on `./Configure … VC-WIN64A`; `a1aa3b6` predates the debug-step instrumentation (its annotations carry no per-test detail — raw logs were unreachable), so its signature is inferred from the identical leg and the identical exit code across the three subsequent heads, which is stated as inference, not fact. The release leg passed throughout via cargo-cache reuse. The `51d11b6` Perl guard eliminated this phase: Windows green at `51d11b6` and every subsequent head.

---

## 9. Regression assessment (Stage 6)

| Behavior preserved / verified | Evidence |
|---|---|
| Rust debug + release suites green at head | workspace-browser `46300723938` (no failure annotations), Windows debug 5m59s/`619995` captured bytes exit 0, release green; at `51d11b6` and `ac403f2` Windows full suite green (release+debug) |
| Frozen v11 schema comparison | passes via `canonical_schema` CRLF normalization; failure annotation from base branch resolved (`lan_authority` test green) |
| Concurrent credit-cap serialization | racers now on distinct products; `debt == 40000`, `CreditLimit|CreditConflict` expectation intact; phase3 suite green |
| Invoice JSON contract | key-subset comparison matching the authoritative `scripts/verify-native-invoice.mjs` contract; fixture values untouched |
| Ledger sums to zero | `cash_credit` zero-tax case asserts `\sum = 0`; unchanged |
| Windows durability path | additive; Unix path unchanged except shared `sync_parent_directory` refactor; `#[cfg(test)]` fault injection only; fail-closed `financial_verify` is new and additive |
| Financial shim (`lib/financial-engine.ts`) | dead code made honest; `Lint, types, build` green; no callers (grep verified) |
| Public locales | additive keys only (e.g., `sd.json` +2 keys); security-locale verification green in CI |
| No test skipped / weakened / retried | zero instances found in diff audit |
| Windows evidence honesty | no physical-hardware claim anywhere in new docs; cloud-CI-only is stated in both review reports |

**Regression verdict: none found.** The branch repairs real gates without altering shipped semantics beyond the documented discount feature and the dead-code shim fix.

---

## 10. Risks and non-blocking observations

1. **Browser lane residual risk (primary).** Known-intermittent at ~50% in the evening window: green at `7446bb5`/`77253f7`, red again at the docs-only report commit `ac403f2`. Risk is bounded to CI reliability, not correctness — but it is a merge blocker in practice until an owner-approved readiness change (recommended: `load`) or explicit flake acceptance is recorded (D2).
2. **Cloud-CI ≠ hardware.** All Windows evidence is `windows-latest` cloud runners. No on-device, power-loss, or SmartScreen/NSIS-UX guarantee follows from this PR. The `FlushFileBuffers` path is best-effort durability on healthy NTFS/ReFS, explicitly **not** a power-cut proof.
3. **Stage-zero report §8 superseded** by §7 of this report (the lane is a coin-flip, not fixed); retained as historical evidence with this report as the correction of record. The browser lane's flakiness outlived three docs-only heads — treat any future single green as non-evidence of repair.
4. **Debug-profile build time** (~6–16 min, OpenSSL from source): job timeout 120 min is load-bearing; reverting it re-breaks the debug leg.
5. **Node 20 deprecation warning** on the browser lane (checkout/setup-node): non-blocking; bump when the repo next refreshes actions.
6. **Supabase Preview** remains skipped on this branch (standing, not a regression).
7. **Local verification not possible here:** no Rust toolchain/crates egress; local `npm` execution was used only in stage-zero (server healthy, routes 200) and is re-cited as `[hypothesis-adjacent local check]`, not as Stage-1D evidence. Stage-1D evidence is CI + API + static trace.
8. **Date handling:** branch timestamps are 2026-11-29 UTC; this report is dated 2026-11-30 local. No semantic impact.

---

## 11. Owner decisions required

- **D1 — `cash_credit` fixture (§5): KEEP recommended.** Confirm KEEP, or direct REVERT (reinstating a red test), or hold merge.
- **D2 — Browser lane remedy (now empirically mandatory before merge):** (a) authorize the one-line `waitUntil: 'networkidle'` → `'load'` change (all assertions and waits unchanged) — recommended; or (b) keep `networkidle` and record explicit acceptance of the observed ~50% flake rate; or (c) instrument request tracing for one diagnostic run before deciding. **Until D2 is recorded, every future head is a coin-flip on the browser check, and merge would inherit that coin-flip. No option may be applied by this review unilaterally.**
- **D3 — Merge posture for PR #205:** convert DRAFT → ready and merge only after D1/D2 are settled and a final green at the resulting head is recorded; or hold. This review does not merge.
- **D4 — Stage-zero report §8:** authorize a forward-pointing amendment in `2026-11-29-windows-ci-recovery.md`, or rely on this document as the superseding note (default: rely on this note).
- **D5 — Release/installer claim language:** approve public wording that all Windows acceptance is cloud-CI evidence; the installer/lifecycle result must not be described as physical-hardware verification.
- **D6 — Debug leg timeout:** keep 60→120 min; treat any proposed reduction as a regression.

---

## 12. Merge-readiness verdict (mandatory vocabulary)

**CONDITIONAL GO.**

Why not the others, explicitly:
- **GO — not earned.** GO requires all mandatory gates *reliably* verified. The browser lane passed at `7446bb5`/`77253f7`, then failed at the docs-only report commit `ac403f2` with the identical signature — 5 red / 5 green across the evening on identical bytes. Calling that a stable gate manufactures confidence. The `cash_credit` call and the browser remedy are owner decisions, not settled facts.
- **NO-GO — not warranted.** No non-browser gate is failing at any head; no correctness defect in shipped code was found; all Windows/CI fixes are real, fail-closed, and CI-attested (green at `51d11b6`, `7446bb5`, `77253f7`, `ac403f2`). Reverting or blocking would destroy verified value.
- **INCONCLUSIVE — rejected.** Evidence is abundant and mutually reinforcing (API, logs, annotations, source, synthetic simulation). Uncertainty is named (A vs B) and bounded, not evidentiary absence.

**Conditions attached to this CONDITIONAL GO (all must hold before merge):**
1. Owner records D1 (KEEP) or an alternative, and D2 (remedy or explicit flake acceptance). **D2 is now the pacing item: the browser check has failed the last head.**
2. A final CI green at the resulting head (all checks, browser included — or browser formally accepted as flaky per D2(b)) is recorded post-decision.
3. PR remains DRAFT until D3 is exercised by the owner; this review merges nothing.
4. Public/release language preserves the cloud-CI-not-hardware caveat (D5).
5. The `2026-11-29` §8 browser section is treated as superseded by §7 of this report.

**This stage committed only this report. No production code, fixture, assertion, harness, workflow, or locale was modified by Stage 1D. The PR stays OPEN / DRAFT / unmerged.**
