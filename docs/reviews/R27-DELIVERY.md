# Sornio R27 — Quiet Precision delivery

**Branch:** `arena/80242297-sornio`  
**Base:** R26 `639f921235c3c12e8fd6e11cc3cadb1f6f42d23b`  
**Draft PR:** [#220](https://github.com/uddieee33-blip/Sornio/pull/220)  
**Status:** implementation and local verification complete; Windows/native CI
qualification in progress. Not approved for merge or commercial release.

## What R27 changes

- Quiet Precision semantic light/dark design tokens and consistent panel,
  form, table, status, focus, density and responsive behavior.
- Overview-first installed navigation with stable `nav-{id}` and `area-{id}`
  contracts, explicit work-area transitions and preserved Overview landing
  after unlock/restart.
- Native-authoritative Overview catalog, out-of-stock, net-sales and
  receivables metrics, with loading/error/report-quality states and role
  gating. No new native command or renderer-side financial calculation.
- Corrected Windows acceptance/GST onboarding navigation, late-stage
  customer/stock/checkout/settings transitions and fail-closed unlock
  verification.
- Refreshed inventory after clearing a recovered saved checkout whose post
  reply was lost; corrected checkout checks to inspect visible work areas.
- Keyboard skip link, English/Assamese/Punjabi R27 copy, a 24-pair R26→R27
  browser gallery and a ten-task founder-usability implementation review.

## Deliberately unchanged

- Rust/SQLCipher commands, device-key handling, permissions and audit trail.
- Integer-milli stock, decimal-paise financial contracts and BigInt display.
- Overview as the installed unlock landing page.
- Native Light/Dark/System sidecar persistence.
- Assamese as a full selectable catalogue; Punjabi remains honestly partial
  and unselectable as a complete UI.
- Commercial signing/release readiness. The engineering installer is not a
  signed production release.

## Local verification

Environment: Node `v24.23.0`; Rust toolchain unavailable locally, so native
qualification is delegated to GitHub Actions.

| Gate | Result |
| --- | --- |
| Root `npm run verify` | Pass, including 76 appearance checks and i18n/font checks |
| `npm run verify:quiet-precision` | Pass |
| Root `npm run typecheck` | Pass |
| `npm run typecheck:native` | Pass |
| `npm run lint` | Pass; 8 pre-existing warnings, 0 errors |
| Root production build | Pass |
| Desktop `tsc --noEmit && vite build` | Pass; existing large-chunk warning only |
| Desktop receipt/payment tests | 55/55 pass |
| Acceptance contracts | 69/69 pass |
| Native helper regressions | 56 run, 55 pass, 1 Windows-only skip |
| Mocked-IPC UI check | Pass, including Overview values, finance read failure and skip link |
| Mocked-IPC focus/readiness check | Pass, including delayed checkout, F2 and preserved typing |
| Mocked-IPC inventory refresh check | Pass, including reply loss, receipt recovery and acknowledgement |
| R26/R27 gallery recapture | 25 R26 + 28 R27 genuine browser screenshots |

## GitHub Actions qualification

Run links are authoritative and may outlive local screenshots.

| Workflow | Run | Status |
| --- | --- | --- |
| Windows local workspace, installer, upgrade/offline and native acceptance | [47667046018](https://github.com/uddieee33-blip/Sornio/actions/runs/47667046018) | Pending; preceding run exposed and fixed hidden-panel balance assertions |
| Native local-store debug/release tests | [47664376149](https://github.com/uddieee33-blip/Sornio/actions/runs/47664376149) | In progress; preceding `2171233` run passed 443 tests per profile, 9 ignored |
| Workspace browser and native integration review | [47664370033](https://github.com/uddieee33-blip/Sornio/actions/runs/47664370033) | In progress; earlier unbounded run timed out at 45m |
| Bounded browser and native integration review | [47664369667](https://github.com/uddieee33-blip/Sornio/actions/runs/47664369667) | Pass on `6759709`, including checkout recovery and visible inventory assertions |
| Lint/types/build/dependency audit/historical SQLCipher | [47664376200](https://github.com/uddieee33-blip/Sornio/actions/runs/47664376200) | Pass |
| macOS desktop workspace | [47664376340](https://github.com/uddieee33-blip/Sornio/actions/runs/47664376340) | Pending |
| PostgreSQL replication | [47664376179](https://github.com/uddieee33-blip/Sornio/actions/runs/47664376179) | Pass |

Native evidence will be recorded here only after the corresponding jobs finish.
A browser pass must never be substituted for a native Windows pass.

## Review artifacts

- `docs/SORNIO-QUIET-PRECISION.md` — design system and token specification.
- `docs/reviews/r27-gallery/index.html` — curated R26→R27 gallery.
- `docs/reviews/r27-gallery/README.md` — evidence boundary and reproduction.
- `docs/reviews/r27-gallery/USABILITY.md` — founder-task review.

## Release decision

R27 remains a draft. Founder approval and a clean native/offline qualification
matrix are required before merge or any commercial release claim.
