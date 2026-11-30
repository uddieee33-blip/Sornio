# Sornio 22-language localization progress

**Single tracker** for the whole program. Last updated: 2026-11-29 · Branch
`arena/5a84dfd6-sornio` (base `1cc5c798`). This is the one place per-language status is
recorded; there are no 22 separate empty reports.

Statuses: `NOT STARTED` · `IN PROGRESS` · `TRANSLATED, NOT VALIDATED` · `BLOCKED` ·
`COMPLETE`. A language is `COMPLETE` only per the gates in
[`localization-testing-standard.md`](localization-testing-standard.md) §4, including a
recorded native linguistic review. Sequence is fixed:
`as, bn, brx, doi, gu, hi, kn, ks, kok, mai, ml, mni, mr, ne, or, pa, sa, sat, sd, ta, te, ur`.

## Summary

| # | Code | Language | Status | Catalogue | Missing keys | UI | Script | Financial | RTL | Native review | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | en | English (source) | COMPLETE | 642/642 | 0 | pass | pass | pass | n/a | source | source language |
| 1 | as | Assamese | **TRANSLATED, NOT VALIDATED** | 642/642 | 0 | 3 mocked PASS (real Chromium); native CI-only | machine-verified | pass | n/a | **awaiting** | conditionally accepted |
| 2 | bn | Bengali | NOT STARTED | — | — | — | — | — | n/a | — | blocked on language 1 |
| 3 | brx | Bodo | NOT STARTED | — | — | — | — | — | n/a | — | low-resource; Deva |
| 4 | doi | Dogri | NOT STARTED | — | — | — | — | — | n/a | — | Deva |
| 5 | gu | Gujarati | NOT STARTED | — | — | — | — | — | n/a | — | Gujr |
| 6 | hi | Hindi | NOT STARTED | — | — | — | — | — | n/a | — | Deva |
| 7 | kn | Kannada | NOT STARTED | — | — | — | — | — | n/a | — | Knda |
| 8 | ks | Kashmiri | NOT STARTED | — | — | — | — | — | **RTL** | — | Arab; bidi required |
| 9 | kok | Konkani | NOT STARTED | — | — | — | — | — | n/a | — | script decision required |
| 10 | mai | Maithili | NOT STARTED | — | — | — | — | — | n/a | — | Deva |
| 11 | ml | Malayalam | NOT STARTED | — | — | — | — | — | n/a | — | Mlym |
| 12 | mni | Manipuri | NOT STARTED | — | — | — | — | — | n/a | — | Mtei; shaping required |
| 13 | mr | Marathi | NOT STARTED | — | — | — | — | — | n/a | — | Deva |
| 14 | ne | Nepali | NOT STARTED | — | — | — | — | — | n/a | — | Deva |
| 15 | or | Odia | NOT STARTED | — | — | — | — | — | n/a | — | Orya |
| 16 | pa | Punjabi | IN PROGRESS | 33 receipt phrases | full UI absent | receipt only | Gurmukhi font bundled | receipt only | n/a | awaiting | receipt catalogue preserved |
| 17 | sa | Sanskrit | NOT STARTED | — | — | — | — | — | n/a | — | Deva; dual terminology |
| 18 | sat | Santali | NOT STARTED | — | — | — | — | — | n/a | — | Olck; shaping required |
| 19 | sd | Sindhi | NOT STARTED | — | — | — | — | — | **RTL** | — | Arab; bidi required |
| 20 | ta | Tamil | NOT STARTED | — | — | — | — | — | n/a | — | Taml |
| 21 | te | Telugu | NOT STARTED | — | — | — | — | — | n/a | — | Telu |
| 22 | ur | Urdu | NOT STARTED | — | — | — | — | — | **RTL** | — | Arab Nastaliq; bidi required |

**Program verdict:** Layer A foundation built and machine-verified. Language 1
(Assamese) fully implemented and machine-verified, **awaiting linguistic review and
CI/native validation**. Work stops before language 2 (Bengali), as required.

## Language 1 — Assamese (`as`) — detailed record

**Status: TRANSLATED, NOT VALIDATED.** Bengali script with Assamese ৰ (U+09F0) and ৱ
(U+09F1). Locale `as-IN` (Bengali digits for display). Direction LTR.

### Coverage
Full desktop catalogue `apps/desktop/src/locales/as.json`: **642 keys**, exact parity
with the English source. Covers navigation, checkout (incl. split payments, F2/F3/F4/F8
hints), inventory, customers & credit, payments & closing (returns, refunds, manual
reconciliation, cashier day), staff, credentials, backup/restore, saved copies, access
gate/onboarding, all validation/error/empty-state/toast strings, accessibility labels,
and the receipt surface. Only `UPI` and `SHA-256: {{0}}` are intentionally identical to
English (Latin acronym / identifier).

