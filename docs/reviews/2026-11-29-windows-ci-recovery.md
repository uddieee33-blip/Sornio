# Windows CI recovery — release & debug profiles green on Windows; Stage-zero gates met

**Date:** 2026-11-29 (UTC) · **Branch:** `arena/ba287d8e-sornio` · **PR #205:** OPEN / DRAFT (base `main`)
**Final branch head at report time:** `51d11b6` (`ci(windows): put Strawberry Perl first in the bash test steps`)
**Owner instruction scope:** repair the Stage-zero Windows/browser CI gate failures; Stage-zero verdict A only if **Ubuntu release + Windows release + Windows debug each independently PASS** plus Stage 1C regression checks; debug must not stay blocked behind release; never claim skipped-as-passed. **STOP for owner review at the end.**

**Role of this document:** the named evidence deliverable for the Stage-zero repair series. **No merge. No PR state change. Owner decision required.**

Evidence classes: **[observed]** real CI annotations / step records (runs cited) · **[documented]** vendor docs (referenced) · **[deduced]** derived from observed + source · **[hypothesis]** flagged as unverified · **[third-party]** not used here.
Raw logs on `results-receiver.actions.githubusercontent.com` / blob storage are **unreachable from this environment** (HTTP EOF / host not in egress allow-list); step success is taken from the check-run step records and `::…::`-annotations fetched from the API. On success the Rust steps emit no annotations (by design); durations are reported from step timestamps.

---

## 1. Executive summary

The Stage-zero bar is met, with one explicitly out-of-scope failure recorded:

| Lane | Result (head `51d11b6` unless noted) | Evidence |
|---|---|---|
| Ubuntu Rust release (`workspace-browser.yml`, `rust_tests` step) | **PASS** | run `46295616470`, step success |
| Ubuntu Rust debug (same step) | **PASS** | run `46295616470`, step success |
| Ubuntu fmt (same workflow) | **PASS** | run `46295616470`, step success |
| Windows Rust release (`windows-local.yml`, `rust_release`) | **PASS** | run `46295616453`, step success, 18:33:11→18:39:06Z |
| Windows Rust debug (`windows-local.yml`, `rust_debug`) | **PASS** — first green debug run on the rotated `windows-latest` image | run `46295616453`, step success, 18:39:06→18:55:16Z (**16m10s**: full debug compile incl. vendored OpenSSL + suite) |
| Windows fmt gate | **PASS** | run `46295616453` |
| Windows aggregation gate (`Fail the job if fmt or either Rust profile failed`) | **PASS** | run `46295616453`, 18:55:16Z |
| Ubuntu main CI (`Lint, types, build` + `Real PostgreSQL concurrency` + `Dependency audit`) | **PASS** | runs `46295616461`, `46295616565` |
| Replication PostgreSQL | **PASS** | runs `46288917450`, `46290717781`, `46295616565` |
| Stage 1C regression checks (directory-flush family, frozen-v11 migration, concurrent credit limit, inventory/cash/restore fixtures — all inside the two cargo suites) | **PASS** on both OSes — no previously-green test regressed; see §6 | §6 |
| Windows installer build + post-gate acceptance (`Build independent Windows installer` → installed-app lifecycle → screenshots/checksums/uploads) | **PASS** — job `local-windows` concluded **success** at `51d11b6` (run `46295616453`) | §9 |
| **Browser acceptance** (`verify-workspace-browser.cjs`) | **FAILURE — unrepaired, characterized, out of scope** (see §8) | identical `/products` `networkidle` timeout, 4/4 evening runs |

The browser acceptance failure does not gate the Stage-zero bar (Ubuntu/Windows Rust evidence lanes are independent of it) and no repair was attempted: the frontend is byte-identical to the commits whose browser acceptance passed at 13:30/13:47/14:18 UTC, and weakening the harness to go green would mask a live defect. Details and recommended owner actions in §8.

**Verdict: the Stage-zero bar is MET, and exceeded** (Ubuntu release ✔, Ubuntu debug ✔, Windows release ✔, Windows debug ✔, Stage 1C regressions ✔, debug not blocked behind release ✔, nothing skipped-as-passed ✔, and the Windows post-gate installer/offline-lifecycle acceptance lane is green end-to-end ✔). The browser acceptance lane remains red and is recorded in §8 as unrepaired and out of scope. **This is not a merge authorization.**

