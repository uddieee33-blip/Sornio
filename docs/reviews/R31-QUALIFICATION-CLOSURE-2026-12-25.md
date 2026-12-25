# R31 qualification closure — evidence inventory and integration assessment

**Date:** 2026-12-25 (UTC) · **Tested R31 candidate:** `cd370a51e1a3fee39edc16c8132d5b250793e40f`
(tree `51a78b2f7ce9be7d767d51e020210f9e698594a7`) · **This report:** documentation-only,
committed on a separate branch based on current `main`; it does not change the tested
candidate and must not be cited as re-qualifying it (see §9).

**Release verdict up front: NO-GO.** Every gate that can be closed with the resources
available in this environment is closed below with exact-head evidence. The remaining
gates are external (managed Neon, physical devices, code signing) or integration work
against current `main`, and are classified precisely instead of being marked passed.

Evidence classes used throughout:

- **Verified here** — recomputed/read directly in this session via the GitHub API or
  local git objects (run/job metadata, annotations, ancestry, diffs, merge simulation).
- **Runner-reported** — asserted by the hosted Windows/macOS runners in annotations or
  job results. Artifact bytes could not be downloaded here: `gh run download` and the
  job-log endpoints returned `EOF` at GitHub's redirected blob storage (reproduced
  2026-12-25 for `Sornio-Phase23-Evidence`, job logs). Installer hashes below are
  therefore **not independently recomputed**.
- **Blocked — external evidence required** — needs authorized external resources.

---

## 1. Exact R31 identity, base and dependency chain

Verified live 2026-12-25 (`gh pr view 239`, `gh api .../compare`, local git):

