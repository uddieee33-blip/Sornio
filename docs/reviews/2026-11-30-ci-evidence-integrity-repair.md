# CI Evidence-Integrity Repair — Publication & Ubuntu Verification

**Date:** 2026-11-30
**Branch:** `arena/5a84dfd6-sornio`
**PR:** #207 (OPEN / DRAFT)
**Published repair commit:** `dbf9513fdc594bb339c39ff333fd3856c1fb551a` (parent `d668306bee9de5dcd047b1c8b54db3c524b69773`)
**Base:** `1cc5c798d1eada9a16463213b0776c01e99d36f9`
**Authorization:** Publication authorized (commit, push, trigger Ubuntu workflow, read-only CI inspection). No merge, deployment, release, signing, PR #205 change, production/schema/dependency change, force-push, history rewrite, or test suppression performed.

---

## 1. Executive summary and verdict

> **VERDICT: CONDITIONAL**

The Ubuntu Cargo failure-masking defect is **repaired, published, and proven in live CI**. The repaired `workspace-browser.yml` Cargo step now propagates Cargo's real exit code: on the published commit `dbf9513`, the Ubuntu **debug** Cargo suite failed with exit **101**, and the CI step **failed honestly** (exit 101) with full failure annotations visible. This is the exact opposite of the prior masked "success" — **Sornio CI no longer reports success when its Cargo test process failed.** The mission's core objective is achieved and empirically demonstrated.

The verdict is **CONDITIONAL** (not PASS) because the underlying Cargo suite still contains **three understood, pre-existing, platform-independent test failures** that the repair correctly *exposed* (it did not cause them). These are test-expectation/fixture defects root-caused in the Nov 30 Windows investigation and now confirmed on Ubuntu; repairing them is a separate, separately-authorized financial-engine/test mission. The Ubuntu **release** profile was **not executed** because the step's existing fail-fast ordering exits after the debug failure.

Per the verdict rules: the repair is published and CI executes, but understood failures remain → **CONDITIONAL**. PASS would require the Ubuntu debug/release suites to genuinely pass, which they do not (the suite has real, understood defects). NO-GO does not apply: publication integrity is verified, CI evidence is valid, and the repair itself works.

---

## 2. Initial baseline (Stage 0 — reconfirmed live before any change)

| Fact | Value | Status |
|---|---|---|
| Repository | `uddieee33-blip/Sornio` | VERIFIED |
| Current branch | `arena/5a84dfd6-sornio` | VERIFIED |
| Local HEAD before reconciliation | `1cc5c798` (base; ancestor of remote) | VERIFIED |
| Remote branch head / PR #207 head | `d668306bee9de5dcd047b1c8b54db3c524b69773` | VERIFIED live |
| PR #207 | OPEN / DRAFT, base `main` | VERIFIED |
| PR #205 | OPEN / DRAFT, head `39c65e9e5ced9c407a6fce0bfe16beb85114bd50` — untouched | VERIFIED |
| Three approved files present | workflow, harness, report | VERIFIED |
| Working tree | full prior patchset (matching `d668306`) + 3 approved changes + 2 unrelated reports | VERIFIED |

**Git reconciliation (no history rewrite, no reset/stash/clean):** local HEAD was at base `1cc5c798` while remote was `d668306` (6 commits ahead). The on-disk patchset content was verified byte-identical to `d668306` (sampled `check-language.cjs`, `i18n.tsx`, `as.json`, `verify-desktop-i18n.mjs` — all MATCH). The branch ref was fast-forwarded to `d668306` via `git update-ref` and the index aligned via `git read-tree d668306` — **working tree untouched**, all unrelated work preserved. This is a legitimate fast-forward to an existing remote commit, not a history rewrite. After alignment, `git status` showed exactly the three approved changes plus two unrelated reports (left untracked/unpublished).

**STOP-condition checks:** remote head was the expected `d668306` (no unexpected change); the prepared patch matched the validated patch (hashes recorded and re-verified); only the three approved files were staged; repository/branch identity unambiguous. No stop condition triggered.

