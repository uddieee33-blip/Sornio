# R25 completion report — Premium Design System & Functional Experience

Branch: `arena/291feb3e-sornio` (branched from `main` @ `6f655490c2d41aeb4e361d4e6ddccf94824c20b9`, continuing the R25 lineage of draft PR #218). This report supersedes the earlier [R25 experience foundation report](r25-experience-foundation.md), whose acceptance ledger is preserved there, and fulfils the R25 continuation mission. Final commit: see the PR comment / `git log` (report commit is the branch tip).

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
| (tip) | This report and the acceptance ledger |

## Implemented functionality

**Theme foundation (Obsidian Precision).** `theme.css` holds centralized semantic tokens (typography, spacing, borders, elevations, buttons, inputs, tables, dialogs, icons, navigation, status indicators) over the fixed palette (Obsidian #0B0D10, Graphite #1A1E25, Signature Blue #345DFF, Soft Blue #B9C9FF, Porcelain #F5F6F8, White #FFFFFF). Light / Dark / System appearance is functional and persisted across restarts via the native `ui-appearance.txt` sidecar (`set_ui_appearance` scoped command; codes `system|light|dark`) — not web storage (browser tests assert it stays empty) and not the versioned workstation-settings schema. Accessible contrast variants are used instead of raw brand colors (e.g. light `--text-muted #5f6874`, `--accent-text #2a4fd8`, dark `--accent-text #B9C9FF`; verified 76/76 contrast checks, `scripts/verify-appearance.mjs`, wired into `npm run verify`). Translucency is restrained; motion is tokenized with full `prefers-reduced-motion` fallbacks.

**Desktop shell.** The workspace rail groups modules Selling / Store / Money / Admin with a consistent 18px stroke icon set (`icons.tsx`), per-link titles, and a collapsible mode that keeps every link keyboard-reachable with its full accessible name. The topbar shows live operator context (workspace · role · username) and a quick action, “Find an item to sell”, that raises the counter search from anywhere. Active-workspace emphasis, the RBAC-gated Finance link, exact link names and the pinned focus behaviour are preserved. ≤680px widths get a horizontal wrapping nav; the rail collapses at medium widths.

**Checkout.** The dense form is now a staged flow (1 Items · 2 Current sale · 3 Customer & totals · 4/5 Payment · Discounts, numbered sequentially with conditional stages). Search/scan input is larger; cart rows keep steppers and line totals; the totals show a real breakdown (Subtotal · Discount total · Tax · `Total: …`); the review card carries authorisation feedback; split payments remain; “Find saved receipt” drops to a quiet action. Native calculations remain authoritative — every pinned id, label, shortcut handler, focus rule, idempotent operation id and request shape is unchanged (`verify-desktop-contract` + copy contract both pass).

**Settings landing.** Eight plain-language categories (My business · Billing and taxes · Payments · Language and appearance · Printing and devices · Staff and permissions · Backup and security · Advanced settings) with hint text and progressive disclosure; “All settings” restores everything. Every control is an existing functional panel — no dead switches — and the default view keeps all panels visible for the acceptance scripts.

**Localization continuity.** See [r25-localization-continuity.md](r25-localization-continuity.md): 23-language roster verified (registry ⇄ Rust parity), catalogue availability recorded separately from picker selectability, `pa` kept receipt-only, 40 new R25 keys added to `en.json`/`as.json` with English fallbacks pending translation review (no fabricated translations), and real-interface stress captures under long German-style compounds, Devanagari, Gurmukhi and a live Assamese switch.

**Logo concepts (provisional).** See `docs/design/logo-concepts/`: four editable SVGs (geometric “Counter S” monogram, continuous “till line” symbol, negative-space “gap” precision mark, custom geometric wordmark), each with an electric-blue accent and a monochromatic variant; `preview.html` + `preview-capture.png` show light/dark application previews, Windows icon previews and small-size ladders. **Production branding is unchanged** — founder approval is required before any adoption.

## SVG assets

`sornio-geometric-monogram{,-mono}.svg` · `sornio-continuous-symbol{,-mono}.svg` · `sornio-negative-space{,-mono}.svg` · `sornio-wordmark{,-mono}.svg` (8 files, each element editable), plus `preview.html` and `preview-capture.png` under `docs/design/logo-concepts/`.

## Before / after screenshots (genuine captures)

`docs/reviews/screens/` holds `before-*` (15) and `after-*` (17) captures from the same harness (`apps/desktop/capture-previews.mjs`) at comparable states: access screen (light+dark), dashboard shell (light/dark/1024px), nav rail, checkout empty/cart/payment/review/receipt (+dark/1024), settings light/dark/hub/filtered. Plus `i18n-stress-*` label-stress evidence.

## Test results

| Suite | Result |
| --- | --- |
| TypeScript (`tsc --noEmit`, desktop) | PASS — clean |
| Web JS API typecheck | PASS — no type errors |
| Production build (desktop Vite) | PASS — `dist` 783 kB JS (209 kB gzip) / 36 kB CSS (7.4 kB gzip) |
| `verify:desktop-contract` | PASS — 42 checks |
| `verify:desktop-copy` | PASS — 24 816 product templates |
| `verify:desktop-i18n` | PASS — 11 checks |
| `verify:i18n` | PASS — 22 catalogues cover 2 749 phrases |
| `verify` (theme/appearance/motion + replication) | PASS — appearance 76/76, replication 164 |
| `verify:money` / `verify:local-schema` / `verify:security` / `verify:auth` / `verify:lock` | PASS — 12 / 214 / 53 / 53 / 10 |
| `verify:windows-release` | PASS — 43 release-identity checks |
| `check-ui.cjs` (mocked-IPC browser suite) | PASS — full (incl. responsive light/dark access) |
| `check-inventory-refresh.cjs` | PASS |
| `test:split-payments` aggregate + shortcuts + held-bills | PASS — 52 + 2 + 5 tests, 0 fail |
| Browser acceptance (`check-focus/authorization/backup/checkout/credentials/customers/finance/inventory-recovery/receipts/retail/statement-print/suppliers`) | **BLOCKED** — these 12 suites spawn the Rust review-bridge binary (`packages/local-store/target/debug/examples/cashier_review_bridge`); this environment has no Rust toolchain and cannot install one (network policy). `check-checkout`/`check-credentials` on the Node stand-in fail at the same points as the untouched baseline (git-stash verified) — the stand-in lacks those native flows. |
| `cargo test` (apps/desktop/src-tauri) | **BLOCKED** — no Rust toolchain in the environment (tests are written, incl. new appearance-sidecar round-trip + corruption-recovery tests, and unchanged elsewhere) |
| Windows installed-build acceptance | **NOT RUN** — no Windows machine in this environment |

Nothing was weakened to obtain green results; the one pre-existing mock-bridge failure in `check-checkout` is documented and baseline-verified, not patched around.

## Performance observations (this environment, mock bridge, dev server)

- Access screen rendered in ~200–250 ms from navigation (3 runs).
- Unlock → fully interactive counter (“Checkout is ready…”) in ~250–275 ms (3 runs).
- Production bundle 209 kB gzip JS; single-chunk warning pre-exists and is unchanged.
- Theme switching is a single attribute + CSS-token swap (no re-render cascade); motion timings are tokenized (80/120/180/220 ms) and collapse to 1 ms under reduced motion.

## Remaining limitations

- Native suites (`cargo test`, 12 `check-*.cjs` acceptance scripts) need a Rust toolchain / Windows machine; they are unchanged and expected to run in CI as before.
- `as.json` values for the 40 new keys are English fallbacks pending translation review; 20 roster languages have no catalogue yet (documented, not fabricated).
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
| 9a | TypeScript checks | PASS | `tsc --noEmit` clean; web typecheck clean |
| 9b | Production builds | PASS | desktop Vite build succeeds (sizes above) |
| 9c | Component regression tests | PASS | `check-ui`, `check-inventory-refresh`, 59 unit tests (0 fail) |
| 9d | Browser acceptance tests | BLOCKED | 12 suites need the Rust review-bridge binary; no toolchain in environment (baseline-parity documented for the mock stand-in) |
| 9e | Keyboard accessibility and focus behaviour | BLOCKED | `check-focus` needs the real bridge; keyboard contracts (shortcuts/focus literals) verified by contract + copy suites; `check-ui` passes |
| 9f | Theme persistence across restart | PASS (mock level) / BLOCKED (native unit execution) | sidecar behaviour + `check-ui` sessions; Rust tests written but `cargo test` cannot run here |
| 9g | Localization verification | PASS | as 9g evidence above |
| 9h | Native financial and security regressions | PASS (node-level) / BLOCKED (cargo suite) | `verify:money` 12, `verify:local-schema` 214, `verify:security` 53, `verify:auth` 53, `verify:lock` 10; native tests unchanged, execution blocked |
| 9i | Windows acceptance where available | NOT RUN | no Windows machine in this environment (`verify:windows-release` 43 config checks pass) |
| 9j | Performance measurements | PASS | measured runs above |
| 10 | Completion report on the existing R25 draft PR with ledger | PASS | PR #218 comment linking this report |

Scope restrictions were honored: no native financial-engine rewrites, no unrelated modules, no commercial deployment, no gateway/subscription work, no extra PRs, no auto-merge/release.
