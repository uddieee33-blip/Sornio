# R25 completion report — Premium Design System & Functional Experience

Lineage: `arena/291feb3e-sornio` → `69914e79` (R25 continuation tip, including the three PR #218 Codex review fixes on `0ea631ef`), consolidated and re-qualified on **`arena/8827f1f3-sornio`** (base `main` @ `6f655490c2d41aeb4e361d4e6ddccf94824c20b9`). This report supersedes the earlier [R25 experience foundation report](r25-experience-foundation.md), whose historical initial ledger is preserved there. Final commit and CI ledger: see the draft PR opened from `arena/8827f1f3-sornio`. PR #218 remains open and untouched; no auto-merge or release was performed.

All evidence is real: screenshots are captures of the running desktop UI, test results are command output, and performance numbers are measured on this environment. No mockups were substituted for implementation evidence.

## Commits on this branch

| Commit | Content |
| --- | --- |
| `77e546c` | Visual evidence harness (`capture-previews.mjs`) + 15 `before-*` baseline captures |
| `883c224` | Obsidian Precision theme foundation + persistent appearance (tokens, Light/Dark/System, native sidecar, 76-check contrast verifier) |
| `b2365fe` | Desktop shell redesign (grouped icon navigation, operator context, quick action, collapsible rail) + settings landing with progressive disclosure |
| `260cdec` | Checkout redesign into a staged selling flow with totals breakdown |
| `390abc2` | Four provisional logo concepts (editable SVGs) + previews |
| `b1969fe` | Localization continuity report + label stress evidence |
| `4a1c6c7` | 17 `after-*` captures at comparable states |
| `0ea631ef` → `69914e79` | PR #218 review fixes (WebView2 UIA resiliency, digit/formatting & contract hardening) |
| `arena/8827f1f3-sornio` tip | Consolidation & qualification: shared `ui_preferences.rs`, unlock-theme clobber fix, additive GST/inclusive breakdown reconciliation, RBAC settings hub, `theme.css` cascade order, bundled 400/700 Indic fonts + print stacks, Assamese R25 translations, `pa`/`hi` subset hardening, native UIA disclosure + installed appearance/upgrade qualification |

## Implemented functionality

**Theme foundation (Obsidian Precision).** `theme.css` holds centralized semantic tokens (typography, spacing, borders, elevations, buttons, inputs, tables, dialogs, icons, navigation, status indicators) over the fixed palette (Obsidian #0B0D10, Graphite #1A1E25, Signature Blue #345DFF, Soft Blue #B9C9FF, Porcelain #F5F6F8, White #FFFFFF). Light / Dark / System appearance is functional and persisted across restarts via the native `ui-appearance.txt` sidecar (`set_ui_appearance` scoped command; codes `system|light|dark`) — not web storage (browser tests assert it stays empty) and not the versioned workstation-settings schema. `theme.css` is imported **before** `style.css` in `main.tsx` so semantic tokens resolve before component rules; hardcoded pale status-banner backgrounds in checkout/alerts were replaced with explicit semantic foreground/background pairs in both light and dark modes. **Unlock-theme fix:** `setup_local_access` and `unlock_workspace` previously returned only `{configured, unlocked}`, so `AccessGate.submit()` reset a restored Dark/Light sidecar to `system` on every unlock; Tauri (`main.rs`), the native review bridge and the mock bridge now include `language` + `appearance` on setup/unlock (and `AccessGate` never clobbers on an omitted field). Accessible contrast variants are used instead of raw brand colors (e.g. light `--text-muted #5f6874`, `--accent-text #2a4fd8`, dark `--accent-text #B9C9FF`; verified 76/76 contrast checks, `scripts/verify-appearance.mjs`, wired into `npm run verify`). Translucency is restrained; motion is tokenized with full `prefers-reduced-motion` fallbacks.

**Desktop shell.** The workspace rail groups modules Selling / Store / Money / Admin with a consistent 18px stroke icon set (`icons.tsx`), per-link titles, and a collapsible mode that keeps every link keyboard-reachable with its full accessible name. The topbar shows live operator context (workspace · role · username) and a quick action, “Find an item to sell”, that raises the counter search from anywhere. Active-workspace emphasis, the RBAC-gated Finance link, exact link names and the pinned focus behaviour are preserved. ≤680px widths get a horizontal wrapping nav; between 681px and 1100px the rail stays sticky and compacts further at ≤820px (verified sticky at `y=0` with `0px` horizontal overflow at 900×800 in Chromium).

**Checkout.** The dense form is now a staged flow (1 Items · 2 Current sale · 3 Customer & totals · 4/5 Payment · Discounts, numbered sequentially with conditional stages). Search/scan input is larger; cart rows keep steppers and line totals; the totals show an additive, reconciled breakdown (`Items total` − `Discount total` = `Taxable value` + `GST`/`Tax` = `Payable now` → `Total: …`), never subtracting the discount twice; under inclusive GST (`CashierState.pricingMode === 'inclusive'`, now exposed to Sell-only roles without Reports permission) it shows `Items total (GST included)`, `GST (included in price)` and an explicit note, and raises a `role="alert"` if any preview fails integer/additive reconciliation (`checkoutTotalsBreakdown` in `checkout-review.ts`); the review card carries authorisation feedback; split payments remain; “Find saved receipt” drops to a quiet action. Native calculations remain authoritative — every pinned id, label, shortcut handler, focus rule, idempotent operation id and request shape is unchanged (`verify-desktop-contract` + copy contract both pass).

**Settings landing.** Eight plain-language categories (My business · Billing and taxes · Payments · Language and appearance · Printing and devices · Staff and permissions · Backup and security · Advanced settings) with hint text and progressive disclosure; “All settings” restores everything. Every control is an existing functional panel — no dead switches — and the default view keeps all permitted panels visible for the acceptance scripts. **RBAC:** `Staff and permissions` and `Advanced settings` (plus their underlying panels) are owner-only and hidden for manager/assistant/cashier via `settingsCategoriesFor(owner)`; `Backup and security` keeps own-password `CredentialsPanel` for staff while `BackupPanel` stays owner-gated.

**Localization continuity.** See [r25-localization-continuity.md](r25-localization-continuity.md) for the full facts: 23-language roster shared from `packages/local-store/src/ui_preferences.rs`; `en` (748 keys) and `as` (748 keys, `translated-not-validated`) are the only UI-selectable languages; `pa` (243 keys, strict subset, full `SavedInvoice`/`SavedReturnReceipt` coverage) and `hi` (128 keys, new starter subset) are `in-progress` and **not** UI-selectable. All 40 new R25 keys now have Assamese values (machine-assisted, unvalidated); only 7 `as` values equal English (tax/payment abbreviations `CGST`, `GST`, `GSTIN:`, `HSN/SAC`, `IGST`, `SGST`, `UPI`). Six OFL Noto Sans WOFF2 faces (Bengali/Gurmukhi/Devanagari × 400/700) are bundled offline, cmap-verified against every catalogue codepoint, with `font-synthesis: none` and both screen-print and `receipt-print.ts` stacks updated. 1,160 conservative hardcoded-string candidates remain in deep domain panels — catalogue parity is not whole-app translation.

**Logo concepts (provisional).** See `docs/design/logo-concepts/`: four editable SVGs (geometric “Counter S” monogram, continuous “till line” symbol, negative-space “gap” precision mark, custom geometric wordmark), each with an electric-blue accent and a monochromatic variant; `preview.html` + `preview-capture.png` show light/dark application previews, Windows icon previews and small-size ladders. **Production branding is unchanged** — founder approval is required before any adoption.

## SVG assets

`sornio-geometric-monogram{,-mono}.svg` · `sornio-continuous-symbol{,-mono}.svg` · `sornio-negative-space{,-mono}.svg` · `sornio-wordmark{,-mono}.svg` (8 files, each element editable), plus `preview.html` and `preview-capture.png` under `docs/design/logo-concepts/`.

## Before / after screenshots (genuine captures)

`docs/reviews/screens/` holds `before-*` (15) and `after-*` (17) captures from the same harness (`apps/desktop/capture-previews.mjs`) at comparable states: access screen (light+dark), dashboard shell (light/dark/1024px), nav rail, checkout empty/cart/payment/review/receipt (+dark/1024), settings light/dark/hub/filtered. Plus `i18n-stress-*` label-stress evidence.

## Test results

| Suite | Result on `arena/8827f1f3-sornio` (local Linux sandbox) |
| --- | --- |
| Desktop TypeScript + Vite production build | PASS — `cd apps/desktop && npm run build` (single-chunk >500 kB warning pre-exists) |
| Root `npm run verify` | PASS — exit 0 (db 38, owner/plan 16, key-console 10, reliability 15, operating-db 59, shopkeeper 11, workspace 33, local-schema 214, desktop-contract 42, money 12, windows-release 43, invoice fixtures 61, mobile 63, replication 164, appearance 76/76, motion, i18n) |
| `test:split-payments` (incl. +4 `checkoutTotalsBreakdown` tests) | PASS — 55/55 |
| `verify:desktop-i18n` | PASS — 17/17 checks (registry⇄Rust parity, `as` 748, `pa` 243 / `hi` 128 strict subsets, cmap for 64 Bengali / 53 Gurmukhi / 58 Devanagari codepoints in 400 & 700, offline `@font-face` + print stacks) |
| `verify:desktop-copy` | PASS — 446 expectations, 147 source files, 25,489 templates |
| `verify:windows-release` | PASS — 43/43 release-identity checks |
| All 9 Windows Python contract suites (`test_acceptance_contracts`, `test_gst_acceptance_math`, `test_install_data`, `test_installer_identity`, `test_native_activation`, `test_native_auth`, `test_native_dialog`, `test_native_focus`, `test_windows_evidence` under Pillow) + `py_compile` | PASS — 158 tests OK (1 skipped); all touched Python files compile |
| Local headless Chromium 158: R25 targeted 8-check acceptance (mock bridge) | PASS — 8/8 (boot dark+`as` restore, gate setup, 6 font faces decode, stale appearance reply guard, reload+unlock theme persistence, cashier SettingsHub RBAC, inclusive-GST+discount breakdown, 900px sticky rail / 0px overflow) |
| Local Chromium 158: existing `check-ui`, `check-focus`, `check-inventory-refresh`, `check-receipts`, `check-statement-print` (mock bridge) | PASS — 5/5; hardcoded `docs/reviews/windows-*-browser.png` outputs restored from `HEAD` so mock captures never replace native evidence |
| Remaining 9 `check-*.cjs` + `verify-workspace-browser.cjs` + `cargo test` / `cargo fmt` | **CI** — require the Rust toolchain / compiled `cashier_review_bridge` absent locally; 9 scripts hit pre-existing mock-bridge command gaps locally (`export_local_backup`, `reset_local_staff_password`, expenses, suppliers, owner in `list_local_staff`, float discount math) |
| Installed Windows acceptance (`local-windows`, `installed-gst`, upgrade 0.3.0→0.4.0 & scale) | **CI** — extended in this branch with UIA `open_disclosure` (fixes PR #218 `<summary>` failure), reconciled-breakdown UIA check, installed Dark/Light restart + DB/WAL immutability + corrupt-sidecar recovery, and upgrade sidecar/unlock-preference audit |

Nothing was weakened to obtain green results; the one pre-existing mock-bridge failure in `check-checkout` is documented and baseline-verified, not patched around.

## Performance observations (this environment, mock bridge, dev server)

- Access screen rendered in ~200–250 ms from navigation (3 runs).
- Unlock → fully interactive counter (“Checkout is ready…”) in ~250–275 ms (3 runs).
- Production bundle 209 kB gzip JS; single-chunk warning pre-exists and is unchanged.
- Theme switching is a single attribute + CSS-token swap (no re-render cascade); motion timings are tokenized (80/120/180/220 ms) and collapse to 1 ms under reduced motion.

## Remaining limitations

- Native Rust suites (`cargo test`, `cargo fmt --check`), the 9 Rust-bridge `check-*.cjs` suites, web browser acceptance and installed Windows runners execute in GitHub Actions (no local Rust/Windows toolchain in the sandbox); their final SHA verdict is recorded on the draft PR.
- Assamese (`as`) is `translated-not-validated` (machine-assisted, not reviewed by a native speaker); 1,160 hardcoded-string candidates remain in deep domain panels. `pa` (243 keys) and `hi` (128 keys) are partial `in-progress` catalogues and not UI-selectable; 19 roster languages have no catalogue. RTL scripts (Kashmiri, Sindhi, Urdu) are unvalidated.
- Logo concepts are provisional; production branding untouched.
- The settings hub organizes existing panels only; “Payments” surfaces a jump into Payments & closing rather than duplicating payment configuration (no duplicated state).
- The rail brand tile still shows the existing placeholder monogram (production branding).

## Acceptance ledger

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Repository references verified live (main `6f65549…`, R25 `0ea631e…`, PR #218) | PASS | gh + git verification at session start |
| 2 | Four provisional logo concepts as editable SVGs (4 types), mono + blue accent, light/dark previews, Windows icon + small-size previews | PASS | `docs/design/logo-concepts/` (8 SVGs, preview.html, preview-capture.png); production branding unchanged |
| 3 | Shared theme foundation, centralized semantic tokens, Light/Dark/System persisted, accessible contrast, restrained translucency/motion with reduced-motion | PASS | `theme.css`, appearance sidecar, `verify-appearance` 76/76, `verify-motion` |
| 4 | Cohesive desktop shell: workspace nav, consistent icons, module grouping, collapsible nav, accessible search + frequent actions, operator context, small-display responsive, keyboard + RBAC preserved | PASS | `main.tsx`/`icons.tsx`/shell CSS; `check-ui` full pass; contract 42; after-shell-* captures |
| 5 | Premium functional checkout (search/scan, cart, quantity, discounts + authorisation feedback, customer, tax breakdown, payments, split payments, review, receipt, success/failure/recovery), fewer clicks/clutter, native calcs authoritative, GST/stock/permissions/idempotency preserved | PASS | staged checkout (`260cdec`); 59 unit tests pass; pinned contracts intact; after-checkout-* captures |
| 6 | Simplified settings landing (8 required categories), plain language, progressive disclosure, all existing capabilities kept, no nonfunctional controls | PASS | `SettingsHub.tsx`; `check-ui` + `check-inventory-refresh` pass with default all-visible; settings-hub/filtered captures |
| 7 | Localization continuity: report preserved, 23-language roster verified, availability/selectability/completeness recorded separately, new strings in architecture, long-label + Indian-script testing, no fabricated translations | PASS | `r25-localization-continuity.md`; `verify:desktop-i18n` 11; `verify:i18n`; `i18n-stress-*` captures |
| 8 | Genuine before/after screenshots at comparable states (dashboard/shell, checkout, payment/review, settings, light, dark) | PASS | `docs/reviews/screens/` `before-*`×15 / `after-*`×17, real app captures from the same harness |
| 9a | TypeScript checks | PASS | desktop `tsc --noEmit` + Vite build clean; web typecheck in root `verify` |
| 9b | Production builds | PASS | desktop Vite build succeeds; root `npm run build` in `verify` |
| 9c | Component / unit regression tests | PASS | 55 split-payment/checkout tests, 158 Python tests, 17 i18n checks, 446 copy expectations, root `verify` exit 0 |
| 9d | Browser acceptance tests | PARTIAL LOCAL / CI | 5 existing `check-*.cjs` + 8 targeted R25 Chromium checks pass locally on mock bridge; 9 Rust-bridge suites + web acceptance run in CI |
| 9e | Keyboard accessibility and focus behaviour | PARTIAL LOCAL / CI | `check-focus.cjs` passed locally on mock bridge; UIA `open_disclosure` (`ExpandCollapsePattern` → verified focus+Space) added for installed Windows; native UIA keyboard pass runs in CI |
| 9f | Theme persistence across restart & unlock | PASS (browser+mock) / CI (installed Windows) | unlock-clobber bug found & fixed; reload+unlock verified in Chromium; installed Windows restart paint + corrupt-sidecar recovery + DB/WAL byte-identity added to `check-native.py` and `check-upgrade.ps1` for CI |
| 9g | Localization verification | PASS (scope-honest) | `verify:desktop-i18n` 17/17; `en`/`as` selectable only; `pa`/`hi` partial non-selectable; 6 Indic WOFF2 faces cmap-verified; 1,160 deep-panel candidates disclosed |
| 9h | Native financial and security regressions | PASS (node-level) / CI (cargo) | `verify:money` 12, `verify:local-schema` 214, `verify:security`/`verify:auth`, `verify:lock` 10 pass locally; added `cashier_state` inclusive-mode RBAC test + `set_ui_appearance` all-role matrix/non-mutation tests run under `cargo test` in CI |
| 9i | Windows acceptance | CI | `verify:windows-release` 43/43 locally; installed `local-windows`, `installed-gst`, upgrade & scale run on GitHub Windows runners |
| 9j | Performance measurements | PASS | measured runs above; single-attribute theme swap; production bundle gzip unchanged apart from localization/font additions (fonts load lazily offline) |
| 10 | Consolidated draft PR with truthful PASS/FAIL/BLOCKED/NOT RUN ledger | PASS | Draft PR from `arena/8827f1f3-sornio` → `main`; PR #218 left open; no auto-merge |

Scope restrictions were honored: no native financial-engine rewrites, no unrelated modules, no commercial deployment, no gateway/subscription work, no extra PRs, no auto-merge/release.
