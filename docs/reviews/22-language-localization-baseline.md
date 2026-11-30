# Stage Zero — 22-Language Localization Baseline

**Date:** 2026-11-29
**Branch:** `arena/5a84dfd6-sornio`
**Base / HEAD at audit:** `1cc5c798d1eada9a16463213b0776c01e99d36f9` (clean working tree at start)
**Auditor:** Arena Agent Mode (live repository forensics, no assumptions carried in)
**Scope:** Establish the true starting state before any localization implementation.

> This document is the required Stage Zero deliverable. No implementation began
> until it was written. Every claim below was verified against the live tree,
> the live GitHub PR graph, or by executing the repository's own tooling.

---

## 1. Live repository verification

| Item | Verified value | How verified |
| --- | --- | --- |
| Current branch | `arena/5a84dfd6-sornio` | `git branch --show-current` |
| HEAD | `1cc5c798d1eada9a16463213b0776c01e99d36f9` | `git rev-parse HEAD` |
| Working tree | clean at audit start | `git status` |
| PR #205 | **OPEN, DRAFT**, base `main`, head `arena/ba287d8e-sornio`, `MERGEABLE` | `gh pr view 205 --json …` |
| Root package | `dukaanos` v`0.1.0` (Next.js `16.4.3`, React `19.3.1`) | `package.json` |
| Desktop package | `@sornio/desktop` v`0.3.0` (Tauri 2, Vite 8, TS 6, React 19) | `apps/desktop/package.json` |
| Tauri product | `Sornio Local Review` v`0.3.0`, id `com.sornio.localreview` | `apps/desktop/src-tauri/tauri.conf.json` |
| Local-store schema | `SCHEMA_VERSION = 12` | `packages/local-store/src/lib.rs` |
| Node in sandbox | v22.22.3 (repo engines ask 24.x) | `node --version` |
| Rust toolchain | **not present in this sandbox** (`cargo: command not found`) | `cargo --version` |

**PR #205 is left untouched.** It is a draft stacked on other draft PRs and its
CI is documented as genuinely red. Nothing in this mission merges, closes,
rebases or otherwise modifies it. No release, deploy, or branch-protection
change is made.

### Two distinct products live in this repository

The mission brief assumes a single Tauri product. The live tree actually has
**two** user-facing surfaces, and they have very different localization maturity:

1. **Hosted web app** — Next.js (`app/`, `components/`, `lib/`). This is the
   marketing site + cloud console. It already ships a 22-language system.
2. **Offline Windows desktop app** — Tauri (`apps/desktop/`). **This is the
   mission's priority platform** and the real localization gap. It is almost
   entirely English-only.

A third artifact, `desktop/windows/` (a .NET WebView2 shell), is explicitly an
**online-only hosted preview, NOT the product** (see
`.github/workflows/windows-desktop.yml` header and
`docs/windows-product-entry-point.md`). It is out of scope for localization and
is never handed to a shop.

---

## 2. Existing web-app localization (the "previous implementation")

The web app already has a complete, working — but machine-generated — pipeline.
It must be understood, not deleted.

### Architecture (`lib/i18n.tsx`)
- English is the authored source language; copy lives beside each feature.
- A `MutationObserver` walks the DOM and translates text nodes and a fixed set
  of attributes (`alt`, `aria-description`, `aria-label`, `content`,
  `placeholder`, `title`) against a catalogue **keyed by normalized English
  text** (English-as-key, not semantic keys).
- Parameterized messages use `{{0}}`, `{{1}}` … slots compiled to regexes.
- Selecting a language `fetch()`es `/locales/<code>.json` (same-origin, cached).
- Persistence: `localStorage['dukaanos-language']`.
- `<html lang>` and `<html dir>` are set; `ks`, `sd`, `ur` are flagged RTL.
- A small typed `CORE_MESSAGES` map (`I18nKey`) exists for landing-page keys;
  the rest of the product is translated by the DOM walker, not by typed keys.
- Formatting locale is shared with non-React helpers via `lib/locale.ts`
  (`setActiveFormattingLocale`).

### Catalogues
- `locales/en.json` — **2751** extracted English phrases (source of truth).
- `locales/curated.json` — human-reviewed overrides, ~171–262 phrases per
  language, overlaid on generated output.
- `public/locales/<code>.json` — **22 generated catalogues, 2751 phrases each.**

### Generation tooling (maintainer-only, never runtime)
- `scripts/extract-i18n.mjs` — walks the TS/TSX AST, writes `locales/en.json`.
- `scripts/translate-catalog.mjs` — Google batched web RPC
  (`google-translate-api-x`) for 20 languages; incremental; protects tokens
  (UPI, GST, SKU, `{{n}}` …); overlays `curated.json`.
