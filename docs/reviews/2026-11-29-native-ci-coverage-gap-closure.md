# SORNIO — Native CI Coverage Gap Closure

**Date:** 2026-11-29 · **Branch:** `arena/5a84dfd6-sornio` @ `1cc5c798` (base; patchset uncommitted)
**Mission:** make it impossible for a broken Windows desktop Rust implementation to pass CI simply
because `packages/local-store` compiles. The complete desktop application must receive native Windows
compilation coverage.
**Strict restrictions honored:** PR #205 untouched (OPEN/DRAFT, head `39c65e9e`); no merge/deploy/release;
no financial-logic or schema changes (`packages/` diff empty); no unrelated refactoring; **no commit/push**;
Assamese patchset preserved (642-key catalogue intact); no Bengali started.

---

## 1. Audit — what CI actually compiles today

**Cargo structure (verified, not assumed):** there is **no Cargo workspace and no root `Cargo.toml`**.
Two independent packages, each with its own `Cargo.lock`:

| Package | Path | Kind | Windows-only deps |
|---|---|---|---|
| `sornio-local-store` | `packages/local-store` | lib + example `cashier_review_bridge` | `fs2`, `zeroize`, `keyring` (windows-native) |
| `sornio-desktop` | `apps/desktop/src-tauri` | **Tauri binary** (`src/main.rs`, 49 commands) | `rfd` (file dialogs) |

`sornio-desktop` depends on `sornio-local-store` by path. The Windows vault (`device.rs`) is
`#[cfg(windows)]`-gated in `lib.rs`; `main.rs` uses `device::initialize` on Windows and a stub elsewhere.

**Workflow audit (all 9 workflows read in full):**

| Workflow | Runner | Native compilation it performs | Gap |
|---|---|---|---|
| `ci.yml` | ubuntu | none (Node lint/typecheck/build/`verify`; `cargo audit` of both lockfiles) | no Rust compile |
| `workspace-browser.yml` | ubuntu | `cargo fmt` both manifests; `cargo test --all-targets` **local-store only**; builds bridge example; 13 browser checks | **desktop bin never compiled** (Linux lacks WebView2/WebKit GUI libs) |
| `windows-local.yml` | **windows-latest** | `cargo test --all-targets` **local-store only** (debug+release); `tauri build` installer (compiles desktop bin in release as a side effect); bridge build; installed-app acceptance | **no desktop `cargo test`; no desktop unit tests; build.rs manifest unvalidated** |
| `windows-desktop.yml` | ubuntu/windows | C# `desktop/windows` hosted preview — **NOT the product**, manual-only | n/a |
| `replication-postgres.yml` | ubuntu | `cargo test` local-store (replication filters) | local-store only |
| `android-review.yml`, `mobile.yml`, `refresh-catalogues.yml`, `repair-security-locales.yml` | ubuntu | no desktop Rust | n/a |

**The precise gap:** the desktop binary `sornio-desktop` (which contains the new multilingual Rust) is
compiled **only** as a side effect of the heavy `tauri build` installer step. There is **no focused
`cargo build`/`cargo test` of the desktop package**, **zero unit tests in the binary crate**, and the
`build.rs` Tauri command manifest is **not cross-checked** by anything.

### Defect found in the Assamese patchset (now fixed)
`apps/desktop/src-tauri/build.rs` declares the Tauri ACL command manifest via
`AppManifest::new().commands(&[...])`. It listed **48** commands — **`set_ui_language` was missing** —
while `main.rs` `generate_handler!` registers **49**. `tauri-build` generates per-command permissions from
this manifest; a registered command absent from it ships without its generated ACL entry and can be
silently denied at runtime. The existing contract verifier checked `generate_handler!` ↔ permissions ↔
renderer but **never read `build.rs`**, so this passed CI. **Fixed** (added `set_ui_language`) and a new
static check now prevents regression.

---

## 2. Changes made (narrowly scoped, additive)

| File | Change | Purpose |
|---|---|---|
| `apps/desktop/src-tauri/build.rs` | +`"set_ui_language"` (48→49) | complete the Tauri command manifest |
| `scripts/verify-desktop-contract.mjs` | +§1b: `build.rs` AppManifest == `generate_handler!` (37→**39** checks) | static command-registration gate, runs locally + in `ci.yml` |
| `apps/desktop/src-tauri/src/main.rs` | extract `validate_ui_language` / `normalize_ui_language` / `read_ui_language_at` (behavior-preserving); +`#[cfg(test)] mod tests` (**9 tests**) | make the language logic natively testable; add regression coverage |
| `apps/desktop/src-tauri/Cargo.toml` | +`[dev-dependencies] serde_json = "1", tempfile = "3"` | test-only; no runtime dep added |
| `apps/desktop/src-tauri/Cargo.lock` | +2 dependency edges on `sornio-desktop` | both packages already resolved (serde_json 1.0.154, tempfile 3.27.0); no version changes |
| `.github/workflows/windows-local.yml` | +1 step: `cargo test --all-targets` of **sornio-desktop** (Windows) | compile + test the complete desktop binary incl. Windows-only modules |

