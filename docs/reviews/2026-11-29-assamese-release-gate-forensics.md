# Assamese Release Gate — Stage 0 Forensic Baseline

**Date:** 2026-11-29 (user-local, UTC) · **Mission:** Assamese Release Gate & Multilingual Foundation Hardening
**Branch:** `arena/5a84dfd6-sornio` · **Base/HEAD:** `1cc5c798d1eada9a16463213b0776c01e99d36f9`
**Scope:** Forensics only. No commit, no push, no reset/clean/rebase/cherry-pick. PR #205 not modified.

This report re-establishes the live state from scratch (the prior implementation handoff is treated as
historical, not trusted). Every claim below was re-verified against the working tree, the Git object store,
the GitHub API, and direct toolchain/network probes during this mission.

---

## 1. Repository identity & integrity

| Item | Verified value | Method |
|---|---|---|
| Origin | `https://github.com/uddieee33-blip/Sornio.git` | `git remote -v` |
| Current branch | `arena/5a84dfd6-sornio` | `git branch --show-current` |
| HEAD | `1cc5c798d1eada9a16463213b0776c01e99d36f9` ("Merge pull request #145…") | `git rev-parse HEAD` |
| Merge-base with `origin/main` | `1cc5c798…` (= HEAD; branch has **no commits** beyond base) | `git merge-base HEAD origin/main` |
| Upstream tracking | **none** (`no upstream configured`) | `git rev-parse --abbrev-ref --symbolic-full-name @{u}` |
| Remote arena branch | **does not exist** (`git ls-remote` empty for this branch; only `origin/main` present remotely) | `git ls-remote origin` |
| Staged changes | **0** | `git diff --cached --name-only` |
| Working-tree patchset | **21 modified + 19 untracked**, all preserved | `git status --short` |

**Conclusion:** the entire localization patchset is **uncommitted** and lives only in the working tree.
HEAD is exactly the base commit. Nothing has been pushed; there is no remote branch and no CI run for this
patchset. The patchset was preserved verbatim throughout this mission (no reset/clean/overwrite).

### Patchset inventory (21 modified)
`.github/workflows/workspace-browser.yml`, `apps/desktop/src-tauri/capabilities/local-workspace.json`,
`apps/desktop/src-tauri/permissions/workspace.toml`, `apps/desktop/src-tauri/src/main.rs`,
`apps/desktop/src/{AccessGate,BackupPanel,CheckoutPanel,CredentialsPanel,CustomerLookup,CustomerPanel,InventoryPanel,RetailPanel,SavedCopies,SavedInvoice,StaffPanel}.tsx`,
`apps/desktop/src/{access.ts,billing-types.ts,main.tsx,receipt-print.ts,style.css}`, `package.json`.

### Patchset inventory (19 untracked)
`apps/desktop/check-language.cjs`, `apps/desktop/public/fonts/{NotoSansBengali-OFL.txt,noto-sans-bengali-400.woff2,noto-sans-bengali-700.woff2}`,
`apps/desktop/src/i18n.tsx`, `apps/desktop/src/i18n/{errors,format,messages,registry,state}.ts`,
`apps/desktop/src/locales/{as,en}.json`, `docs/localization/` (5 files),
`docs/reviews/22-language-localization-baseline.md`, `scripts/verify-desktop-i18n.mjs`.

`apps/desktop/dist/` is git-ignored (build output, not part of the patchset).

---

## 2. Pull-request #205 (must remain untouched)

| Field | Value |
|---|---|
| Number / state | **#205 / OPEN** |
| Draft | **true** |
| Mergeable | **MERGEABLE** |
| Head branch | `arena/ba287d8e-sornio` |
| Head commit | `39c65e9e5ced9c407a6fce0bfe16beb85114bd50` |

PR #205 was **read only**; it was never merged, closed, edited, or rebased. Its head commit is unchanged.

**File overlap with this patchset (merge-conflict risk, informational only):**
`workspace-browser.yml`, `windows-local.yml`, `Cargo.lock`, `CheckoutPanel.tsx`, `SavedInvoice.tsx`,
`billing-types.ts`, `locales/pa.json`, `package.json`, and web `locales/`, `lib/`, `docs/`.
These overlaps are noted for future integration; **no action taken** on PR #205 or its branch.

Other open PRs (context only, not touched): #204, #203, #201 (Phase 23), #200 (dependabot),
#199 (repair/windows-foundation-ci), #198 (Phase 22), #197/#196/#195 (validate/phase22d-*).

---

## 3. Toolchain & network reality (exact blockers)

