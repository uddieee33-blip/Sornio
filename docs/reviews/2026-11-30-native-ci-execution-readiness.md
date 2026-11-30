# SORNIO — Native CI Execution Readiness

**Date:** 2026-11-30 · **Mission:** pre-publication audit of the Native CI Coverage Gap Closure patchset,
then preparation for genuine GitHub Actions validation. Engineering verification only — no feature work.
**Operating rules honored:** live forensics first; all uncommitted work preserved; PR #205 untouched; no
Bengali/other language; no financial/schema change; no duplicate installer workflow; **no commit, push,
branch publication, PR, merge, deploy, sign, or release**.

---

## 1. Executive verdict: **CONDITIONALLY READY**

The patchset is fully identified and integrity-audited. A **critical failure-masking defect was found and
repaired** (the Windows cargo steps could swallow a non-zero exit). All locally-verifiable safeguards pass,
command-manifest regression detection is demonstrated, the Cargo lock is statically consistent, and PR #205
is untouched. Publication is **conditional on GitHub Actions executing what this sandbox cannot**: the
Windows compilation of `sornio-desktop`, its nine native tests, and `rustfmt --check`. Those remain
**BLOCKED** here (no Rust toolchain, egress to rust-lang/crates.io blocked, no Windows runner, no push
authorization). A local static PASS is **not** a native compilation PASS; this report does not claim one.

Not READY FOR PUBLICATION (native execution unverified). Not BLOCKED (the patchset itself is sound and
publishable; the blockers are environmental verification gates, not patchset defects). Not PATCHSET
RECOVERY REQUIRED (the patchset is fully recovered and identified).

---

## 2. Repository identity

| Item | Observed value |
|---|---|
| Remote | `origin` → `https://github.com/uddieee33-blip/Sornio.git` |
| Branch | `arena/5a84dfd6-sornio` (no upstream; **not published** — absent from `git ls-remote`) |
| Base / HEAD SHA | `1cc5c798d1eada9a16463213b0776c01e99d36f9` ("Merge pull request #145…"); HEAD == merge-base with `origin/main` (no commits beyond base) |
| Working tree | modified (uncommitted) |
| Staged files | **0** |
| Unstaged modified | **26** |
| Untracked files | **22** |
| PR #205 | **OPEN / DRAFT / MERGEABLE**, head `39c65e9e5ced9c407a6fce0bfe16beb85114bd50`, base `main` — **untouched** |
| Cargo structure | **two independent packages, no workspace, no root Cargo.toml**: `sornio-local-store` (`packages/local-store`), `sornio-desktop` (`apps/desktop/src-tauri`) |
| Rust toolchain | **UNAVAILABLE** — `rustc`/`cargo`/`rustfmt`/`cargo-fmt`/`rustup` all absent; no `~/.cargo`/`~/.rustup`; apt-cache empty |
| Rust egress | **BLOCKED** — static.rust-lang.org / crates.io / index.crates.io / static.crates.io all curl exit 35 (HTTP 000) |
| GitHub Actions | **ACCESSIBLE** (read). **No runs for this branch** (`gh run list --branch arena/5a84dfd6-sornio` → `[]`); all recent runs belong to PR #205's branch `arena/ba287d8e-sornio` |
| Node / Python | v22.22.3 / 3.11.2 |

**Native CI patchset — exact files** (this + prior native-CI mission):
- *Pure native-CI (4):* `.github/workflows/windows-local.yml`, `apps/desktop/src-tauri/Cargo.toml`,
  `apps/desktop/src-tauri/Cargo.lock`, `scripts/verify-desktop-contract.mjs`.
- *Shared with the Assamese feature (4):* `apps/desktop/src-tauri/build.rs`,
  `apps/desktop/src-tauri/src/main.rs`, `apps/desktop/src-tauri/capabilities/local-workspace.json`,
  `apps/desktop/src-tauri/permissions/workspace.toml`.
