# R16 Windows integration

The candidate starts at `254e0e19bd57366428d90abaccf88606d261863f`, the open draft head of [PR #211](https://github.com/uddieee33-blip/Sornio/pull/211). The 64-PR inventory below compares Git refs and source against that starting commit. Main was `1cc5c798d1eada9a16463213b0776c01e99d36f9`. The candidate starts 238 commits ahead of main.

| Parent | Verified head | Ancestry and historical CI |
| --- | --- | --- |
| [#208](https://github.com/uddieee33-blip/Sornio/pull/208) | `28dafc50c38e773aa41bad6c92b81097e5ba954d` | Ancestor of #209. Seven listed workflows passed. |
| [#209](https://github.com/uddieee33-blip/Sornio/pull/209) | `79983c3a8efcfb844ef818ca9a66d1a6aa072a50` | Ancestor of #210. Seven listed workflows passed. |
| [#210](https://github.com/uddieee33-blip/Sornio/pull/210) | `e1446958572e67c809bbff537c9b8032c65ee610` | Ancestor of #211. Five workflows passed, mobile was cancelled, and Windows was in progress at intake. |
| [#211](https://github.com/uddieee33-blip/Sornio/pull/211) | `254e0e19bd57366428d90abaccf88606d261863f` | R16 base. Windows, browser, macOS and replication checks failed on this head. [Windows job](https://github.com/uddieee33-blip/Sornio/actions/runs/46923314148/job/143610882773), [browser run](https://github.com/uddieee33-blip/Sornio/actions/runs/46923313962). |

## PR disposition

| PRs | Disposition | Evidence and decision |
| --- | --- | --- |
| #147–152, #154–184, #188, #190, #196–199, #201, #208–210 | Ancestors already incorporated | Each live head is reachable from R16. This includes hold and resume, barcode lookup, split tenders, purchasing, Windows upgrade infrastructure, mobile and restaurant foundations. The range lists the PRs returned by the open queue. |
| #211 | Candidate parent | Uses the preserved R16 branch as the review base. |
| #185, #186, #189 | Documentation or evidence | Their sole remaining commits are `49a244a`, `8515830` and `c59affa`. The prior test reports describe older SHAs. |
| #191, #192, #193, #194, #195 | Superseded or unresolved acceptance work | Earlier picker, fixture and workflow variants. Current Windows flow already contains a staged installer lifecycle, scoped native-dialog harness and persisted purchasing audit. Their individual harness changes were deferred pending candidate-specific Windows results. |
| #187 | Independent purchasing and verification variant | `ef913ce` diverges from the lineage that contains `c5eb40b`. The native retry and reversal implementation and the hardening harness require a differential behavior check before integration. |
| #126 | Conflicting LAN implementation | Earlier bundled TLS and checkout branch. Current product carries a different shared-stock, LAN authority and pairing lineage, so this branch was deferred. |
| #127 | Conflicting GST implementation | `345cd2b` has a different GST module and cumulative-return design. R16 keeps one authoritative implementation and reverses recorded line components. |
| #203 and #204 | Independent hosted reader and publisher work | #203 is an ancestor of #204. Their heads diverge from R16. #204 adds the cashier-safe SQL projection in `bbc527c` and builds on reader grants and publisher changes missing from the candidate. Applying that commit alone conflicts in the migration and Postgres adapter and requires the absent reader acceptance harness. Deferred as a hosted replication integration with its own permission and data-isolation tests. |
| #205 | Independent recovery repair, partly incorporated | Ported the per-operation billing/customer/retail journal checks from `bc9af57` and the Windows parent-directory flush semantics of `d17ea7f` plus `9ee3b86`. V26 compatibility and frozen schema shape drove the adaptation. Deferred blanket sequence and trigger-name assumptions, earlier alternative invoice discount logic, and overlapping CI changes. |
| #206 | Conflicting dependency refresh | `7a86d6dc` changes only root package files on main. #208 carries a newer ESLint version and a different audited lockfile. Deferred the bulk update. |
| #207 | Independent localization and native coverage, deferred | Contains Assamese catalogue, font and preference work, plus a separate financial patch and Windows Tauri test changes. Its reported latest Windows, browser, replication and CI conclusions were failures. Requires native language review and isolated financial comparison. |

## Implementation and review boundaries

- Checkout uses checked integer paise, an authenticated quote for GST-enabled sales and an optional expected total on the durable checkout request. Older requests retain their serialized form. The native posting transaction verifies the total and rejects changed inputs.
- Both sale entry points calculate prices from the same catalogue and use the same native financial posting path. Dedicated GST details are part of replay identity. A failed or retried transaction cannot leave staged tax behind. The v27 staging table remains in the frozen schema for compatibility.
- GST returns use the original line quantities, tax breakdowns and discount allocations. Supplier tax uses the existing immutable gross and a namespaced snapshot. The input tax memo leaves the payable journal unchanged. Historical component totals remain unknown when no snapshot was saved.
- Owner GST setup and checkout controls have English and Punjabi text. Shop onboarding supplies the GSTIN and state for enabling component capture. The ordinary cart adds piece quantity controls, pre-tax line subtotals and confirmation before clearing an unheld cart.
- Restore validation checks journal balance after SQLCipher archive integrity and schema checks. Windows publication attempts a directory flush after persisting the encrypted backup. A published backup remains available if the subsequent directory flush errors.
- Open review areas include supplier return and debit-note GST, formal statutory review, product-tax and discount editor access from ordinary checkout, receipt-level presentation of saved GST components, broader restore reconciliation, accounting and cost coverage, large-catalog Windows timings, the native linguistic review, Authenticode and physical device acceptance.

## Follow-up: discount authorization containment (2026-12-02)

This session fast-forwarded its assigned branch from `1cc5c798d1eada9a16463213b0776c01e99d36f9` to the preserved #213 head `a767a5248231e5feede7dfc11269f9670c71eef3`, without resetting the workspace. A principal ID selected by a cashier was not authenticated consent. New discounted sales now require the authenticated selling actor to have Discount permission, and reject attribution to a different principal. The UI no longer presents a manager dropdown as approval. This is a temporary refusal, not countersigning; a manager must sign in and complete the sale. Existing posted-sale replay retains its identity and reader checks before returning the recorded result, without requiring a new discount authorization. Held drafts are not approvals.

A native authorization regression was added but **has not been executed**: Rust and Cargo are absent in this environment. Direct IPC and held-bill authorization/recovery coverage remains outstanding. Product GST configuration in inventory, snapshot-based GST receipts and supplier-return accounting review and acceptance remain outstanding. No claim of statutory or production readiness is made.

Local evidence: desktop TypeScript `tsc --noEmit` succeeded; 30 desktop CSV, scan, payment allocation and receipt tests passed on Node 22 (the desktop package specifies Node 24). An initial run had one test-file failure due to missing TypeScript dependency; after `npm ci --ignore-scripts`, the complete 30-test rerun passed.

Admission is no longer absent: PR-event runs for `a767a5248231e5feede7dfc11269f9670c71eef3` were admitted. Browser run 46947783232 failed Rust formatting; its check annotation lists 22 native files needing formatting. Windows run 46947783186 failed encrypted-storage and persisted-purchasing audit steps; replication run 46947783145 failed native SQLCipher outbox export. Other runs were queued or in progress at inspection. These are results for the **prior** head, not this follow-up. Raw logs could not be downloaded in this environment. PR #214 remains verification-only; this session's assigned branch is different from the shared #213/#214 head, so it cannot update those PRs under the branch restriction. Exact-follow-up-head native CI is not yet available on #214. No quota-exhaustion conclusion is supported.

Windows installed-upgrade, offline installation, SQLCipher/vault, physical printer and scanner, signing/Authenticode, real device and linguistic acceptance remain required. Consult the existing physical acceptance and blocker registers; do not infer acceptance from these local checks.