| Capability | State | Evidence |
|---|---|---|
| `cargo` / `rustc` / `rustup` / `rustfmt` / `cargo-fmt` | **ABSENT** | `command -v` all empty; no `~/.cargo`, no `~/.rustup` |
| apt Rust packages | **unavailable** | `apt-cache policy rustc cargo` empty (no apt lists) |
| Rust egress (`static.rust-lang.org`, `crates.io`, `static.crates.io`, `index.crates.io`) | **BLOCKED** | `curl` exit **35** (TLS connect failure), HTTP 000 |
| Debian egress (`deb.debian.org`) | **BLOCKED** | `curl` exit **35**, HTTP 000 |
| npm registry (`registry.npmjs.org`) | **ALLOWED** | HTTP 200 |
| GitHub (`github.com`, `api.github.com`) | **ALLOWED** | `gh` read queries succeed |
| Node / npm | v22.22.3 / 10.9.8 | `node -v`, `npm -v` |
| Python | 3.11.2 | `python3 --version` |
| OS / glibc | Debian 12 / glibc 2.36 | `ldd --version` |
| System Chromium shared libs (libnss3/libnspr4/…) | **0 present** | `ldconfig -p` |
| Physical Windows 11 machine | **NONE** | sandbox is Linux |

**Consequences (carried into Stages 1, 5, 6):**
- Rust **cannot be compiled or formatted** here (no toolchain *and* no egress to install one or fetch crates).
  The new Rust code has **never been compiled**. Native validation is **BLOCKED**, not passed.
- CI for this patchset requires commit + push, which is **not authorized** → CI **NOT RUN**.
- Windows acceptance requires a physical, authorized Windows 11 machine → **BLOCKED**.

### Browser engine obtained for local acceptance (no repo dependency added)
A standalone headless Chromium was provisioned **outside the repository** (`/tmp/sornio-browser`,
`playwright@1.62.1` + `@sparticuz/chromium@158.0.0`, binary `/tmp/chromium`, bundled libs extracted to
`/tmp/al2023/lib`). This enabled **real-browser** execution of the mocked-IPC harnesses locally. It added
**no** dependency to `package.json` and is not part of the patchset. Note: this stripped Chromium build
**omits the `as` locale** from its ICU data (see Stage 3 finding in the consolidated report).

---

## 4. Actual contents verified (not assumed from handoff)

| Artifact | Verified content |
|---|---|
| `apps/desktop/src/locales/en.json` | **642** keys, valid JSON, 0 raw duplicates |
| `apps/desktop/src/locales/as.json` | **642** keys, exact key parity with en; only `UPI` and `SHA-256: {{0}}` identical to English |
| `apps/desktop/src/locales/pa.json` | **33** keys, **unmodified from HEAD** (receipt-only Punjabi). Docs previously said "35" — corrected to 33 |
| `apps/desktop/src/i18n/registry.ts` | `LANGUAGES` en+22 (mission order); `as` = `as-IN`/Beng/`translated-not-validated`/available; `pa` = in-progress/unavailable |
| `apps/desktop/src/i18n/{messages,format,state,errors}.ts` | present; formatter caches, ICU plural, static accessors, native-error map |
| `apps/desktop/src-tauri/src/main.rs` | **49** `#[tauri::command]`; `UI_LANGUAGE_CODES` (23, registry-synced); sidecar `ui-language.txt`; `read/write_ui_language`; `AccessStatusResponse` (flatten + optional language); scoped `set_ui_language`; both commands registered in `generate_handler!` |
| `permissions/workspace.toml` | **8** permission blocks incl. `local-preferences` → `commands.allow = ["set_ui_language"]` |
| `capabilities/local-workspace.json` | **8** identifiers incl. `local-preferences` |
| `scripts/verify-desktop-i18n.mjs` | **9** checks (parity, slots, registry sync, honest `as` status, en byte-identity, Latin seeds, Bengali digits, unused-key scan) |
| `scripts/verify-desktop-contract.mjs` | **37** checks |
| `scripts/verify-local-schema.py` | **92** checks; `SCHEMA_VERSION = 12` (unchanged) |
| `.github/workflows/workspace-browser.yml` | **13** `run_check` entries (`check-language` added after `check-ui`) |
| `docs/localization/` | 5 documents present (strategy, registry, glossary, testing standard, progress tracker) |
| `packages/` (financial engine) | **byte-identical to HEAD** (`git diff HEAD -- packages/` empty) |

### Financial / offline invariants confirmed at baseline
- `SCHEMA_VERSION = 12`; **no** `CREATE TABLE`/`ALTER TABLE`/migration/`PRAGMA user_version` added in `main.rs`.
- Language preference is a **sidecar file outside SQLCipher** (`app_local_data_dir()/ui-language.txt`).
- `AccessStatus{configured,unlocked}` shape preserved; `language` is additive/optional.
- `run_scoped` (`access.rs:223`) and `status()` (`access.rs:197`) signatures match the new Rust usage.
- `PathBuf` and `Scope` imports resolve (`main.rs:15`, `identity.rs:79`).

---

## 5. Baseline disposition

The patchset is **intact and uncommitted** on the correct branch. PR #205 is **untouched**. The financial
engine and SQLCipher schema are **unchanged**. The hard environmental blockers (Rust toolchain + egress,
CI push authorization, physical Windows) are recorded precisely and are **not** worked around or claimed.

Proceeding to Stages 1–8 in `2026-11-29-assamese-release-gate-report.md`.