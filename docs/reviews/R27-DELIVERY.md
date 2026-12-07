# Sornio R27 — Quiet Precision delivery

**Branch:** `arena/80242297-sornio`  
**Base:** R26 `639f921235c3c12e8fd6e11cc3cadb1f6f42d23b`  
**Qualified source:** `56821ab0711f2cf18040a388c5b4deca21ea5741`\
**Draft PR:** [#220](https://github.com/uddieee33-blip/Sornio/pull/220)  
**Status:** implementation and local verification complete; the full
Windows/native/browser CI matrix passed on the qualified source. Not approved
for merge or commercial release; Windows Authenticode signing remains blocked.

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
  customer/stock/checkout/settings transitions, verified native ComboBox
  selection and fail-closed unlock verification.
- Kept the immutable 0.3.0 Phase 23 seed compatible with its Counter landing
  and single-scroll work areas without weakening R27's Overview/navigation
  contracts.
- Updated both native lockfiles to `serde_json 1.0.157`, clearing
  RUSTSEC-2026-0649 and RUSTSEC-2026-0650.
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
| Acceptance contracts | 76/76 pass |
| Native helper regressions | 56 run, 55 pass, 1 Windows-only skip |
| Mocked-IPC UI check | Pass, including Overview values, finance read failure and skip link |
| Mocked-IPC focus/readiness check | Pass, including delayed checkout, F2 and preserved typing |
| Mocked-IPC inventory refresh check | Pass, including reply loss, receipt recovery and acknowledgement |
| R26/R27 gallery recapture | 25 R26 + 28 R27 genuine browser screenshots |

## GitHub Actions qualification

All links below are on qualified source `56821ab`. Run links and uploaded
artifacts are authoritative; artifact retention is seven days.

| Workflow | Run | Status |
| --- | --- | --- |
| Windows installed app, offline recovery, purchasing audit, GST, upgrade and scale | [47885741212](https://github.com/uddieee33-blip/Sornio/actions/runs/47885741212) | Pass; all three Windows jobs succeeded |
| Native local-store verification | [47885757464](https://github.com/uddieee33-blip/Sornio/actions/runs/47885757464) | Pass |
| Workspace browser and native integration review | [47885741030](https://github.com/uddieee33-blip/Sornio/actions/runs/47885741030) | Pass |
| Bounded browser and native integration review | [47885805389](https://github.com/uddieee33-blip/Sornio/actions/runs/47885805389) | Pass |
| Lint/types/build/dependency audit | [47885741267](https://github.com/uddieee33-blip/Sornio/actions/runs/47885741267) | Pass |
| Historical SQLCipher compatibility | [47885761815](https://github.com/uddieee33-blip/Sornio/actions/runs/47885761815) | Pass |
| macOS desktop workspace | [47885757576](https://github.com/uddieee33-blip/Sornio/actions/runs/47885757576) | Pass |
| PostgreSQL replication | [47885757575](https://github.com/uddieee33-blip/Sornio/actions/runs/47885757575) | Pass |

### Final native evidence

- Installed offline acceptance passed Assamese and appearance persistence,
  encrypted backup/restore, cash/credit/split sales, retail returns/refunds,
  the complete purchasing lifecycle, persisted-store audit, same-version
  reinstall, uninstall/data preservation and original-credential reopen.
- The preserved reinstall workspace retained the ₹1,000.00 split receipt,
  ₹701.64 cash, ₹404.63 receivables and the restored purchasing records.
- Installed nonzero GST and persisted financial audit passed. Digital pending
  was 4,456 paise; cash, inventory, receivables and payables reconciled with
  zero difference.
- Phase 23 passed a genuine 0.3.0 → 0.4.0 in-place upgrade, pre-migration
  safety backup, OS-vault and workstation-settings preservation, offline
  reopen, single-instance lock and downgrade refusal.
- Phase 23 offline installation passed with the firewall blocked and after a
  WebView2 removal attempt; first launch and uninstall/data preservation passed.
- The 10,000-product / 50,000-invoice workload passed in 698.688 seconds on a
  4-core Windows runner: 90.48 native postings/second, checkout p95 24.172 ms,
  product-search median 5.6852 ms, receipt-read median 0.253 ms and 16.6 MB
  peak RSS. Reopen reconciled 950,000,000 milli-stock and 500,000,000 paise cash.
- Engineering installer: `Sornio Local Review_0.4.0_x64-setup.exe`, 305,754,862
  bytes, SHA-256 `0f9f0b24a0c0fc90e43b0779cd476596655e762fc0f1f5cd3fabf7edfccf636f`.
  Authenticode is `NotSigned`; `signingState` is `BLOCKED` and `releaseReady`
  is `false`. All 11 signing-contract tests passed.

A browser pass was not substituted for native Windows evidence. Mocked-IPC
checks and the synthetic R26→R27 gallery remain usability/rendering evidence,
not native qualification.

## Review artifacts

- `docs/SORNIO-QUIET-PRECISION.md` — design system and token specification.
- `docs/reviews/r27-gallery/index.html` — curated R26→R27 gallery.
- `docs/reviews/r27-gallery/README.md` — evidence boundary and reproduction.
- `docs/reviews/r27-gallery/USABILITY.md` — founder-task review.

## Release decision

R27 remains a draft. The engineering qualification matrix is clean, but founder
approval is still required before merge. Commercial release is separately
blocked until a trusted Windows Authenticode certificate is provisioned and a
release-tag installer is signed and timestamped. The unsigned engineering
artifact must not be distributed as a production release.