---

## 3. Published commit and three-file change summary

**Published SHA:** `dbf9513fdc594bb339c39ff333fd3856c1fb551a`
**Commit message:** `fix(ci): preserve cargo test exit codes`
**Parent:** `d668306bee9de5dcd047b1c8b54db3c524b69773`
**Push:** `d668306..dbf9513  arena/5a84dfd6-sornio -> arena/5a84dfd6-sornio` (fast-forward, **no force**).

| File | Change | Lines |
|---|---|---|
| `.github/workflows/workspace-browser.yml` | Cargo test wrapper: `set -o pipefail`, `local code=0`, `\|\| code=${PIPESTATUS[0]}`, `set +e` diagnostics, exit-code + log-tail annotations | 16 (14 ins / 2 del) |
| `scripts/test-ci-exit-propagation.sh` | NEW — reproducible shell-level exit-code propagation regression test (extracts the real step; 17 assertions) | 160 |
| `docs/reviews/2026-11-30-ci-evidence-integrity-repair.md` | NEW — this report | 301 |

Total: **3 files changed, 475 insertions(+), 2 deletions(-)**. The 2 deletions are precisely the defective `… | tee "$log" || true` and `local code=${PIPESTATUS[0]}` lines.

**Change isolation (Stage 2):** `git diff --cached --name-only` = exactly the 3 files; `git diff --cached --check` = clean; no `packages/local-store/`, `packages/business-domain/`, `Cargo.lock`, `Cargo.toml`, migration, or schema paths staged. The two unrelated reports (`2026-11-30-assamese-native-ci-publication-report.md`, `2026-11-30-windows-local-store-root-cause-investigation.md`) remained untracked and were **not** published.

**Post-push verification:** remote branch head = PR #207 head = `dbf9513fdc594bb339c39ff333fd3856c1fb551a`; published delta `d668306..dbf9513` = exactly the 3 files; PR #205 head unchanged (`39c65e9e`).

---

## 4. The repair — before/after shell behavior

GitHub Actions runs `shell: bash` as `bash --noprofile --norc -eo pipefail {0}` (errexit + pipefail active).

**Before (defective):**
```bash
cargo test … 2>&1 | tee "$log" || true     # || true resets PIPESTATUS to (0)
local code=${PIPESTATUS[0]}                 # reads 0 → masks Cargo failure
```
With pipefail the pipeline returns Cargo's nonzero code, but `|| true` runs `true` (resetting `PIPESTATUS` to `(0)`) before it is read → `code=0` → no annotations, `return 0` → step green despite Cargo failing.

**After (repaired):**
```bash
set -o pipefail
…
local code=0
cargo test … 2>&1 | tee "$log" || code=${PIPESTATUS[0]}   # captures Cargo's code before reset
if [ "$code" -ne 0 ]; then
  set +e                                                   # errexit-safe diagnostics
  echo "::error::[$profile] command exit code: $code"
  … grep/awk/log-tail annotations …
fi
return "$code"
```
The `||` right-hand assignment reads `PIPESTATUS[0]` while it still reflects the failed pipeline, capturing Cargo's real exit. `set +e` keeps a no-match `grep` (exit 1) from aborting diagnostics. `return "$code"` + `run_tests … || exit $?` propagate the failure. Cargo test target/filters unchanged; no test weakened or skipped. The two **node** pipelines (browser acceptance, desktop `run_check`) with the same pattern remain **out of scope** and untouched.

---

## 5. Regression test results (Stage 1 / Stage 4)

`scripts/test-ci-exit-propagation.sh` extracts the **actual** workflow step and runs it under `bash -eo pipefail` with a stub Cargo.

- **Before repair:** 8 passed, **9 failed** — cargo 1/101 masked as step 0, annotations suppressed; historical `|| true` contrast reproduced the defect.
- **After repair:** **17 passed, 0 failed.**

