# R25 localization continuity — roster, catalogue, font and layout evidence

Scope: R25 “Premium Design System & Functional Experience”, consolidated on
`arena/8827f1f3-sornio` (R25 lineage from `arena/291feb3e-sornio` / PR #218,
base `main` `6f655490c2d41aeb4e361d4e6ddccf94824c20b9`). This report extends —
and does not replace — the localization section of
[docs/reviews/r25-premium-design-system.md](r25-premium-design-system.md).

**Nothing here claims native-speaker linguistic validation, production rollout
of 23 UI languages, or full translation of every desktop panel.** Linguistic
review and RTL validation (Kashmiri, Sindhi, Urdu) remain later milestones.
Regenerate the machine-readable facts with `node apps/desktop/report-localization.mjs`.

## 23-language roster — single shared source of truth

The 23 codes (English + 22 scheduled Indian languages) live in
`packages/local-store/src/ui_preferences.rs` (`UI_LANGUAGE_CODES`,
`UI_APPEARANCE_CODES = system|light|dark`), which both the Tauri shell
(`apps/desktop/src-tauri/src/main.rs`) and the native review bridge
(`packages/local-store/examples/cashier_review_bridge.rs`) call directly. The
previous duplicated validation/IO in `main.rs` was removed.

Sidecar rules (`ui-language.txt`, `ui-appearance.txt`):

- read: regular file only, ≤ 64 bytes, valid UTF-8, optional single UTF-8 BOM
  stripped, trimmed, then exact code match — anything else falls back safely
  (missing language → English; missing/corrupt appearance → `system`);
- write: scoped to an unlocked workspace, atomic `.partial` + rename, exact
  codes only (`invalid_language` / `invalid_appearance`), never localStorage.

`scripts/verify-desktop-i18n.mjs` (**17 checks, passing**) enforces
registry ⇄ Rust parity, catalogue parity/subsets, numbering systems and bundled
font coverage.

## Catalogue availability vs UI selectability (kept separate)

| Language | Keys | Missing vs `en` | Extra/orphan keys | Registry status | Desktop UI selectable (`#ui-language`) | Receipt language selectable |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `en` English | 748 | 0 | 0 | `complete` | Yes | Yes |
| `as` Assamese | 748 | 0 | 0 | `translated-not-validated` | Yes | Yes |
| `pa` Punjabi | 243 | 505 | 0 | `in-progress` | **No** (`available: false`, excluded from `CATALOGUES`) | Yes — covers 100% of `SavedInvoice` and `SavedReturnReceipt` literals (`verify-desktop-contract` pins both) |
| `hi` Hindi | 128 | 620 | 0 | `in-progress` | **No** (`available: false`, excluded from `CATALOGUES`) | No |
| Other 19 codes | 0 | 748 | 0 | `not-started` | No | No |

Fixes applied during consolidation:

- `pa.json`: 8 orphan keys removed (it is now a strict subset of `en.json`);
  `ਛੋਟ` corrected to `ਛੂਟ` (“discount”); `ਰੀ਑ਰਡਰ` replaced with `ਮੁੜ ਆਰਡਰ`
  because U+0A11 (`਑`) is absent from Noto Sans Gurmukhi’s cmap (caught by the
  new font-cmap check).
- `hi.json`: new 128-key partial starter catalogue (shell, access gate,
  settings hub, business-profile labels); explicitly `in-progress` and not
  exposed in the UI or receipt pickers.

## Assamese catalogue — what is and is not translated

- All **40 new R25 keys** (appearance, shell, settings hub) now have Assamese
  values in `as.json`. They are machine-assisted translations pending native
  review — **not** validated translations.
- Exactly **7 of 748** `as.json` values equal their `en.json` keys, and all 7
  are standard Indian tax/payment abbreviations kept in Latin script:
  `CGST`, `GST`, `GSTIN:`, `HSN/SAC`, `IGST`, `SGST`, `UPI`.
- All 19 `business-profiles.ts` rail/onboarding labels are present in `en`,
  `as`, `pa` and `hi`, and `business-profiles.ts` is now included in the
  unused-key scan so those keys cannot silently regress.
