# F04 — F03 + R34.8 integration qualification

- **Date:** 2026-12-26 (UTC)
- **Repository:** `uddieee33-blip/Sornio`
- **Review branch:** `arena/b53ab7c0-sornio` (the only branch this session was authorized to use)
- **Base:** `main` @ `31e7103e4ca7185927ced907631ed80013afdcef`
- **Integration commit:** `ce676ee83fbbf92019887a7e72d22a7e22a981cc`
- **Merged tree:** `0c58a3fc6d87a3a67748ad17b57453f3e426f8ff`
- **Draft pull request:** [#266](https://github.com/uddieee33-blip/Sornio/pull/266)
- **Evidence:** [`candidate-identity.json`](../../artifacts/f04-review/candidate-identity.json), [`verification-summary.json`](../../artifacts/f04-review/verification-summary.json), [`ci-evidence.json`](../../artifacts/f04-review/ci-evidence.json)

## Verdict

**Production remains NO-GO.**

**Combined-candidate CI qualification: PASS — qualified for independent review, not
release-approved.** All 7 GitHub workflow runs (13 executed jobs) created for the exact
published integration commit `ce676ee8` succeeded, including the only real-PostgreSQL-16-server,
native-Rust, Windows installed-app and Chromium evidence for this candidate (§8).

The F03 + R34.8 integration candidate is published as a reviewable draft with a true
two-parent merge whose merged tree is byte-identical to the recorded original candidate
tree. Local qualification on the combined tree was green for every gate this sandbox can
execute; the gaps it cannot execute (real PostgreSQL server, native Rust, browser) are covered
by the CI jobs above, not inferred from local substitutes.

Nothing here is a release approval, a staging result, or a substitute for the gates in §9.
Cash-plus-credit split payment is **implemented in the native store and the desktop checkout**
(since `94c5cfc6`), and is not part of this integration; its remaining gates are physical
device acceptance and hosted parity, not implementation. See
[`F04-INVARIANTS-REVIEW-2026-12-26.md`](F04-INVARIANTS-REVIEW-2026-12-26.md).

## 1. Session state verified before any edit

| Check | Result |
| --- | --- |
| Authorized branch | `arena/b53ab7c0-sornio`, status `active`, branched from `31e7103e` |
| HEAD at start | `31e7103e4ca7185927ced907631ed80013afdcef` |
| Working tree at start | clean — no modified, staged or untracked files |
| Remotes | `origin` → `uddieee33-blip/Sornio` |
| Repository instructions | `AGENTS.md` (Next.js agent rules) and `CLAUDE.md` → `@AGENTS.md` read before editing |
| Other work preserved | PR #265, its branch `arena/f14ab259-sornio`, and every other `arena/*` branch untouched; the previous session's sandbox was never accessed or modified |

The checkout was **shallow** (grafted at the base commit), which silently produced wrong
ancestry answers: `git merge-base` claimed R34.8 shared no history with `main`. The history
was deepened (`git fetch --unshallow`, full history, `git fsck` clean) before any conclusion
was drawn. Every ancestry statement below is from the full history.

## 2. Recovery audit of the original candidate

The original F04 candidate was `57514e3494828afc68e9b70cf8bb297aa7750105` with recorded tree
prefix `0c58a3fc`. It is **not recoverable in this session**:

| Attempt | Result |
| --- | --- |
| Local object lookup | `git cat-file` — "could not get object info"; tree `0c58a3fc` unknown |
| Fetch the candidate from `origin` | refused: `upload-pack: not our ref 57514e34…` — never published |
| Portable Git bundle | The only bundle in the repository is `artifacts/r28-4-1-recovery/Sornio-R28.4.1.bundle`. It verifies as intact but contains only `arena/5e7bcffe-sornio` (`970d383e`) and `origin/pr/226` (`18c41cd4`) and **none** of `1dae2a86`, `9572279b`, `57514e34` |
| Recovery archive | `Sornio-R28.4.1-recovery.zip` holds only that same R28.4.1 bundle plus `README.txt` — no F04 content |
| Filesystem search | no `*F04*` file anywhere; no `docs/reviews/F04-*` or `artifacts/f04-review` in any ref |

**Therefore the four review files were regenerated, not restored.** No file in this
deliverable is presented as the original session's evidence. The original session's dirty
workspace was not touched.

Both published parents *were* fetched fresh in this session and passed integrity checks
(`git fsck --connectivity-only` exit 0, single-parent commits, expected trees).

## 3. Reconstruction method and content equivalence

R34.8 diverges from `main` at `877a3c9d` (before main's PR #242 merge), while F03 sits directly
on main's tip. Their integration is a genuine two-parent merge, which was created here as:

```
ce676ee8  F04: integrate F03 counter integrity with R34.8 tenant index + Neon staging validator
parents   1dae2a86 (F03)   9572279b (R34.8)
merge base 877a3c9d
tree      0c58a3fc6d87a3a67748ad17b57453f3e426f8ff
conflicts none
```

**The merged tree matches the recorded original candidate prefix `0c58a3fc` exactly.** That is
a strong, checkable content-equivalence claim: the reconstruction carries the same bytes the
original candidate carried. It is **not** a claim of commit identity — the original commit
object, message and timestamps were never published, so the SHA necessarily differs and is
reported transparently as a new SHA (`ce676ee8`).

Both lineages survive in the merged tree: F03's operation-ID/store/accounting work and R34.8's
staging-config validator, migration `0010` and evidence docs are all present (checked file by
file in `candidate-identity.json`).

## 4. Skills: what was audited, what was actually used

`AGENTS.md` and the installed skill tree were re-read before editing.

| Skill | License / provenance | Used in F04? |
| --- | --- | --- |
| `frontend-design` | Apache-2.0, `LICENSE.txt` present | **No** — no UI work in this session |
| `react-best-practices` | MIT declared upstream only; the pinned tree carries no standalone notice — **excluded** since F02 | **No** — remains excluded from reliance |
| `ui-ux-pro-max` | MIT, `LICENSE` present | **No** — helper scripts not executed |
| `web-design-guidelines` | MIT, `LICENSE` present | **No** — no design audit performed |
| `webapp-testing` | Apache-2.0, `LICENSE.txt` present | **Not usable here** — it drives Playwright, and no Chromium can be installed in this sandbox |

**No new skill was installed.** This task is integration, audit and evidence — not product
development — so no trusted engineering/Git/security/Rust/PostgreSQL/testing skill was missing.
Zero cost, zero new dependencies, zero licensing change. The `react-best-practices` license gap
recorded in F02 stays open and is not resolved by this review.

## 5. Financial and security invariant review

Reviewed as invariants over the merged tree; **no functionality was added or changed** by this
review.

| Invariant | Where enforced (merged tree) | Evidence |
| --- | --- | --- |
| Exact-paise arithmetic (no float drift, no silent rounding) | `lib/accounting.ts` `exactAmountPaise` via `parseFixedDecimal`; `lib/store.tsx` `sameExactMoney`; `postSale` fixed-decimal lines | accounting 64/64, money 12/12, reliability 33/33 (sub-paise refusal, ₹100.005 vs ₹100 refused with balance unchanged) |
| Operation IDs are caller-stable and validated | `lib/store.tsx` `operationKey` (non-empty, ≤160 chars, no whitespace), `operationExists` | reliability scenarios: exact retry after connectivity loss, altered retry refused |
| Replay safety (idempotent retry, conflicting payload refused) | `lib/accounting-posting.ts` `postSale` replay branch: `sourceLines` snapshot + description + account + amount + tax must all match; custom lines cannot replay by total alone | accounting "idempotent operation replay preserves single stock deduction… while rejecting altered payloads"; reliability "custom replay survives blank product ID normalization", "legacy custom sales cannot be replayed by total alone" |
| RBAC | `lib/security/rbac.ts` (cashier no longer holds `customers.manage`); `customerWriteAllowed` gates indirect creation through sale/invoice | security 65 invariants; team guards suite |
| Offline sales / offline digital commands | `offlineCollectionError` respected unless an operation already exists (exact replay permitted offline, first attempt refused) | reliability; store-edge scenarios |
| Customer credit | credit/other methods require an account; unknown customer IDs refused; ambiguous names refused; phone-only unknown invoice refused instead of inventing a walk-in | reliability; billing 25/25 |
| Tenant isolation | `currentBusinessId`, `invoiceInCurrentBusiness`, `paymentRecordInCurrentBusiness` select only local/current-business invoices and payments; foreign payments cannot settle a local bill | reliability "foreign payment alone leaves the local invoice fully due", "foreign invoices not allocated/settled" |
| Auth recovery | reset sends a code and never mints a session; password route clears session/step-up/plan cookies on success; one answer for every reset outcome | auth 67/67 |
| Hosted fail-closed controls | `lib/neon/hosted.ts` validates config through one validator and throws `NeonGatewayUnavailable` unless every `severity: 'error'` check passes; writes/enrollment/team flags default off | neon 40/40; served build `/api/health` returns `{ok:false}` with no hosted env; staging preflight fails closed |
| Tenant index (R34.8) | `neon/migrations/0010_customer_tenant_lookup_index.sql` — additive, idempotent (`CREATE INDEX IF NOT EXISTS`); no table/column/policy/grant changes | reviewed by reading; **not executed** (no migration execution this session) |

Two scope notes carried forward, unchanged by this review:

- The sync client's customer-profile filtering for cashiers is **payload reduction only**; the
  hosted route and bound SQL remain authoritative.
- Migration `0010` was **not applied** anywhere. R34.8's measured 6.11 ms → 0.24 ms improvement
  is that milestone's own disposable-PostgreSQL evidence, not re-measured here.

## 6. Combined-tree verification

Full detail and counts: `verification-summary.json`. Headline results on
`ce676ee8` / tree `0c58a3fc`:

| Gate | Result |
| --- | --- |
| `npm ci` | exit 0 (447 packages, no lockfile drift) |
| `npm run typecheck` (TS 6.0.3) | exit 0, no type errors |
| `npm run typecheck:native` (tsgo 7.0.2) | exit 0, no type errors |
| `npm run lint` | exit 0, **0 errors**, 1 pre-existing unused-disable warning (`lib/store.tsx:1427`) |
| `npm run verify` | exit 0, **34 chained suites** |
| accounting / billing / inventory / reliability | 64 / 25 / 9 groups / 33 scenarios |
| security / auth / team / recovery | 65 invariants / 67 / guarded / 18 invariants |
| replication (PGlite) / neon | 245 checks / 40 tests |
| i18n | 22 catalogues × 2739 phrases |
| `npm run build` | exit 0, compiled in 25.4 s, all routes emitted |
| Served-build HTTP smoke | `/` 200; `/api/health` 200 `{ok:false}`; 13 protected routes 307 → `/auth?next=…`; no error markers |
| `verify:cargo-lock` | 24 declared deps present (manifest/lockfile only) |
| Windows signing manifest contract | 3 tests OK |
| `verify:neon:staging-config` | exit 1 **expected** — fail-closed with no Neon env; no environment was created to force a pass |

Environment caveat, stated plainly: every local suite ran on **Node 22.22.3** while the
repository declares `node 24.x` and CI pins 24. `npm ci` warned `EBADENGINE` and succeeded; no
test was skipped or modified. CI on Node 24 is the authoritative engine check.

## 7. Hygiene and publication audit

The staged delta against `main` was audited before publication.

- **No credentials.** Added-line scan for API keys, tokens, private keys, connection strings and
  password material returned only documentation/comment prose (e.g. "no session secret is
  included"). No `.env` file is tracked; no secret value appears in any deliverable.
- **No private customer data.** No real phone numbers, personal email addresses or customer
  records in the delta; all fixtures are invented (`local_f03`).
- **Binaries.** The 21 PNGs in the delta are review screenshots from the **already-published
  F03 parent** (`artifacts/f01-review`, `artifacts/f02-review`). **F04 introduces no binary.**
- **Generated artifacts.** No `node_modules`, `.next`, `dist`, `target` or build output is
  tracked; the four F04 deliverables are three text JSON files and one Markdown report.
- **Only source required by the integration is published** — the merge itself plus the four
  review deliverables. No speculative functionality change rides along.

## 8. GitHub CI evidence at the published commit

All seven workflow runs created for `ce676ee8` completed **successfully** — 13 executed jobs, 0
failed, 0 cancelled, 2 conditionally skipped jobs and 1 conditionally skipped step (nothing
skipped is counted as a pass).

| Workflow | Event | Run | Outcome |
| --- | --- | --- | --- |
| CI | pull_request | [51930297722](https://github.com/uddieee33-blip/Sornio/actions/runs/51930297722) | success — Lint/types/build, Dependency audit, Historical SQLCipher (native Rust) |
| CI | push | [51930287797](https://github.com/uddieee33-blip/Sornio/actions/runs/51930287797) | success |
| Replication PostgreSQL | pull_request | [51930297705](https://github.com/uddieee33-blip/Sornio/actions/runs/51930297705) | success — **real PostgreSQL 16 server**, 09:47:34 → 09:50:28 |
| Workspace browser review | pull_request | [51930297805](https://github.com/uddieee33-blip/Sornio/actions/runs/51930297805) | success — Chromium |
| Workspace browser review | push | [51930287796](https://github.com/uddieee33-blip/Sornio/actions/runs/51930287796) | success |
| Windows local workspace | pull_request | [51930297736](https://github.com/uddieee33-blip/Sornio/actions/runs/51930297736) | success — 96/96 steps, incl. installer, vault/restart, GST audit, 0.3.0→0.4.0 upgrade and 10k/50k scale |
| Windows local workspace | push | [51930287754](https://github.com/uddieee33-blip/Sornio/actions/runs/51930287754) | success (longest run, 09:47 → 12:28) |

Conditionally **skipped** (recorded as skips, not passes): "Verified R28.4.6 candidate source
recovery bundle" and "Bounded Phase 23 legacy retail diagnostic only" (both Windows runs), and
the step "Upload the rustfmt result" (rustfmt passed, so the upload step did not run).

Workflows that did **not** trigger because their path filters were untouched — Mobile companion,
Android review package, macOS desktop workspace, Native lockfile refresh and the dispatch-only
diagnostics — are absences, not approvals.

Policy and capacity: the repository ruleset (`Uddieee`, id 24486631) enforces only deletion and
non-fast-forward protection and defines **no required status checks**, so no check was blocked by
policy; `GET /branches/main/protection` returned 403 to this token and could not be read. Every
run obtained a GitHub-hosted standard runner — no queueing or capacity blocker, no rerun, **no
billing enabled**, free allowance only.

Interpretation:

- `CI` (lint, types, full `verify`, Windows signing contract, build) and the dependency-audit
  job qualify the combined tree on Node 24.
- `Replication PostgreSQL` is the **only** real-PostgreSQL-server evidence for this candidate —
  it provisions `postgres:16` and runs the concurrency script that is blocked in this sandbox.
- `Workspace browser review` is the **only** Chromium evidence.
- `Windows local workspace` and any native jobs are CI-only, native-Rust evidence.
- Any job that is queued, skipped, cancelled or failing is recorded as such and **not** counted
  as a pass. Where CI capacity was exhausted, the blocker is stated instead of enabling billing.

Evidence-file integrity (SHA-256, as committed):

| File | SHA-256 |
| --- | --- |
| `artifacts/f04-review/candidate-identity.json` | `620680139f6bf375ef36239ae978b133981bb427c26b97d09af551734669e6ce` |
| `artifacts/f04-review/verification-summary.json` | `52d6a3d5ae7f6b130c069723eb03e23ca4e8b80ab717de9de99e49fa90c6c760` |
| `artifacts/f04-review/ci-evidence.json` | `7f74fe79c85a473eca973842265a114571940ca33ecf9c6f0b56981f0472e0be` |

## 9. Remaining release gates

1. **Real PostgreSQL server qualification** of the combined tree (§8) must be green — the local
   PGlite result is not a substitute.
2. **Native Rust and installed-app qualification** (desktop local-store, Tauri shell, Windows
   workspace) — not executed in this sandbox, no Rust toolchain available.
3. **Browser acceptance on the combined tree** — blocked locally, CI-only here.
4. **Hosted/staging qualification**: no Neon configuration was changed, no migration executed,
   no provider grant issued, no hosted cashier write exercised. The `session.token` presence
   assumption recorded in the R34 lineage remains unresolved against a live provider.
5. **Physical-device, encrypted-vault, assistive-technology, human-visual and linguistic**
   qualification — not performed.
6. **Cash-plus-credit split payment** — already implemented natively and covered by native
   tests (see the invariants review). What remains is **not** implementation: physical Windows
   device acceptance with printer/scanner, and web/hosted parity, which the web console does not
   provide today (`recordSale` still takes a single tender).
7. **Independent review and merge decision** — this is a draft PR; nothing was merged.

## 10. Boundaries observed

₹0 additional expenditure; no billing enabled. No live Neon configuration change, no migration
execution, no provider grants, no credentials created or stored, no production deployment, no
recovery publication, no force-push, no merge to `main`, and no alteration of PR #265.
