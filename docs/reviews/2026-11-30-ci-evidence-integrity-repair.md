# CI Evidence-Integrity Repair — Ubuntu Cargo Failure Masking

**Date:** 2026-11-30
**Branch:** `arena/5a84dfd6-sornio` (local checkout at base `1cc5c798`; remote authoritative)
**PR:** #207 (OPEN / DRAFT), head `d668306bee9de5dcd047b1c8b54db3c524b69773`
**Authorization status:** **Publication NOT authorized.** Per the mission stop conditions, the minimal patch was **prepared and validated locally** and **NOT committed, pushed, or used to trigger GitHub Actions.** This report records the local repair and the honest, still-blocked cross-platform baseline.

---

## 1. Objective and outcome

**Objective:** Sornio CI must never report success when its underlying Cargo test process failed. The Ubuntu `workspace-browser.yml` Cargo step used a pipeline pattern that masked Cargo failures.

**Outcome:** The masking defect in the Ubuntu Cargo test wrapper is **repaired locally** and **empirically validated** with a reproducible shell-level test matrix (17/17 assertions pass after the fix; 9 propagation assertions failed before). The repair is minimal, mirrors the already-validated Windows reference, preserves logs and failure annotations, fails closed, and does not touch any financial production code, schema, dependency, or test filter. **The corrected workflow has not been executed on GitHub Actions** (publication authorization required), so the honest Ubuntu/Windows Cargo result matrix remains **BLOCKED** for live execution (§7).

---

## 2. Live baseline reconfirmed (Stage 1)

| Fact | Value | Status |
|---|---|---|
| Repository | `uddieee33-blip/Sornio` | VERIFIED |
| PR #207 | OPEN / DRAFT, head `d668306bee9de5dcd047b1c8b54db3c524b69773`, base `main` | VERIFIED live |
| Remote branch head | `d668306bee9de5dcd047b1c8b54db3c524b69773` | VERIFIED live |
| Base commit | `1cc5c798d1eada9a16463213b0776c01e99d36f9` | VERIFIED |
| PR #205 | OPEN / DRAFT, head `39c65e9e5ced9c407a6fce0bfe16beb85114bd50` — **untouched** | VERIFIED live |
| `packages/local-store` diff vs base | EMPTY (byte-identical) | VERIFIED |
| Local git | HEAD `1cc5c798`; no new commits | VERIFIED |
| Windows workflow failure-propagation repair | present (`windows-local.yml`, D1 pattern) | VERIFIED |
| Ubuntu masking pattern | present before this repair (`workspace-browser.yml`) | VERIFIED |

### 2.1 Every Cargo / tee pipeline in `workspace-browser.yml`

| Line (before) | Step | Command | Pattern | Defect? | In scope? |
|---|---|---|---|---|---|
| 38–43 | Check native Rust formatting | `cargo fmt … --check` | `if …; then exit 0; fi … exit 1` | **No** — propagates correctly | n/a |
| **64–65** | **Test native billing and inventory (debug + release)** | `cargo test --all-targets --locked …` | `… \| tee "$log" \|\| true` then `code=${PIPESTATUS[0]}` | **YES — masking** | **YES (repaired)** |
| 80 | Build native cashier integration fixture | `cargo build --locked …` | direct command, no tee | **No** | n/a |
| 104–105 | Run browser acceptance | `node scripts/verify-workspace-browser.cjs` | `… \| tee "$log" \|\| true` then `code=${PIPESTATUS[0]}` | YES — same pattern, but **node, not Cargo** | **NO (documented, §6)** |
| 131–132 | Build and review local desktop access UI (`run_check`) | `node apps/desktop/$name.cjs` | `… \| tee -a "$log" \|\| true` then `code=${PIPESTATUS[0]}` | YES — same pattern, but **node, not Cargo** | **NO (documented, §6)** |

**The Cargo masking defect affects ONE step** ("Test native billing and inventory in debug and release"), but that step runs the wrapper **twice** — `run_tests debug` and `run_tests release --release` — so **both the debug and release Ubuntu Cargo results were masked.** The two node pipelines share the identical defect class but are outside the authorized narrow Cargo scope and were left unchanged (§6).

### 2.2 Exact shell behavior of the defect

GitHub Actions runs a `shell: bash` step as `bash --noprofile --norc -eo pipefail {0}` (errexit **and** pipefail active). The defective wrapper:

```bash
cargo test … 2>&1 | tee "$log" || true     # (A)
local code=${PIPESTATUS[0]}                 # (B)
```