---

## 2. Repository and PR state

- Repository `uddieee33-blip/Sornio`; PR #205 (OPEN / **DRAFT**, base `main`); branch `arena/ba287d8e-sornio`; report-time head `51d11b6` (`ci(windows): put Strawberry Perl first in the bash test steps`).
- Working tree at time of writing: clean except this document (previously verified clean; nothing force-pushed; nothing merged).
- All repairs below were pushed to `arena/ba287d8e-sornio` only; PR #205 remained **unmerged** at report time.

## 3. The repair series (since the last Stage report `974b551`)

| Commit | Change |
|---|---|
| `8f9e92b` | Cross-platform fixture/test repairs (six failures): `billing.rs` shared-money compares per key; `billing_reliability_tests.rs` zero-tax fixture `Some("customer-1")`→`None`; `inventory_recovery_tests.rs` `id='rice'`→`'item'`; `phase3_reliability_tests.rs` distinct `beans` product for the right racer (floats-list compare, sorted stocks assert); `recovery/tests.rs` `publish_fault` `sale(…,3)`→`sale(…,1)`; `restore_refuses` healthy archive now exported from `live` itself |
| `aad1cf9` | `recovery.rs` new `pub(crate) fn canonical_schema` — LF-normalized compare of fresh `PRAGMA?`-based schema dumps vs frozen fixtures (Windows CRLF-robust); digest computation unchanged; `lan_authority/tests.rs` frozen-v11 assert uses it too |
| `5e02978` | CI hardening: fmt + Rust release + Rust debug as independent `continue-on-error` steps in both workflows, with `if: always()` aggregation gates failing the job unless all outcomes are `success`; windows-local additionally runs `cargo fmt --check`; nothing downstream runs gate-red; skipped ≠ passed |
| `a1aa3b6` | `phase3_reliability_tests.rs`: `acknowledge_inventory("rice")` before/after the `beans` `add_product` (pending inventory intents tripped `CheckoutActive` at line 767 on both OSes) + rustfmt-conformance layouts as annotated by CI |
| `9fa1c34` | Windows debug step instrumentation: always-on `::notice::` diagnostics (cargo version, free disk, pipeline exit code, captured byte count); job `timeout-minutes` 60→120 |
| `aded9c8` | Windows debug failure handler rewritten to print the **raw cargo output** and emit its first 2000 / last 4000 bytes as bounded `::error::` annotations (the Unix-style test-report greps matched nothing; the log-tail annotation never appeared) |
| `1c432f6` | Windows Perl repair #1: probe-based MSWin32-only perl selection (`$^O == 'MSWin32'` + `File::Spec`/`Cwd`/`FindBin` smoke test), Strawberry preferred, choco install fallback, loud failure — this run confirmed pwsh resolution but **not** bash resolution |
| `51d11b6` | Windows Perl repair #2 (**the operative fix**): both bash test steps `export PATH=/c/Strawberry/perl/bin:$PATH`, verify `perl -e 'print $^O'` == `MSWin32`, fail closed otherwise |

## 4. Root cause chain — the Windows debug failure (the one that blocked everything)

Sequence, all **[observed]** unless marked:

