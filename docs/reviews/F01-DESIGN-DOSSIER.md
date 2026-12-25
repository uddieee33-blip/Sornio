# F01 Track F — design dossier

**Date:** 2026-12-25 (UTC)
**Branch/base:** `arena/e3fec14f-sornio` from `31e7103e4ca7185927ced907631ed80013afdcef`
**Status:** selected implementation and local verification complete; **production NO-GO**.

## 1. Design foundation

F01 uses the repository's existing foundation rather than introducing a parallel design system:

- `docs/SORNIO-DESIGN-SYSTEM.md`, `docs/SORNIO-VISUAL-SYSTEM.md`, and `docs/SORNIO-WORKSPACE-REDESIGN.md` define the approved ribbon, semantic paints, workspace hierarchy, and appearance behavior.
- `docs/SORNIO-QUIET-PRECISION.md` supplies the operational-dashboard principles: facts before decoration, clear next actions, restrained elevation, legible type, visible focus, and offline Indic fonts.
- `lib/workspace.ts`, `lib/i18n.tsx`, `lib/store.tsx`, `lib/chart-data.ts`, and `lib/business-data.ts` remain the sources for navigation, translation, records, charts, and financial display.
- Existing primitives and themes are reused. No paid service, infrastructure, font package, or other unnecessary dependency was added.

The shared visual direction is **quiet operational precision**: ledger values are primary, synthetic decoration is removed, controls retain visible keyboard focus, and wide data is contained instead of compressing the page.

## 2. Shared interface improvements

### 2.1 Honest metric cards

`components/ui/stat-card.tsx` now supports a neutral delta tone and renders its delta/sparkline footer only when content exists. The owner dashboard no longer asks the card for deterministic synthetic series. This preserves the primitive for legitimate callers while preventing an empty decorative footer.

### 2.2 Contained, keyboard-scrollable data tables

`components/ui/DataTable.tsx` accepts optional `minWidth` and `scrollLabel` props. When a label is supplied, the existing overflow wrapper becomes a labelled, keyboard-focusable `region`; the table receives the requested inline minimum width. The props are optional, so existing callers retain their previous behavior.

Products uses `caption="Product list"`, `minWidth={760}`, and `scrollLabel="Product list"`. The table remains semantically a table; the region is for horizontal scrolling, not a replacement for table semantics.

### 2.3 Native progressive disclosure

The Products Add Item form now uses native `<details>/<summary>` with a 44px-class summary, visible focus, and reduced-motion handling in `app/sornio-controls.css`. The form is closed initially, while `/products?new=1` and scanned-code entry open it. The existing `actions.addProduct` path and barcode validation are unchanged.

### 2.4 Offline Gurmukhi web fallback

The web now reuses the repository's bundled Noto Sans Gurmukhi 400/700 files through Unicode-range `@font-face` rules and adds `Sornio Gurmukhi` to the existing web font stacks. This fixes the Chromium tofu rendering found during the Punjabi review without adding a network font request or dependency. The OFL notice is retained at `public/fonts/NotoSansGurmukhi-OFL.txt`; the original native asset remains untouched.

## 3. Representative workflow applications

| Workflow | Change | Preserved behavior |
| --- | --- | --- |
| Owner dashboard | Uses `businessDate` with the profile timezone; cards read the existing financial snapshot; synthetic sparklines and unsupported expense/stock notices were removed. | Existing ledger snapshot, privacy-sensitive values, alerts, and financial formatting remain in use. |
| Insights | Replaced synthetic sparklines with the existing honest labels `Live from the ledger` and `Unpaid invoices`. | Existing insight engine and ledger-backed values remain unchanged. |
| Products inventory | Added the native Add Item disclosure, query-string opening, and contained table scrolling. | Product creation, stock fields, code validation, archive/edit behavior, and `?code=` prefill remain on their existing paths. |
| Sales and portal actions | Add-product/item/model/design links now target `/products?new=1`; scanned catalogue links retain `?code=...`. | Navigation still resolves through the existing portal blueprints and plan guards. |

## 4. Compatibility and scope boundaries

- No changes were made to `lib/store.tsx`, `lib/accounting-posting.ts`, `lib/business-data.ts`, `lib/financial-engine.ts`, `lib/workspace.ts`, `lib/i18n.tsx`, `apps/desktop/`, `apps/mobile/`, or Neon migrations.
- Tenant isolation, RBAC/server authorization, financial semantics, checkout compatibility, appearance modes, and translation architecture were not redesigned.
- `lib/trend.ts` was deleted after a full source-reference audit found no imports. Remaining `stock_adjustment` references are legitimate transaction/ledger logic, not the removed dashboard notices.
- Four retired phrases were removed from English and each of the 22 non-English catalogues: `Cash decreased by`, `expense(s).`, `Inventory decreased because sales consumed stock.`, and `stock_adjustment`. Structural catalogue coverage passes; this is not a translation-quality certification. A focused Punjabi `/transactions` render with a stock-adjustment fixture confirmed that the raw type key is not visible and the localized `Stock` label remains (`artifacts/f01-review/transactions-audit.json`).
- The separate native surfaces and PR #265 draft were not modified, merged, or pushed.