- With pipefail, the pipeline `cargo | tee` returns Cargo's nonzero code when Cargo fails.
- `|| true` then runs `true`, which **succeeds and resets `PIPESTATUS` to `(0)`**.
- Line (B) reads `PIPESTATUS[0]` **after** the reset → `code=0`.
- `if [ "$code" -ne 0 ]` is false → **no annotations emitted**; `return "$code"` returns 0 → `run_tests debug || exit $?` does not exit → **step is green despite Cargo failing.**

This was reproduced empirically (§4): a stub Cargo exiting 101 produced step exit 0 with no annotations.

---

## 3. The repair (Stage 3 — minimal, local only)

**File:** `.github/workflows/workspace-browser.yml`, "Test native billing and inventory in debug and release" step.

### 3.1 Before

```bash
esc() { sed -e 's/%/%25/g' -e 's/\r/%0D/g' -e 's/$/%0A/' | tr -d '\n'; }
run_tests() {
  local profile="$1"; shift
  local log; log="$(mktemp)"
  cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml "$@" 2>&1 | tee "$log" || true
  local code=${PIPESTATUS[0]}
  if [ "$code" -ne 0 ]; then
    sed -e 's/\x1b\[[0-9;]*m//g' "$log" > "$log.clean"
    { grep -E '^test .* FAILED$|^test result: FAILED' "$log.clean" | head -60 | esc; } | sed "s/^/::error::[$profile] failing tests: /"
    { grep -E '^error(\[|:)' "$log.clean" | head -30 | esc; } | sed "s/^/::error::[$profile] compiler errors: /"
    { awk '/^failures:$/{f=1} f' "$log.clean" | grep -vE '^test .* ok$' | head -120 | esc; } | sed "s/^/::error::[$profile] failure details: /"
  fi
  return "$code"
}
run_tests debug || exit $?
run_tests release --release || exit $?
```

### 3.2 After

```bash
set -o pipefail
esc() { sed -e 's/%/%25/g' -e 's/\r/%0D/g' -e 's/$/%0A/' | tr -d '\n'; }
run_tests() {
  local profile="$1"; shift
  local log; log="$(mktemp)"
  # Capture cargo's own exit code. With pipefail the `cmd | tee` pipeline
  # fails when cargo fails, so the `|| code=...` branch records PIPESTATUS[0]
  # (cargo's code) rather than tee's 0. A bare `|| true` would reset PIPESTATUS
  # to 0 and silently mask the failure. errexit does not abort an `||` list.
  local code=0
  cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml "$@" 2>&1 | tee "$log" || code=${PIPESTATUS[0]}
  if [ "$code" -ne 0 ]; then
    # Diagnostics run with errexit off: a grep with no match exits 1 and would
    # otherwise abort the step, masking cargo's real exit code and suppressing
    # annotations. The real code is returned below.
    set +e
    echo "::error::[$profile] command exit code: $code"
    sed -e 's/\x1b\[[0-9;]*m//g' "$log" > "$log.clean"
    { grep -E '^test .* FAILED$|^test result: FAILED' "$log.clean" | head -60 | esc; } | sed "s/^/::error::[$profile] failing tests: /"
    { grep -E '^error(\[|:)' "$log.clean" | head -30 | esc; } | sed "s/^/::error::[$profile] compiler errors: /"
    { awk '/^failures:$/{f=1} f' "$log.clean" | grep -vE '^test .* ok$' | head -120 | esc; } | sed "s/^/::error::[$profile] failure details: /"
    { tail -30 "$log.clean" | esc; } | sed "s/^/::error::[$profile] log tail: /"
  fi
  return "$code"
}
run_tests debug || exit $?
run_tests release --release || exit $?
```

### 3.3 Why this is correct (examined, not blindly copied)

