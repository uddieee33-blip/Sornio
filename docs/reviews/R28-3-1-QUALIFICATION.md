# R28.3.1 — Counter refinement and qualification (incomplete)

## Source and status

PR [#226](https://github.com/uddieee33-blip/Sornio/pull/226) remains a draft stacked on [#225](https://github.com/uddieee33-blip/Sornio/pull/225). Starting head was `c8adbcab3900db5031f50efc86591d35f63d683c`, with `aa644110598686137bce85e835d879e19286c740` and the integrated R27/R28 ancestry preserved. Implementation and screenshot source: **`039a149376186d8ef01bfa20b6888a80e0fadb5e`**. Subsequent documentation/evidence commits contain no product code; the PR head provides their exact final SHA. No migration, financial authority, native command, authorization, or Phase 23 upgrade harness was changed.

**Not complete or release-ready.** Windows and integrated browser qualification of the candidate are still running/pending; native end-to-end qualification of the twelve scenarios and human usability testing are not complete. There is no qualified fresh installer or checksum. Cash tendered/change calculation remains unimplemented, advanced discount form still occupies space, and smaller-screen payment/customer work can require substantial scrolling. Newly introduced English strings need localization. Do not merge or distribute commercially.

## Rendered review and changes

[Open the comparison gallery](r28-3-1-gallery/index.html). All new images are genuine local Chromium 158 screenshots of React against the **mock review bridge**, with synthetic cycle-parts data; they are not Tauri/Windows captures or proof of native results. Existing R28.2 captures use the same gallery harness and fixture, mostly 1365×1000. R28.3.1 includes workbench captures at 1280×720, 1366×768 and 1920×1080, scrolled to the workbench; it does not test Windows display scaling. The credit image has a synthetic customer with no limit. Long element captures include a sticky top bar partway down: this is a screenshot artifact, not an extra bar in the application.

Three visual passes were actually performed:

1. **Composition:** inspected baseline R28.3 empty/cart and compared R28.2; discovery and cart are side by side but the prior summary was cramped. Condensed the Counter shell, status and shortcuts and grouped held-bill/receipt controls. Search, cart, and the sticky summary retain their existing authority.
2. **Interaction:** inspected payment, review, completion and dark views. Split inputs had collapsed to a few pixels and amounts wrapped; added a container-width breakpoint to give allocation fields room. Review now spans the workbench, keeping the frozen reviewed content readable. Completion exposes reference, recorded total, unverified digital status and next-sale action before receipt details.
3. **Craftsmanship/responsiveness:** inspected three viewport captures and credit view. Cart line totals overlapped the increment controls; changed the quantity area to a grid and increased focus-ring clearance. The payable is visually prominent without a redundant visible “Total” prefix. Added browser geometry assertions at the three requested viewport sizes, while retaining accessible amount and quantity labels.

No human task-time study, screen-reader audit, or Windows-native visual pass is claimed. Payment placement below a long cart and the absence of cash received/change remain material work.

## Method and skills

Inspected upstream UI/UX Pro Max/design-system (`ad81b313fe9708039bde40a286605540bab736e9`): visible focus, form feedback and semantic tokens informed the layout; targeted searches on keyboard focus and error summaries were reviewed. Inspected frontend-design/webapp-testing (`c82f95bc9d46711013adb11f692bcd915f559ce0`): used compact operational copy and iterative rendered Playwright inspection rather than marketing styling. Inspected React guidance (`5a37a6329fbad3666c3207392a6a7c0110e92efb`): retained existing state, frozen review and native posting boundaries. Existing Playwright tests supply POS/interaction and accessibility-oriented checks; separately sourced POS-specific, TypeScript-specific and accessibility-audit skills were not located. No certification is claimed.

Chromium was enabled locally by compiling NSPR and NSS from official Mozilla GitHub repositories into temporary directories; NSS command tools did not fully build because `zlib.h` was absent, but the required shared libraries were produced and Chromium launched. CI browser artifacts were listed but their Azure download redirect was unreachable from this environment; local screenshots were independently captured instead.

## Twelve scenario matrix

All local browser observations below use synthetic data, mocked IPC, Chromium on Linux, and code `039a149376186d8ef01bfa20b6888a80e0fadb5e`. A mock cannot establish idempotency, RBAC, SQLCipher, GST, or actual payment posting. “Partial” is **not** a scenario pass. No human usability testing was performed.

| # | Scenario and expected behavior | Observed and evidence | Status |
|---|---|---|---|
| 1 | Bicycle cash sale: one sale recorded with correct amount | Fixture has spare parts but no bicycle; no bicycle cash sale executed. | Blocked |
| 2 | Multiple accessories: compose and post one sale | Four parts assembled, quantity changed, split review and completion rendered in [gallery](r28-3-1-gallery/index.html); no native ledger validation. | Partial (mock) |
| 3 | Cash/UPI split: exact allocation, UPI unverified | ₹500 cash and ₹1,485 UPI shown in allocation, frozen review and receipt; mock posting only. | Partial (mock) |
| 4 | Authorized customer credit: valid limit and native posting | Customer selected and outstanding/no-limit displayed; no credit sale posted or native authorization tested. | Partial (mock) |
| 5 | Cashier discount denial: native permission refuses | Not executed on candidate; no cashier financial permission claim. | Blocked |
| 6 | Correct quantity before checkout: updated quote/review | Tyre quantity changed to 2 and appeared in mock quote/review. | Partial (mock) |
| 7 | Unavailable stock: no sale | Out-of-stock state visible in 1920 capture; no attempted native posting. | Partial (mock) |
| 8 | Switch jobs with unsaved cart: retain item and F2 selects Sell | `check-r28-workspace.cjs` passed with synthetic mock IPC, checking quantity after job switch and F2. | Pass (mock UI only) |
| 9 | Lost posting response: retry identical operation without duplicate | Attempted existing `check-retail.cjs` with the mock bridge; balance became ₹60 rather than ₹30 on retry. Mock `post_local_retail` does not implement idempotency; this test requires the real native bridge. Also `check-checkout.cjs` timed out expecting ₹55.79 after its lost response. Neither result establishes a native failure or pass. | Blocked; mock failure |
| 10 | Retrieve saved receipt: reopen exact saved sale | Receipt/completion rendered after mock post; reopening saved receipt was not exercised in this session. | Partial (mock) |
| 11 | Start next sale: clear only the completed transaction | Capture driver clicked Start next sale and later rendered empty checkout; no native durable-clear verification. | Partial (mock) |
| 12 | Supported return: correct native reversal and receipt | Not executed on candidate with native store. | Blocked |

## Verification and CI

Local Node 22 (project specifies Node 24): production TypeScript/Vite build passed (large bundle warning); lint passed with nine warnings; desktop localization verifier passed 17 checks; R28 static contracts passed 16; 55 payment/receipt/scan/review tests and 76 Python acceptance-contract tests passed. The mocked Chromium R28 workspace test passed including F2/cart retention and new 1280/1366/1920 geometry assertions. `check-focus.cjs` passed using the mock bridge and delayed read, **not** a native focus qualification. The two mock lost-reply failures above were not suppressed or represented as native test results.

- Previous candidate `823c1ea`: [bounded browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47921726932) succeeded with the real Rust review bridge; [Windows](https://github.com/uddieee33-blip/Sornio/actions/runs/47921722026) was still running at this checkpoint. These do not qualify the new code.
- Candidate `039a149`: [bounded browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47926407288), [full browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47926399235), [Windows](https://github.com/uddieee33-blip/Sornio/actions/runs/47926399014), and [CI](https://github.com/uddieee33-blip/Sornio/actions/runs/47926399069) were running or queued. Inspect actual outcomes and logs; do not infer success. Windows runs can take substantial time and may queue behind earlier runs.

## Founder review and continuation

- [ ] Check readability and real task flow with a retailer; verify search, scan, quantity correction, accessible review, cash/change, split, credit and error recovery.
- [ ] Complete cash tendered/change and progressive disclosure without moving transaction authority into React; review copy and translations.
- [ ] Execute all twelve scenarios against the real native bridge and installed Windows app, including lost-response/idempotency and cashier discount denial. Verify held-cart recovery, navigation, F2/F4 and stale review.
- [ ] Inspect candidate CI failures, installed screenshots, 125%/150% Windows scaling, screen-reader and keyboard focus. Rerun only affected gates after repairs.
- [ ] Qualify historical upgrade, encrypted backup/restore and an exact-source installer before publishing its filename and SHA-256; unsigned engineering builds remain `releaseReady: false`.
- [ ] Obtain founder approval before merge or release.