**No new workflow file** (avoids duplication and the `verify-windows-release.mjs` "one installer" guard).
The desktop test step reuses the existing Windows runner, `dtolnay/rust-toolchain@stable`,
`Swatinem/rust-cache` (already caches both `packages/local-store` and `apps/desktop/src-tauri`), and the
Perl-on-PATH setup for vendored OpenSSL. It builds **no installer** and uploads **no artifact**.

### Why this architecture (not duplication)
- **Static command/permission/capability validation** already runs on every PR via `ci.yml` →
  `npm run verify` → `verify:desktop-contract` (now incl. `build.rs` sync) + `verify:desktop-i18n`. That is
  the equivalent coverage for Stage 2's "checks Tauri command registration / validates permissions and
  capabilities" — proven, not duplicated into the Windows job.
- **Native Windows compilation + tests** is the genuinely missing piece, added once to `windows-local.yml`.
- A Linux desktop-bin compile was **not** added: Tauri on Linux needs WebKitGTK system libraries the ubuntu
  runner does not install, and the mission targets Windows. The Windows job compiles the `cfg(windows)`
  modules (vault, `rfd`) that Linux cannot.

---

## 3. Exact compilation / test commands

**Windows CI (the new step in `windows-local.yml`, debug profile, overflow checks active):**
```bash
cargo test --all-targets --locked \
  --manifest-path apps/desktop/src-tauri/Cargo.toml \
  --target-dir apps/desktop/src-tauri/target
```
`--all-targets` compiles the **production binary** (`main.rs`, no `cfg(test)`) **and** the unit-test
harness, so the complete desktop application must compile for the step to pass. The frontend is built
first (`npm run build --prefix apps/desktop`) because `tauri::generate_context!` embeds `../dist`.

**Existing commands retained unchanged (still required by `verify-windows-release.mjs`):**
```bash
cargo test --all-targets --release --locked --manifest-path packages/local-store/Cargo.toml --target-dir apps/desktop/src-tauri/target
cargo test --all-targets --locked --manifest-path packages/local-store/Cargo.toml --target-dir apps/desktop/src-tauri/target
npm run desktop:build --prefix apps/desktop          # tauri build --bundles nsis (release installer)
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check   # workspace-browser.yml
```

**Local static gates (run this mission, all PASS):**
```bash
node scripts/verify-desktop-contract.mjs    # 39 checks (incl. build.rs == generate_handler!)
node scripts/verify-desktop-i18n.mjs        # 9 checks
node scripts/verify-windows-release.mjs     # 40 checks (one-installer guard intact)
python3 scripts/verify-local-schema.py      # 92 checks (SCHEMA_VERSION 12 unchanged)
npm run verify:money                        # 12 checks
npm run verify:business-domain              # PASS
( cd apps/desktop && tsc --noEmit )          # PASS
```

---

## 4. Tests added (9 native tests in `sornio-desktop`, `src/main.rs`)

| # | Test | Covers (mission Stage 3) |
|---|---|---|
| 1 | `every_supported_language_code_is_accepted_and_round_trips` | supported language codes (all 23, en/as first) |
| 2 | `unsupported_language_codes_are_rejected_before_io` | unsupported rejection; strict command path vs tolerant read path |
| 3 | `missing_preference_defaults_to_none` | missing preference |
| 4 | `corrupted_preference_recovers_to_default` | corrupted/partial preference recovery |
| 5 | `preference_persistence_is_atomic_and_leaves_no_partial` | atomic persistence (temp+rename, stale partial) |
| 6 | `preference_survives_restart_and_repeated_switching` | restart persistence; repeated switching |
| 7 | `language_command_requires_unlocked_matching_scope_and_validates_first` | scoped command authorization (real `run_scoped`: matching/wrong/locked scope) + validate-before-IO |
| 8 | `workspace_access_response_is_additive_and_backward_compatible` | additive access response (`{configured,unlocked}` + optional `language`) |
| 9 | `language_preference_is_a_sidecar_outside_the_encrypted_database` | backup/recovery compatibility: language writes never modify the SQLCipher DB |