| Required case | Result |
|---|---|
| Cargo 0 → step 0, no failure annotations, log preserved | PASS |
| Cargo 1 → step 1 | PASS |
| Cargo 101 → step 101 | PASS |
| Cargo nonzero while tee succeeds → exact code retained | PASS |
| Cargo nonzero + missing diagnostic log → fail closed (step 101, exit-code annotation present) | PASS |
| Log output preserved (exact Cargo output) | PASS |
| Actual Cargo exit code retained | PASS |
| grep-no-match resilience (errexit-safe) | PASS |
| Historical `|| true` masks 101→0 + suppresses annotations (contrast) | PASS |

**Static checks:** `bash -n` OK; YAML `safe_load` OK (job `browser`, 14 steps, all named steps intact; `set -o pipefail` + `local code=0` + `|| code=${PIPESTATUS[0]}` + `set +e` present; Cargo target unchanged); `node scripts/verify-windows-release.mjs` → **40/40 Windows release-identity checks passed**.

---

## 6. Ubuntu CI execution (Stage 4 — live, on the published SHA)

| Field | Value |
|---|---|
| Workflow | Workspace browser review (`workspace-browser.yml`) |
| **Run ID** | **46445317145** |
| **Run URL** | https://github.com/uddieee33-blip/Sornio/actions/runs/46445317145 |
| **Commit SHA** | `dbf9513fdc594bb339c39ff333fd3856c1fb551a` |
| Trigger event | `pull_request` (auto-triggered by the push; synchronize) |
| Job | `browser` (ID 141941058140) |
| Runner | `ubuntu-latest` |
| Rust toolchain | `dtolnay/rust-toolchain@b725eda525362e7cf34af9a7243cac1e3f01a7ec # stable` (exact rustc/cargo pin **BLOCKED** — raw Actions logs egress-blocked) |
| Run conclusion | **completed / failure** |

**Step conclusions:**
| Step | Conclusion |
|---|---|
| Check native Rust formatting | success |
| **Test native billing and inventory in debug and release** | **failure** |
| Build native cashier integration fixture | skipped |
| Verify synthetic native scale / damaged-return recovery | skipped |
| npm ci / npm run build / install browser tooling / browser acceptance / desktop UI checks | skipped |
| upload-artifact (`if: always()`) | success |

Steps 8–14 were skipped because the Cargo step failed (GitHub Actions fail-fast). This is **not** a passing result for those steps; they did not run.

---

## 7. Honest cross-platform test matrix (Stage 5)

| Test environment | Debug | Release |
|---|---|---|
| **Ubuntu** | **FAILED** — 204 passed / 3 failed / 6 ignored, exit **101**, 249.34s (run 46445317145, `dbf9513`). The 3 failures are the predicted platform-independent defects. | **NOT EXECUTED** — the step's existing fail-fast (`run_tests debug || exit $?`) exits after the debug failure; release never ran. 0 release annotations confirm this. |
| **Windows** | **NOT TESTED** — debug step skipped in run 46412880822 (workflow skips debug after release fails). | **FAILED (historical, run 46412880822 on `d668306`)** — 203 passed / 5 failed / 6 ignored, exit 101. Not re-executed this mission. |

**No platform is called passing unless its exact Cargo process exited successfully.** Ubuntu debug exited 101 (failed). Ubuntu release did not run. Windows results are historical (prior SHA), not re-executed. **Windows acceptance is NOT claimed from Ubuntu results**, and **no physical Windows acceptance is claimed** (no Windows bench).

---

## 8. The five previously identified tests — individual status, now empirically confirmed

