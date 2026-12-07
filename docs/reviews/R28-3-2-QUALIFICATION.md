# R28.3.2 Counter qualification — INCOMPLETE

Code candidate: `a6b38e253bb4b80a97e0c162bb4ceede658cb841`; draft [PR #226](https://github.com/uddieee33-blip/Sornio/pull/226), stacked on #225. This report and its images are documentation only. **Do not merge, distribute as commercially ready, or claim completion.** No founder usability approval has been obtained.

## Cash and change

Cash received is a transient till aid, not a native payment or persisted financial fact. Blank means exact cash; malformed, negative, oversized, excess-decimal or insufficient amounts block review. Change uses integer paise and, for a split, the cash allocation rather than total. Frozen review and transaction identity include received/change, while the native settlement request does not. Starting a new sale or clearing a recovered transaction resets the field. In-flight retry preserves the same request; after restart the app warns that received/change were not saved and must be checked. This intentionally does not reconstruct physical cash handling. Assamese strings are translated but not human-validated; Punjabi remains a partial, non-selectable UI catalogue (Punjabi receipt behavior is unchanged).

Local Linux/Node 22 checks: desktop build passed (bundle-size warning), 57 split-payment/checkout/receipt tests passed, 17 i18n checks, 16 R28 workspace contracts, 76 Python acceptance contracts, lint (nine pre-existing warnings), `git diff --check`. Playwright/Chromium with synthetic mocked IPC passed workspace/F2 geometry tests and the cycle capture assertions: insufficient and invalid input block review, ₹2,000 against ₹1,985 returns ₹15, ₹600 against ₹500 split cash returns ₹100, review freezes that value, edit retains input, next sale clears it. [Cash](r28-3-2-evidence/r2832-checkout-cash-change.png), [split](r28-3-2-evidence/r2832-checkout-split-change.png), [review](r28-3-2-evidence/r2832-checkout-review.png). The long review element image includes a sticky top bar capture artifact. These are **not Windows or native financial evidence**.

`check-retail.cjs` now includes cash-shortfall/change/review and native request assertions. When run locally with the mock it reached recovery but failed with ₹60 rather than ₹30 because the synthetic mock does not implement replay idempotency. This is neither a native failure nor a pass. The real native browser integration and `check-checkout.cjs` must pass on the candidate; their new assertions are not yet qualified.

## Twelve bicycle-retail scenarios

All observations here are Linux Chromium, mock IPC, synthetic fixture, source `a6b38e2`, unless explicitly noted; no observed mock posting proves persisted financial state. Previous R28.3.1 detailed matrix and evidence remain in [R28-3-1-QUALIFICATION.md](R28-3-1-QUALIFICATION.md). No real human task test was conducted.

| Scenario / expected | Observed and persisted assertion still needed | Status |
|---|---|---|
| Bicycle cash sale; correct invoice, stock and cash, with change | No bicycle fixture; cash calculation checked with ₹1,985 parts sale; native invoice, inventory and ledger not checked | Partial/mock |
| Several accessories; one correct sale | Four parts composed and reviewed; no native invoice/stock check | Partial/mock |
| Cash/UPI split; exact allocation, unverified UPI | ₹500 cash + ₹1,485 UPI reviewed with ₹600 received and ₹100 change; native tenders and digital pending not checked | Partial/mock |
| Authorized customer credit; limit and balance | Customer/no-limit display previously captured; native credit and authorization not executed here | Blocked |
| Cashier discount denial; no unauthorized financial mutation | Not exercised at this source | Blocked |
| Correct quantity; quote and review match | Tyre quantity 2 reflected in mock quote/review; native revision/stock not checked | Partial/mock |
| Unavailable stock; prevent sale | Out-of-stock shown previously; native refusal/persisted invariance not checked | Partial/mock |
| Switch jobs with unsaved cart; F2 returns | Mock workspace test checks retained quantity and F2; no native persistence claim | Pass/mock UI only |
| Lost response; same operation produces exactly one result | Mock fails because mock replay duplicates; native run pending. Check operation ID, invoice, inventory, tenders, credit, journals, pending cleanup, receipt and restart | Blocked |
| Retrieve saved receipt; identical recorded sale | Completion rendered in mock; reopening persisted receipt not executed | Partial/mock |
| Start next sale; clean tender and preserve previous sale | Mock next-sale cash field empty; durable prior sale and pending cleanup not checked | Partial/mock |
| Supported return; correct reversal and receipt | Not executed at this source | Blocked |

## Native/Windows evidence and reproducible continuation

Existing real Rust tests in `packages/local-store/src/payments_tests.rs` (`phase11a_all_tender_combinations_preserve_invoice_statement_and_replay`, `reused_operation_id_with_conflicting_payload_is_refused`) exercise restart, multi-tender, credit, stock, receipt replay, table snapshots, pending clearing, balanced journal and conflicting request refusal. `checkout.rs` tests `checkpoint_and_receipt_survive_restart_and_retry` and `failed_post_retains_checkpoint_for_restart_retry` exercise checkout restart and a test-only SQL trigger causing a pre-commit failure. They are valuable baseline coverage, **not a newly executed complete combined proof**; notably the incompatible test accepts either conflict or unbalanced allocation, and assertions should be tightened for an otherwise valid incompatible payload. No production fault injection added. Local `cargo` is unavailable, so no fresh local Rust result is claimed.

Candidate runs, launched once, at report time: [bounded real-native browser](https://github.com/uddieee33-blip/Sornio/actions/runs/47933403280), [native store debug/release](https://github.com/uddieee33-blip/Sornio/actions/runs/47933408139), [Windows installed qualification](https://github.com/uddieee33-blip/Sornio/actions/runs/47933406287), [CI](https://github.com/uddieee33-blip/Sornio/actions/runs/47933406194), [browser review](https://github.com/uddieee33-blip/Sornio/actions/runs/47933406216). Inspect conclusions and failing logs rather than assume success. A second Windows PR run was queued automatically; avoid repeated dispatches.

Older source `823c1eac500f281fb27730e7888b8b406cc1ea56` [Windows run](https://github.com/uddieee33-blip/Sornio/actions/runs/47921722026) has completed its local Windows job successfully and uploaded actual native screenshot and engineering installer artifacts; its GST and Phase 23 jobs were still running at inspection. These are **not candidate evidence**. Prior `039a149` bounded native-browser run [passed](https://github.com/uddieee33-blip/Sornio/actions/runs/47926407288); its Windows run was cancelled. Artifact download redirects to Azure were inaccessible from this environment; do not claim screenshot inspection from an upload. There is no local installed Windows environment and no actual candidate 1280×720, 1366×768, 1920×1080 or 100/125/150% scaling capture. Browser viewport emulation is not a substitute.

To finish: inspect candidate run outcomes; fix failures without weakening tests; complete combined actual Rust/SQLCipher lost-response/before-commit/conflicting-retry proof and native scenario persisted assertions; run final-source RBAC/storage, GST, historical SQLCipher, genuine 0.3→0.4 upgrade, offline install, Phase 23 and audit gates. Capture and visually inspect the installed candidate at all requested resolutions/scales on Windows; record unsupported scale conditions explicitly. Qualify a fresh founder installer: filename, source SHA, exact run/artifact links, SHA-256, byte size, expiry, installation instructions and checklist. None is currently qualified, so no checksum or download is offered. An unsigned build is not commercial release-ready; founder usability signoff remains separate.

## Skills applied

Inspected UI/UX Pro Max (`ad81b313fe9708039bde40a286605540bab736e9`) form validation guidance: actionable inline errors, retain entered values after errors, semantic tokens and focus. Inspected Vercel React best practices (`5a37a6329fbad3666c3207392a6a7c0110e92efb`) and Anthropic frontend-design/webapp-testing (`c82f95bc9d46711013adb11f692bcd915f559ce0`): kept state/native boundary and used rendered Playwright assertions. Repository native tests/workflows were inspected for financial integrity and Windows testing. Separately sourced retail POS, dedicated accessibility, TypeScript, Rust systems and Windows-testing skills were not located; no independent accessibility certification or Windows human review claimed.