### Integration
- Registry entry `as`: `available: true`, `status: translated-not-validated`.
- Font: Noto Sans Bengali 400/700 bundled (`public/fonts/noto-sans-bengali-{400,700}.woff2`),
  SIL OFL 1.1 licence beside the font; `@font-face` "Sornio Bengali" with Bengali
  `unicode-range`; added to `:root` and to receipt/statement print stacks.
- Native: `set_ui_language` (scoped) + `workspace_access_status.language`; sidecar
  `ui-language.txt`; `UI_LANGUAGE_CODES` synced (23 codes).
- Receipt selector offers English / ਪੰਜਾਬੀ / অসমীয়া independent of the app language.

### Test results (run locally in this sandbox)
| Check | Command | Result |
| --- | --- | --- |
| Catalogue integrity + parity + slots | `node scripts/verify-desktop-i18n.mjs` | **PASS** — 642/642, 0 missing/extra/duplicate/placeholder mismatch; 9 checks (incl. unused-key detection) |
| Registry ↔ Rust sync | (same script) | **PASS** — 23 codes identical, order included |
| English display byte-identity | (same script) | **PASS** — money/quantity identical to original `en-IN` |
| Editable seeds Latin / Assamese display localized | (same script) | **PASS** — e.g. `₹১,২৫০.৫০`; seeds ASCII |
| Native boundary contract | `node scripts/verify-desktop-contract.mjs` | **PASS** — 37 checks |
| Schema / financial replay | `python3 scripts/verify-local-schema.py` | **PASS** — 92 checks; no schema/financial change |
| Typecheck | `tsc --noEmit` (apps/desktop) | **PASS** |
| Bundle | `vite build` (apps/desktop) | **PASS** — 46 modules |
| Font glyph coverage | fontTools cmap scan | **PASS** — 123 glyphs/weight; ৰ/ৱ/matras/digits/₹ present |

### Browser acceptance — run locally on real headless Chromium (release-gate audit)
A standalone Chromium (outside the repo; no dependency added) enabled real-browser runs:
| Check | Command | Result |
| --- | --- | --- |
| Mocked English acceptance | `check-ui.cjs` | **PASS** — setup/unlock/lock/recovery, fractional stock, retry dedup, zero storage |
| Mocked language switch (enhanced) | `check-language.cjs` | **PASS** — gate guard, scoped `set_ui_language`, localized nav/heading/lang, **restart persistence (no extra startup call), offline switching, repeated switching**, zero storage |
| Inventory cross-panel refresh | `check-inventory-refresh.cjs` | **PASS** — after fixing a provider-less-mount regression (see below) |

**Regression found & fixed:** `check-inventory-refresh` mounts `InventoryPanel` standalone;
`useI18n()` now returns an English fallback when no `I18nProvider` is present (the app always
wraps the tree, so normal use is unaffected). Re-verified all three harnesses + `tsc`.

### Still CI-only / BLOCKED (no cargo toolchain + egress; no push authorization; no Windows)
| Check | Where | Status |
| --- | --- | --- |
| 10 native-bridge harnesses (authorization/backup/checkout/credentials/customers/focus/inventory-recovery/receipts/retail/statement-print) | `workspace-browser.yml` (cargo-built bridge) | **NOT RUN** locally — no Rust |
| Rust fmt/build/test (incl. Windows target) | `windows-local.yml`, `workspace-browser.yml` | **BLOCKED** — never compiled |
| CI on this patchset | `ci.yml` + all workflows | **NOT RUN** — push not authorized |
| Native persistence + Windows rendering/printing | `windows-desktop.yml`, physical Windows 11 | **BLOCKED** — no machine |

**Formatting note:** `₹১,২৫০.৫০` is proven under Node full ICU (`as-IN`→`beng`). The local
stripped Chromium omits the `as` locale (falls back to Latin); `bn-IN` renders Bengali digits
fine, so the font works — Windows WebView2 (full ICU) is expected to render correctly but is
**unverified**. See the release-gate report.

### Script validation
Machine-verified: font cmap covers every Assamese codepoint used; display uses Bengali
digits; editable inputs stay Latin ASCII and parse. **Human shaping/grammar review
pending** (conjuncts, matras, register). Browser rendering is not Windows/printer proof.

### Financial validation
PASS locally: English byte-identity, BigInt paise, integer milli, parser-safe editable
seeds, receipt amounts follow receipt locale. No financial behavior or schema changed.

### RTL
Not applicable (LTR).

