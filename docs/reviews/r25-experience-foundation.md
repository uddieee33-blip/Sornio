# R25 experience foundation — partial draft

> Historical initial partial draft — superseded by [r25-premium-design-system.md](r25-premium-design-system.md) and [r25-localization-continuity.md](r25-localization-continuity.md); its initial ledger is preserved verbatim below for lineage.

Baseline: main `6f655490c2d41aeb4e361d4e6ddccf94824c20b9`. The heads of PRs #215 (`1554ffffbc1f5fd1d3ddefe0dcb3e82d9201024a`) and #216 (`94414bc857cecaef9a3ec360f52ee09205c31b33`) are ancestors; #217 was merged into this main commit. PR #126 remains open and is not represented as complete. The initial checkout was clean. Previous Windows qualification at `c33eed` does not qualify this new head.

## Source findings and changes

* High impact: the rail hid all workspace navigation at viewport widths under 680px. The rail now keeps scrollable links available at those widths. Actual keyboard and translated-layout verification remains outstanding.
* High impact: checkout allocation and several status banners used pale fixed backgrounds with inherited light dark-mode text. Semantic surface/status foregrounds and backgrounds now provide explicit pairs. Receipt previews use dark text on white. These are targeted fixes, not a complete theme system.
* High impact: the settings section renders numerous panels in a long sequence, including business, language, devices, staff, credentials and backup. No redesign is claimed here.
* High impact: many hardcoded visible strings and accessible labels remain (e.g. AccessGate business type choices and backup headings). `node apps/desktop/report-localization.mjs` reports conservative static candidates with file and line; it includes brands and other false positives and does not detect every dynamic string.
* The desktop registry lists 23 entries: English and 22 scheduled Indian languages. English and Assamese are selectable. Assamese has all 673 English catalogue keys but remains translated-not-validated. Punjabi is not selectable as desktop UI language; its partial catalogue is also used by receipt code. The remaining 20 scheduled languages have no desktop catalogue. Key parity does not establish usable translations, script shaping, receipt coverage or localization completeness. Kashmiri, Sindhi and Urdu require RTL and bidi validation.
* The app automatically follows the OS light/dark preference; explicit light/dark/system selection has not been implemented. Fixed colours remain elsewhere and need a screen-by-screen audit.

## Measured contrast

WCAG contrast calculations for the explicit text/background token pairs: light warning 8.70:1, error 9.06:1, success 9.02:1; dark warning 9.92:1, error 9.95:1, success 10.51:1; receipt foreground/white 12.98:1. These calculations do not substitute for rendered interface accessibility checks, and do not cover every descendant colour.

## Acceptance ledger

| Criterion | Verdict | Evidence or remaining work |
| --- | --- | --- |
| Source lineage and isolated branch | PASS | Verified ancestry and clean starting tree above. |
| Desktop TypeScript and production build | PASS | `npm run build`; Vite warns that the JS chunk exceeds 500 kB. |
| Existing focused checkout, tender, receipt, shortcut and held-bill tests | PASS | 52 + 7 passed; these are not complete interactive acceptance. |
| Existing desktop localization checks | PASS | `node scripts/verify-desktop-i18n.mjs`: 11 checks. |
| Coverage report | PASS | `node apps/desktop/report-localization.mjs`; static indicators, not linguistic certification. |
| Actual complete light/dark/system themes | NOT RUN | Targeted system-theme fixes only; explicit selector and complete application audit remain. |
| Shell and navigation redesign | NOT RUN | Responsive visibility repair only; full hierarchy, icons and settings redesign remain. |
| Checkout and review end-to-end | NOT RUN | Existing pure tests passed; native bridge browser acceptance not executed. |
| Settings discoverability and all preserved permissions | NOT RUN | Screen and permission validation required. |
| Logo concepts, SVGs, previews and founder selection | NOT RUN | Production identity unchanged. |
| Full screen audit and before/after screenshots | NOT RUN | No interactive Windows session or screenshot evidence collected. |
| Localization-safe layouts, RTL and linguistic validation | NOT RUN | Static inventory only. |
| Keyboard accessibility and accessibility tooling | NOT RUN | Responsive link visibility is source-level only. |
| Startup, checkout and large-inventory performance | NOT RUN | No before/after benchmark. |
| Native finance/security tests and installed Windows verification on this branch | NOT RUN | Native Rust toolchain and Windows host not available in this execution. Existing main-head CI is separate evidence. |

## Continuation

1. Exercise the app with the native review bridge and installed Windows build, capture baseline screenshots, validate responsive navigation and status/receipt colours, and audit every major screen.
2. Build a complete semantic token system and persistent light/dark/system choice without introducing a browser-storage dependency; verify contrast in rendered controls and states.
3. Design settings and navigation around actual permissions and all existing controls, then test keyboard flow, error recovery and checkout with native financial gates.
4. Develop and present independent provisional identity concepts with editable assets and contextual previews. Do not replace shipping branding without founder selection.
5. Triage localization candidates; implement extraction/checking for remaining untranslated text and verify receipts, fonts, RTL and long-label layouts. Linguistic review remains a separate milestone.
