# Assamese Release Gate & Multilingual Foundation Hardening — Consolidated Report

**Date:** 2026-11-29 · **Branch:** `arena/5a84dfd6-sornio` @ `1cc5c798` (base; patchset uncommitted)
**Companion:** Stage 0 forensics in `2026-11-29-assamese-release-gate-forensics.md`
**Language status (unchanged):** Assamese = **TRANSLATED — AWAITING NATIVE LINGUISTIC REVIEW** (not validated).
**PR #205:** OPEN / DRAFT / MERGEABLE, head `39c65e9e` — **not modified**. No Bengali or other language started.

---

## CLASSIFICATION (exactly one): **CONDITIONALLY ACCEPTED**

The localization foundation and the Assamese translation pass **every gate that is verifiable in this
environment**, and the one real regression discovered during this audit was **fixed and re-verified**.
"Accepted" here means the changeset is sound, complete, narrowly scoped, and review-clean — **it is not a
release approval**. Release is conditional on the five outstanding gates in §8 (Rust compilation, native
persistence/backup, CI, Windows 11 acceptance, native linguistic review). None of these conditions is a known
defect; they are verification gates this sandbox cannot execute (no Rust toolchain/egress, no push
authorization, no physical Windows) plus the expected native-speaker review. Assamese is **not** claimed as
linguistically approved, Windows-accepted, or CI-verified.

---

## Stage 1 — Native Rust: **BLOCKED (never compiled)** + static audit PASS

**Exact blocker:** `cargo`, `rustc`, `rustup`, `rustfmt`, `cargo-fmt` are all absent; no `~/.cargo`/`~/.rustup`;
`apt-cache policy rustc cargo` is empty; egress to `static.rust-lang.org`, `crates.io`, `static.crates.io`,
`index.crates.io` fails with **curl exit 35** (HTTP 000). A toolchain cannot be installed and crates cannot be
fetched. **`rustfmt --check`, `cargo build` (incl. Windows target), and `cargo test` were NOT run. No compile
claim is made.**

**Static-only audit (read of `main.rs` diff, not a compiler):**
- 49 `#[tauri::command]`; `workspace_access_status` and `set_ui_language` both present in `generate_handler!`.
- `UI_LANGUAGE_CODES` (23 codes) is asserted equal to the TS registry by `verify-desktop-i18n.mjs` (PASS).
- `set_ui_language`: validates the code against `UI_LANGUAGE_CODES` **before any file IO**; enforces an
  unlocked session via `with_scoped_workspace → run_scoped`; writes only the sidecar; the workspace closure
  is `|_w| Ok(())` (**no financial mutation**). Invalid code → `invalid_language` error.
- `write_ui_language`: `create_dir_all` → write `ui-language.txt.partial` → `rename` (atomic; a crash mid-save
  cannot leave a half-written preference). `read_ui_language`: missing/unreadable/unrecognized → `None`
  (default language), **never errors, never blocks startup**.
- `AccessStatusResponse` uses `#[serde(flatten)]` on `AccessStatus` + `#[serde(skip_serializing_if)]` optional
  `language` → existing `{configured,unlocked}` shape preserved; mocked IPC stays compatible.
- Imports resolve: `PathBuf` (`main.rs:15`), `Scope` (`identity.rs:79`); `run_scoped`/`status()` signatures match.
- Capability/permission: `local-preferences` block allows only `set_ui_language`; capability lists 8 identifiers.

**Residual risk:** static review cannot rule out a compile error or a Tauri runtime/permission issue. This is
condition (1) and (2) in §8. CI's `cargo test` targets `packages/local-store` only; the desktop bin is built by
`windows-local.yml`/`workspace-browser.yml` (bridge example), so desktop-bin compilation is exercised in CI,
not by a local `cargo test`.

## Stage 2 — Offline / storage: renderer **PASS** (real Chromium), native sidecar **NOT RUN**

Executed on real headless Chromium via mocked IPC (`check-language.cjs`, enhanced this mission;
`check-ui.cjs`; `check-inventory-refresh.cjs`). A Node-side store simulates the native sidecar across reloads.