### Native linguistic review
**AWAITING.** No native-speaker approval is claimed. The catalogue and registry say
"awaiting linguistic review". The Assamese digit policy (Bengali vs Latin display) is
flagged for the reviewer.

### Blockers to COMPLETE
1. Native linguistic review of terminology, grammar, script and register.
2. CI mocked + native Windows validation (persistence, rendering, receipts).
3. Reviewer decision on display digit policy.

### Verdict
Implemented and machine-verified. **Not complete.** Do not start Bengali until Assamese
reaches the completion standard.

**Release-gate audit (2026-11-29): CONDITIONALLY ACCEPTED.** All locally-verifiable gates
pass; the one regression found was fixed. Release is conditional on Rust compilation, native
persistence/backup, CI, Windows 11 acceptance, and native linguistic review. Full evidence:
`docs/reviews/2026-11-29-assamese-release-gate-report.md` (Stages 1–8 + gate table) and
`docs/reviews/2026-11-29-assamese-release-gate-forensics.md` (Stage 0 baseline).

## Language 16 — Punjabi (`pa`) — existing work preserved

**Status: IN PROGRESS (receipt-only).** A 33-phrase Gurmukhi receipt catalogue
(`locales/pa.json`) predates this program and is **preserved, not deleted**. The Gurmukhi
font (Noto Sans Gurmukhi, OFL 1.1) is bundled and used by the receipt/print stack. The
full desktop UI is not translated, so `pa` is `available: false`. `SavedInvoice.tsx`
still reads `pa.json` directly for receipts (the contract requires ≥15 receipt phrases
present). Completing Punjabi is a later step in the sequence; it is not language 2.

## Remaining languages — prerequisites (not started)

These are **not** empty reports; each records the known prerequisite that must be
resolved before translation begins. None has a desktop catalogue. All are gated behind
the fixed sequence and the completion of the preceding language.

- **Bengali (bn):** Bengali script; shares the Assamese font but needs its own র/ব
  letterforms and terminology. Language 2 — start only after Assamese is complete.
- **Bodo (brx):** Devanagari; low-resource. The web pipeline uses IndicTrans2; desktop
  copy still needs native review. Confirm Devanagari font coverage.
- **Dogri (doi), Maithili (mai), Marathi (mr), Nepali (ne), Hindi (hi), Sanskrit (sa):**
  Devanagari. Bundle/verify a Devanagari font (OFL) before translation. Sanskrit needs
  dual-number terminology decisions (CLDR plural stays one/other).
- **Gujarati (gu), Kannada (kn), Malayalam (ml), Odia (or), Tamil (ta), Telugu (te):**
  each its own script; verify a licensed Noto font + glyph coverage per script before
  translation.
- **Konkani (kok):** script decision required (Devanagari official; Kannada/Malayalam/
  Roman variants). Record the chosen default before translation.
- **Manipuri (mni):** Meitei Mayek default; Bengali variant. Script decision + shaping
  investigation required.
- **Santali (sat):** Ol Chiki default; Devanagari/Bengali/Odia/Roman variants. Ol Chiki
  shaping investigation required.
- **Kashmiri (ks), Sindhi (sd), Urdu (ur):** Perso-Arabic, **RTL**. Full Unicode bidi and
  mirrored-layout investigation required; Nastaliq font licence + coverage; never
  manually reverse strings. Devanagari variants exist for Kashmiri/Sindhi.

## Change log

- 2026-11-29 — Stage Zero baseline delivered; Layer A foundation built; 23-code registry;
  English source catalogue (642 keys) + full Assamese catalogue; native sidecar
  persistence (`set_ui_language`, `workspace_access_status.language`); Bengali font
  bundled (OFL verified); all 13 renderer surfaces localized; `verify-desktop-i18n.mjs`
  added to the verify chain; `check-language.cjs` added to CI; strategy, registry,
  glossary and testing-standard documents written. Assamese marked TRANSLATED, NOT
  VALIDATED. Stopped before Bengali.
- 2026-11-29 — **Assamese Release Gate audit (Stages 0–8).** Re-verified live repo/PR #205
  (untouched)/toolchain. Ran 3 mocked harnesses on real headless Chromium (PASS); enhanced
  `check-language.cjs` with restart/offline/repeated-switching coverage; fixed a
  provider-less-mount regression in `useI18n()` (English fallback); corrected Punjabi receipt
  count 35→33. Rust compile/CI/Windows recorded as BLOCKED/NOT RUN with exact blockers.
  Classification: **CONDITIONALLY ACCEPTED**; Assamese stays TRANSLATED — AWAITING NATIVE
  LINGUISTIC REVIEW. Reports: `docs/reviews/2026-11-29-assamese-release-gate-{forensics,report}.md`.
  No commit/push; no Bengali.