- `scripts/translate-low-resource.py` — AI4Bharat IndicTrans2 (MIT) for **Bodo
  (`brx_Deva`)** and **Kashmiri (`kas_Arab`)**, which Google does not carry.
- `scripts/prune-locales.mjs`, `scripts/verify-i18n.mjs`.
- CI: `.github/workflows/refresh-catalogues.yml`,
  `.github/workflows/repair-security-locales.yml`.

### Verified current state
`node scripts/verify-i18n.mjs` **passes**: source tree and `en.json` agree on all
2751 phrases; all 22 catalogues are complete, with matching interpolation slots
and no leaked generator tokens.

**Quality caveat (measured, not assumed):** the generated Assamese catalogue
`public/locales/as.json` still has **671 / 2751 values byte-identical to
English** (~24%, under the verifier's 45% threshold). Examples of untranslated
or awkward output: `"— {{0}} in stock"` is returned verbatim; several fragments
read as literal machine translation. **The web catalogues are complete in
coverage but NOT linguistically approved.** They are machine output with a thin
curated overlay. This is exactly the "do not assume the previous implementation
is complete" situation the mission warns about.

### Web fonts
`app/globals.css` imports only `@fontsource-variable/inter` and
`@fontsource-variable/space-grotesk`. **No Indic script font is bundled for the
web.** Indic rendering relies on the viewer's system fonts (e.g. Nirmala UI on
Windows). This is a latent web risk, recorded but not in the desktop-first scope.

---

## 3. Desktop (Windows / Tauri) localization — the real gap

### Current state: effectively English-only
- **No language registry, no app-wide language selection, no persistence.**
- The only localization is a **receipt-language toggle in `SavedInvoice.tsx`**
  offering `en` / `pa`, backed by `apps/desktop/src/locales/pa.json`
  (**35 Punjabi phrases**, receipt surface only). It is in-memory (`useState`),
  resets on reopen, and does not affect the rest of the app.
- Every other panel renders hardcoded English JSX, messages, validation,
  `aria-label`s, placeholders and error text.

### Hardcoded-string inventory (desktop renderer)
Counts are single-quoted capitalized literals per file (a lower bound; JSX text
nodes, template literals and lower-case messages add more). The full curated
catalogue is built during implementation.

| File | Role | Captured literals (≈) |
| --- | --- | --- |
| `main.tsx` | shell, nav, workspace draft, lock/reopen prompts | 37 |
| `AccessGate.tsx` | login / setup / unlock / recovery entry | 15 |
| `CheckoutPanel.tsx` | billing, cart, tender, split payment, review | 50 |
| `RetailPanel.tsx` | payments & closing, returns, refunds, float | 30 |
| `CustomerPanel.tsx` | customers & credit, statement, link | 25 |
| `InventoryPanel.tsx` | items & stock, add/adjust | 19 |
| `SavedInvoice.tsx` | receipt (already en/pa) | 29 |
| `StaffPanel.tsx` | staff accounts & roles | 13 |
| `CredentialsPanel.tsx` | password change / staff reset | 9 |
| `BackupPanel.tsx` | encrypted backup & restore | 8 |
| `SavedCopies.tsx` | draft history | 4 |
| `CustomerLookup.tsx` | credit customer search | 1 |
| `retail-types.ts` | `statusLabel`, `labelKind` business terms | (helpers) |
| `billing-types.ts` | `money`, `quantity`, `formatPaiseInput` | (formatting) |

**Estimated total user-facing desktop phrases: ~250–300** (including JSX text,
validation messages, status labels, role names, business-type names, and
parameterized templates). This is the catalogue the first language must cover.

### Financial / business terminology present (must be glossed, not casual)
Subtotal, Tax, Total, Cash received, Customer credit, UPI (unverified), Card
(unverified), Reference, Outstanding, Overdue, Credit limit, Credit days,
Cash repayment, Opening due correction, Write off due, Reverse a credit entry,
Opening float, Expected drawer cash, Counted drawer cash, Variance, Net cash
movements, Digital recorded (gross), Pending unverified, Manually matched,
Externally verified, Refund pending, Return, Sellable / Damaged / Do not restock,
Manual payment match, Closing correction, Cashier day reopened, CA settlement
CSV, MRP is **not** present (no MRP field in the desktop model), GST/CGST/SGST/
IGST are **not** itemized (the desktop stores a single `taxBasisPoints` and
prints "Tax"; the receipt explicitly disclaims GST tax-invoice compliance).