| Scenario | Result |
|---|---|
| First install/launch: English gate, picker absent, only `workspace_access_status` called | **PASS** |
| Selection → Assamese via scoped `set_ui_language`; nav/heading/`<html lang>` localize | **PASS** |
| **Restart** (reload): gate localizes from `workspace_access_status` alone; **no extra startup call** | **PASS** |
| **Offline** switching (`context.setOffline(true)`): catalogues bundled, no network needed | **PASS** |
| **Repeated** switching en↔as ×4: stable, each choice persisted natively | **PASS** |
| `localStorage.length + sessionStorage.length === 0` throughout | **PASS** |
| `pageerror` list empty | **PASS** |
| Missing/invalid/unsupported preference file → default (static: `read_ui_language` returns `None`) | **PASS (static)** |
| Interrupted write → atomic rename (static) | **PASS (static)** |
| Existing financial data / backup restore / upgrade unaffected | **schema unchanged; native test NOT RUN** |

**Invariants confirmed:** no browser-storage writes; no new SQLCipher migration (`SCHEMA_VERSION=12`, no
`CREATE/ALTER TABLE` in the diff); no financial-record mutation (`set_ui_language` closure is a no-op on the
store); no mandatory network; no extra startup native call (asserted `calls.filter(c≠status) == []`).
**Real Rust sidecar restart/backup/restore behavior is NOT runtime-verified** (no compile) → condition (2).

## Stage 3 — Assamese catalogue & formatting: **PASS** (translated, not validated)

Programmatic audit of all **642** entries (`en`/`as`):
- **Key parity 642/642**; placeholder `{{n}}` slots identical per key; ICU plural markers identical per key.
- **Script:** every key containing English words has Bengali-script output **except** the two intentional
  pass-throughs `UPI` and `SHA-256: {{0}}` (identical to English by design). Assamese ৰ (U+09F0)/ৱ (U+09F1) present.
- **Receipt terminology:** all 16 `SavedInvoice` receipt phrases present in `as.json` (sale saved, sale number,
  cash received, credit·customer reference, UPI/card unverified, GST disclaimer, paper layout, print, etc.).
- **Retail/financial terms** present (ধাৰ credit, আৰম্ভণি নগদ opening float, কৰ (%) tax, চেকআউট checkout, …).
- **Editable inputs stay Latin ASCII** (`quantityInput`, `formatPaiseInput`); parsing is ASCII-only
  `parseFixedDecimal` (BigInt, cap `9_000_000_000_000n`) — locale-independent. Asserted by the i18n verifier.

**Formatting — `₹১,২৫০.৫০`:** proven by `verify-desktop-i18n.mjs` running under **Node full ICU**, where
`as-IN` resolves to `numberingSystem: beng` → `₹১,২৫০.৫০` (Bengali digits asserted, ≠ English). English display
is **byte-identical** to the original `en-IN` implementation (samples incl. `±900000000000000` paise).

**Important environmental finding (not a defect):** the local stripped headless Chromium (sparticuz build 158)
**omits the `as` locale** from ICU (`Intl.NumberFormat.supportedLocalesOf(['as-IN']) === []`), so it falls back
to Latin digits (`₹1,250.50`). `bn-IN` renders `১,২৫০.৫` correctly in the same engine, proving the **Bengali
glyphs/font work** — only the `as` locale-default data is missing from this build. The code relies on locale
defaults (the established repo pattern; no numbering-system pinning anywhere), which is correct under full ICU.
**Windows WebView2 ships full ICU (includes `as`), so `₹১,২৫০.৫০` is expected there — but this is UNVERIFIED**
and is exactly why browser rendering ≠ Windows rendering. → condition (4). **No code change made** (pinning
would be scope expansion and is unnecessary for the full-ICU target).

**Status remains TRANSLATED — AWAITING NATIVE LINGUISTIC REVIEW.** No native approval is invented. → condition (5).

## Stage 4 — Financial regression: **PASS** (no changed financial output)

- `packages/` (business-domain, local-store, fixed-decimal) is **byte-identical to HEAD** (`git diff` empty).
- `native-invoice.ts`, `retail-types.ts` **untouched**; `billing-types.ts` only delegates *display* to
  `format.ts` (English byte-identity asserted; `parseFixedDecimal`, `exactLinePaise`, `formatPaiseInput` unchanged).