| Item | Value |
| --- | --- |
| PR | [#239](https://github.com/uddieee33-blip/Sornio/pull/239) "R31.12–R31.13: exact restore preflight and staged Neon qualification", **OPEN, draft** |
| Head branch / head | `arena/a8a50230-sornio` @ `cd370a51e1a3fee39edc16c8132d5b250793e40f` (parent `b514a0fe945b4ea5238039ae205fa85f038b7cf8`, tree `51a78b2f…`) |
| PR base | `codex/r31-native-restore-evidence` @ `e7d3b04569d1f20bc993d8e8a5536bcc1b08dee9` |
| PR test-merge commit | `498b056b1d4406bcbc68acce7057777e7c2b40fa`, tree `51a78b2f…` (**identical tree to head**, verified via API), parents `e7d3b045` then `cd370a51` |
| Stack (bottom → top) | merge-base `6f655490c2d41aeb4e361d4e6ddccf94824c20b9` → #231 `arena/11e110cf-sornio` (base `codex/r28-4-8-qualification`, itself #230) → #233 `arena/da6fda89-sornio` (R30) → staged-Neon base `codex/r31-neon-staged-foundation` @ `19e4e7e` (no PR; intermediate base branch) → #235 `codex/r31-native-replication-foundation` → #236 `codex/r31-device-credential-foundation` → #237 `codex/r31-restore-reconciliation` → #238 `codex/r31-native-restore-evidence` → #239 |
| vs `main` (`306a137c7dc0a855833f7af977cc95d77d82cbd1`, merge of #241) | **diverged**: R31 is 217 commits ahead of the merge-base, `main` is 10 commits ahead. Merge-base `6f65549` is an ancestor of `main`. **No R31 stack head** (`e7d3b045`, `138ba9d4`, `ddf9ea10`, `9e4c3e95`, `19e4e7e`, `bf234d4c`, `47c89061`) **is in `main`** — verified with `git merge-base --is-ancestor`. Nothing R31 is "already integrated". |
| The 10 `main`-only commits | R32.1 (`2872105e3`), dependency patches (`0febee91b`, `1bc3fe05a`), R32.2 (`5bb80621f`), R32.3 (`49e860fb`, `5849eee6a`, `30bedb034`, `3c0894551`), merge `306a137c7`. PR #240 closed as superseded by #241 (merged 2026-12-25T07:31:38Z). |

This session's branch is `arena/f14ab259-sornio`, branched from `306a137` (`main`).
No R31 branch was merged, rebased, cherry-picked, force-pushed or deleted.

## 2. Skills and guidance (§ mandatory skills)

No skill bundle was installed or activated (no supported safe Arena activation path for
external plugins; upstream installers/hooks were not run). Previously vetted, pinned
guidance recorded in `docs/reviews/R31-DELIVERY.md` was re-verified read-only via the
GitHub API on 2026-12-25 and applied manually: **₹0 additional spend**.

| Guidance | Re-verification today | Applied as |
| --- | --- | --- |
| Superpowers v7.1.0 (`obra/superpowers`, MIT) | Tag `v7.1.0` → `c14dfd8a…`; commit `522986dabe61efd8bee711a6ffe30df679cf6195` exists ("Release v7.1.0…"). Full activation would run shell hooks — **not** run. | Manual systematic debugging / verification-before-completion method only. |
| OWASP ASVS 5.0.0 (`OWASP/ASVS`, CC-BY-SA-4.0) | Repo/license confirmed via API. | Session-termination (7.4.1), fresh auth (7.5.1), cross-tenant denial (8.4.1) criteria for §5. |
| Neon agent-skills (`neondatabase/agent-skills`, Apache-2.0) | Repo/license confirmed via API; pin `5f2ade38…` recorded in dossier. | Managed-Auth sequence review only; no provider commands, no SDK change. |
| Anthropic `webapp-testing` skill (vendored in-tree at R31) | Already in repo with Apache-2.0 license text matching pinned upstream `c82f95b…` (dossier). | Browser evidence method; not a Windows substitute. |
| PostgreSQL 16.16 MVCC docs, pywinauto 0.6.9, PowerShell 7.5, Cargo/Tauri/SQLCipher pins | Recorded with commits/licenses in `R31-DELIVERY.md`; unchanged. | Read-only reference; hosted Windows remains the executor. |

No redundant skills, opaque install scripts, new dependencies or paid services.

## 3. Exact-head gate matrix (Phase A)

All runs below are **run_attempt 1** unless stated, at head SHA `cd370a51…`
(push runs) or the same-tree PR test-merge `498b056b…` (PR runs; `head_sha` on PR runs
labels the candidate `cd370a51`, checkout tree verified identical — §1).
Status re-read live 2026-12-25 via `gh api repos/.../actions/runs/<id>` and `/jobs`.

| Gate | Run | Result | Class |
| --- | --- | --- | --- |
| Windows push (local-windows + upgrade + GST) | [51656169772](https://github.com/uddieee33-blip/Sornio/actions/runs/51656169772) | **success** (all 3 active jobs; 2 path-filtered jobs skipped) | Runner-reported |
| Windows PR (#239) | [51656177364](https://github.com/uddieee33-blip/Sornio/actions/runs/51656177364) | **success** (same shape) | Runner-reported |
| Core CI push (lint/types/build, dependency audit, historical SQLCipher 4.6.1→4.20.0) | [51656169854](https://github.com/uddieee33-blip/Sornio/actions/runs/51656169854) | **success** (3/3) | Verified here (metadata) |
| Browser push | [51656169796](https://github.com/uddieee33-blip/Sornio/actions/runs/51656169796) | **success** | Verified here (metadata) |
| Browser PR | [51656177363](https://github.com/uddieee33-blip/Sornio/actions/runs/51656177363) | **success** | Verified here (metadata) |
| Disposable PostgreSQL PR (replication/replay) | [51656177385](https://github.com/uddieee33-blip/Sornio/actions/runs/51656177385) | **success** | Verified here (metadata); synthetic fixture, **not** managed Neon (§5) |
| Mobile PR — contracts/types/security | [51656177400](https://github.com/uddieee33-blip/Sornio/actions/runs/51656177400) job 159673990666 | **success** | Verified here |
| Mobile PR — Android debug compile | same run, job 159674355367 | **success** | Verified here |
| Mobile PR — headless runtime acceptance | same run, job 159674355330 | **success** | Verified here |
| Mobile PR — iOS simulator compile | same run, job 159674355277 | **cancelled — never acquired a runner** (§4) | Verified here (annotations) |
| Mobile PR — iPhone/iPad simulator + interactive acceptance | same run, jobs 159682254689 / 159682254279 | **skipped** (needs the cancelled iOS job) | Verified here |
| Predecessor mobile (parent `b514a0f`) | [51634214602](https://github.com/uddieee33-blip/Sornio/actions/runs/51634214602) | **all 8 jobs success** incl. iOS compile + both simulator/interactive pairs | Verified here (metadata) |
| Local aggregate at `cd370a5`-era (dossier) | `npm run verify` 34 entries, PostgreSQL 114 checks, browser shell, contracts | pass (recorded in `R31-DELIVERY.md`; not repeated here — code unchanged since) | Runner/local-reported in dossier |

Stale-record correction: the snapshot in PR #239's body and `R31-DELIVERY.md` at
`cd370a51` describe the Windows runs as in-progress/pending. That was true at
2026-12-24 19:52 UTC. Both runs have since **completed successfully** (push updated
2026-12-24T22:06:06Z; PR updated 2026-12-24T21:43:04Z). This report supersedes that
snapshot for those gates; the dossier text remains the historical record.

## 4. Windows qualification evidence (§3 of the brief)

Both corrected runs pass the full installed-app scope. Per-run installer identity is
**different between push and PR** (same `sourceCommit cd370a51…`, different bytes —
nondeterministic build timestamps); hashes must never be transferred between runs.

| Run | Installer (runner-reported) | Size | SHA-256 (runner `PHASE23_RELEASE_MANIFEST`) | Cross-check |
| --- | --- | --- | --- | --- |
| Push 51656169772 | `Sornio Local Review_0.4.0_x64-setup.exe` | 306,326,275 B | `c60fbe12b62c3677564221e615d960a4c7804a5179b087439bde8bac523ca83c` | Identical hash/size in the separate upgrade job's `PHASE23_OFFLINE_INSTALL_EVIDENCE` annotation — cross-job consistency within the run (verified here from annotations). |
| PR 51656177364 | same filename | 306,319,170 B | `206957a0c7484ef24921dff7f9788d301e9ccb023ad481b99501d15720ee00b3` | Same cross-job match via its upgrade-job annotation. |

Artifacts exist (verified metadata, not downloaded — §header): push
`Sornio-Phase23-Evidence` 17804483115, `Sornio-Installed-GST-Evidence` 17801938191,
`Sornio-Local-Workspace-Review` 17799954902, `Sornio-Local-Native-Captures` 17800109529,
`Sornio-GST-Unqualified-Installer-Input` 17800715751; PR equivalents 17803625477 /
17800089164 / 17801130345 / 17800466749 / 17800051964. **The extracted `.exe` was not
re-hashed and the two in-archive JSON manifests were not read in this sandbox**
(download `EOF`). Signing is recorded separately and is negative in both runs:
`authenticodeStatus: NotSigned`, `signingState: BLOCKED`, `releaseReady: false`,
"no Windows Authenticode code-signing certificate secret is configured",
`WINDOWS_SIGNING_TESTS_PASSED 11/11` (fail-closed contract tests). **These are
unsigned engineering installers, not production installers.**

Gate-by-gate (both runs, runner-reported; job/step and annotation evidence):

- **Genuine historical 0.3.0 → 0.4.0 installed upgrade — PASS.** Upgrade job stages
  `upgrade-1: install baseline 0.3.0` → `upgrade-2: seed genuine 0.3.0 workspace
  offline` → `seed 0.3.0 installed workspace` → `upgrade-3: in-place upgrade
  0.3.0 -> 0.4.0` → `upgrade-4: verify upgraded 0.4.0 preserves all data offline` /
  `upgraded 0.4.0 offline reopen with original credentials` → `upgrade-5: verify
  automatic pre-migration safety backup` → `upgrade-6: independent OS-vault store &
  v24 workstation-settings audit` → `upgrade-7: single-instance workspace lock check`
  → `upgrade-8: downgrade refusal check (0.3.0 binary vs v24 database)`. Job success in
  both runs. This closes the predecessor failure (run 51634206111/51634214693, harness
  version-contract mismatch at `check-native.py:2849` — see dossier root-cause).
- **SQLCipher preservation, vault/owner credentials — PASS (runner-reported):**
  offline reopen with original credentials; independent OS-vault store audit (upgrade-6);
  local-windows step 19/20 encrypted-storage + vault + restart suites (release and
  debug/overflow profiles) success.
- **Transactional invariants, exactly-once invoice/stock, split allocation — PASS
  (runner-reported):** local-windows step 42 "Verify installed offline app, recovery
  and lifecycle preservation" + step 43 persisted purchasing audit success in both runs;
  GST job reconciliation annotation: `digitalPendingPaise 4456`, refunds/receivables
  difference explained, cash/inventory/payables `reconciled`. Digital amount is a
  receivable, **not** a verified settlement (no false claim introduced).
- **Supplier orders/receipts/returns/reconciliation — PASS (runner-reported):**
  purchasing-audit steps (33, 43) and the repaired seed (Save-supplier UIA readiness
  gate, `cd370a51`) ran inside the successful upgrade scope.
- **Encrypted backup/restore + restored-session invalidation — PASS (runner-reported):**
  inside step 42 scope (recovery/lifecycle preservation + lifecycle stages incl.
  `same-version reinstall`, `reinstalled offline reopen with original credentials`,
  `uninstall and data preservation`, `final uninstall`). Same-version reinstall is
  reported as its own stage, not substituted for the version upgrade above.
- **Downgrade refusal — PASS:** upgrade-8 in both runs.
- **Runtime-absent offline installation — PASS:** `PHASE23_OFFLINE_INSTALL_EVIDENCE`:
  `cleanNoWebView2InstallStatus: PASS`, `firewallBlockedInstallStatus: PASS`,
  `webview2RemovalAttempted: true` (exit 19), `webview2VersionAfterRemoval: null`,
  `offlineInstallDurationSeconds` 88.56 (push) / 91.9 (PR), `offlineFirstLaunchPassed: true`,
  `uninstallDataPreserved: true`. Preinstalled WebView2 reported 158.0.4370.61.
- **Single-instance locking — PASS:** upgrade-7 in both runs.
- **Nonzero GST persistence — PASS:** isolated GST jobs 159714052654 (push) /
  159705701805 (PR) success; reconciliation annotation identical in both.
- **Scale/benchmark — PASS:** `PHASE23_WORKLOAD_METRICS result: PASS` both runs —
  10,000 products / 50,000 invoices / 5,000 customers / 1,000 suppliers, schema 27,
  final DB 181,362,688 B both runs, financial reconciliation PASS after reopen
  (950,000,000 milli-stock, 500,000,000 paise cash). Native postings/sec 89.09 (push,
  wall 695.9 s) / 58.38 (PR, wall 1,034.0 s) on 4-core/15.99 GB Windows-2025Server
  runners — runner hardware, not a physical-shop-PC claim.

Skipped in both Windows runs (path-filtered, not failures): "Verified R28.4.6
candidate source recovery bundle" and "Bounded Phase 23 legacy retail diagnostic only".

## 5. Mobile failure root cause (§4 of the brief)

Run [51656177400](https://github.com/uddieee33-blip/Sornio/actions/runs/51656177400)
(attempt 1, `cd370a51`): the **only** unsuccessful job is `iOS simulator compile`
(159674355277, labels `[macos-latest]`). Verified classification — **GitHub Actions
infrastructure / macOS runner capacity, not a product defect**:

- `runner_name` is empty, the job has **no steps**, and its failure annotation reads:
  *"The job was not acquired by Runner of type hosted even after multiple attempts"*,
  with the notice *"Due to capacity constraints, jobs targeting macOS arm64 runners may
  experience longer queue times."*
- Timeline: created 19:51:24Z, completed/cancelled 20:07:56Z — all queue time, zero
  execution time. The two downstream matrix jobs were `skipped` because they `need` it.
- Concurrency is `cancel-in-progress: false` (`.github/workflows/mobile.yml`), so this
  was not a concurrency cancellation.
- The same workflow at the parent commit passed all 8 jobs including iOS compile and
  both simulator/interactive pairs (run 51634214602, verified above).
- The `b514a0f → cd370a51` diff touches **zero mobile/workflow paths** (verified:
  `apps/desktop/{acceptance_history.py,check-native.py,test_acceptance_contracts.py}`,
  `docs/reviews/R31-DELIVERY.md` only), so mobile inputs are byte-identical between the
  green predecessor and this head.

**Targeted rerun (the single rerun permitted by the brief):** `gh run rerun
51656177400 --failed` on 2026-12-25 → attempt 2, same `cd370a51` head, no code change.
Final attempt-2 matrix (completed 2026-12-25T08:29:44Z): **7 of 8 jobs SUCCESS** at the
exact head — contracts (carried over), Android (carried over), headless (carried over),
**iOS simulator compile SUCCESS** (runner acquired after ~10 min queue), iPhone simulator
acceptance SUCCESS, iPad simulator acceptance SUCCESS, iPad interactive acceptance
SUCCESS. The sole exception, **iPhone interactive acceptance, was again cancelled without
ever acquiring a runner** (job 159983287622, identical annotations: *"not acquired by
Runner of type hosted even after multiple attempts"* + macOS capacity notice; zero steps).
No second rerun was performed, per the brief's at-most-one constraint. Classification is
therefore final: **infrastructure (macOS runner capacity), conclusively not a product or
compilation defect** — the identical code compiles and runs on the same workflow at this
head, and the one remaining job passed at the parent commit with byte-identical mobile
inputs. Simulator success still does not equal physical iPhone/iPad testing (§10).

## 6. Managed Neon qualification (§5 of the brief)

Design reviewed statically against `neon/README.md`, `docs/security-release-gate.md`
(fail-closed, deny-by-default; runtime/server/device grants off; writes gated),
`docs/reviews/R31-DELIVERY.md` findings, and the migration sequence 0003–0009.
Disposable-PostgreSQL evidence at exact head (run 51656177385 + dossier's 114 local
checks) covers the fixtures listed as "synthetic pass". **No authorized isolated Neon
staging project, HTTPS origin, or account-holder credentials were available in this
environment, and none were requested or created (₹0). Every live-provider item is
therefore BLOCKED — EXTERNAL EVIDENCE REQUIRED.** A local PostgreSQL fixture is not
passed off as managed-Neon qualification anywhere in this report.

| Area | Synthetic/disposable result | Managed Neon |
| --- | --- | --- |
| Auth + session lifecycle (DB-validated opaque token/subject/expiry, membership) | Gateway + auth suites pass with simulated provider replies (dossier) | **BLOCKED** — no real sign-in |
| Account recovery (email OTP / password reset, consumed/expired-code refusal) | Staged flow + simulated replies | **BLOCKED** — no authorized mailbox holder |
| Sign-out + provider-side revocation | Ack-semantics fix tested locally; cookie deletion explicitly not counted as revocation | **BLOCKED** — provider session never revoked live |
| Owner step-up (session-bound fresh proof) | Bound-function tests on disposable PG | **BLOCKED** — no live owner session |
| Tenant isolation; two-business cross-access denial | Disposable replay: Tenant A/B same IDs, cross-tenant envelope refused, B unchanged, restricted-session reads scoped — PASS (synthetic) | **BLOCKED** — no two real tenants |
| RLS / role boundaries (NOLOGIN definers, least-privilege server, flags off) | Catalog/ACL/RLS fixture checks PASS on disposable PG | **BLOCKED** — `0003_live_negative`-style checks need an isolated populated branch |
| Encrypted transport | `sslmode=verify-full` staging requirement; verified-TLS step in predecessor PG run | **BLOCKED** — no managed endpoint exercised |
| Native publisher identity (digest-only 256-bit creds, rotation/revocation) | Staged 0009 + disposable admission tests | **BLOCKED** — no installed-device issuance/rotation live |
| Device reconnect + acknowledgement; idempotent replay | Exact-replay oracle PASS on disposable PG (duplicate returns original cursor; altered metadata refused; ack-failure rollback then single retry posts once) | **BLOCKED** — no installed reconnect (Windows runs are offline-only) |
| Revoked-credential behaviour | Logic tested in fixtures | **BLOCKED** live |
| Interrupted network / partial-failure recovery | Injected ack-failure rollback verified | **BLOCKED** on real transport |
| Conflict handling / causal ordering | Committed-cursor-order replay verified; **native causal order explicitly not established** (no global ordinal; some events timeless) — generation fence retained | **BLOCKED** — remains P0 by design, not a test gap |

Standing protections confirmed unchanged: purchasing excluded from the four replication
streams; recovery generation **fenced** (no publication, no projection deletion, no
new-generation ack around the fence); no runtime grants enabled by these migrations.

## 7. Financial / offline integrity (§6 of the brief)

No invariant was weakened to obtain the results above; the only code delta in the
repair commit is the test-harness readiness gate (§9). Guarantees exercised at exact
head (runner-reported installed scope + disposable PG): integer-paise accounting;
atomic operations with rollback on ack failure; exactly-once via operation IDs
(duplicate returns original cursor, altered metadata refused); cash/credit allocation
with digital amounts held as receivables (₹44.56 pending in GST evidence — never
claimed as bank settlement); stock movements reconciled after reopen at 10k/50k scale;
supplier purchasing local-only; owner-only backup/restore inside installed lifecycle;
SQLCipher + OS vault with fail-closed reopen; tenant-scoped operations with
cross-tenant denials (synthetic); native-side authorization; local workstation remains
the offline authority. Full negative-case list in §8.

## 8. Integration assessment vs current `main` (§7 of the brief)

Method: ancestry via git (merge-base `6f65549`, §1) + read-only
`git merge-tree --write-tree main R31-head` simulation (no branch touched).

- **Overlap:** R31 touches 852 files vs merge-base; `main`'s 10 R32 commits touch 89
  files; **39 files are touched by both** — mostly lockfiles and the 21
  `public/locales/*.json`, plus semantic files: `apps/desktop/check-native.py`,
  `apps/desktop/src/{SupplierPanel,CheckoutPanel}.tsx`, `apps/desktop/package.json`,
  `components/billing/plan-provider.tsx`, `components/security/trust-center.tsx`,
  `components/team/team-manager.tsx`, `lib/store.tsx`, `scripts/verify-workspace-browser.cjs`,
  three console pages.
- **Simulated merge result: 25 content conflicts** — `apps/desktop/check-native.py`,
  `apps/desktop/package.json`, `components/billing/plan-provider.tsx`,
  `scripts/verify-workspace-browser.cjs`, and 21 `public/locales/*.json`.
  The remaining overlaps auto-merge **textually**, which is not semantic verification:
  e.g. R32's Assamese-quantity UIA-read change (commit `30bedb034`) and R31's
  supplier-read-failure semantics land in the same `SupplierPanel`/harness area and
  must be retested together.
- **Duplication risk:** none of the 217 R31 commits are in `main`; no cherry-picked
  duplicates were found in the stack heads. Risk is conflict + silent semantic
  interaction, not duplicated history. Security/financial contracts do not differ in
  intent (both lineages keep SQLCipher authority, fences and deny-by-default), but
  auto-merged files (`lib/store.tsx`, trust-center, team-manager, plan-provider)
  span exactly the auth/tenant surfaces, so they need the negative tests re-run.

**Recommended integration sequence (founder decision required; nothing done here):**

1. Record the mobile rerun (attempt 2) outcome; keep Neon live gates blocked until an
   authorized isolated staging resource + named account holders exist.
2. Create an integration branch from current `main`; merge the stack **bottom-up in
   order** (#231 → #233 → staged-Neon base → #235 → #236 → #237 → #238 → #239) with
   merge commits preserving ancestry and migration history. Do **not** squash, rebase
   or cherry-pick the stack (would break migration/evidence lineage), and do not
   combine the Neon migration stream with UI work in one unreviewed step — resolve
   conflicts per-file: locales regenerated from merged `en.json`; `package.json` union
   with lockfile regeneration; `check-native.py` keep **both** R32 quantity-read fix
   and R31 Save-supplier readiness gate; `plan-provider`/browser-verifier union of both
   behaviours.
3. **Full requalification on the merged tree** (the merged tree is a new candidate):
   Windows push+PR installed scope, Core CI, browser push+PR, disposable PG, mobile
   (incl. iOS), historical SQLCipher. Prior exact-head results do not transfer.
4. Keep all Neon flags/grants off and the generation fence closed through integration.
5. Separate explicit founder decisions thereafter: managed-Neon staging qualification,
   code-signing provisioning, physical-device pilot, any recovery cutover.

## 9. Code changes in this closure; independent audit (Phases C/E)

**Product/test code changes made by this closure: none.** Justification: every
achievable gate already passes at `cd370a51`; the mobile failure is infrastructure
(§5) and the Neon/physical/signing gates are external (§6, §10). Changing qualified
code would invalidate exact-head evidence without closing any gate.

For the record, the audited delta that produced the current candidate
(`b514a0f..cd370a51`, verified by diff): harness-only — `check-native.py` waits for
the UIA **Save supplier** control to be enabled (both product versions enable it only
after the native list read) instead of waiting for 0.4.0-only status copy;
`test_acceptance_contracts.py` regression coverage; `acceptance_history.py` adds the
historical panel to pinned-source preflight; dossier update. No runtime code, schema,
backup format, lockfile, installer config or workflow changed. No dead/superseded code
was removed in this round (none was verifiably safe to remove without touching
migration history or the stacked branches).

This report file is the sole change of the closure commit; it sits on a `main`-based
branch, so the tested commit (`cd370a51`) stays distinguishable from documentation.

**Negative-case coverage exercised** (exact-head runs + disposable fixtures):
downgrade refusal; wrong-credential/vault reopen refusal (installed lifecycle);
firewall-blocked install; WebView2-absent install; single-instance second-launch lock;
altered-metadata replay refusal; cross-tenant envelope refusal; generation-fence
refusals (old/new reader fencing); ack-failure rollback + single-effect retry;
supplier read-failure blocks dependent posting until retry succeeds (dossier P1).
Not exercised anywhere: live revoked provider session, live revoked device credential,
expired recovery code on a real mailbox, physical-device interruption.

## 10. Remaining prerequisites (physical / pilot / release)

- Managed Neon isolated staging + two real tenant account holders (§6) — blocks any
  hosted-production claim.
- Physical Windows bench: actual keyboard at 100/125/150% scale, printer/scanner/
  drawer/USB peripherals, controlled-interruption drill, founder sign-off tied to a
  **signed** installer hash (hosted UIA ≠ physical acceptance).
- Physical iPhone + iPad runs (simulator rerun, even if green, is distinct).
- Windows code-signing certificate (EV/OV PFX or Azure Trusted Signing) +
  repo secrets + release-tag run; until then `releaseReady=false` stands.
- Authenticated native recovery equivalence + owner approval under lock before any
  generation publication (currently fenced by design).
- The connected Vercel production-build safeguard was left unchanged; no deploy,
  merge, signing, recovery publication or spend (₹0) occurred in this closure.

---

## Verdicts

- **ENGINEERING REVIEW: CONDITIONAL** — at exact head `cd370a51`, all executable
  gates pass (Windows installed lifecycle/upgrade/GST/scale, Core CI, browser
  push+PR, disposable PG, mobile 7 of 8 jobs on attempt 2 — the remaining
  iPhone-interactive job was infra-cancelled without acquiring a runner, with
  identical mobile inputs green at the parent; see §5). Conditional on the
  external gates in §6/§10, which are
  not engineering failures but are not passed either.
- **MERGE READINESS: NO-GO** — for merging the R31 stack into current `main` as-is:
  25 simulated conflicts incl. the shared Windows harness, plus auto-merged
  auth/tenant-adjacent files that need a merged-tree requalification cycle (§8).
  The bottom-up integration path there is the remedy; it is work, not a formality.
- **PRODUCTION RELEASE: NO-GO** — unsigned installer (`NotSigned`,
  `releaseReady=false`), no managed-Neon qualification, no physical-device evidence,
  recovery generation fenced. No subset of the passes above substitutes for these.