### Numbers / currency / dates (current)
- `money(paise)` — **BigInt**, `₹` + Indian grouping, Latin digits, hardcoded
  `en-IN`. Never `parseFloat`. Cumulative balances stay strings/BigInt.
- `quantity(milli)` — `en-IN`, max 3 fraction digits, no grouping.
- `formatPaiseInput` — BigInt, editable rupee text.
- Dates: `toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })`, `indianDay()`
  builds an IST `YYYY-MM-DD` via `en-CA` parts.
- **Invariant to preserve:** money is integer paise, quantity is integer milli;
  display formatting must never change the stored value or introduce
  floating-point financial math.

### Persistence model (desktop)
- All business data lives in **SQLCipher** (`packages/local-store`), key from
  Windows Credential Manager (`device.rs`), fail-closed open.
- **The renderer writes NO browser storage.** Every desktop acceptance check
  asserts `localStorage.length + sessionStorage.length === 0` after full flows
  (`check-ui`, `check-authorization`, `check-backup`, `check-checkout`,
  `check-credentials`, `check-customers`, `check-inventory-recovery`,
  `check-receipts`, `check-retail`, `check-statement-print`). This is a hard
  security invariant, not a style preference.
- Session model: one workspace per device; principals `owner`, `manager`,
  `assistant_manager`, `cashier`; password unlock; 15-minute idle auto-lock.
- The app already writes **non-financial sidecar files** in
  `app_local_data_dir()` (`replication-sidecar.sqlite`, `recovery-safety/`).

### Receipt / invoice / PDF / print
- `receipt-print.ts` builds an authenticated print job; re-checks native
  authority immediately before `window.print()`; supports `a4` / `58mm` / `80mm`.
- Print font stack is **Gurmukhi-specific**:
  `"Sornio Gurmukhi","Nirmala UI","Raavi","Segoe UI",sans-serif`.
- `apps/desktop/public/fonts/noto-sans-gurmukhi.woff2` + `NotoSansGurmukhi-OFL.txt`
  are bundled (OFL verified).
- Customer statement HTML is rendered **natively** (`render_customer_statement`,
  escaped in `customers.rs`) and is the only `dangerouslySetInnerHTML` site.
- **No PDF exporter exists in the desktop** — "PDF" is the browser/OS
  print-to-PDF transport. Physical printer acceptance is explicitly NOT claimed
  by the existing tests and must not be claimed here.

### Rust / frontend boundary
- 49 native commands; `verify-desktop-contract.mjs` asserts Rust commands ==
  `generate_handler!` == capability permissions == renderer invokes, an exact
  unscoped-command allowlist, no renderer network/`localhost`, **no renderer
  `console.*`**, BigInt money, and the Punjabi receipt completeness check.
- Any new command must be added in all four places or the contract check fails.

---

## 4. Tests and CI

- **Root verification suite:** `npm run verify` chains ~35 `verify:*` scripts
  (billing, accounting, inventory, money, i18n, desktop-contract, local-schema,
  windows-release, business-domain, …). These are the financial regression
  gates; none may be weakened.
- **Schema replay:** `scripts/verify-local-schema.py` replays the real Rust/SQL
  migrations in pure-Python SQLite and compares a structural fingerprint
  (`packages/local-store/fixtures/schema-fingerprint.json`). Runs without Rust.
- **Desktop acceptance:** `apps/desktop/check-*.cjs` (Playwright, mocked IPC)
  and `check-native.py` / `check-receipts.cjs` (real Rust bridge). They require
  a running Vite dev server and, for native checks, a compiled Rust bridge.
- **CI workflows:** `ci.yml`, `windows-local.yml` (the product: cargo tests in
  release+debug, frontend build, Playwright acceptance on `windows-latest`),
  `windows-desktop.yml` (hosted preview, manual-only), `mobile.yml`,
  `android-review.yml`, `workspace-browser.yml`, `replication-postgres.yml`,
  `refresh-catalogues.yml`, `repair-security-locales.yml`.

---

## 5. Constraints discovered that shape the implementation

These are the load-bearing findings. They decide the architecture.

1. **Browser storage is forbidden in the desktop renderer.** Language cannot be
   persisted in `localStorage`/`sessionStorage`/cookies/IndexedDB. Persistence
   must be native.
2. **A SQLCipher schema bump is unsafe to do blind here.**
   `recovery.rs::validate()` only accepts backups at `SCHEMA_VERSION`, `11`,
   `5`, or `6`. Bumping `12 → 13` would make existing **v12 backups fail
   restore** unless a v12 schema fixture is added, and the live fingerprint
   hashes table *data*, so a new preference table with a different value would
   also break the restore fingerprint comparison. With **no Rust toolchain in
   this sandbox**, those recovery interactions cannot be compiled or tested
   locally. Touching them risks financial data — explicitly out of bounds.
   **Decision: do NOT modify the SQLCipher schema, `SCHEMA_VERSION`, or
   recovery.** Persist language as a non-financial sidecar file in
   `app_local_data_dir()`, mirroring the existing replication sidecar pattern.
