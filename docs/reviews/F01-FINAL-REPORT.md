# F01 Track F — classified final report

- **Date:** 2026-12-25 (UTC)
- **Branch:** `arena/e3fec14f-sornio`
- **Base at the start of F01.1:** `31e7103e4ca7185927ced907631ed80013afdcef`
- **F01.1 delivery:** the reviewed F01 and F01.1 changes are committed on `arena/e3fec14f-sornio` and pushed only to that branch; no PR #265 update, merge into `main`, deployment, infrastructure change, or production sync was performed. See the [12-point F01.1 report](F01-1-PRESERVATION-INTEGRATION-READINESS.md).

## Decision

- **Production: NO-GO.**
- **F01 selected implementation: complete locally and suitable for review, not a release candidate.**

The design foundation, owner dashboard, Products inventory workflow, shared table/disclosure improvements, and offline Gurmukhi web fallback are implemented. Node 24 typecheck, lint, i18n, production build, and the complete `npm run verify` aggregate passed. Full local browser acceptance and focused Chromium checks passed.

That result does **not** close human visual review, real assistive-technology testing, native linguistic review, the React-skill license-attribution gap, or external production gates. F01.1 root-caused the screenshot-induced hydration warnings and did not reproduce the `/install` stream warning; the remaining Node module-type performance warning is documented in the [12-point report](F01-1-PRESERVATION-INTEGRATION-READINESS.md).

## Classification

| Item | Classification | Exact basis |
| --- | --- | --- |
| Shared visual/control foundation | **IMPLEMENTED / LOCALLY VERIFIED** | Existing primitives/themes reused; neutral stat-card footer support and optional DataTable width/scroll-region props are present. |
| Owner dashboard | **IMPLEMENTED / LOCALLY VERIFIED** | Ledger-backed snapshot and timezone-aware business date; synthetic trend series and unsupported notices removed. |
| Products inventory workflow | **IMPLEMENTED / LOCALLY VERIFIED** | Native Add Item disclosure, `?new=1`/`?code=` behavior, synthetic add flow, and contained 760px table passed focused Chromium checks. |
| Translation architecture | **STRUCTURE PASS / QUALITY PENDING** | 2,741 phrases agree across source/English and all 22 catalogues; native linguistic and remaining-script visual review is not complete. |
| Appearance, tenant isolation, RBAC, financial and checkout compatibility | **UNCHANGED / REGRESSION SUITES PASS** | No corresponding implementation files changed; full aggregate verification passed. This is not live-provider or physical-device proof. |
| Node 24 engineering checks | **PASS — ORIGINAL AND COMBINED SEPARATELY** | Original F01: 31 Neon tests/245 replication checks; disposable R34.8+F01 rehearsal: 40 Neon tests/245 replication checks. Typecheck, ESLint, web/desktop i18n, and production build passed in both. |
| Full local browser acceptance | **PASS — SYNTHETIC LOCAL, ORIGINAL AND COMBINED** | Eight portals, responsive pages, modal focus, subscription transitions, and Growth entitlement journeys passed in both trees after the test-only screenshot caret fix. |
| Visual/responsive acceptance | **PARTIAL — CHROMIUM EVIDENCE ONLY** | Final captures and geometry are retained; human visual and physical safe-area review remain pending. |
| Assistive technology | **PENDING — EXTERNAL TO THIS SANDBOX** | Chromium AX-tree and keyboard checks are supporting evidence, not NVDA/JAWS/VoiceOver/TalkBack acceptance. |
| Skill provenance/scripts | **VERIFIED WITH ONE LICENSE EXCEPTION** | Complete pinned-tree file comparisons passed; static script audit completed. React MIT declaration lacks standalone license text/copyright attribution. |
| Production/release | **NO-GO** | No production approval; managed-Neon, deployment, physical native, signing, and other existing release gates remain separate. |

## Evidence and deliverables

- Design dossier: [`docs/reviews/F01-DESIGN-DOSSIER.md`](F01-DESIGN-DOSSIER.md)
- Skill provenance/license/application matrix: [`docs/reviews/F01-SKILLS.md`](F01-SKILLS.md)
- Verification index and visual material: [`artifacts/f01-review/README.md`](../../artifacts/f01-review/README.md)
- Focused measurements: `artifacts/f01-review/focused-results.json`
- Explicit disclosure keyboard rerun: `artifacts/f01-review/disclosure-keyboard.json`
- Navigation geometry: `artifacts/f01-review/navigation-geometry.json`
- Stock-adjustment locale/runtime audit: `artifacts/f01-review/transactions-audit.json`
- Concise Node 24 verification record: `artifacts/f01-review/verification-summary.json` (full generated logs are intentionally excluded by the repository's `*.log` ignore rule)
- Disposable integration method and conflict result: `artifacts/f01-review/integration-rehearsal.json`
- Exact temporary Node/Chromium reproduction and license boundaries: `artifacts/f01-review/tooling-reproducibility.json`
- F01.1 12-point preservation/integration/readiness report: [`docs/reviews/F01-1-PRESERVATION-INTEGRATION-READINESS.md`](F01-1-PRESERVATION-INTEGRATION-READINESS.md)

The evidence includes final dashboard, Products, Punjabi, table, query-form, and 320/390px bottom-clearance captures. Temporary debug captures and tooling are not deliverables.

## Important limitations

1. **No real screen-reader run.** The AX-tree inspection is not a substitute for AT acceptance.
2. **No human design or native-language approval.** Catalogue completeness does not certify translation quality; the Punjabi capture still contains some English source copy.
3. **Warning disposition is explicit.** The hydration mismatch was caused by Playwright screenshot caret mutation and is fixed only in the test harness with `caret: "initial"`. The old `/install` stream warning was not reproduced in clean logs/probes. The subscription 503 is the confirmed activation-disabled negative path; the Node module-type performance warning remains documented.
4. **One skill license item remains open.** Vercel's React skill declares MIT, but the complete pinned 479-entry repository tree has no standalone license/notice/copying file or copyright attribution. The provenance notice preserves the discrepancy; no attribution was invented and the uncleared material was not used for further changes.
5. **No production inference.** Passing local builds and synthetic browser fixtures does not qualify managed Neon, a deployment, physical devices, installed native artifacts, or release signing.

## Required path to reconsider the verdict

Close V-01/V-02, AT-01, L-01, D-01, S-01, and P-01 from the design dossier, then rerun the affected checks against an exact reviewed head. F02–F05 in the dossier define the proposed order: interaction/accessibility, localization, evidence/provenance, and production qualification.

Until then, the correct disposition is **reviewable F01 implementation; production NO-GO**.
