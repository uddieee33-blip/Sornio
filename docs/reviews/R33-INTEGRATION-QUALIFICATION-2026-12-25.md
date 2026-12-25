# R33 — R31/R32 integration and merged-tree qualification

**Date:** 2026-12-25 · **Candidate:** merge commit
`dd8a7f72414b6261f47c938fbf665201df533560`, tree
`bb7710aa9ec9aa8d4921c3a467e842cc85bc906a` · **PR:** [#242](https://github.com/uddieee33-blip/Sornio/pull/242)
(draft, target `main`) · **This report** is a docs-only commit on top of the candidate;
the tested code tree remains `bb7710aa…` (report file excluded from that identity).

**Release verdict up front: NO-GO for production; CONDITIONAL for merge** (see §9).
The merged tree passes every executable gate available in this environment except the
macOS-runner-starved mobile iOS jobs (infrastructure, §6.4). Managed Neon, physical
peripherals/devices and code signing remain **BLOCKED — EXTERNAL EVIDENCE REQUIRED**.

Evidence classes: **verified here** (recomputed in-session via GitHub API/git/local
runs), **runner-reported** (hosted-runner assertions; artifact bytes could not be
downloaded here — `EOF` at blob storage, reproduced previously — so installer hashes
were *not* independently recomputed).

## 1. Authority, ancestry, baseline verification

Re-verified live 2026-12-25: `main` = `306a137c7dc0a855833f7af977cc95d77d82cbd1`
(#241 merged, R32.3); R31 = PR #239 @ `cd370a51e1a3fee39edc16c8132d5b250793e40f`
(OPEN draft, unmerged); prior closure = draft PR #242 (docs commits `fe6594c`,
`e3e0972` on this branch). Merge-base of the two lineages = `6f655490…`;
R31 is 217 commits ahead of it, main 10 (R32.1–R32.3). Stack:
`6f65549` → #231 → #233 → staged-Neon base `19e4e7e` → #235 → #236 → #237 → #238 → #239.

**Integration method.** This Arena session's branch (`arena/f14ab259-sornio`, based on
verified `main` `306a137`) is the isolated integration branch — the only branch this
session may push to. `cd370a51` was merged into it with a true merge commit:

- Candidate `dd8a7f7…`, parents `e3e0972…` (main-line) and `cd370a51…` (R31 head).
  All 217 R31 commits + 10 R32 commits preserved by ancestry. No R31 branch rewritten,
  force-pushed, squashed or cherry-picked; original R31/R32 PRs untouched.
- PR #242 test-merge `15351558ed611637c7d79b9ea02a5b1828c102eb` verified via API:
  tree `bb7710aa…` **identical** to candidate tree, parents `306a137` + `dd8a7f7`.
- Because the merge target already contained the merge-base, a single merge of the
  stack tip includes every ancestor exactly once (no redundant stack merges needed);
  migration order/history inside R31 is therefore unchanged.

## 2. Skills (§2 of the brief)

No skill bundle installed/activated (no safe supported Arena activation path for
external plugins; upstream installers/hooks never executed). Previously vetted pinned
guidance was re-verified read-only via GitHub API 2026-12-25 and applied manually, ₹0:

| Guidance | Verification | Use in R33 |
| --- | --- | --- |
| Superpowers v7.1.0 (`obra/superpowers`, MIT; tag → `c14dfd8a…`, release commit `522986d…`) | API-checked 2026-12-25 | Manual systematic-debugging / verification method; hooks not run |
| OWASP ASVS 5.0.0 (`OWASP/ASVS`, CC-BY-SA-4.0) | API-checked | Tenant-denial / session criteria for §5 review |
| Neon agent-skills (`neondatabase/agent-skills`, Apache-2.0; pin `5f2ade38…`) | API-checked | Managed-Auth design review only; no provider commands |
| Anthropic `webapp-testing` (vendored in-tree via R31, Apache-2.0) | In repo | Browser evidence method |
| In-tree `.claude/skills/*` (frontend-design, react-best-practices, ui-ux-pro-max, web-design-guidelines — arrives with R31 lineage) | Present in candidate tree | **Not activated**: R33 is integration, not visual redesign; UI/UX Pro Max explicitly not used merely because files changed |

Repo guidance read: `AGENTS.md`/`CLAUDE.md` (Next.js — no new Next APIs introduced;
the one-line component fix reuses the existing R32 `TextInput`), R31 dossier/runbook/
security gate carried into the tree unchanged.