| Test | Ubuntu debug (`dbf9513`) | Windows release (`d668306`, historical) | Classification (CONFIRMED) |
|---|---|---|---|
| `billing::reliability_tests::cash_credit_and_zero_tax_ledgers_are_correct_per_invoice` | **FAILED** — `InvalidPayment` @ 206:51 | FAILED | **Platform-independent** (cash-with-customer guard) |
| `inventory_recovery::tests::missing_product_multi_row_guard_and_new_delivery_after_ack` | **FAILED** — `Database(StatementChangedRows(0))` @ 355:34 | FAILED | **Platform-independent** (test SQL id `'rice'` vs seeded `'item'`) |
| `payments::phase3::concurrent_credit_limit_never_exceeds_customer_cap` | **FAILED** — `Err(StockConflict)` @ 771:18 | FAILED | **Platform-independent** (`StockConflict` vs expected `CreditLimit`) |
| `lan_authority::tests::migration_from_frozen_v11_preserves_records_and_rejects_partial_schema_collision` | **PASSED** (absent from failures) | FAILED (CRLF) | **Windows-specific CRLF** |
| `recovery::tests::version_eleven_backup_remains_verifiable_and_restorable_after_lan_migration` | **PASSED** (absent from failures) | FAILED (CRLF) | **Windows-specific CRLF** |