- The remaining 18 modified + 22 untracked files are the Assamese localization patchset (preserved).

---

## 3. Defects found

### D1 — CRITICAL — Windows cargo steps masked failures (FOUND & REPAIRED this mission)
- **Root cause:** the pattern `set -o pipefail; cmd 2>&1 | tee "$log" || true; code=${PIPESTATUS[0]}`
  resets `PIPESTATUS` to `(0)` when `|| true` runs. With `pipefail`, a failing `cmd` makes the pipeline
  fail, which triggers `|| true`, which clobbers `PIPESTATUS`. `code` then reads `0` and the step exits 0
  **even when cargo fails**. Empirically proven: `bash -c 'set -o pipefail; (exit 101) | tee f || true;
  echo ${PIPESTATUS[0]}'` → `0`.
- **Affected:** the new desktop step **and** the pre-existing release/debug local-store steps and the
  installer step in `windows-local.yml` (all four shared the identical bug). This directly defeated the
  mission objective — a broken desktop binary could pass CI.
- **Repair:** `code=0; cmd 2>&1 | tee "$log" || code=${PIPESTATUS[0]}` (capture in the `||` branch; errexit
  does not abort an `||` list). Verified under `bash -eo pipefail`: failing cmd → `code=101`, success →
  `code=0`, mid-script failure propagates via `exit "$code"`. Applied to all four steps; the misleading
  comment was corrected. Stub-cargo proof: failing test → step exit **101**, compile error → **101**,
  success → **0**.
- **Scope note:** this repairs pre-existing committed lines in the same workflow (transparent in §6/§9).
  It strengthens safeguards; it weakens no test or assertion.

### D2 — CRITICAL — `build.rs` command manifest drift (repaired prior mission; RE-VERIFIED)
- `build.rs` previously declared 48 commands, omitting `set_ui_language` (main.rs registers 49). Now
  **49 / 49 / 49 / 49** across `#[tauri::command]` / `generate_handler!` / `build.rs` / permissions, no
  duplicates, `set_ui_language` present in all. The contract verifier §1b now asserts `build.rs ==
  generate_handler!` and was proven to reject missing/extra/duplicate/malformed manifests (§7).

### Rust implementation audit — NO new defects
The helper extraction is **behavior-preserving** (line-by-line equivalence to the pre-extraction code):
- `validate_ui_language` (main.rs:119) ≡ the old inline `if !UI_LANGUAGE_CODES.contains(...)` guard; strict,
  **no trimming** (command path). Returns `invalid_language` for anything off the allow-list.
- `normalize_ui_language` (:133) ≡ the old read-path `trim()` + allow-list check; tolerant of file
  whitespace/newlines, never invents a code.
- `read_ui_language_at` (:144) / `read_ui_language` (:151): missing/unreadable/invalid → `None`; never errors.
- `write_ui_language` (:158): `create_dir_all(parent)` → write `ui-language.txt.partial` → `rename` (atomic;
  Windows `rename` replaces existing). Path is `app_local_data_dir()/ui-language.txt` (fixed filename); the
  language is validated before IO and only ever written as file **content**, never used in the path → **no
  path traversal**. Stale partial never blocks a new save.
- `set_ui_language` (:234): validate → scoped `run_scoped` no-op → write sidecar; never mutates the store.
- `AccessStatusResponse`: `#[serde(flatten)]` + `skip_serializing_if = Option::is_none` → additive optional
  `language`; historical `{configured,unlocked}` shape preserved.
- No test-only behavior leaks into production: the three helpers are production-used; tests are `#[cfg(test)]`;
  `serde_json`/`tempfile` are dev-only. No changed return semantics, error handling, or permissions.

---

## 4. Native test matrix (nine tests, `sornio-desktop`, `src/main.rs`)