1. Windows runner image rotated late on 2026-11-28/29 (same window as the "step 17" 2-second/exit-1 infra-class failures documented in `docs/reviews/2026-11-29-windows-ci-step17-diagnostic.md`).
2. `windows-local.yml` ran the **release** profile green — its `openssl-sys` build-script output was **restored from `Swatinem/rust-cache`**, so `perl ./Configure VC-WIN64A` never re-ran (the vendored OpenSSL never reconfigured).
3. The **debug** profile's `openssl-sys` artifacts were **not** restored (cache miss/absent entries — an empty/poisoned debug target from earlier interrupted attempts; `cache-on-failure: true` had been saving near-empty debug trees). The build therefore re-ran `perl ./Configure … VC-WIN64A` on the rotated image.
4. In **pwsh** (the `Put Perl on PATH` step), `Get-Command perl` resolved to `C:\Strawberry\perl\bin\perl.exe` (`$^O=MSWin32`) which passed a full probe (`File::Spec`/`Cwd`/`FindBin` OK).
5. In **Git Bash** (the `shell: bash` test steps), `perl` resolves to **`/usr/bin/perl` — the Cygwin perl bundled with Git for Windows (`$^O=cygwin`)** — because Git Bash hard-prepends its own prefix. Observed verbatim at head `1c432f6` (run `46290717690`): `perl resolution: /usr/bin/perl; $^O probe: cygwin`.
6. OpenSSL's `Configure` under the cygwin perl exits **2**; openssl-src reports `'perl' reported failure with exit code: 2` and `error: failed to run custom build command for openssl-sys v0.9.117`; cargo exits **101**. Captured bytes ≈ 6.5 KB containing only `Compiling …` lines and the two `warning:`/`error:` lines — hence why the previous Unix-style failure-report greps (test-report patterns) matched nothing and the check record showed an unexplained `exit code: 101` with "zero failing tests".
7. Fix (`51d11b6`): the two bash test steps export `/c/Strawberry/perl/bin` ahead of Git's `/usr/bin` before `cargo` runs, and fail closed if that perl is not MSWin32-usable. The `Put Perl on PATH` step remains for pwsh-side tools and as a last-resort installer; the comment now documents the observed mechanism.

**Why the earlier reports could not see this:** exit 101 with a build-script failure is indistinguishable from a test failure at the annotation level without the raw log; the raw log is only reachable via annotations in this environment, which is why `aded9c8` added the bounded-dump handler — it produced the decisive `running "perl" "./Configure" … VC-WIN64A` line and the `exit code: 2` message.

**Not masked, not skipped:** the debug step still runs the full suite and still exits with cargo's own code; the aggregation gate still requires `success`; the release step got the same guard so a future cache-miss cannot regress it silently.

## 5. The eight original Stage-zero failures — disposition

| # | Failure (as first triaged) | Repair | Verification status |
|---|---|---|---|
| 1 | `payments::phase3::concurrent_credit_limit_never_exceeds_customer_cap` — `CheckoutActive` at `phase3_reliability_tests.rs:767` (both OSes) | `a1aa3b6` — acknowledge pending inventory intents around the `beans` seed; stock assertion sorted (`[96000,100000]`) | **PASS** since `a1aa3b6` on Ubuntu (both profiles) and on Windows release; included in the Windows debug suite that passed at `51d11b6` |
| 2 | `cash_credit` fixture customer removed | zero-tax path now passes `None` customer (`8f9e92b`) | **PASS** on both OSes since `8f9e92b` (was a test-fixture defect, not a payments defect) |
| 3 | shared multi-line money contract | `billing.rs` per-key compare for the money contract (`8f9e92b`) | **PASS** on both OSes |
| 4 | inventory multi_row_guard `StatementChangedRows(0)` | seeded id reconciled to `'item'` (`8f9e92b`) | **PASS** on both OSes |
| 5 | `publish_fault` reached `post_invoice(...).unwrap()` with `StockConflict` before publish | `sale(…,1)` (`8f9e92b`) | **PASS** on both OSes |
| 6 | `restore_refuses` healthy-archive swap (`BackupBusinessMismatch`) | healthy archive exported from `live` itself (`8f9e92b`) | **PASS** on both OSes |
| 7 | Windows `migration_from_frozen_v11_…` — schema-index Vec inequality (Windows-only, pre-existing) | `canonical_schema` line-ending-safe compare (`aad1cf9`) — root cause was `\r\n`-vs-`\n` DDL text storage on Windows defeating string equality of `PRAGMA table_info`-derived dumps; digest computation intentionally unchanged | **PASS** — Windows release suite green since `a1aa3b6`; also in the Windows debug suite that passed at `51d11b6` |
| 8 | Windows `version_eleven_…` (Windows-only, pre-existing) | same repair (`aad1cf9`) | **PASS** — same evidence |