- **`local code=0` + `|| code=${PIPESTATUS[0]}`:** when the pipeline fails, the `||` right-hand assignment reads `PIPESTATUS` **while it still reflects the failed pipeline** (the assignment has not yet executed), so `code` captures Cargo's real exit (`PIPESTATUS[0]`). On success the `||` branch is skipped and `code` stays 0. This is the exact mechanism the Windows reference relies on; it was verified empirically (§4), not assumed.
- **`set -o pipefail`:** explicit (the GH Actions bash default already enables it) so the wrapper is self-contained and the standalone test reproduces runner semantics faithfully.
- **`set +e` inside the diagnostic block:** a `grep` with no match exits 1; under errexit that would abort the step before `return "$code"`, masking the real code and suppressing annotations. Disabling errexit for diagnostics keeps them best-effort while the captured code is still returned. This mirrors the Windows reference's `set +e`.
- **`echo "::error::[$profile] command exit code: $code"` + log-tail annotation:** preserves the exact exit code and a log tail even when the grep patterns match nothing (e.g., a missing/empty log), so failure evidence survives raw-log expiry.
- **Fail closed:** `return "$code"` propagates Cargo's code; `run_tests … || exit $?` exits the step nonzero on any failure. Diagnostics cannot turn a failure into success (§4, missing-log and no-match cases).

### 3.4 Scope guarantees honored

- Cargo test target **unchanged**: `cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml "$@"` (debug) and `--release` (release). No filter changes, no conditional skips, no `--test-threads` forcing, no test weakened.
- `packages/local-store` production code, billing/payment/inventory/ledger/recovery logic, schema/migrations, SQLCipher/SQLite/OpenSSL dependencies: **untouched** (diff vs base EMPTY).
- PR #205, unrelated workflows, and other branches: **untouched**.
- The two node pipelines (browser acceptance, desktop `run_check`) were **not** modified (out of narrow Cargo scope; §6).

---

## 4. Failure-propagation test matrix (Stage 2 + Stage 4)

**Test artifact:** `scripts/test-ci-exit-propagation.sh` (new, in scope: "tests verifying that the CI shell wrapper correctly propagates exit codes"). It **extracts the actual step body from the workflow file** (no copy/paste drift) and executes it under `bash --noprofile --norc -eo pipefail` — exactly the GitHub Actions `shell: bash` invocation — with a controlled stub Cargo on `PATH`. It also runs the historical `|| true` wrapper as a contrast.

Run: `bash scripts/test-ci-exit-propagation.sh` (exit 0 = all propagation assertions hold).

### 4.1 BEFORE the repair (defect reproduced)

```
== Matrix: actual extracted workflow wrapper (bash -eo pipefail) ==
  PASS: cargo 0 => step 0
  PASS: success has no failure annotations
  PASS: success log preserved
  FAIL: cargo 1 => step 0 (want 1)
  FAIL: cargo 1 suppressed annotations
  FAIL: cargo 1 exit-code annotation missing
  PASS: cargo 1 log preserved
  FAIL: cargo 101 => step 0 (want 101)
  FAIL: cargo 101 suppressed annotations
  FAIL: cargo 101 exit-code annotation missing
  PASS: cargo 101 log preserved
  FAIL: missing log => step 0 (want 101)
  FAIL: missing log lost exit-code annotation
  FAIL: no grep match => step 0 (want 101)
  PASS: failing log retains exact cargo output
== Contrast: historical '|| true' wrapper (must mask) ==
  PASS: historical '|| true' masks cargo 101 as step 0 (defect reproduced)
  PASS: historical '|| true' suppresses failure annotations (defect reproduced)
RESULT: 8 passed, 9 failed   (HARNESS_EXIT=1)
```

### 4.2 AFTER the repair (propagation verified)

```
== Matrix: actual extracted workflow wrapper (bash -eo pipefail) ==
  PASS: cargo 0 => step 0
  PASS: success has no failure annotations
  PASS: success log preserved
  PASS: cargo 1 (tee ok) => step 1
  PASS: cargo 1 emits failure annotations
  PASS: cargo 1 exit-code annotation present
  PASS: cargo 1 log preserved
  PASS: cargo 101 (tee ok) => step 101
  PASS: cargo 101 emits failure annotations
  PASS: cargo 101 exit-code annotation present
  PASS: cargo 101 log preserved
  PASS: missing log => step still 101 (fail closed)
  PASS: missing log still reports exit code
  PASS: no grep match => step still 101 (errexit-safe diagnostics)
  PASS: failing log retains exact cargo output
== Contrast: historical '|| true' wrapper (must mask) ==
  PASS: historical '|| true' masks cargo 101 as step 0 (defect reproduced)
  PASS: historical '|| true' suppresses failure annotations (defect reproduced)
RESULT: 17 passed, 0 failed   (HARNESS_EXIT=0)
```

### 4.3 Coverage of the required Stage 2 cases

