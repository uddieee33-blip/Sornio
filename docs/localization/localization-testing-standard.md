# Sornio localization testing standard

Status: living standard · Last updated: 2026-11-29

This defines what "validated" means for a Sornio language and what evidence is
acceptable. It exists so that no language is called complete on the strength of a
dropdown, a machine translation, or a screenshot. Screenshots alone are **never** proof
of translation correctness.

## 1. MessageFormat subset (the contract for catalogue copy)

Catalogue values use a small, documented MessageFormat subset implemented in
`apps/desktop/src/i18n/messages.ts`. Translators must preserve its structure exactly.

- **Positional slots:** `{{0}}`, `{{1}}`, … insert `params[n]` as a display string.
  The index set must match the English source for the same key. A translation may
  reorder slots in prose but must reference the same indices.
- **Cardinal plurals:** `{0, plural, one {# item} other {# items}}`.
  - `#` inside a branch is the count formatted for the active locale (Assamese → Bengali
    digits).
  - Exact-match branches `=0 {…}`, `=1 {…}` are honoured before the CLDR category.
  - Branch selection uses `Intl.PluralRules` for the locale.
  - Single level only; a branch may contain positional slots.
- **Never throws:** malformed copy degrades to literal text rather than crashing the
  counter. The verifier still flags it.
- **No raw keys in output:** a missing translation falls back to English prose, never
  to an identifier. `hasUnresolvedPlaceholder()` must be false for every rendered value.

The parameter/plural index sets are compared key-by-key against English by
`scripts/verify-desktop-i18n.mjs`, so a translation can never silently drop or renumber
a financial placeholder.

## 2. Validation layers

| Layer | What it proves | Tool | Runs where |
| --- | --- | --- | --- |
| Catalogue integrity | Valid JSON, no raw duplicate keys, exact key parity, identical placeholder/plural slots, no unresolved placeholders | `scripts/verify-desktop-i18n.mjs` | Anywhere (pure Node + Intl) |
| Registry ↔ native sync | `LANGUAGE_CODES` === `UI_LANGUAGE_CODES` (order included); available languages have catalogues; honest status | `scripts/verify-desktop-i18n.mjs` | Anywhere |
| Financial display | English money/quantity byte-identical to original `en-IN`; BigInt paise; editable seeds Latin ASCII; target locale genuinely localized | `scripts/verify-desktop-i18n.mjs` | Anywhere |
| Native boundary wiring | commands ↔ `generate_handler!` ↔ capability permissions ↔ renderer invokes; no network/console; BigInt money; print re-auth; hotkeys; `requireReason`; scoped commands | `scripts/verify-desktop-contract.mjs` | Anywhere (static) |
| Schema / financial behavior | No schema or financial change; ledger/journal invariants hold | `scripts/verify-local-schema.py` | Anywhere (pure SQLite replay) |
| Type / bundle | Renderer compiles and bundles (catalogues, fonts, imports) | `tsc --noEmit && vite build` | Anywhere with desktop deps |
| Mocked UI behavior | English acceptance flows unchanged; language switch via scoped command; localized render; zero browser storage | `apps/desktop/check-*.cjs` (incl. `check-language.cjs`) | CI browser (Playwright) |
| Native acceptance | Real Rust + SQLCipher; persistence across restart; Windows rendering; receipts/statements | `apps/desktop/check-native.py`, `check-native-scale.py`, native bridge checks | CI Windows / native build |
| Linguistic review | A native speaker confirms terminology, grammar, script and register | Human reviewer | Recorded in tracker |

### 2.1 What runs in a constrained sandbox vs CI

A sandbox without `cargo` cannot build the Rust/SQLCipher suites, and a sandbox without
a Playwright browser binary cannot run the `check-*.cjs` harnesses. In that case:

- **Run locally:** catalogue integrity, registry sync, financial display, contract,
  schema replay, typecheck/build. These are real evidence and must pass.
- **Report as CI-only (never "passed locally"):** the mocked browser checks
  (`workspace-browser.yml`) and the native Windows acceptance (`windows-local.yml`,
  `windows-desktop.yml`). Writing a CI check is not the same as running it.

## 3. Per-language validation protocol

For each language, in order, record results in `22-language-progress.md`:

1. **UI validation**
   - No English leaks in the translated surface (navigation, panels, modals, tooltips,
     toasts, empty states, validation, errors, keyboard hints, a11y labels, onboarding).
   - No raw keys rendered; fallback is English prose only where a key is genuinely
     missing (and the missing-key set is empty for a complete language).
   - Mocked `check-language.cjs`: picker absent on the access gate; switching language
     calls scoped `set_ui_language`; navigation/heading/`<html lang>` localize; browser
     storage stays empty; switching back works.
   - Native: restart persists the language; the access gate localizes on startup from
     `workspace_access_status` with no extra startup call.
2. **Script validation**
   - Correct shaping, conjuncts, matras and diacritics for the script (Assamese ৰ/ৱ,
     Bengali conjuncts, etc.).
   - Digits render in the locale's numbering system for display; editable inputs remain
     Latin ASCII and parse.
   - Font glyph coverage verified for every codepoint used; licence verified; screen and
     print use the same stack.
   - RTL languages: real Unicode bidi, `dir="rtl"`, mirrored layout — never reversed
     strings. (Not applicable to Assamese.)
3. **Financial validation**
   - English money/quantity display byte-identical to the original implementation.
   - `₹1,250.50` is the same transaction in every language; only glyphs/grouping change.
   - No floating-point financial math; BigInt paise and integer milli preserved.
   - Values never localized before persistence; editable seeds parser-safe.
   - Receipt amounts follow the **receipt** language, independent of the app language.
4. **Regression**
   - `verify-desktop-contract.mjs`, `verify-desktop-i18n.mjs`, `verify-local-schema.py`,
     desktop typecheck/build, and the existing English acceptance suites all pass.
   - No financial test weakened; no SQLCipher or financial behavior changed.
5. **Evidence**
   - Record exact pass counts and the command for each layer.
   - Record what is CI-only and not run locally.
   - Record native-review status honestly; "awaiting linguistic review" until signed.

## 4. Acceptance gates for `COMPLETE`

A language reaches `COMPLETE` only when **all** of these hold:

- [ ] Catalogue parity: 0 missing, 0 extra, 0 raw duplicates, 0 placeholder mismatches.
- [ ] UI validation passes (mocked + native), no English leaks, no raw keys.
- [ ] Script validation passes (shaping, digits, font coverage, bidi if RTL).
- [ ] Financial validation passes (English byte-identity, exact values, parser-safe inputs).
- [ ] Regression suites pass; no financial behavior changed.
- [ ] Windows desktop rendering validated (not just browser) for the desktop product.
- [ ] Native linguistic review recorded with reviewer identity/date — never fabricated.

Until the last gate is met, the language is `TRANSLATED, NOT VALIDATED`. The registry
and catalogue must say so. A machine translation, a passing parity check, or a
screenshot does not satisfy the linguistic-review gate.

## 5. Honesty rules

- Never claim a native suite passed in a sandbox that cannot run it.
- Never claim Windows-client or physical-printer acceptance from browser rendering.
- Never mark a language complete to make a tracker look green.
- Never ship machine-generated copy as approved production translation.
- Report blockers explicitly; `BLOCKED` is a valid, honest status.