## 5. Verification summary

The complete command/result register and screenshots are in [`artifacts/f01-review/README.md`](../../artifacts/f01-review/README.md).

| Area | Result |
| --- | --- |
| Node 22 static checks | Typecheck, ESLint, web i18n (2,741 phrases / 22 catalogues), desktop i18n (17 checks), and `git diff --check` passed. |
| Node 24 static checks and build | Typecheck, ESLint, web/desktop i18n, and Next production build passed with Node `24.24.0`. |
| Aggregate repository verification | `npm run verify` exited 0 under Node `24.24.0`; complete log retained. |
| Browser acceptance | Full local Playwright workflow passed: eight portals, responsive pages, modal focus, subscription transitions, and Growth entitlement journeys. |
| Focused responsive/keyboard evidence | 390px table region, 44px disclosure, query opening, synthetic add flow, keyboard horizontal scrolling, AX-tree names, and no focused page/console errors passed. |
| Fixed navigation geometry | At 320px and 390px, the last visible content at the bottom is 6.06px and 6.44px above the fixed navigation respectively; focused Import CSV/table controls clear both header and footer. |

These are local synthetic-fixture results. They do not establish production, managed-Neon, physical-device, installed-native, or real-screen-reader acceptance.

## 6. Visual, responsive, and assistive-technology acceptance

### Accepted in Chromium evidence

- Desktop dashboard capture and populated Products captures were visually reviewed.
- At 390px, document/body width was 380px; the 760px table stayed inside a 314px client / 760px scroll region.
- Add Item was initially closed, measured 44px high, operated with Enter/Space, and opened through `?new=1`.
- ArrowRight moved the focused table region to `scrollLeft=40`.
- Chromium's AX tree exposed named region/table/disclosure elements.
- Punjabi `pa-IN` rendered with the bundled Gurmukhi regular/bold fallback in the final capture.

### Precise pending checklist

| ID | Required acceptance work | Current classification |
| --- | --- | --- |
| V-01 | Obtain human visual review at 320/390/1440px in light and dark appearance modes, including density and text-size variations. | **Pending — human review** |
| V-02 | Verify fixed header/footer clearance with physical-device safe areas, browser chrome, and supported zoom/text scaling. | **Pending — device/browser matrix** |
| AT-01 | Run NVDA/JAWS on desktop and VoiceOver/TalkBack on mobile for disclosure, form labels/errors, table navigation, region scrolling, and focus return. | **Pending — real AT required** |
| L-01 | Obtain native Punjabi linguistic review, including remaining English source copy; visually review the other supported scripts rather than inferring coverage from key parity. | **Pending — linguistic/visual review** |
| D-01 | Root-cause the local `/subscription` hydration warning and `/install` destination-stream warning; rerun affected journeys. | **Addressed in F01.1 — harness caret fix verified; `/install` not reproduced; Node module-type warning remains documented** |
| S-01 | Obtain upstream React-skill license text/copyright attribution or replace that guidance with a cleared source before redistribution. | **Pending — license clearance** |
| P-01 | Complete managed-Neon, production deployment, physical native, and release-signing qualification through their existing gates. | **Pending — external/production gates** |

No WCAG conformance claim is made from the Chromium AX-tree or geometry checks.

## 7. F02–F05 backlog

| Round | Proposed scope | Exit evidence |
| --- | --- | --- |
| **F02 — interaction and accessibility hardening** | Apply the same table/disclosure patterns to any remaining representative workflows that need them; complete V-01/V-02 and AT-01; address findings without weakening existing focus or authorization behavior. | Human visual sign-off, real-AT journey evidence, and device/safe-area measurements. |
| **F03 — localization continuity** | Complete L-01 native review and remaining-script visual review; preserve the existing catalogue generator/pruner and native partial-catalogue status. | Reviewer-approved catalogue changes and rendered evidence for affected languages. |
| **F04 — evidence and provenance closure** | Resolve S-01, make the focused browser checks reproducible in the repository, and close D-01 without hiding warnings or changing unrelated behavior. | Cleared license record, committed verification harness/results, and affected-route regression evidence. |
| **F05 — production qualification** | Execute P-01 through the existing managed-Neon, native-device, deployment, and signing processes. Do not enable production sync or deploy from this F01 branch. | Separate exact-head release qualification and explicit founder approval. |

The backlog is deliberately qualitative where no authorized evidence exists; no performance, usage, translation-quality, or readiness metrics were invented.