| Required case | Covered by | Result |
|---|---|---|
| 1. Cargo exits 0 | `success` | step 0, no failure annotations ✓ |
| 2. Cargo exits 1 | `fail1` | step 1 ✓ |
| 3. Cargo exits 101 | `fail101` | step 101 ✓ |
| 4. Cargo nonzero while tee succeeds | `fail1`/`fail101` (tee always 0) | exact code retained ✓ |
| 5. Cargo nonzero + diagnostics encounter missing files | `missinglog` (log deleted before diagnostics) | step still 101, exit-code annotation present ✓ |
| 6. Log output preserved | `success`/`fail*`/`fidelity` | exact Cargo output retained in log ✓ |
| 7. Actual Cargo exit code retained | all failure cases | step exit == Cargo exit ✓ |
| Extra: grep-no-match resilience (errexit) | `nomatch` | step still 101 ✓ |
| Extra: historical defect contrast | `old.sh` | masks 101→0, suppresses annotations ✓ |

### 4.4 Static checks (Stage 4)

| Check | Result |
|---|---|
| `bash -n` on extracted fixed step | OK (syntax valid) |
| YAML parse (`yaml.safe_load`) | OK — job `browser`, 14 steps, all named steps intact |
| Cargo step structural assertions | `set -o pipefail` + `local code=0` + `\|\| code=${PIPESTATUS[0]}` + `set +e`; target unchanged; no residual `\|\| true` in code |
| `node scripts/verify-windows-release.mjs` | **40/40 Windows release-identity checks passed** (no regression; verifier uses Node built-ins only) |
| Residual `\|\| true` in Cargo step | NONE (only an explanatory comment mentions it) |

> The full `npm run verify` suite was **not** run: `node_modules` is absent and the suite validates application/financial code unrelated to this CI-shell-only change. The relevant workflow/static checks above were run. No verifier asserts `workspace-browser.yml` content (confirmed by search), so the repair breaks no static guard.

---

## 5. GitHub Actions runs (existing evidence; no new run triggered)

**No new GitHub Actions run was triggered** — publication is not authorized. The runs below are the existing evidence on `d668306`, reconfirmed live this mission:

| Workflow | Run ID | Conclusion | Meaning |
|---|---|---|---|
| Windows local (`windows-local.yml`) | 46412880822 | **failure** | release local-store: 203 passed / 5 failed / 6 ignored (271.29s, exit 101); debug step skipped; desktop compile + 9 native tests success |
| Browser (`workspace-browser.yml`) | 46412881341 | "success" | **INVALID as test evidence** — produced by the masking defect repaired here |
| CI (`ci.yml`) | 46412881267 | failure | lint/types/build success; Dependency audit failure (3 pre-existing advisories; separate concern) |

The corrected Ubuntu workflow must be executed (after publication authorization) to replace the invalid "success" of run 46412881341 with an honest result.

---

## 6. Out-of-scope node pipelines (documented, NOT modified)

The same `| tee … || true` + `PIPESTATUS` masking pattern exists in two **node** steps of `workspace-browser.yml`:
- "Run browser acceptance" (`node scripts/verify-workspace-browser.cjs`, lines ~104–105).
- "Build and review local desktop access UI" (`run_check`, `node apps/desktop/$name.cjs`, lines ~131–132).

These are **not Cargo** test pipelines. The mission's authorized scope is "Ubuntu **Cargo** test failure propagation" and "no unrelated cleanup," so they were **left unchanged**. They are the same defect class and should be repaired in a **separate, explicitly authorized follow-up** (the same `|| code=${PIPESTATUS[0]}` + `set +e` pattern applies). They do not affect the Cargo evidence-integrity objective of this mission.

---

## 7. Honest cross-platform baseline (Stage 5)

**Live Cargo execution of the corrected workflow is BLOCKED** (publication not authorized; no GitHub Actions trigger). **Local Cargo execution is BLOCKED** (no Rust toolchain, no Windows host, crates.io egress blocked). No platform result is inferred.

| Test environment | Debug | Release |
|---|---|---|
| **Ubuntu** | **BLOCKED** — corrected workflow not executed; prior result was masked (invalid). Actual Cargo result NOT VERIFIED. | **BLOCKED** — corrected workflow not executed; prior result was masked (invalid). Actual Cargo result NOT VERIFIED. |
| **Windows** | **NOT TESTED** — debug step skipped in run 46412880822 (workflow skips debug after release fails). | **FAILED (historical, run 46412880822 on `d668306`)** — 203 passed / 5 failed / 6 ignored, exit 101. Not re-executed this mission. |

### 7.1 The five previously identified tests — individual status

