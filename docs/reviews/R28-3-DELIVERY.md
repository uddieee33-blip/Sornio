# R28.3 — Counter continuation (not qualified)

## Identity and status

- Session branch point: `6f655490c2d41aeb4e361d4e6ddccf94824c20b9`.
- Recovered draft [PR #225](https://github.com/uddieee33-blip/Sornio/pull/225) head `aa644110598686137bce85e835d879e19286c740`, fast-forwarded with its integrated R27/R28 history, including `56821ab0711f2cf18040a388c5b4deca21ea5741` and R28.2 code `e1f8bd1ab3cad0efb8bfa0a3ea66c8a7454d5eb6`.
- Counter code candidate: `823c1eac500f281fb27730e7888b8b406cc1ea56`. The final branch SHA includes this report; use `git rev-parse HEAD` or the draft PR head for its exact identity. No claim of release qualification.

## Implemented

- Separated discovery, composition and summary in the existing checkout rather than replacing checkout authority. On wide screens the summary is beside the work; it sticks below the shell bar during normal editing. Narrower layouts stack the composition and ultimately the summary. The cart and product search keep their existing controls and keyboard contracts.
- Added explicit empty-cart guidance and an out-of-stock label. Credit lookup now shows the actual native credit limit as well as available credit and outstanding balance. Existing payment allocation and digital-unverified wording remain intact.
- Fixed two focus effects so an inactive Counter cannot focus review or retry controls; prevented the search effect from overriding review confirmation focus. The Sell panel remains mounted, preserving the R28.2 in-memory cart behavior. No financial calculation, native command, database, RBAC, posting, receipt or recovery authority was changed.

**This is an initial implementation, not an acceptance claim.** In particular, the new arrangement has not been rendered or assessed at required sizes; cash received/change, advanced-option disclosure, richer completion and payment reconstruction remain unfinished. Sticky-summary behavior, keyboard operation and translations of newly introduced copy need real rendered testing. The summary's layout and accessibility must be reviewed before deployment.

## Visual evidence and skills

The prior [R28.2 gallery](r28-2-gallery/index.html) contains real Chromium screenshots using synthetic fixtures and **mocked IPC**, not installed Windows captures. No matched R28.3 screenshots or three visual review passes were produced. Local browser capture was attempted using Playwright and Chromium from npm; the process could not start because `libnspr4.so`, `libnss3.so` and `libnssutil3.so` are missing. Debian package hosts were inaccessible. The bounded CI run below includes screenshot capture, but its completion and images were not available at publication. Do not infer visual acceptance from this code.

Inspected UI/UX Pro Max and its design-system skill ([upstream](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), `ad81b313fe9708039bde40a286605540bab736e9`): applied semantic theme tokens and retained visible focus; inspected frontend-design and webapp-testing ([upstream](https://github.com/anthropics/skills), `c82f95bc9d46711013adb11f692bcd915f559ce0`): used operational structure and plain empty-state guidance, attempted the repository's Playwright harness; inspected React guidance ([upstream](https://github.com/vercel-labs/agent-skills), `5a37a6329fbad3666c3207392a6a7c0110e92efb`): kept existing state and native authority rather than duplicating it. No separately sourced retail POS, TypeScript-specific, accessibility audit, or visual-regression skill was installed; no automated accessibility or usability certification is claimed.

## Verification

Local Linux, Node 22 (project requires Node 24): desktop TypeScript/Vite build passed with existing large-chunk warning; root lint passed with nine warnings; desktop localization verification passed 17 checks; R28 workspace static contracts passed 16 checks; payment, scan, review and receipt unit suite passed 55 tests; Python acceptance contracts passed 76 tests. These tests do not validate the new visual layout or establish native operational safety.

At inspection, R28.2 [bounded browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47915819309) passed on `e1f8bd1`; [Windows](https://github.com/uddieee33-blip/Sornio/actions/runs/47915822810) was pending. PR #225 head's [CI](https://github.com/uddieee33-blip/Sornio/actions/runs/47916018061), [native local-store](https://github.com/uddieee33-blip/Sornio/actions/runs/47916018205), and [historical SQLCipher](https://github.com/uddieee33-blip/Sornio/actions/runs/47916018227) succeeded; its [browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47916018253) was running and [Windows](https://github.com/uddieee33-blip/Sornio/actions/runs/47916018316) pending. These are not candidate results.

Candidate `823c1ea`: [bounded browser and gallery](https://github.com/uddieee33-blip/Sornio/actions/runs/47921726932), [full browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47921721817), [Windows](https://github.com/uddieee33-blip/Sornio/actions/runs/47921722026) were queued or running. Check actual outcomes and artifacts. No qualified installer or checksum is available.

## Scenario status

No end-to-end scenario was executed on this candidate: bicycle cash sale; several accessories; cash/UPI split; authorized credit; cashier discount denial; quantity correction; unavailable stock; job switch with unsaved cart; lost posting response; completed sale and receipt retrieval; next sale; supported return. Existing unit/contract tests exercise portions of allocation, receipts and review, not these complete business journeys. Kirana, hardware, apparel and electronics applicability was not assessed on the new layout.

## Founder review and remaining gates

- [ ] Render the real app and inspect composition, interaction and refinement in three passes; compare matched R28.2/R28.3 fixtures in both themes at 1280×720, 1366×768 and 1920×1080, plus Windows scaling.
- [ ] Complete all twelve scenarios, including native RBAC, durable retry, exact review identity, cart retention, receipt and return; test F2/F4, tab order, focus and screen readers.
- [ ] Refine cash received/change and payment/review/completion flows using native capabilities; verify translations and error states.
- [ ] Inspect final browser and Windows run results, historical upgrade, encrypted backup/restore and installed captures. Do not distribute an unqualified or unsigned installer as release-ready.
- [ ] Obtain founder approval before merging or commercial release.

## R28.3.1 continuation

The local rendering blocker described above was subsequently overcome. See the [R28.3.1 qualification supplement](R28-3-1-QUALIFICATION.md) and its [actual rendered comparison gallery](r28-3-1-gallery/index.html). R28.3.1 is still **not qualified or complete**; its remaining gates and candidate-specific CI status are recorded there.

## R28.3.2 continuation

Cash received/change and its local checks are now implemented; see [R28.3.2 qualification](R28-3-2-QUALIFICATION.md) for exact candidate, mock evidence, pending native/Windows gates and continuation. This supersedes earlier statements that cash/change is unimplemented, but does **not** change the incomplete, non-commercial status.