- Assamese display digits are pinned via `as-IN-u-nu-beng` (Bengali digits for
  money and plural counts, surviving `Intl` locale fallback), while editable
  quantity seeds stay Latin ASCII so the decimal parser never breaks.

**Catalogue key parity ≠ whole-app translation.** `report-localization.mjs`
still reports **1,160 conservative static hardcoded-string candidates** in deep
domain panels that are not yet routed through `t()`/`translate()` (largest
counts: `FinancePanel.tsx` 237, `SupplierPanel.tsx` 140, `RetailPanel.tsx` 108,
`CheckoutPanel.tsx` 91, `InventoryPanel.tsx` 91, `CustomerPanel.tsx` 58,
`BackupPanel.tsx` 39). What is wired and verified in Assamese today: the access
gate (`AccessGate`), rail/groups/topbar and side-panel copy (`main.tsx`),
settings hub and category headers, language/appearance pickers,
business-profile labels, and checkout totals/review stage labels via
`translateStatic`. Deep finance/supplier/retail/inventory forms remain largely
English until a later extraction milestone.

## Offline Indic fonts and receipt printing

Six OFL-1.1 WOFF2 files are bundled under `apps/desktop/public/fonts/`
(regular 400 + bold 700 for each family; licenses included):

| `@font-face` family | Weights | Catalogue codepoints verified in cmap (400 & 700) |
| --- | --- | ---: |
| `Sornio Bengali` | 400, 700 | 64 (all `as.json` codepoints) |
| `Sornio Gurmukhi` | 400, 700 | 53 (all `pa.json` codepoints) |
| `Sornio Devanagari` | 400, 700 | 58 (all `hi.json` + stress-fixture codepoints) |

- `index.html` seeds `data-script="latn"` pre-mount; `i18n.tsx` updates `lang`,
  `dir`, `data-script` and the root font stack on language change. Non-Latin
  overrides in `style.css` are scoped to `:root:not([data-script="latn"])` so
  they cannot leak into Latin layouts.
- `font-synthesis: none` prevents synthetic bold/italic smearing on Indic
  scripts now that real 400/700 faces exist. The single-weight
  `noto-sans-gurmukhi.woff2` placeholder was removed. `Inter` is not bundled
  (system sans remains the Latin stack).
- Both screen print CSS (`@media print`) and the native HTML print path
  (`receipt-print.ts`) include `"Sornio Gurmukhi"`, `"Sornio Bengali"` and
  `"Sornio Devanagari"` in their font stacks (the print stack previously
  omitted them).

## Verification evidence

### Local headless Chromium 158 (Linux sandbox, mock review bridge)

Executed against the real Vite desktop renderer (`apps/desktop`) with
`mock-review-bridge.cjs` — 8/8 R25 checks passed, zero page errors:

1. Pre-seeded `ui-appearance.txt=dark` + `ui-language.txt=as` restored before
   first paint: setup gate rendered dark with Assamese copy.
2. Owner setup + unlock completed from the Assamese gate.
3. All 6 bundled Indic `@font-face` weights fetched and decoded via
   `document.fonts.load()`; rail labels rendered in Assamese.
4. Out-of-order `set_ui_appearance` reply (slow `dark` resolving after `light`)
   ignored via `requestSeq`; `light` stayed checked and persisted.
5. Appearance survived full page reload + lock/unlock. **This caught and fixed
   a real bug**: `AccessGate.submit()` called
   `applyAppearance(normalizeAppearance(status.appearance))` on the
   `unlock_workspace`/`setup_local_access` reply, which omitted `appearance`
   and reset every restored Dark/Light theme back to `system` on unlock. Both
   native backends (`main.rs`, `cashier_review_bridge.rs`) and the mock bridge
   now return `language` + `appearance` on unlock/setup, and `AccessGate`
   guards against an omitted field.
6. Cashier SettingsHub hides owner-only categories (`Staff and permissions`,
   `Advanced settings`) and staff/backup shortcuts while keeping own-password
   access.