Tests use a real SQLCipher store in a temp dir (explicit 64-hex test key, **no Windows vault**), exercising
the same `run_scoped` boundary `set_ui_language` enforces. **No schema migration** is introduced. Actual
backup/restore mechanics remain covered by the existing `sornio-local-store` recovery suite (run in CI);
test 9 adds the guarantee that the language sidecar cannot interfere with it.

---

## 5. Tests executed locally vs requiring GitHub Actions

**Executed locally this mission (PASS):** contract **39**, i18n **9**, windows-release **40**, schema **92**,
money **12**, business-domain, `tsc`. The new `build.rs`-sync check was also proven to **reject** the old
48-command manifest (negative test). YAML of `windows-local.yml` validated (23 steps; desktop test placed
before the installer; exactly one `*-setup.exe` artifact reference).

**Require GitHub Actions (cannot run here — no Rust toolchain, egress to rust-lang/crates.io blocked, no
Windows runner, no push authorization):**
- `cargo test --all-targets` of `sornio-desktop` (the 9 new tests) — **Windows**.
- `cargo build`/`tauri build` of the desktop binary (release) — **Windows**.
- `cargo fmt --check` of both manifests — Linux CI (`workspace-browser.yml`). The new Rust was written to
  match the repo's rustfmt style (all lines ≤100 cols; block-closure form matched to existing code), but
  **rustfmt could not be machine-verified locally**.
- `cargo test` of `sornio-local-store` (debug+release) and the 10 native-bridge browser harnesses — CI.
- `--locked` consistency of the hand-edited `Cargo.lock` (two dev-dep edges added; both packages already
  resolved) — confirmed by CI's `--locked` cargo invocations.

---

## 6. Expected Windows runner requirements

- **Runner:** `windows-latest` (Windows Server 2022/2025, x64) — already used by `windows-local.yml`.
- **Rust:** stable via `dtolnay/rust-toolchain@stable` (MSVC toolchain); `rustfmt` component for the fmt gate.
- **Build deps:** Strawberry Perl on PATH (vendored OpenSSL `Configure` for `bundled-sqlcipher-vendored-openssl`);
  the workflow already adds it. NSIS + WebView2 offline installer for the release bundling step (unchanged).
- **Node 24** + `npm ci` (root and `apps/desktop`) to build the bundled frontend before `generate_context!`.
- **Caching:** `Swatinem/rust-cache@v2` with `workspaces: packages/local-store` and `apps/desktop/src-tauri`;
  npm cache via `setup-node`. `--locked` everywhere for reproducibility.
- **No secrets** required for compilation/tests; **no signing, no deployment**. `permissions: contents: read`.
- **Doc-only changes:** `windows-local.yml` keeps its `paths` filter (`apps/desktop/**`, `packages/**`,
  the workflow file) — documentation-only PRs do not trigger the expensive Windows build.

---

## 7. Remaining blockers

1. **No Rust toolchain / egress in this sandbox** (`cargo`, `rustc`, `rustfmt` absent; rust-lang/crates.io
   curl-35). The 9 native tests and the desktop compilation are **written but not executed here**; they run
   in GitHub Actions. The `Cargo.lock` dev-dep edges and rustfmt cleanliness are CI-confirmed, not local.
2. **No push authorization** — CI for this patchset requires commit + push (not authorized). Once pushed and
   a PR opened to `main`, `ci.yml` (static gates incl. `build.rs` sync + i18n), `workspace-browser.yml`
   (fmt + browser language harness `check-language`), and `windows-local.yml` (desktop compile + 9 tests +
   installer acceptance) all run on **this patchset's own commit**, not PR #205's history.
3. **No physical Windows 11 machine** for installed-app acceptance (separate from CI compilation); the
   existing `check-installer.ps1` lifecycle acceptance covers the installed app on the CI runner.

---

## 8. How the objective is met

A broken Windows desktop Rust implementation can no longer pass CI merely because `local-store` compiles:
- **`windows-local.yml` now runs `cargo test --all-targets` on `sornio-desktop`** — the production binary
  (incl. `cfg(windows)` vault/dialog modules and the new language persistence) must compile, and 9 native
  regression tests must pass, before the installer is built.
- **`verify-desktop-contract.mjs` (in `ci.yml`, every PR) now asserts `build.rs` == `generate_handler!`**,
  catching command-manifest drift (the exact `set_ui_language` defect found) statically and cheaply.
- The Assamese patchset is validated by the **existing** `verify-desktop-i18n` (ci.yml) and
  `check-language` browser harness (workspace-browser.yml) on its own commit.

**Net result:** desktop-binary compilation + native language tests on Windows, a static command-registration
gate on every PR, and no duplication, no installer/signing/deployment, no financial or schema change.