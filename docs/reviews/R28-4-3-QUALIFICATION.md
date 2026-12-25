# R28.4.3 — Emergency recovery, legacy upgrade qualification, and final Windows delivery

**Status: incomplete; not release-ready.** This is a candidate handoff, not a Windows qualification claim. The last known Windows run is 48217491502 on published source `031d15e247fec062995c54ae44f9161c0f1c2792`; its first two Windows jobs passed and Phase 23 failed. The follow-up hosted run for this candidate is pending.

## Candidate and source lineage

- **Current continuation branch:** `arena/bd9a9649-sornio` (the Arena-assigned active branch; kept unchanged).
- **Verified published base:** `6f655490c2d41aeb4e361d4e6ddccf94824c20b9` (`main`).
- **Recovered published continuation tip:** `031d15e247fec062995c54ae44f9161c0f1c2792` on `arena/6b011155-sornio`; this branch was fetched and fast-forwarded into the current continuation branch before new work.
- **PR #228:** remains open and draft at head `db0b0b325c77d1a9ebc7c3b7dab2f4d2282f3610`, based on `arena/cc7bbd0f-sornio`. The common ancestor of its head and `arena/6b011155-sornio` is exactly `db0b0b325c77d1a9ebc7c3b7dab2f4d2282f3610`; the newer branch has 16 commits after that head. The existing PR has not been overwritten or closed.
- The 0.3.0 baseline source is immutable commit `0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9`, tree `16be5e8a8ccaacb8d67ea524c2f03250d0f5a528`. Its historical `RetailPanel.tsx`, `CheckoutPanel.tsx`, and `main.tsx` were fetched and inspected. The Windows workflow checks out this SHA and verifies its package version is `0.3.0` before building the baseline installer.

GitHub authentication is available in this session (`gh auth status` succeeded). Fetching the current remote branches succeeded. No force-push or history rewrite was used.

## Emergency recovery finding

The user-specified unpublished local commits `0da88b4f` and `03081438` are **not present in this checkout**. `git cat-file` could not resolve either object, and GitHub's commit API returned “No commit found” for each prefix. The checkout began clean at the published main commit and the named `arena/6b011155-sornio` branch ended at published commit `031d15e`; neither requested unpublished commit was recoverable from available refs or objects. Their exact full object IDs, diffs, and original bundle therefore cannot be reconstructed from this environment. This loss is explicit; no guessed patches are being represented as those commits.

As a secondary, useful handoff, a separate recovery package was generated for the **available published history only**:

- Base `6f655490c2d41aeb4e361d4e6ddccf94824c20b9` → tip `031d15e247fec062995c54ae44f9161c0f1c2792` (102 commits).
- Bundle: `recovery/R28.4-published-031d15e/sornio-published-031d15e.bundle` — SHA-256 `3bb20da19e21480987463d58fb7cc567b5c6516cc4d1624e8681d9eaf8a16fe9`.
- Git-format patch series: `recovery/R28.4-published-031d15e/sornio-published-031d15e.patch` — SHA-256 `dcc5421bfe9842ea2f11f42b317b8984b0dfe566f3c790c04bd837cba7c1df36`.
- ZIP handoff: `recovery/R28.4-published-031d15e-recovery.zip` — SHA-256 `a0bce8364d9256cbcd5e9d0144c4c5d4275a1ba195817f1da24c2f6098263e33`.
- Bundle import was verified in a separate shallow clone containing the exact published baseline; its recovered tip and tree matched `031d15e` / `b8aa36e5608c053c046d29038b4facf0987fbaec`. The Git-format patches independently applied in a second baseline clone and produced the same tree. `git fsck` completed in the imported repository.
- The remote published branch is the durable source of that history. This package does **not** contain the two missing unpublished commits.

## Phase 23 failure analysis and harness correction