**This is a clean empirical confirmation of the Nov 30 root-cause analysis:** the three platform-independent defects fail on **both** Ubuntu and Windows; the two CRLF defects fail **only** on Windows (Ubuntu's LF checkout passes them). Ubuntu debug passed 204 vs Windows release 203 — the difference is exactly the two CRLF tests passing on Ubuntu.

### 8.1 Full payments panic (now retrievable via the repaired annotations)

```
thread 'payments::phase3::concurrent_credit_limit_never_exceeds_customer_cap' (2979)
panicked at src/phase3_reliability_tests.rs:771:18:
credit cap must serialize: (Ok(Invoice { id: "credit-a", invoice_number: Some("S-000000000001"),
  … lines: [PostedLine { product_id: "rice", … quantity_milli: 4000, unit_price_paise: 10000,
  total_paise: 40000 }], subtotal_paise: 40000, tax_paise: 0, total_paise: 40000,
  tax_basis_points: 0, tender: Credit, customer_id: Some("c1") }), Err(StockConflict))
```

This confirms the source prediction exactly: the winner (`credit-a`, ₹400) posts; the loser returns `Err(StockConflict)` (the optimistic-concurrency revision guard fires before the credit check), which the test's match does not accept. **The credit cap is preserved** (₹400 ≤ ₹500; one invoice) — a test-expectation defect, not a financial-integrity violation.

---

## 9. Failure investigation (Stage 5)

1. **First genuine failing test:** `billing::reliability_tests::cash_credit_and_zero_tax_ledgers_are_correct_per_invoice` (first in the failure list).
2. **Complete relevant logs:** retrieved via the repaired `::error::` annotations (failing tests, compiler errors, failure details, log tail, command exit code). Raw Actions logs remain egress-blocked, but the annotations now carry the full failure bodies — precisely the evidence-integrity improvement this repair delivers.
3. **Compilation vs test failures:** these are **test failures**, not compilation failures. The crate compiled (204 tests passed); `error: test failed, to rerun pass --lib` is Cargo's test-harness exit message, not a rustc compile error.
4. **Previously predicted platform-independent failures?** **Yes — exactly the three predicted** (billing, inventory, payments). The two CRLF tests passed on Ubuntu as predicted.
5. **Root causes (evidence-backed):**
   - **billing:** zero-tax case is `Tender::Cash` with `customer_id=Some`; `payments.rs:632` XOR guard `(credit_parts==1) != customer_id.is_some()` rejects cash-with-customer → `InvalidPayment`.
   - **inventory:** test SQL `UPDATE … WHERE id='rice'` but the seeded product id is `'item'` (`catalog.rs:199` id = operation_id) → 0 rows → `StatementChangedRows(0)`.
   - **payments:** both concurrent requests capture `expected_revision=1`; the winner bumps revision to 2; the loser hits `billing.rs:222` `StockConflict` before the credit check; the test match accepts only `CreditLimit|CreditConflict`.
6. **No assertions weakened, no tests skipped.**
7. **No additional changes made** — these test/financial-engine repairs require a separate scoped plan and authorization. The two node `|| true` pipelines remain **out of scope**.

---

## 10. PR integrity confirmation (Stage 6)

| Check | Result |
|---|---|
| PR #207 remains open | VERIFIED — OPEN / DRAFT |
| PR #205 remains untouched | VERIFIED — head `39c65e9e5ced9c407a6fce0bfe16beb85114bd50` |
| No merge occurred | VERIFIED — no merge command run |
| No deployment or release | VERIFIED — none |
| No production billing/inventory code changed | VERIFIED — `packages/local-store` diff vs base EMPTY |
| No schema or migration changed | VERIFIED — none staged or published |
| No unrelated branches modified | VERIFIED — only `arena/5a84dfd6-sornio` |
| Remote commit matches approved patch | VERIFIED — `dbf9513` delta = exactly 3 files |
| CI evidence belongs to the exact published SHA | VERIFIED — run 46445317145 ran on `dbf9513` (the repair commit) |
| No force-push / history rewrite | VERIFIED — fast-forward `d668306..dbf9513` |
| No dependency upgrades / Cargo.lock changes | VERIFIED — none staged or published |

---

## 11. Remaining blockers

1. **Three platform-independent test failures** (billing, inventory, payments) — understood, root-caused, **not repaired** (separate financial-engine/test mission + authorization required). They fail on both Ubuntu and Windows.
2. **Two Windows-specific CRLF failures** (lan_authority, recovery) — pass on Ubuntu, fail on Windows; require the separate EOL-normalization repair (production-adjacent, authorization required).
3. **Ubuntu release profile NOT EXECUTED** — blocked by the step's existing debug-first fail-fast. Obtaining an Ubuntu release result requires either the debug suite to pass first or a separately-authorized workflow change to run release independently (out of scope here).
4. **Windows debug NOT TESTED** — skipped in the historical Windows run.
5. **Exact rustc/cargo version pin** — BLOCKED (raw Actions logs egress-blocked); toolchain action recorded.
6. **Node-pipeline masking** (browser acceptance, desktop `run_check`) — same defect class, out of scope; separate authorized follow-up.
7. **No physical Windows bench** — Windows results are CI-only; no physical Windows acceptance claimed.

---

## 12. Explicit non-modification confirmation

- Financial production code (`packages/local-store`), billing/payment/inventory/ledger/recovery logic: **unchanged** (diff vs base EMPTY).
- Database schema / migrations: **unchanged**.
- SQLCipher / SQLite / OpenSSL dependencies and `Cargo.lock`: **unchanged**; no upgrades.
- Existing financial assertions / test filters / test targets: **unchanged**; no test disabled, skipped, weakened, or deleted.
- PR #205, unrelated workflows, unrelated branches: **untouched**.
- No merge, deployment, release, or signing. No force-push or history rewrite.
- Only the three approved files were published in `dbf9513`. Unrelated working-tree changes (the two prior reports) were preserved and **not** published.

---

## 13. GO/NO-GO verdict

> **CONDITIONAL.**

- **Repair published:** YES — `dbf9513fdc594bb339c39ff333fd3856c1fb551a`, fast-forward push, PR #207 head updated, integrity verified.
- **CI executes honestly:** YES — Ubuntu debug Cargo failed (exit 101) and the step failed (exit 101) with full annotations. The masking defect is gone; CI no longer reports success on a failed Cargo process. **Core objective achieved and proven in live CI.**
- **Understood failures remain:** YES — three pre-existing platform-independent test defects (now empirically confirmed on Ubuntu) and two Windows-specific CRLF defects. These are not caused by the repair and are out of scope for this mission.
- **Ubuntu release:** NOT EXECUTED (debug fail-fast).

This satisfies the CONDITIONAL rule (repair published, CI executes, understood failures remain). It is **not PASS** (the Ubuntu suite does not genuinely pass) and **not NO-GO** (publication integrity is certain, CI evidence is valid, and the repair works). The trustworthy cross-platform evidence required before financial-engine decisions now exists: the three platform-independent failures are confirmed on both platforms, and the two CRLF failures are confirmed Windows-only.

**Next mission (separate authorization required):** repair the three platform-independent test-expectation defects and the Windows CRLF schema-text portability issue, then re-run both platforms (and obtain an Ubuntu release result) to move toward PASS. **Stopped here; no financial-engine repair performed.**