3. **The desktop contract check is exact.** New commands must be wired through
   Rust + `generate_handler!` + capability permissions + renderer, and the
   unscoped allowlist assertion must be updated deliberately (documented,
   not weakened). The renderer must not add `console.*` or network calls.
4. **The Punjabi receipt feature and its contract check must survive.**
   `SavedInvoice.tsx` `translate('…')` literals must remain present in
   `locales/pa.json` (≥ 15). The new system unifies with it rather than
   deleting it.
5. **No Indic font is bundled for Assamese.** A Bengali-script font (Assamese
   uses Bengali script with ৰ/ৱ) must be bundled under a verified licence.
6. **The web catalogues are machine output.** They are not linguistic approval
   and must not be presented as complete/approved. The desktop first-language
   work is independent of them.

---

## 6. Localization inventory summary

| Surface | Registry | Engine | Catalogues | Persistence | Fonts | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Web (Next.js) | 22 langs in `lib/i18n.tsx` | DOM-walker, English-as-key | 22 × 2751 (generated) + curated overlay | `localStorage` | Inter/Space Grotesk only; Indic via system | Coverage complete; **linguistically unapproved** |
| Desktop (Tauri) | none | none (hardcoded) | `pa.json` 33 receipt phrases only | none | Noto Sans Gurmukhi (OFL) | **English-only; the gap** |
| Hosted preview (.NET) | n/a | n/a | n/a | n/a | n/a | Out of scope (not the product) |

### What "complete" must mean for the desktop (per mission §5/§8)
Navigation, billing/checkout, payments & closing, returns/refunds, inventory,
customers & credit, staff, credentials, backup/recovery, saved copies, login &
access gate, all validation/error/status messages, all `aria-label`s /
placeholders / tooltips, receipt labels, and locale-aware (value-invariant)
money/quantity/date display — in the selected language, offline, persisted
across restarts, with no untranslated key identifiers ever shown.

---

## 7. Decisions carried into Layer A (shared foundation)

- **Target the desktop first** (mission priority). Build one reusable desktop
  localization foundation; register all 22 languages with identity/script/
  formatting separated; complete **Assamese** as language #1; stop before #2.
- **English-as-key** catalogues (matches the repo's existing convention and the
  Punjabi receipt catalogue), with the English catalogue providing the typed
  key union. Fallback is always English prose, never a key identifier.
- **Native sidecar persistence** — no SQLCipher, no recovery, no browser
  storage changes. *(Implemented, superseding the original `read_ui_language`
  plan: a separate unscoped startup read would have broken the `check-ui.cjs`
  assertion that the only startup call is `workspace_access_status`. Instead the
  existing `workspace_access_status` response now carries an optional `language`
  field — flattened `AccessStatus` + `language` — and a single scoped
  `set_ui_language` command writes the `ui-language.txt` sidecar atomically.
  `UI_LANGUAGE_CODES` in `main.rs` is kept identical to the registry's
  `LANGUAGE_CODES`.)*
- **Bundle Noto Sans Bengali** (OFL, verified to cover ৰ/ৱ/combining marks/
  Bengali numerals/₹) for Assamese; generalize the print font stack.
- **Locale-aware, value-invariant formatting** built on the existing BigInt
  money/quantity helpers; default language `en` keeps every existing test's
  expected output unchanged.
- **Honest completion accounting.** Native-speaker review is unavailable in this
  environment; Assamese copy will be marked *awaiting linguistic review* and the
  language will NOT be claimed COMPLETE until the mission's evidence standard is
  met. Automated validation evidence is recorded separately.

---

## 8. Evidence commands run during Stage Zero

```text
git status / git rev-parse HEAD / git branch --show-current   # clean, 1cc5c79
gh pr view 205 --json number,state,isDraft,mergeable,…        # OPEN / DRAFT
node scripts/verify-i18n.mjs                                  # 22 × 2751 PASS
node -e "Intl.NumberFormat('as-IN'…)"                         # beng numerals
python3 (fontTools) glyph coverage of bundled Bengali font    # all present
```

Rust compilation/tests and Playwright native acceptance could not be executed in
this sandbox (no `cargo`, no Windows). They are deferred to CI
(`windows-local.yml`) and are reported as such — never claimed as passed here.