- `verify:money` → **12 checks PASS** (renderer matches the native Rust formula on **4820** random invoices;
  **180** overflow refusals). `verify:business-domain` → **PASS** (45 request + 13 money fixtures; exact paise
  beyond JS safe integers). `verify-local-schema.py` → **92 PASS**.
- Money stays integer paise (BigInt); quantity stays integer milli; no floating-point financial math; no
  localized value is persisted. **₹1,250.50 is the same transaction in every language.**

**Baseline comparison:** the financial engine is provably unchanged (empty diff) and English display is
byte-identical, so there is **no changed financial output** vs the pre-localization baseline. **No STOP condition.**

## Stage 5 — CI: **NOT RUN / BLOCKED** (push not authorized)

CI for this patchset requires commit + push to `arena/5a84dfd6-sornio`, which is **not authorized**. There is
**no remote branch and no CI run for this patchset**. A locally passing script is **not** CI evidence.

| Workflow | Trigger | Status for this patchset |
|---|---|---|
| `ci.yml` (TS/vite/contract/i18n/schema/financial/business-domain/web-i18n) | push main / PR | **NOT RUN** |
| `workspace-browser.yml` (13 browser checks incl. `check-language`, Rust bridge) | PR / dispatch | **NOT RUN** |
| `windows-local.yml` (Windows-target `cargo test`/build) | PR | **NOT RUN** |
| `windows-desktop.yml`, `replication-postgres.yml` | PR | **NOT RUN** |