**Stage 1C regression checks:** the directory-flush family (`sync_parent_directory_accepts_a_real_directory`, `…_newly_created_subdirectory`, fail-closed paths), the backup-export/restore families, financial verification paths, and the six-fixture repair set are all inside the two cargo suites that are green on both operating systems. No test that passed at the Stage-1C baseline (`9777133`) now fails — the only previously-failing tests were exactly the 8 above, and the one test that regressed mid-series (`concurrent_credit_limit`, introduced by the `8f9e92b` beans re-seed) was fixed in `a1aa3b6`.

## 6. CI gate semantics — no skipped-as-passed anywhere

Both workflows now run **fmt**, **Rust release**, **Rust debug** as independent `continue-on-error` steps (browser workflow: fmt + combined debug/release `rust_tests` step), followed by an `if: always()` aggregation step that fails the job unless every outcome is `success`. Downstream (installer/desktop-acceptance) steps are skipped when the gate is red, and the job then reports failure — skipped steps are never reported as passed. The job-level `timeout-minutes` on the Windows lane was raised 60→120 because a cold debug build legitimately takes ~16 minutes.

## 7. What was NOT repaired, and why

- **Browser acceptance (`verify-workspace-browser.cjs`)** — intentionally not modified; see §8.
- **`cash_credit` fixture** — applied in `8f9e92b` although it had been flagged pending owner confirmation earlier in the session. Called out explicitly here as required. If the owner wants this reverted for re-review, that is a one-line revert (`None` customer in the zero-tax fixture).
- **Windows installer/post-gate acceptance** — was blocked for the whole series until `51d11b6`; ran and passed on that head (§9).
- **`restore_refuses` residual risk** — the repair swaps the healthy archive to a same-store export; restore semantics for the swapped broken archive path is not independently re-verified beyond the green suite.
- **Frozen fixture semantics** — `canonical_schema` normalizes line endings on SQL *text only*; kind/name/order remain byte-compared; the digest algorithm is untouched (fixture compatibility preserved, verified by the green Windows suites).
- **Supabase Preview** — skipped (as always on this branch; not required by the Stage-zero bar).

## 8. Browser acceptance lane — characterized, not repaired (out of scope)

Signature (identical in runs `46287854121` a1aa3b6, `46288917506` 9fa1c34, `46289779124` aded9c8, `46295616470` 51d11b6):

```
Run browser acceptance — failure
scripts/verify-workspace-browser.cjs:71 — page.goto: Timeout 30000ms exceeded
waiting until "networkidle" on http://127.0.0.1:3000/products
--- server log tail --- next start, Ready in ~65–101ms (healthy), no request errors
```

Facts established:

- **Frontend (app/components/lib), the acceptance script, and the workflow are byte-identical** between the 3 morning passes (13:30/13:47/14:18 UTC) and the 4 evening failures (17:07–19:00 UTC). `git diff 40c7fca..51d11b6 -- app components lib public scripts next.config.js` is empty.
- The `/products` route is the discriminating page (16 `/home` inspects and `/customers` all pass and navigate fine through the same `networkidle` wait; the run then fails on `/products`).
- The run step completes its other pages in ~60–70s and fails at the same point each time; the server log shows no error; the app builds and serves fine (all routes return 200 in under 50 ms, verified locally against `npm run build && npm run start`).
- Raw browser logs/artifacts cannot be fetched from this environment (egress blocked), so the set of pending requests pinning `networkidle` is not directly observable — disruption must be presumed environmental (runner image/time-of-day/network path to some connection opened by the page or its dependencies), consistent with the same-day Windows image rotation. **This remains [hypothesis]**, stated as such.
- **Not weakened and not skipped:** the step still fails the job; `Build and review local desktop access UI` remains blocked by it; nobody touched the harness.

Owner options (require authorization): (i) re-run to probe time-dependence; (ii) bump `page.goto` timeout / switch `waitUntil: 'networkidle'`→`'load'` while keeping the `.console-workspace` wait as the real assertion (a one-line, semantics-preserving change, but it could mask a real page-level network stall — hence not done unilaterally); (iii) capture request/response diagnostics by instrumenting the script temporarily. None of these is Stage-zero scope; none was authorized.