Execution of each test individually and in the full suite is **BLOCKED** in this environment (no Rust/Windows; CI not triggered). The table records the **last actual Windows release result** (run 46412880822) and the source-analysis classification from the Nov 30 root-cause investigation — **not** a newly verified result.

| Test | Last actual Windows release | Individual re-run | Source classification (analysis, NOT verified) |
|---|---|---|---|
| `billing::reliability_tests::cash_credit_and_zero_tax_ledgers_are_correct_per_invoice` | FAILED (`InvalidPayment`, 206:51) | BLOCKED | Platform-independent (cash-with-customer guard) |
| `inventory_recovery::tests::missing_product_multi_row_guard_and_new_delivery_after_ack` | FAILED (`StatementChangedRows(0)`, 355:34) | BLOCKED | Platform-independent (test SQL id `'rice'` vs seeded `'item'`) |
| `lan_authority::tests::migration_from_frozen_v11_preserves_records_and_rejects_partial_schema_collision` | FAILED (schema `assert_eq`, 509:5) | BLOCKED | Windows-specific CRLF |
| `payments::phase3::concurrent_credit_limit_never_exceeds_customer_cap` | FAILED (panic text truncated) | BLOCKED | Platform-independent (`StockConflict` vs expected `CreditLimit`) |
| `recovery::tests::version_eleven_backup_remains_verifiable_and_restorable_after_lan_migration` | FAILED (panic text truncated) | BLOCKED | Windows-specific CRLF |

### 7.2 Newly exposed failures — expectation, NOT a verified result

Once the corrected Ubuntu workflow executes, the **three platform-independent failures** (billing, inventory, payments) are **expected to surface on Ubuntu** (they were previously masked). The **two CRLF failures** (lan_authority, recovery) are **expected to pass on Ubuntu** (LF checkout). This is a **source-analysis prediction**, explicitly **NOT VERIFIED** until the corrected workflow runs. The repair's purpose is to make that evidence trustworthy; it does not itself change any test outcome.

---

## 8. Remaining blockers

1. **Publication authorization** — required to commit/push the patch and trigger the corrected Ubuntu workflow on GitHub Actions. Without it, the honest Ubuntu Cargo result cannot be obtained.
2. **Local Cargo reproduction** — BLOCKED (no Rust toolchain, no Windows, crates.io egress blocked).
3. **Windows debug local-store** — NOT TESTED (skipped); would require a Windows run with debug enabled.
4. **Exact panic text for payments/recovery** — still UNAVAILABLE from prior annotations (truncated); raw logs egress-blocked.
5. **Node-pipeline masking** (§6) — same defect class, out of scope here; needs a separate authorized follow-up.
6. **The five test failures themselves** — NOT repaired (financial-engine repairs are out of scope and await authorization + the honest baseline this repair enables).

---

## 9. Explicit non-modification confirmation

- **Financial production code:** `packages/local-store` diff vs base `1cc5c798` is **EMPTY**. Billing, payment, inventory, ledger, and recovery logic **unchanged**.
- **Database schema / migrations:** unchanged.
- **SQLCipher / SQLite / OpenSSL dependencies:** unchanged; no dependency upgrades; `Cargo.lock` untouched.
- **Existing financial assertions / test filters / test targets:** unchanged; no test suppressed, skipped, or weakened.
- **PR #205:** untouched (OPEN/DRAFT, head `39c65e9e`).
- **Unrelated workflows / branches:** untouched. Only `workspace-browser.yml` (Cargo step) and the new `scripts/test-ci-exit-propagation.sh` were changed/added this mission.
- **No merge, deployment, release, or signing.** No commit or push (HEAD remains `1cc5c798`). No GitHub Actions triggered.

---

## 10. Files changed this mission (local, uncommitted)

| File | Change |
|---|---|
| `.github/workflows/workspace-browser.yml` | Cargo test wrapper: `set -o pipefail`, `local code=0`, `\|\| code=${PIPESTATUS[0]}`, `set +e` diagnostics, exit-code + log-tail annotations. Node pipelines unchanged. |
| `scripts/test-ci-exit-propagation.sh` | NEW — reproducible shell-level exit-code propagation regression test (extracts the real step; 17 assertions). |

**Next step (awaiting authorization):** commit these two files to `arena/5a84dfd6-sornio`, push, and trigger the Ubuntu `workspace-browser.yml` run to capture the honest debug/release Cargo results and confirm the predicted exposure of the three platform-independent failures. **Stopped here per the mission stop conditions.**