**Context (other commits, not this patchset):** recent runs on PR #205's branch `arena/ba287d8e-sornio`
@ `39c65e9e`: CI [46316677220](https://github.com/uddieee33-blip/Sornio/actions/runs/46316677220) success;
Windows local [46316677219](https://github.com/uddieee33-blip/Sornio/actions/runs/46316677219) success;
Replication [46316677215](https://github.com/uddieee33-blip/Sornio/actions/runs/46316677215) success;
**Workspace browser [46316677202](https://github.com/uddieee33-blip/Sornio/actions/runs/46316677202) FAILURE**.
These belong to PR #205, **not** to this patchset, and are recorded only as context. → condition (3).

**Local evidence (real Chromium, NOT CI):** `check-ui`, `check-language`, `check-inventory-refresh` PASS.
The other **10** harnesses (`check-authorization/backup/checkout/credentials/customers/focus/inventory-recovery/receipts/retail/statement-print`)
require the cargo-built `cashier_review_bridge` and are **NOT RUN** locally (no Rust). → conditions (1)/(2).

## Stage 6 — Windows acceptance: **BLOCKED** (no physical machine)

No physical Windows 11 machine is available in this Linux sandbox, and none is authorized. **No Windows
install, no Windows-client acceptance, no physical-printer acceptance is claimed.** Outstanding on a suitable
authorized Windows 11 machine: WebView2 Bengali-numeral rendering (`₹১,২৫০.৫০`), Noto Sans Bengali receipt
printing (A4/58mm/80mm), real sidecar restart persistence, backup/restore compatibility. → condition (4).

## Stage 7 — Changeset review: **PASS** (one regression found & fixed)

- **Regression found & fixed:** `check-inventory-refresh.cjs` mounts `InventoryPanel` **standalone** (no
  `I18nProvider`); the migrated `useI18n()` originally threw without a provider. **Fix:** `useI18n()` now
  returns a module-level **English fallback** when no provider is present (the app always wraps in
  `I18nProvider`, so normal use is unaffected). Re-verified: `check-inventory-refresh`, `check-ui`,
  `check-language` all PASS; `tsc` PASS. This is the only behavioral correction this mission.
- **English byte-identity** asserted (money/quantity display + Latin input seeds). **No Bengali** introduced.
- **No hardcoded English** JSX text remains in migrated panels (all via `t()`/`translate()`); access flow
  preserved (setup/unlock/lock/recovery unchanged apart from the additive `language` field).
- **Receipt language** independent of app language (`receiptLocale`); Punjabi 33-phrase catalogue preserved
  unmodified; Assamese uses the full catalogue. Amounts bound to `receiptLocale`, values exact.
- **Fonts:** Noto Sans Bengali 400/700 woff2 + **OFL 1.1** licence text bundled; `@font-face` + `unicode-range`
  + `:root` + 3 print stacks include `"Sornio Bengali"`. Licence/attribution present.
- **Dependencies:** `package.json` change is **additive only** (`verify:desktop-i18n` script + chain entry);
  **no new runtime dependency**. Bundle: JS **493.93 kB / gzip 133.34 kB** (build PASS).
- **Permissions:** least-privilege `local-preferences` allows only `set_ui_language`; no overreach.
- **Documentation accuracy:** corrected the Punjabi receipt count **35 → 33** (pa.json is 33 keys, unmodified
  from HEAD) across the registry note and 4 docs; re-verified i18n (9) + contract (37) + tsc PASS.
- **Trailing newlines** restored on rewritten files. No out-of-scope refactoring; no schema/financial change.

## Stage 8 — Consolidated gate table

| Gate | Status | Evidence / blocker |
|---|---|---|
| Repository integrity | **PASS** | branch/base correct; patchset intact (21 mod + 19 untracked, 0 staged); PR #205 untouched |
| Rust compilation | **BLOCKED** | no toolchain + egress curl-35; never compiled; static audit PASS |
| Tauri permissions | **PASS (static)** | 8 blocks / 8 identifiers; scoped `set_ui_language`; runtime unverified |
| Offline persistence | **PASS (renderer)** | restart/offline/repeated switching, zero storage, no extra startup call (real Chromium); native sidecar NOT RUN |
| Assamese catalogue | **PASS** | 642/642 parity, slots/plurals, script, receipt terms; TRANSLATED — AWAITING NATIVE REVIEW |
| Assamese formatting | **PASS (full ICU)** | Node verifier `₹১,২৫০.৫০`; stripped-browser fallback documented; Windows UNVERIFIED |
| Receipt rendering | **PASS (catalogue)** | en/pa/as selector, receiptLocale amounts; physical print UNVERIFIED (Windows) |
| Financial regression | **PASS** | packages byte-identical; money 12 / business-domain / schema 92; no changed output |
| Browser acceptance | **PARTIAL** | 3 mocked harnesses PASS locally; 10 native-bridge NOT RUN; CI NOT RUN |
| Windows acceptance | **BLOCKED** | no physical authorized Windows 11 machine |
| Backup compatibility | **PASS (static)** | SCHEMA_VERSION 12 unchanged; sidecar outside SQLCipher; native restore NOT RUN |
| Linguistic review | **NOT DONE** | awaiting native Assamese reviewer; no approval invented |

### Outstanding conditions (all must clear before release)
1. **Rust compilation** — `cargo fmt --check`, `cargo build` (Windows target), `cargo test` must pass on a
   machine with a toolchain + crates egress (or in CI). The new Rust code has never been compiled.
2. **Native persistence & backup** — real `ui-language.txt` sidecar restart/recovery and SQLCipher
   backup/restore must pass via the cargo-built bridge (`check-backup` + the 9 other native harnesses).
3. **CI** — commit + push (requires explicit authorization) and green `ci.yml`, `workspace-browser.yml`
   (13 checks), `windows-local.yml`, `windows-desktop.yml`, `replication-postgres.yml` on this patchset.
4. **Windows 11 acceptance** — on a suitable authorized physical machine: WebView2 `₹১,২৫০.৫০` rendering,
   Noto Sans Bengali receipt printing, real restart persistence, backup/restore.
5. **Native linguistic review** — a native Assamese reviewer must validate the 642 strings; status moves from
   TRANSLATED to VALIDATED only on their approval.

### Actions taken this mission (narrowly scoped, patchset preserved)
- Enhanced `check-language.cjs` (restart/offline/repeated-switching/no-extra-startup-call) — **PASS**.
- Fixed `useI18n()` provider-less English fallback (regression) — re-verified all 3 mocked harnesses + tsc.
- Corrected Punjabi receipt count 35→33 in registry note + 4 docs; restored trailing newlines.
- Wrote this report + the Stage 0 forensic baseline. **No commit, no push, no PR #205 change, no Bengali.**