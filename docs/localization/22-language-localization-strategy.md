# Sornio 22-language localization strategy

Status: living document · Owner: localization foundation (Layer A) · Last updated: 2026-11-29

Sornio's mission is **"Small business, big numbers."** A shopkeeper in Assam, Punjab,
Tamil Nadu or Kashmir must be able to run the counter — billing, stock, udhaar,
payments, closing, backups — in the language they actually read. Localization here
is a usability and trust requirement, not a settings dropdown. This strategy defines
how the 22 scheduled languages of the Indian Eighth Schedule reach that bar, one
language at a time, on the offline Windows desktop first.

It is written against the verified repository baseline in
[`docs/reviews/22-language-localization-baseline.md`](../reviews/22-language-localization-baseline.md).
Read that first; this document does not repeat the audit.

## 1. Scope and priority

- **Product priority:** the offline Tauri desktop (`apps/desktop`, React + TypeScript
  renderer, Rust + SQLCipher local store). Windows is the target platform. The hosted
  Next.js web app (`dukaanos`) already has a separate, maintainer-only machine
  translation pipeline (`lib/i18n.tsx`, `scripts/translate-catalog.mjs`,
  `public/locales/*.json`); that pipeline is **not** the desktop foundation and is not
  reused for desktop copy. The two products keep separate catalogues and separate
  honesty claims.
- **Language sequence (fixed):** `as, bn, brx, doi, gu, hi, kn, ks, kok, mai, ml, mni,
  mr, ne, or, pa, sa, sat, sd, ta, te, ur`. English (`en`) is the source language and
  the fallback. One language must reach its completion standard (§6) before the next
  begins. The shared foundation (Layer A) is built once and reused by every language.
- **This execution:** Stage Zero baseline, the shared foundation, the 22-language
  registry, the terminology and testing standards, and a full Assamese implementation
  that is machine-verified and marked **awaiting linguistic review**. Work stops before
  Bengali. A registry with 22 entries is explicitly **not** 22 implemented languages.

## 2. Architecture (Layer A, shared by all languages)

Identity, script and regional formatting are deliberately separated, because several
scheduled languages legitimately use more than one script (Konkani, Sindhi, Manipuri,
Santali, Kashmiri, Punjabi). The foundation lives in `apps/desktop/src/i18n/`:

| Module | Responsibility |
| --- | --- |
| `registry.ts` | Single source of truth for language identity: stable ISO code, native + English name, BCP-47 locale, supported scripts, default script, direction, font stack, plural categories, honest completion status, availability. Exports `LANGUAGE_CODES`, `availableLanguages()`, `languageEntry()`, `isLanguageCode()`. |
| `messages.ts` | Typed message formatting: positional `{{n}}` slots and single-level ICU cardinal plurals (`{0, plural, one {# item} other {# items}}`, `=N` exact branches, `#` count). Never throws on bad copy. Exposes slot/plural/parameter index helpers used by the verifier. |
| `format.ts` | Locale-aware **display** of money (BigInt paise), quantity (integer milli) and IST date/time. Editable-input formatting stays Latin ASCII. |
| `state.ts` | Active language for non-React helpers, typed `DesktopKey`, English-prose fallback, missing-key tracking (a `Set`, never console output). |
| `errors.ts` | Stable native `CommandError` code → `err.*` catalogue key map. |
| `i18n.tsx` | `I18nProvider`, `useI18n()` (`t`, `translate`, `lang`, `setLang`, `applyLanguage`) and the `LanguagePicker` (`#ui-language`). |

Catalogues are bundled JSON in `apps/desktop/src/locales/` (`en.json` source,
`as.json` Assamese, `pa.json` the preserved 33-phrase Punjabi receipt catalogue).
They are imported statically — no runtime fetch, no network, no external translation
service. This satisfies the desktop contract (`scripts/verify-desktop-contract.mjs`)
and the Tauri CSP (`font-src 'self'`).

### 2.1 Persistence (offline, per device user, survives restart/upgrade/restore)

The selected language is stored by native Rust in a tiny **non-financial sidecar**
file `ui-language.txt` in `app_local_data_dir()` (the per-user Windows app data
directory). It is deliberately **not** in the SQLCipher workspace:

- Changing language never touches financial rows, `SCHEMA_VERSION`, the backup
  fingerprint or the replication sidecar. `recovery.rs::validate()` only accepts
  `SCHEMA_VERSION | 11 | 5 | 6`; a schema bump for a preference would break v12
  backup restore. The sidecar avoids that entirely.
- The preference survives restarts and upgrades (NSIS per-user install preserves app
  data) and is **not** reset by a financial restore — a UI preference is not business
  data.
- It is per **device user** (the Windows profile). Staff accounts on one PC share it,
  which suits this single-PC offline review build. Per-staff-account language would
  require a database column and a schema change; that is out of scope for this
  non-financial foundation and is recorded as a deliberate limitation.

Two native commands carry the preference:

- `workspace_access_status` (already called once at startup) now returns the flattened
  `AccessStatus` plus an optional `language`. Reading it here means **no extra startup
  call** — `check-ui.cjs` asserts the only startup call is `workspace_access_status`.
- `set_ui_language` (scoped; only an unlocked session may change it) validates the code
  against `UI_LANGUAGE_CODES` and writes the sidecar atomically (temporary file +
  rename). It is registered in `generate_handler!`, permitted by the `local-preferences`
  capability permission, and listed in `capabilities/local-workspace.json`.

`UI_LANGUAGE_CODES` in `main.rs` is kept identical (order included) to
`LANGUAGE_CODES` in the registry; `scripts/verify-desktop-i18n.mjs` asserts the sync.