All nine are **BLOCKED** for execution here (no Rust toolchain). Each was audited for what it verifies,
whether it exercises production code, real-store vs mock, and failure-case coverage. **None could pass while
the core implementation is broken** — each has real negative assertions. They use a **real temporary
SQLCipher store / real file IO**, not mocks (except none).

| Test (line) | Result | What it verifies / evidence |
|---|---|---|
| `every_supported_language_code_is_accepted_and_round_trips` (:957) | **BLOCKED** | All 23 codes accepted + write/read round-trip; allow-list len 23, en/as first. Production helpers; real temp file. |
| `unsupported_language_codes_are_rejected_before_io` (:972) | **BLOCKED** | Invalid codes (`xx`,``,`EN`,`as-IN`,`../evil`,`as\0`,`123`,`assamese`) → `invalid_language`; strict command path vs tolerant read path. Negative test. |
| `missing_preference_defaults_to_none` (:986) | **BLOCKED** | Nonexistent file → `None`. Production `read_ui_language_at`; real temp dir. |
| `corrupted_preference_recovers_to_default` (:994) | **BLOCKED** | Corrupt/partial/empty/multiline contents → `None`; valid write recovers. Real file IO. |
| `preference_persistence_is_atomic_and_leaves_no_partial` (:1006) | **BLOCKED** | Exact bytes written, no `.partial` left, overwrite, stale-partial recovery. Checks raw file content. |
| `preference_survives_restart_and_repeated_switching` (:1024) | **BLOCKED** | Write→fresh-read (disk persistence = restart) + repeated switching. Real file IO. |
| `language_command_requires_unlocked_matching_scope_and_validates_first` (:1038) | **BLOCKED** | **Genuinely calls `Workspace::run_scoped`** on a real `Store::open`+`provision_owner` store: matching scope OK, wrong scope rejected, locked rejected; validate-before-IO (no file on invalid). Not a helper-only test. |
| `workspace_access_response_is_additive_and_backward_compatible` (:1071) | **BLOCKED** | Real `AccessStatusResponse` serde: `None`→`{configured,unlocked}`, `Some("as")`→adds `language`. |
| `language_preference_is_a_sidecar_outside_the_encrypted_database` (:1090) | **BLOCKED** | Language writes never modify the SQLCipher DB file (before==after); pref ≠ db. Real store. |

**Honest limitations (NOT TESTED even in CI by these tests):** an actual mid-write *crash* (only stale-partial
recovery is tested); the full Tauri IPC wrapper of `set_ui_language` (the test exercises the real `run_scoped`
boundary it delegates to, not `tauri::State` plumbing); a full backup/restore *cycle* (isolation is proven;
actual backup/restore mechanics remain covered by the existing `sornio-local-store` recovery suite in CI).

**Mission test-matrix rollup:** Language validation BLOCKED · Preference persistence BLOCKED · Restart
behavior BLOCKED · Scoped authorization BLOCKED · Access-status compatibility BLOCKED · Sidecar isolation
BLOCKED. (Static design audit: VERIFIED sound; execution: BLOCKED pending GitHub Actions.)

---

## 5. Workflow evidence — which package each workflow compiles/tests

| Workflow | Runner | Compiles / tests | Notes |
|---|---|---|---|
| `ci.yml` | ubuntu | No Rust compile; `npm run verify` → `verify:desktop-contract` (**39**, incl. `build.rs` sync) + `verify:desktop-i18n` (**9**); `cargo audit` both lockfiles | No paths filter → runs on every PR incl. docs-only. Static command/permission/capability gate. |
| `workspace-browser.yml` | ubuntu | `cargo fmt` both manifests; `cargo test --all-targets` **local-store only**; bridge example; 13 browser checks incl. `check-language` | Desktop bin not compiled (Linux lacks WebView2/WebKit GUI libs). |
| `windows-local.yml` | **windows-latest** | `cargo test --all-targets` local-store (debug+release); **NEW: `cargo test --all-targets --locked` `sornio-desktop`** (production binary + 9 tests, incl. `cfg(windows)` vault/rfd); `tauri build` release installer; installed-app acceptance | Desktop step runs **before** the installer; reuses toolchain/cache/Perl; **no new installer artifact**; all four cargo steps now fail closed (D1). |
| `windows-desktop.yml` | ubuntu/windows | C# hosted preview — **NOT the product**, manual-only | Unchanged. |
| `replication-postgres.yml` | ubuntu | `cargo test` local-store (replication filters) | Unchanged. |