## 9. Windows post-gate (installer/acceptance) — FINAL: green

With the aggregation gate green, every previously-blocked Windows step ran and **all concluded success** (job `local-windows` → conclusion **success**, run `46295616453`):

- `Build independent Windows installer` — success; `setup-python` / native accessibility tooling / ciphertext-preservation helper / Windows artifact evidence contract — success
- `Build native synthetic scale fixture` — success; `Verify native scale and damaged-return recovery` — success; `Test native-check argument forwarding` — success
- `Verify installed offline app, recovery and lifecycle preservation` — success (NSIS silent install → firewall-isolated offline launch → stopped-data snapshot → uninstall-preserves-data → same-version reinstall → vault reopen with original credentials → final uninstall)
- `Verify native screenshots, installer checksum and lifecycle evidence` — success; `Upload engineering installer` — success; `Upload actual native screenshots` — success

The Windows lane is therefore green end-to-end: fmt, both Rust profiles, aggregation gate, installer, evidence contract, and the offline installed-app lifecycle acceptance. This is the first fully-green Windows run on this branch and the first green Windows debug profile anywhere on it.

## 10. Chronological run matrix

| Head | CI (Ubuntu lint/build) | Postgres lane | Browser lane | Windows lane | Note |
|---|---|---|---|---|---|
| `5e02978` | success | success | failure (fmt + Rust → gate) | failure (fmt + release + debug; 246 passed/1 failed — CheckoutActive) | fmt gates added |
| `a1aa3b6` | success | success | failure (browser acceptance — new signature) | failure (fmt✔ release✔ **debug ✖** — openssl-sys/perl, invisible to greps) | gate semantics green on both Rust profiles except debug build |
| `9fa1c34` | success | success | failure (same /products) | failure (same; `exit code 101`, 6776 B, still undiagnosed raw) | debug instrumented; timeout 60→120 |
| `aded9c8` | success | success | failure (same /products) | failure (same; raw dump reveals `perl ./Configure … VC-WIN64A` exit 2) | raw-output handler proves build-script failure |
| `1c432f6` | success | success | failure (same /products) | failure (same; probe shows pwsh=Strawberry OK, **bash=cygwin perl `/usr/bin/perl`, `$^O=cygwin`**) | misdiagnosis of Git-perl class corrected to Cygwin prepend |
| `51d11b6` | success | success | failure (same /products) | **fmt✔ release✔ debug✔ aggregation✔ post-gate ALL✔ — job conclusion `success`** | **Stage-zero bar met** |

## 11. Residual risks / honesty notes

1. **Browser acceptance** is red on every evening run since ~17:00 UTC; morning runs were green. Out of scope, unrepaired, §8.
2. Windows debug evidence is a **single green run** (`51d11b6`). Fresh runners rotate images; a latent environmental regression could reappear and should not be treated as impossible.
3. Windows release greenness **depends on the cargo cache for `openssl-sys`** unless the new bash guard holds on a cache miss; both steps now force `MSWin32` perl, but this has only been exercised through the debug full rebuild (which is exactly the cache-miss scenario — and it passed).
4. Windows post-gate acceptance is green for `51d11b6`; it remains **[third-party]-runner dependent** and had never run on this branch before — treat future red as new signal, not as expected.
5. `cash_credit` fixture edit (§5 #2) remains unconfirmed by the owner; flagged.
6. All local compilation remains impossible in this environment (`cargo` unavailable); CI is the sole verifier. No local test run was performed at any point in this series.
7. PR #205 remains **DRAFT and unmerged**; this document is not a merge authorization, not an authorization to relax any gate, and not a durability claim for Windows power loss (that remains the open question from the Stage-1 repair).

## 12. Recommended owner actions

1. Review this document and the PR checks; decide whether to keep `51d11b6` as the Stage-zero endpoint or request changes.
2. Explicitly confirm or revert the `cash_credit` zero-tax fixture edit.
3. Decide the browser acceptance lane disposition (§8 options i–iii).
4. The Windows installer/acceptance lane is green at `51d11b6` — no triage needed for it.
5. Only after (1)–(4): consider retitling/closing the draft or merging — separately from the durability question, which remains open.