## 3. Conflict resolutions (25) — by behaviour, never blanket ours/theirs

Recalculated live merge reproduced the dry-run exactly: **25 content conflicts**.

| Files | Resolution | Behaviour preserved |
| --- | --- | --- |
| `apps/desktop/check-native.py` (1 hunk) | Kept R32 shared helper `native_focus.wait_for_edit_value(window, …, timeout=30)` | R32 Assamese correction (fresh UIA handle re-resolved every poll — helper implementation + 8 unit tests in `test_native_focus`) **and** R31 Save-supplier readiness gate (`wait_enabled("Save supplier")`, auto-merged, present at line ~2864). Exact `"1.250"` assertion unchanged in both forms. |
| `apps/desktop/package.json` | Union | `test:split-payments` runs **both** R32 `test-quantity-input.mjs` and R31 `test-commercial-workspaces.mjs` (+ shared 7 files; 68 tests pass). |
| `components/billing/plan-provider.tsx` | Union (2 lines) | R32 hydration gate (`hydrated` — audit effect can't fire pre-hydration) **and** R31 `runWithStepUp` wrapping of sensitive billing mutation. |
| `scripts/verify-workspace-browser.cjs` | Union | R32 success log incl. Growth entitlement journeys **and** R31 `catch` diagnostics (page-errors/throttle printing before rethrow). Both coverages execute. |
| `public/locales/*.json` ×21 | Key-wise 3-way union (scripted, format round-trips byte-identical: `ensure_ascii=False, indent=2`) | Changes were disjoint (R32 +2 keys: `Preparing your workspace…`, `Internal code minted…`; R31 +adds/−removes incl. retired Supabase/reset-link copy). Result: **2,745 keys = merged `en.json` key set in every locale** (verified set-equality 21/21); en auto-merge independently verified equal to the 3-way union (0 value mismatches). Placeholder-parity check: 113 mismatches exist **identically in both parents**; merge introduced **0 new** (60,390 entries checked). |

**Lockfiles (auto-merged, then validated — not trusted blindly):** no duplicate JSON
keys in root/desktop/mobile locks; `npm ci --dry-run` succeeds root+desktop against
merged `package.json`s; `verify:cargo-lock` passes (24 declared deps present);
CI dependency audits green (root/desktop 0 vulnerabilities; mobile 0 high+).

## 4. Semantic auto-merge review (files Git merged silently)

Each overlap file was diffed against *both* parents; both behaviours confirmed present:

- **`SupplierPanel.tsx`** — R31 read-failure semantics (loading/empty/unavailable
  distinct; receipt/return posting gates; submit-handler enforcement) **and** R32
  `quantityInput()` Latin-ASCII seeding in Edit-draft. Display `quantity()` untouched.
- **`CheckoutPanel.tsx`** — R31 checkout behaviour retained; R32 `quantityInput()`
  in all 6 editable-field seed sites; display formatting unchanged.
- **`lib/store.tsx`** — R31 Neon `currentSyncMode`/`hostedMode`, `step-up-required`
  code **and** R32 `hydrated` exposure, recovery-warning `setHydrated(true)` fix,
  `ActionResult` returns (`toggleProductStatus` not-found guard, `loadDemoBusiness`).
- **`plan-provider` dependents / `team-manager.tsx`** — R31 `runWithStepUp` on
  team mutations + `canInvite`/`canManageExisting` gating **and** R32 UI-component
  migration (`Field`/`Select`/`TextInput`/`Message`) + ids/labels.
- **`trust-center.tsx`** — R31 `isNeonHosted()` posture **and** R32 `scope="col"`.
- **Console pages** (`business`, `products`, `settings`), `en.json` — textually merged;
  `settings` contained the one real defect (below).

**Defect found by merged-tree typecheck and fixed (integration code, behaviour-based):**
R31's cloud-reset block in `app/(console)/settings/page.tsx` used `className={inputClass}`,
a const R32 had deleted when migrating settings inputs to `TextInput`. Fix: the ERASE-phrase
field now uses R32's `TextInput` (already imported) — same handlers, same
`cloudResetPhrase !== 'ERASE'` disable, same `runWithStepUp(() => actions.startFreshBusiness())`
owner gate. No safeguard removed; typecheck then clean.

**Contract updated (not weakened):** R31's `test_assamese_quantity_reads_a_fresh_polled_handle`
asserted its inline poll form. Updated to assert the merged shared-helper form at equal
strength (`assertNotIn stale qty.get_value()`, `wait_for_edit_value(` present, `'1.250'`
exact, `observed` asserted) with an explanatory R33 comment; helper semantics are covered
by `test_native_focus` (8 tests). Full desktop Python suite: **222 tests OK** (1 Linux skip).

No other code was authored in the merge commit. No verified-dead code removed (unsafe to
assert without breaking migration/evidence lineage); no new dependencies; no unrelated refactors.

## 5. Invariants preserved (static + exercised)

Integer-paise accounting, offline-first SQLCipher authority, OS vault, atomic checkout,
exactly-once operation IDs (disposable-PG replay oracle), native RBAC, tenant isolation
(synthetic cross-tenant denials), stock/customer-credit reconciliation at scale,
supplier accounting local-only (**purchasing still excluded from the 4 replication
streams**), historical backup/restore + downgrade refusal (installed Windows scope),
UPI/card amounts held as receivables (GST evidence: digital pending 4,456 paise —
never claimed settled). Neon: deny-by-default, restricted roles, digest-only publisher
credentials, **recovery fence closed, all grants/flags off** — unchanged by the merge
(no migration files conflicted; migration order intact). No auto-merged auth/security
file was taken on trust: §4 diffs + CI suites below are the evidence.

## 6. Merged-tree qualification at `dd8a7f7` (attempt 1 unless stated)

### 6.1 Local (this sandbox, verified here)
`typecheck` ✓ · `lint` ✓ · `typecheck:native` ✓ · `verify:cargo-lock` ✓ ·
full `npm run verify` ✓ (exit 0) · Next production `build` ✓ · desktop `tsc`+Vite
`build` ✓ · desktop `test:split-payments` 68 ✓ · review-bridge/credit/middleware ✓ ·
Python: `test_acceptance_contracts` 109 ✓, full discover **222 OK** ✓ ·
audits: root 0 vulns, desktop 0, mobile 0 high+ ✓ (moderate residuals unchanged).

### 6.2 Hosted CI (metadata verified here; runners executed)
| Gate | Push | PR |
| --- | --- | --- |
| Core CI | [51761429159](https://github.com/uddieee33-blip/Sornio/actions/runs/51761429159) SUCCESS | [51761418616](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418616) SUCCESS |
| Browser (full) | [51761428957](https://github.com/uddieee33-blip/Sornio/actions/runs/51761428957) SUCCESS | [51761418648](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418648) SUCCESS |
| Browser (bounded) | [51761428919](https://github.com/uddieee33-blip/Sornio/actions/runs/51761428919) SUCCESS | — (push-only workflow) |
| Native local-store | [51761428949](https://github.com/uddieee33-blip/Sornio/actions/runs/51761428949) SUCCESS | [51761418628](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418628) SUCCESS |
| Disposable PostgreSQL | — (PR workflow) | [51761418745](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418745) SUCCESS |
| Android review | — | [51761418721](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418721) SUCCESS |
| macOS desktop | — | [51761418692](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418692) SUCCESS |

Browser scope on the merged tree re-exercises R32 entitlement journeys *and* R31
production-denial/step-up paths (unioned verifier, §3) — the R32.3×R31 interaction
coverage the brief required, passing in both events.

### 6.3 Windows installed qualification (runner-reported; §header class)
Push [51761428939](https://github.com/uddieee33-blip/Sornio/actions/runs/51761428939)
**SUCCESS**, PR [51761418703](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418703)
**SUCCESS** (same-tree test-merge §1). All jobs success; 2 path-filtered jobs skipped.
Scope includes genuine 0.3.0→0.4.0 upgrade (upgrade-1…8: vault/OS-store audit,
pre-migration backup, single-instance, downgrade refusal), installed lifecycle +
purchasing audit, nonzero-GST audit, runtime-absent offline install
(`cleanNoWebView2InstallStatus PASS`, firewall-blocked PASS), 10k/50k scale PASS
(schema 27, DB 181,362,688 B both runs; postings/s 69.96 push / 117.19 PR).

Installer identity (**runner-reported, not independently re-hashed**; artifacts
listed, download EOF in sandbox): PR run `Sornio Local Review_0.4.0_x64-setup.exe`,
306,327,956 B, SHA-256 `0882fa514661b90ff67c053b7d512e0d45eb480234052c409ca3c3a98614a5b9`;
push run 306,329,150 B, SHA-256 `14766a8b79b67250dfd22c3a8e04e7455f59abd5bd79ab0e7ad5da1018da03f0`;
each matches its own run's offline-install annotation (cross-job check), both
`sourceCommit dd8a7f7…`, **`NotSigned`, `signingState BLOCKED`, `releaseReady=false`**.
Artifacts: PR 17844566397/17843081370/17842476053/17841633473/17840639276;
push 17846883527/17845263706/17843774709/17843834462/17842074685.

### 6.4 Mobile — infrastructure-incomplete on this tree
PR [51761418604](https://github.com/uddieee33-blip/Sornio/actions/runs/51761418604):
contracts, Android compile, headless acceptance SUCCESS (attempt 1).
`iOS simulator compile` **cancelled without acquiring a runner** (job 160017720838;
annotations: *"not acquired by Runner of type hosted even after multiple attempts"* +
macOS-arm64 capacity notice; ~15 min queue, zero steps); simulator/interactive pairs
skipped (`needs` iOS). One targeted rerun (attempt 2, ~3 h later, same tree) met the
identical fate (queued 12:15→12:31Z, cancelled, no runner). Per brief, no further
reruns: classified **infrastructure-incomplete, not a product/test failure**.
Corroboration: mobile-relevant paths in the merged tree are **byte-identical** to
`cd370a51` (`git diff` empty), where the same workflow achieved 7/8 incl. iOS compile
on attempt 2; and 8/8 at its parent. Simulator evidence, when it exists, still ≠
physical iPhone/iPad.

## 7. Blocked gates (external evidence required; ₹0)

Managed Neon live qualification (sign-in, OTP recovery, provider-side revocation,
owner step-up on live sessions, two real tenants, managed-branch ACL/RLS, TLS
endpoint, installed publisher issuance/rotation/reconnect) — no authorized isolated
staging resource or account holders exist in this environment; disposable-PG passes
above do not substitute. Physical Windows peripherals/scale/keyboard bench; physical
iPhone/iPad; Windows code-signing certificate provisioning. Recovery generation
remains fenced by design (no publication attempted). Vercel safeguard untouched;
no deploy/merge/signing/spend occurred.

## 8. Residual risks

- Mobile iOS/simulator/interactive exact-tree evidence outstanding (§6.4) until a
  macOS runner is acquired on this tree (inputs identical to a 7/8-proven tree — risk
  assessed low, evidence formally incomplete).
- Windows installer identity rests on runner annotations; an offline re-hash of the
  extracted `.exe` vs both manifests remains a founder/bench step before any pilot.
- Locale union relies on disjoint-change verification (done, scripted) — any future
  both-sides edit to the same key needs human translation review.
- 113 pre-existing placeholder mismatches (both parents) merit a separate i18n cleanup
  round; untouched here to avoid scope creep.
- Historical double-maintenance: original stack PRs #231–#239 remain open; if this
  integration is merged, they should be closed as superseded by founder action (not done here).

## 9. Verdicts

- **ENGINEERING REVIEW: CONDITIONAL** — merged tree passes all locally/hostedly
  executable gates (local suites, CI, browser, native Rust, disposable PG, Android,
  macOS desktop, full Windows installed scope both events); conditional on the
  external gates (§7) and infra-incomplete mobile iOS jobs (§6.4).
- **MERGE READINESS: CONDITIONAL** — the candidate is complete and reviewable:
  ancestry-clean single merge, 25 conflicts resolved behaviourally, defects found by
  merged-tree testing fixed and regressed, evidence tied to `dd8a7f7`/tree `bb7710aa`.
  Conditions: founder review/decision; acceptance of the mobile infra gap (or one
  macOS-capacity rerun at merge time); report commit (docs-only) atop candidate noted.
- **PRODUCTION RELEASE: NO-GO** — unsigned installers, no managed-Neon qualification,
  no physical-device evidence, recovery fenced. Hosted/simulator/synthetic passes do
  not change this.

**Recommended next engineering action:** founder review of PR #242; on approval to
proceed, merge #242 (not the old stack), then run the managed-Neon isolated-staging
qualification (§7) as the next milestone before any pilot/signing step.