7. Inclusive-GST + ₹10.00 discount checkout breakdown rendered and reconciled
   (`Items total (GST included) ₹223.00` − `Discount total ₹10.00` =
   `Taxable value ₹184.44` + `GST (included in price) ₹28.56` =
   `Total: ₹213.00`) with no false non-reconciliation alert.
8. At 900×800 the compact rail stayed sticky (`y=0` after scrolling 600px) with
   `0px` horizontal overflow.

Existing scripts `check-ui.cjs`, `check-focus.cjs`, `check-inventory-refresh.cjs`,
`check-receipts.cjs` and `check-statement-print.cjs` also passed locally against
the mock bridge. Their hardcoded `docs/reviews/windows-*-browser.png` outputs
were restored from `HEAD` afterwards so mock-bridge captures never replace
committed native-bridge evidence. The other 9 `check-*.cjs` scripts require Rust
review-bridge commands absent from the Node mock bridge and run in CI.

### Installed Windows acceptance added (runs in CI on Windows runners)

- `native_activation.open_disclosure` / `check-native.open_disclosure`: expands
  WebView2 `<summary>` via UIA `ExpandCollapsePattern` (verified focus+Space
  fallback) and succeeds only once the child control is observed; fixes the
  PR #218 `installed-gst` timeout where `InvokePattern.Invoke()` returned
  success without revealing `Paste CSV rows`.
- `native_gst_scenario.py`: asserts the reconciled exclusive-GST breakdown
  (`Items total ₹300.00` − `Discount total −₹3.00` = `Taxable value ₹297.00`,
  `Payable now Total: ₹318.78`) before review on the installed build.
- `check-native.py verify_appearance_restart_and_recovery`: saves Dark and
  Light, restarts the installed app, captures the painted window after unlock
  and classifies rail median Rec.601 luminance (`<90` dark, `>180` light;
  12 pure unit tests in `test_native_activation.py`); proves `workspace.db`
  and `workspace.db-wal` SHA-256 are unchanged across appearance saves
  (re-baselined after unlock because login legitimately appends auth audit
  rows); writes a corrupt oversized non-UTF-8 `ui-appearance.txt` while stopped
  and proves recovery to `system` with intact balances.
- `check-upgrade.ps1`: seeds `ui-appearance.txt=dark` before the 0.3.0 → 0.4.0
  installer upgrade and asserts its SHA-256 after `--verify-preserved`, then
  seeds `ui-language.txt=as` for step 6 (resetting it to `en` in `finally`).
  Step 6 asserts sidecars on `workspace_access_status`, on initial unlock, and
  on re-unlock after a locked `set_ui_appearance` refusal (`locked`), plus
  rejection of 7 malformed appearance values (`invalid_appearance`) without
  mutating the stored value.
- Rust: `gst_tests.rs::cashier_state_exposes_gst_pricing_mode_to_sell_only_roles`
  proves a Cashier (Sell/View without Reports, for whom `read_gst_config` is
  forbidden) still receives `gstEnabled=true` and `pricingMode="inclusive"`.

### Preserved screenshot inventory

`docs/reviews/screens/` retains all **15 `before-*`**, **17 `after-*`** and
**3 `i18n-stress-*`** captures unchanged:

- `i18n-stress-checkout-light.png` — long German-style compound product label,
  Devanagari and Gurmukhi names through search, cart and discount controls;
- `i18n-stress-products.png` — the same names in the stock list;
- `i18n-stress-settings-assamese.png` — settings surface switched to Assamese
  (captured before the 40 new R25 keys were translated into Assamese; new keys
  then showed English fallbacks, now translated as recorded above).

## Standing localization constraints (unchanged)

- Full multilingual implementation and machine-translation linguistic review
  are separate later milestones; nothing here claims native-speaker approval.
- Product-surface copy passes `verify:desktop-copy` (**446 expectations, 147
  source files, 25,489 templates**) and `verify:desktop-i18n` (**17 checks**).
- Receipt language (`receiptLanguage`: `en`/`as`/`pa`) remains a workstation
  setting independent of the desktop UI language (`en`/`as`).