Browser storage is never used: all ten desktop acceptance checks assert
`localStorage.length + sessionStorage.length === 0` after full flows.

### 2.2 Fallback (explicit, never raw keys, never a false 100%)

- The source language is English. A missing key in a non-English catalogue resolves to
  the **English prose** for that key (the catalogue key is the English source string),
  never to a raw identifier like `err.stock_conflict`.
- `state.ts` records every missing key in a `Set` for the verifier; it never logs to
  the console (the contract forbids console output in the renderer).
- A language is only offered in the picker when its full catalogue is bundled
  (`available: true`). The registry `status` is an honest claim, not a marketing label:
  Assamese is `translated-not-validated` until native review and validation pass.
- Native error messages: in English the raw native text is returned verbatim (acceptance
  expectations unchanged); in other languages a known error code maps to a localized
  `err.*` message, otherwise the native text is run through the catalogue.

## 3. Financial and script invariants (non-negotiable)

- **Money stays integer paise; quantity stays integer milli.** Display formatting uses
  `BigInt` and never converts a financial value to floating point. `₹1,250.50` is the
  same transaction in every language; only glyphs and grouping change. Values are never
  localized before persistence.
- **Editable inputs stay Latin ASCII.** `parseFixedDecimal` (and the native Rust parser)
  accept only ASCII digits. `quantityInput()` and `formatPaiseInput()` always produce
  Latin digits in every language; localized display is never fed back into a parser.
- **Digit policy:** read-only display follows the locale's default numbering system
  (Assamese `as-IN` → Bengali digits, e.g. `₹১,২৫০.৫০`); editable financial inputs stay
  Latin. English display is byte-identical to the original `en-IN` implementation
  (asserted by `verify-desktop-i18n.mjs`). The Assamese digit choice is flagged for
  native review; switching to `as-IN-u-nu-latn` later is a one-line registry change.
- **RTL** (Kashmiri, Sindhi, Urdu) must use real Unicode bidi and `dir="rtl"` layout —
  never manually reversed strings. The registry records direction as a property of the
  script in use. RTL languages are not started in this execution.
- **Fonts** are bundled only after licence verification. Assamese uses Noto Sans Bengali
  (SIL OFL 1.1), weights 400/700, with the licence file beside the font and glyph
  coverage verified for Assamese ৰ (U+09F0) and ৱ (U+09F1). Browser rendering does not
  prove Windows/printer rendering; that is native acceptance.

## 4. Coverage standard

Every language must cover, with no English leaks in the translated surface:
navigation; retail operations (checkout, split payments, returns, refunds, closing,
manual reconciliation); financial terms (GST/CGST/SGST/IGST, subtotal, round-off,
change due, outstanding, credit/debit, refund, reconciliation); inventory; reports;
system/security (access, staff, credentials, backup/restore); and **all secondary
surfaces** — modals, tooltips, toasts, empty states, validation messages, error
messages, keyboard hints, accessibility labels, and onboarding. Receipts and printable
statements are included; the receipt language is independent of the app language.

## 5. Per-language protocol

Each language follows the same eight steps, recorded in the single tracker
[`22-language-progress.md`](22-language-progress.md):

1. **Research** — script(s), direction, numbering system, plural categories, font
   licence + glyph coverage, regional retail terminology.
2. **Translation** — full catalogue from the English source, terminology from
   [`retail-financial-glossary.md`](retail-financial-glossary.md). Machine draft is
   never shipped as approved production copy.
3. **Integration** — catalogue parity, placeholder/plural integrity, registry flip,
   font wiring, native code sync.
4. **UI validation** — mocked + native browser checks, no English leaks, no raw keys.
5. **Script validation** — shaping, conjuncts, matras, digits, bidi where applicable.
6. **Financial validation** — money/quantity byte-identity in English, exact values in
   the target locale, editable inputs parser-safe.
7. **Regression** — desktop contract, schema replay, native suites, existing acceptance.
8. **Evidence** — results recorded in the tracker; screenshots alone are not proof of
   translation correctness.

## 6. Completion standard and statuses

Statuses: `NOT STARTED` → `IN PROGRESS` → `TRANSLATED, NOT VALIDATED` → `COMPLETE`,
with `BLOCKED` available at any point. A language is `COMPLETE` only when:

- full catalogue parity with zero missing/extra/duplicate keys and zero placeholder
  mismatches;
- UI, script and financial validation pass (mocked + native, on Windows for the
  desktop);
- regression suites pass and no financial behavior changed;
- **native linguistic review is recorded** — never fabricated. Until a reviewer signs
  off, the language is `TRANSLATED, NOT VALIDATED` and the catalogue/registry say
  "awaiting linguistic review".

No language is marked complete on the strength of a dropdown, a machine translation,
or a screenshot.

## 7. Git / release safety

Work stays on the authorized branch, isolated and reviewable. No merging of PR #205,
no releases, no deploys, no branch-protection changes, no Windows-client or
physical-printer acceptance claims, no weakening of financial tests, no SQLCipher or
financial behavior changes for translations. Rust/native and Playwright suites that
cannot run in a given sandbox are reported as CI-only, never as passed locally.

## 8. What this execution deliberately does not do

- It does not implement all 22 languages superficially.
- It does not start Bengali (language 2) while Assamese (language 1) is unvalidated.
- It does not claim native-speaker approval, Windows rendering, or printer output.
- It does not move language into the financial database or browser storage.
- It does not reuse the web app's machine-translation pipeline for desktop copy.