**Trigger verification:** a PR with desktop Rust changes to `main` triggers `windows-local.yml`
(paths `apps/desktop/**` covers `src/main.rs`, `Cargo.toml`/`.lock`, `build.rs`, capabilities, permissions,
test helpers), `ci.yml` (no filter), and `workspace-browser.yml` (`apps/desktop/**`). Docs-only changes do
**not** trigger the expensive Windows build (path filter excludes `docs/**`). No path filter accidentally
excludes desktop Rust sources. `verify-windows-release.mjs` (**40**) confirms exactly one installer workflow.

---

## 6. Regression evidence (all executed locally this mission, PASS)

| Check | Result |
|---|---|
| Desktop contract verifier | **39 PASS** |
| Assamese desktop i18n verifier | **9 PASS** |
| Windows release-identity verifier | **40 PASS** |
| Schema verifier | **92 PASS** (SCHEMA_VERSION **12** unchanged) |
| Money verifier | **12 PASS** |
| Business-domain verifier | **PASS** |
| 22-language web i18n verifier | **PASS** (22 × 2751) |
| Desktop TypeScript (`tsc --noEmit`) | **PASS** |
| Desktop production build (`vite build`) | **PASS** (493.93 kB / gzip 133.34 kB) |
| Browser `check-language` (real Chromium) | **PASS** (Assamese switch, restart persistence, offline, repeated switching, zero browser storage) |
| Browser `check-ui` (real Chromium) | **PASS** (full English acceptance) |
| Browser `check-inventory-refresh` (real Chromium) | **PASS** |
| Cargo lock consistency (TOML parse) | **VERIFIED (static)** — dev-only deps; single satisfying versions; lock deps == manifest; graph closed (451 pkgs); only +2 edges vs HEAD; local-store lock untouched. Authoritative `--locked` confirmation pending CI. |

**Product safety:** Assamese **642** keys (en 642); desktop locales = `as/en/pa` only (**no other language
started**); **no browser storage** for language (harness asserts empty); **no migration**; SCHEMA_VERSION 12;
`packages/` financial engine **byte-identical** to baseline; invoice locale + ASCII quantity seeds intact
(i18n verifier); PR #205 untouched. No verification infrastructure was duplicated.

---

## 7. Adversarial verification (isolated `/tmp` fixtures; real patchset never modified)

| # | Scenario | Expected check | Outcome |
|---|---|---|---|
| 1 | `set_ui_language` removed from `build.rs` | contract §1b | **DETECTED** (exit 1, "build.rs AppManifest commands and generate_handler! differ") |
| 2 | command in `generate_handler!` omitted from `build.rs` | contract §1b | **DETECTED** (exit 1) |
| 3 | duplicate build-manifest command | contract §1b | **DETECTED** (exit 1) |
| 3b | extra `build.rs` command not registered | contract §1b | **DETECTED** (exit 1) |
| 3c | malformed/unparseable manifest | contract §1b length guard | **DETECTED** (exit 1, "build.rs declares 0 commands") |
| 4 | unsupported locale to validator | native test :972 | **NOT TESTED** (needs Rust execution) |
| 5 | corrupted preference file | native test :994 | **NOT TESTED** |
| 6 | missing preference file | native test :986 | **NOT TESTED** |
| 7 | persistence restart | native test :1024 | **NOT TESTED** |
| 8 | unauthorized scoped command | native test :1038 | **NOT TESTED** |
| 9 | desktop test failure | workflow step fail-closed | **VERIFIED (stub cargo)** — step exits 101 + annotation; real cargo failure NOT TESTED |
| 10 | desktop compilation failure | workflow step fail-closed | **VERIFIED (stub cargo)** — step exits 101 + annotation; real cargo failure NOT TESTED |

