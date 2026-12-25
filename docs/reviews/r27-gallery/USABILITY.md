# R27 founder-task usability review

This is an implementation review against ten founder tasks, not a claim that a
founder study has occurred. Browser evidence uses the real React UI with
synthetic IPC. Installed Windows behavior is qualified only by the native
workflow runs listed in `../R27-DELIVERY.md`.

| # | Founder task | R27 result | Evidence / correction |
| --- | --- | --- | --- |
| 1 | Unlock and know where data lives | Pass in browser; native pending | Access gate keeps local-password labels, local-only status and no browser storage. `check-ui.cjs`. |
| 2 | Start a sale from Overview | Pass in browser | One primary **Start a sale** action, rail Counter route and F2 shortcut. Overview and checkout captures. |
| 3 | Add or count stock | Pass in browser; native pending | Stock panel separates delivery review from item entry. Native acknowledgement remains mandatory. Stock capture. |
| 4 | Find a customer and credit balance | Pass in browser review; native pending | Customer route uses business-profile label, account list and statement. Existing native revision/authorization code unchanged. |
| 5 | Record and review a split payment | Pass in browser capture; native pending | Payment allocation remains a distinct stage before review. Checkout payment/review/receipt captures. |
| 6 | Receive a supplier order | Implemented; R27 Windows pending | R26 failure was stale scroll-only automation. R27 navigates by stable work-area ID and asserts the visible panel. |
| 7 | Read today's trading position | Pass in browser | Overview shows native net sales and receivables with report status; Finance links to source reports. No renderer calculation. |
| 8 | Change language or appearance | Browser themes pass; native pending | Light/dark captures and 76 contrast checks. Native sidecar persistence code is unchanged; Assamese/Punjabi status is documented in the design system. |
| 9 | Recover when a finance read fails | Pass in browser | Finance cards show **Unavailable**, preserve catalog/stock facts and link to Finance. `check-ui.cjs` injects a read failure and verifies recovery. |
| 10 | Navigate by keyboard and lock safely | Pass in browser; native pending | Skip link, visible focus, section focus after navigation, F2 and dirty-lock confirmation. `check-ui.cjs` and `check-focus.cjs`. |

## Corrections implemented in R27

1. Replaced scroll-only installed transitions with stable rail-ID navigation and
   visible-panel assertions.
2. Made unlock verification independent of the active page and fail closed if
   the workspace does not open.
3. Opened Overview onboarding deliberately before editing the shop/GST profile.
4. Added an explicit skip link and consistent keyboard focus treatment.
5. Added live Overview facts with loading, error and report-quality states.
6. Unified panel, form, table, status, density and typography behavior through
   Quiet Precision tokens.
7. Updated preview capture to navigate real work areas and cover all major
   surfaces in light/dark plus Overview loading/error.
8. Corrected the supplier browser check to target the panel heading rather than
   ambiguously matching the page heading and panel heading.

## Remaining qualification

- Installed Windows GST/onboarding and purchasing audit on the R27 binary.
- Native accessibility, appearance persistence and Assamese receipt/input flow.
- Offline install, same-version reinstall, historical upgrade and encrypted
  recovery.
- Rust/SQLCipher debug and release suites.
- Founder review of the gallery and commercial-release approval.