Run [48217491502](https://github.com/uddieee33-blip/Sornio/actions/runs/48217491502) tested published head `031d15e247fec062995c54ae44f9161c0f1c2792`. GitHub's job API confirms:

| Windows job | Result on `031d15e` |
|---|---|
| Installed Windows offline acceptance and persisted purchasing audit | PASS |
| Installed nonzero GST and persisted financial audit | PASS |
| Phase 23 0.3.0 → 0.4.0 upgrade, offline installation and 10k/50k scale | FAIL during the baseline seed; offline and scale steps were skipped |

The failed step is job `148026515806`. The run's artifact metadata reports `Sornio-Phase23-Evidence` (artifact `16247311919`, 1,354 compressed bytes) and the prior installer artifact `Sornio-Local-Workspace-Review` (artifact `16246472195`). Raw logs and artifact bytes could not be retrieved here: GitHub's authenticated download redirected to a storage host outside this sandbox's allowed network hosts. Consequently, no failure-time UIA snapshot, exact lookup value, executable checksum, executable byte size, or genuine screenshot is inferred from that run.

Historical source inspection distinguishes the immutable baseline from the current build:

- Both builds provide the invoice filter `Invoice ID for payment records`, an explicit register refresh action, and the `Invoice payment register` ledger. The baseline puts full payment IDs and action IDs in text; this candidate exposes payment records as accessible groups named by tender and amount, with a bare `Review manual match` action.
- The baseline refresh control is `Refresh payment records`; the current control is `Refresh records`. The acceptance helper already probes both.
- The 0.3.0 baseline is a single scrolling work area and has no `nav-operations` rail link. Its acceptance navigation therefore verifies the visible `area-operations` section instead of asserting a navigation link that did not exist. The current build retains strict rail-navigation and visible-panel assertions.
- The split sale's saved invoice ID is read from the native receipt, asserted to be a UUID, and `assert_saved_total("10.63")` must pass before the register stage. This establishes the identifier and receipt total at the earlier checkpoint; it does **not** establish what the failing register actually received.
- The failure-time evidence needed to separate a dropped/incorrect filter value, wrong section, absent invoice summary, no legacy row, and a rendering/accessibility-name mismatch was not available from the downloadable run logs.

The narrow harness change enters the expected invoice ID **before** explicitly refreshing the register, at both the initial lookup and the post-acknowledgement lookup. It does not alter product logic or financial behavior. New native diagnostics record, at each transition, whether the filter value equals the saved ID, which work area is current and visible, whether the register heading and invoice/`Saved total` lines rendered, whether the baseline `UPI · ₹5.63` row and payment ID appeared, whether the current accessible UPI group appeared, and whether the empty-state message was shown. A failure also saves a genuine installed-app screenshot. `check-upgrade.ps1` copies the JSON and failure screenshot to the Phase 23 artifact directory in a `finally` block so evidence survives a failed seed.

Regression contracts pin this ordering and the historical/current markup differences. The acceptance still requires the correct split allocation, UUID operation identity surviving restart, `Manually matched — not externally verified`, `Externally verified: ₹0.00`, and the subsequent return/accounting assertions. The change is a **source-verified harness correction pending a Windows execution**; it is not yet a verified Phase 23 pass.

## Acceptance contracts and local verification

Successful local checks on the current candidate changes:

- Python compilation of the desktop acceptance and test modules: PASS.
- Acceptance-contract suite: **103 passed**.
- Native Python helper suite: **55 passed, 1 skipped** (56 tests total).
- The 103 acceptance contracts passed in a shallow checkout (two baseline-source tests skipped when the historical source was absent) and in a full-history checkout (926 reachable commits; no skips).
- Desktop payment/split acceptance tests: **62 passed**.
- Desktop TypeScript build (`npm run build --prefix apps/desktop`): PASS; Vite reports the existing large-chunk warning.
- TypeScript JavaScript-API and native compiler checks: PASS.
- ESLint: PASS with zero errors and nine existing warnings outside this change.
- Desktop-copy verification: PASS (464 expectations, 152 product source files, 27,130 templates).
- Desktop contract verification: PASS (42 checks); desktop localization: PASS (17 checks); Windows release identity: PASS (43 checks); local schema: PASS (214 checks).
- Workspace scenarios: 33 passed; replication static checks: 164 passed; accounting checks: 64 passed.
- `git diff --check`: PASS.

Environment limitations: `cargo` and `pwsh` are not installed in this sandbox, so Rust-native store tests and PowerShell parsing/installed Windows behavior must run on the hosted workflow. The full browser acceptance depends on a native Rust bridge and Playwright browser; it has not been run locally. These are not claimed as passes for this candidate.

## Candidate Windows evidence and release gates

The required final Windows workflow has not yet run on the new source. No final-candidate installer, installer SHA-256, installer byte size, archive checksum, final run ID, genuine native screenshots, Phase 23 evidence, or measured scale results are available yet. The earlier artifact at [`16246472195`](https://github.com/uddieee33-blip/Sornio/actions/runs/48217491502/artifacts/16246472195) is explicitly an unsigned, partially qualified engineering candidate from `031d15e`, not the final candidate and not a commercial installer.

| Gate | State for this candidate |
|---|---|
| Windows installed offline acceptance + persisted purchasing audit | Pending hosted workflow |
| Windows installed GST + persisted financial audit | Pending hosted workflow |
| Genuine immutable 0.3.0 → 0.4.0 upgrade, encrypted vault preservation, offline install, scale | Pending hosted workflow |
| Native Rust local-store verification | Pending hosted workflow; `cargo` unavailable locally |
| Browser and bounded browser acceptance | Pending hosted workflow |
| macOS desktop | Pending hosted workflow |
| PostgreSQL replication | Pending hosted workflow |
| CI, dependency audit, localization, acceptance contracts, historical SQLCipher compatibility | Pending exact-candidate hosted checks; local checks above are not substitutes |
| Trusted Authenticode signing | **Blocked** unless authorized trusted signing credentials become available |
| `releaseReady` | **false** |

The installer must remain unsigned unless genuine authorized Authenticode credentials are present. Do not merge `main`, close prior draft PRs, claim commercial release, or start R28.5. Final source commit, workflow run, artifact metadata, executable checksum/size, screenshots, scale results, native reconciliation evidence, and draft-PR status must be added only from that same verified candidate and its own run.