After every scenario the fixture was restored; the **real patchset re-verified intact** (contract 39 PASS,
`build.rs`/`main.rs` diffs unchanged). Scenarios 4–8 are covered by the native tests but cannot be executed
without a toolchain → explicitly **NOT TESTED**.

---

## 8. Remaining blockers (categorized)

- **Toolchain:** `rustc`/`cargo`/`rustfmt` absent; egress to rust-lang/crates.io blocked (curl 35). The nine
  native tests, desktop compilation, and `rustfmt --check` cannot run here. `Cargo.lock` was hand-edited
  (+2 dev-dep edges to already-resolved packages); static consistency VERIFIED, but `cargo --locked` is the
  authoritative confirmation and is pending. Rust written to rustfmt style (0 lines >100 cols) but **not
  machine-formatted**.
- **GitHub Actions:** accessible (read) but **no run exists for this patchset** (branch unpublished). CI
  requires commit + push (not authorized). Recent runs are PR #205's, **not** evidence for this patchset.
- **Windows hardware:** no physical Windows 11 machine; installed-app acceptance runs on the CI runner only.
- **WebView2:** Windows Bengali-numeral rendering (`₹১,২৫০.৫০`) and receipt printing unverified (full-ICU
  WebView2 expected; the local stripped Chromium omits the `as` locale). Native acceptance pending.
- **Assamese native-speaker review:** still **TRANSLATED — AWAITING NATIVE LINGUISTIC REVIEW**; no approval claimed.

---

## 9. Publication instructions (PROPOSED — not executed)

The native-CI coverage is **inseparable** from the Assamese feature it tests: `main.rs` holds both the
language command/sidecar (Assamese) and the testability helpers + nine tests (native-CI); `build.rs`,
capabilities and permissions are shared. The four pure native-CI files cannot be published alone meaningfully
(the dev-deps/tests/manifest check all depend on the Assamese `main.rs`/`build.rs`). **No unrelated changes
exist to drop** — the Assamese work is the related feature under test. Publish as one coherent unit:

1. *(Requires explicit authorization)* stage the full patchset on `arena/5a84dfd6-sornio` (base
   `1cc5c798`); a single commit is appropriate since the feature and its CI coverage are one unit. Suggested
   message: `Assamese desktop localization + native Windows CI coverage (desktop binary compile + 9 tests,
   build.rs manifest gate, fail-closed cargo steps)`.
2. `git push origin arena/5a84dfd6-sornio` (branch does not yet exist remotely).
3. Open a **draft** PR to `main` (do **not** touch PR #205). Expected workflows on the patchset's own commit:
   `ci.yml` (static gates incl. `build.rs` sync + i18n), `workspace-browser.yml` (fmt + `check-language`),
   `windows-local.yml` (desktop compile + 9 native tests + local-store suites + installer acceptance).
4. Read the run IDs/URLs for **this** commit; confirm the desktop step compiled `sornio-desktop` and the nine
   tests passed; confirm `rustfmt --check` and `--locked` passed. Only then mark Windows compilation VERIFIED.
5. If `rustfmt` requests changes, apply `cargo fmt` and re-push (do not weaken the fmt gate).

**Conflict note:** `origin/main` == base `1cc5c798` (no upstream divergence). PR #205 overlaps
`windows-local.yml`, `CheckoutPanel.tsx`, `SavedInvoice.tsx`, `billing-types.ts`, `pa.json`, `package.json`,
web locales — a future integration concern, **not** modified here.

**Stop here.** No publication, commit, push, PR, merge, deploy, sign, or release was performed. Await authorization.