# R30 — Delivery record

Branch: `arena/da6fda89-sornio`, cut from `main` @ `6f65549`, tracking
`origin/arena/da6fda89-sornio`.
Round base on this branch: `47c8906` (R29 head, identical tree to
`arena/11e110cf-sornio` / draft PR #231).
Commits in this round: `c32faed`, `cd1dc36`, `8914b95`, `acc0851`, `f870891`,
`f0ae829` (documentation), then **R30.1** qualification: `3b17151` (the
regression-test correction) and `c54a1ee` (findings-register F-17).
Qualified code candidate: **`3b17151`** — every PR-event workflow green (§9).

R30 is a **remediation and documentation round**. It closes defects the R29
record only partially named, and it is the first round that writes a security
dossier. No new product surface, no schema migration, no installer change.

## 1. Continuity with R29

R30 starts from the R29 record and does not re-litigate it:

- `docs/reviews/R29-SKILLS.md` — the five installed skills and what each
  changed. R30 adds no skill and changes no skill output; nothing under `src/`
  imports `.claude/skills/`.
- `docs/reviews/R29-DELIVERY.md` §8.4 — residual workflow-trigger gaps. R30
  does not change workflow **triggers**; it pins every action reference (F-07)
  and adds the mobile dependency audit (F-08). The §8.4 table still applies.
- `docs/reviews/R29-DELIVERY.md` §8.5 — the proposed integration sequence
  (#225 → #226 → #228 → #229 → #230 → #231, closing with #231). R30 continues
  that sequence: it is stacked on the R29 tip and stays off `main`.
- `docs/reviews/R29-DELIVERY.md` §11 — the eleven outstanding gates. R30
  keeps all eleven open and does not claim any of them (§5 below re-states
  the ones R30 touched or re-confirmed).

## 2. What changed, by finding

Every item maps to an entry in `docs/security/findings-register.md`.

| ID | Change | Commit |
| --- | --- | --- |
| F-01 | Schema verifier: comment-aware statement split, `include_str!` resolution; GST now replays in full (10 tables, 373 statements, 221 checks) | `c32faed` |
| F-02 | `recovery-v25-schema.json` fixture + `version == 25` branch + `legacy_v25` restore test; `gst-schema.sql` stamps `user_version = 27` | `c32faed` |
| F-03 | Canonical date validation in `gst_report`, `gst_export_rows`, `days_past_due`; redundant length check dropped; three new tests (`3b17151` corrected one test expectation — F-17) | `c32faed`, `3b17151` |
| F-04 | Five stale `test-*.py` derive cutoffs from `MODULE_VERSION`; `verify-purchasing-protocol.py` reads the ceiling from `lib.rs` | `c32faed` |
| F-05 | `setJwtClaimsLocal` binds `$1`; `verify-replication` guards the parameterised form (165 checks) | `cd1dc36` |
| F-06 | Appearance cookie rewritten through `CookieTransport` from `transportForRequest` in `app/layout.tsx` | `cd1dc36` |
| F-07 | 38 `uses:` references across 7 workflows pinned to commit SHAs | `8914b95` |
| F-08 | Mobile lockfile refreshed; mobile audit added to `ci.yml`; dependabot covers desktop, mobile and both Cargo crates | `8914b95`, `f870891` |
| F-09 | Visible brand → Sornio (README, release-gate title, rollout doc, `.well-known/security.txt`); identifiers kept | `acc0851` |
| F-10 | Stale counts (38 gates, 53 invariants) and SameSite prose corrected | `acc0851` |
| F-11 | Rollback table lists checked (no duplicates, GST tables already present): no change | — |
| F-12 | `docs/security/` dossier written | documentation commit |

## 3. Verification run in this round

All commands run in the R30 sandbox (Linux, Node 22.22.3, Python 3.11.2, no
Rust toolchain — see §6), on the branch tip after the last code commit:

| Suite | Result |
| --- | --- |
| `npm run verify` (38-gate chain) | ✅ exit 0; ends `verify-replication: 165 checks passed` |
| `npm run verify:security` | ✅ `53 invariants hold.` |
| `npm run verify:local-schema` | ✅ `all 221 schema checks passed` (was 214; the 7 extra are the GST append-only guards) |
| `python3 scripts/verify-purchasing-protocol.py` | ✅ `64 checks, 0 failed` (was 1 failure on the frozen v24 string) |
| `node scripts/verify-replication.mjs` | ✅ 165 checks (was 164) |
| `node scripts/verify-windows-release.mjs` | ✅ 47 checks |
| `node scripts/verify-desktop-i18n.mjs` | ✅ 17 checks |
| `node scripts/verify-desktop-copy-contract.mjs` | ✅ 482 / 152 / 27,178 templates |
| `node scripts/verify-render.mjs` | ✅ 18 invariants (inside the chain) |
| `node scripts/verify-appearance.mjs` | ✅ 76 contrast checks |
| `node scripts/verify-auth.mjs`, `verify-pwa.mjs`, `verify-billing.mjs` | ✅ (inside the chain) |
| `python3 scripts/test-*.py` (all 16) | ✅ 16 PASS (was 11 PASS / 5 stale) |
| `npm run typecheck` | ✅ no type errors (tsc 6.0.3); `typecheck:native` ✅ (tsgo 7.0.2) |
| `npm run lint` | ✅ 0 errors, 9 pre-existing warnings |
| `npm run verify:cargo-lock`, `verify:simulator-choice` | ✅ |
| `npm run verify:ios-bundle`, `verify:uitest-target`, `verify:replication-native-https` | ⚠️ fail closed for environmental reasons (no `apps/mobile/node_modules`; no `DATABASE_URL`) — unchanged by R30 (F-15) |
| `npm audit --audit-level=high` (root, desktop) | ✅ clean |
| `npm audit --prefix apps/mobile --package-lock-only --audit-level=high` | ✅ exit 0 (0 high/critical); 22 moderate remain in the jest/minimatch dev chain |
| `rustfmt` round-trip (edition 2021) over the touched `.rs` files | ✅ byte-identical |

## 4. Workflow pin table (F-07)

Every entry was resolved through the GitHub API and confirmed to point at the
same commit the tag resolves to; annotated tags were dereferenced to the commit
SHA, not the tag object.

| Action | Tag | Pinned SHA |
| --- | --- | --- |
| `actions/checkout` | `v4` | `11d5960a326750d5838078e36cf38b85af677262` |
| `actions/setup-node` | `v4` | `49933ea5288caeca8642d1e84afbd3f7d6820020` |
| `actions/upload-artifact` | `v4` | `ea165f8d65b6e75b540449e92b4886f43607fa02` |
| `actions/upload-artifact` | `v7.0.2` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/download-artifact` | `v8` | `9000827ccba6bdab643e8b6fd33ac0654aef8333` |
| `actions/cache` | `v4` | `0057852bfaa89a56745cba8c7296529d2fc39830` |
| `actions/setup-java` | `v6` | `d1374f8ac74474200d16ef8ecee22c7ae7a51880` |
| `android-actions/setup-android` | `v4` | `be39fa834029ff78f1a44aa3bb0819b8fc2bd8fd` |
| `actions/setup-python` | `v7` | `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` |
| `actions/setup-dotnet` | `v6` | `0f4a354dd5547a28c70b7853dbd95d5b67886e73` |
| `gradle/actions/setup-gradle` | `v6` | `e8fca55a592a1b6a1217db26eec54c8faaf5aceb` |

Left untouched on purpose: `ci.yml`'s pre-existing `checkout@3d3c42e5…# v7`
and `setup-node@949feb24…# v7` (already SHA-pinned), and the single local
reusable-workflow call `windows-local.yml:62` (`uses: ./.github/workflows/...`).
After this change no `uses:` line in `.github/workflows/` floats on a tag.

Files touched: `android-review.yml` (6), `mobile.yml` (23),
`r17-native-verify.yml` (1), `refresh-catalogues.yml` (3),
`repair-security-locales.yml` (2), `windows-desktop.yml` (6),
`windows-local.yml` (2) — 38 in total. `verify-windows-release` (47) and
`test-ci-logged-wrappers.py` (49 injection cases) still pass.

## 5. Gates R30 did **not** move

Straight from `R29-DELIVERY.md` §11; R30 neither closes nor re-scopes them:

1. Physical iPad / Safari — still unverified; the review environment is an
   emulation and no WebKit runtime exists here.
2. 125% / 150% Windows display scaling — still needs an interactive logon.
3. Printer / scanner / cash drawer — still no hardware.
4. Durable protected hosting — unchanged; no project or deployment created.
5. Commercial distribution / signing — not authorised.
6. Installer long-term preservation — 7-day artifact retention only.
7. Workflow trigger gaps — `R29-DELIVERY.md` §8.4 unchanged; R30 changed only
   action pins and the dependency job, not triggers.
8. No human usability study.
9. Full finance-report gallery on installed Windows.
10. Installed-Windows resolution/scaling sweep.
11. Installed-Windows expenses UI.

## 6. Honest limits of this round

- **No Rust compile in the R30 sandbox.** The environment has no `cargo` or
  `rustc`, so the edits to `gst.rs`, `purchasing.rs`, `recovery.rs` and the two
  test modules were **not** compiled or executed here. They were checked by a
  rustfmt parser round-trip (edition 2021, byte-identical) and by the Python
  schema replay that exercises the same SQL. The first real compile is the CI
  native jobs (`windows-local.yml`: `cargo test --all-targets --release
  --locked`; Linux CI runs the crate tests as well). If anything fails to
  compile it will fail there, and the `legacy_v25_*` test and the two new
  date tests are the ones to watch.
- **Moderate mobile advisories remain.** 22 moderate entries in the
  jest/minimatch dev-tool chain; `npm audit fix --force` would downgrade expo
  and was not used. No high or critical advisory remains.
- **Pin freshness is manual.** Nothing stops the next workflow edit from
  typing `@v4` again (F-13).
- **The dossier is an internal audit**, not a third-party assessment (§7).
- **The sandbox reset mid-round.** The R30 working tree was re-cloned mid-round
  and the unpushed commits were lost and re-applied (F-16). Since then the
  branch has been pushed to `origin/arena/da6fda89-sornio` commit by commit;
  the commit hashes quoted throughout this record are the hashes now on
  origin.

## 7. What `docs/security/` is and is not

New in R30:

- `docs/security/README.md` — index and how to re-run each gate.
- `docs/security/threat-model.md` — assets, adversaries, boundaries, and an
  explicit "not in the threat model" list.
- `docs/security/posture.md` — control → source → gate table, with the gaps in
  gate coverage stated.
- `docs/security/findings-register.md` — F-01 … F-16 with evidence.

It is **not** a certification, not a penetration test, not a compliance
statement. Every claim in it names a file or a command; where a claim cannot be
proved from the tree, the dossier says so.

## 8. Integration

- Branch: `origin/arena/da6fda89-sornio` → draft PR against `main`, or extend
  the existing stack (#231 is `arena/11e110cf-sornio` → `codex/r28-4-8-qualification`).
- No merge to `main` is proposed or performed from this round.
- Do not rewrite R24–R29 reports; this record is additive.

## 9. R30.1 — native qualification regression correction and exact-candidate evidence

Status: **complete for the qualified code candidate `3b17151`**; `f0ae829` is
recorded as a **historical, failed** candidate and is not re-labelled.

### 9.1 What failed, and where it was confirmed

The first hosted compile of the R30 Rust edits (the R30 sandbox has no
`cargo`/`rustc`, §6) exposed one new test asserting the wrong thing:

- Test: `purchasing::tests::supplier_statement_refuses_an_impossible_due_date`
  (`packages/local-store/src/purchasing_tests.rs:1166:43`), `Result::unwrap()`
  on `Err(InvalidPurchase)` from `find_suppliers("", true)`.
- Root cause (confirmed by reading the code, not assumed): `find_suppliers`
  (purchasing.rs:913) calls `overdue(&tx, &id)` (line 951) → `aging()` →
  `days_past_due()` (line 829). R30 made `days_past_due` validate calendar
  dates via `purchasing::valid_date`, so the listing **correctly** refuses a
  supplier whose ledger holds a `2026-02-31` due date. The production change is
  right; the test's final assertion was wrong.
- Historical hosted failures at `f0ae829`: Native local-store `49526579287`
  (native-review job, step *Native all-target tests (debug)*), Workspace browser
  `49526579263` (browser job, step *Test native billing and inventory in debug
  and release*), macOS desktop `49526579208` (macos job, step *Native tests
  (debug profile)*), Windows local workspace `49526579203` (local-windows job,
  step *Test encrypted storage, Windows vault and restart behavior*, plus the
  downstream *Audit the persisted purchasing state the installed app left
  behind* reported **BLOCKED** because no installed workspace database existed).
  Reported counts: Linux 431 passed / 1 failed / 9 ignored; Windows 434/1/9;
  macOS 433/1/9. The `legacy_v25_*` restore test and the two GST date tests
  passed on Linux and Windows.

### 9.2 The correction (`3b17151`)

`supplier_reads_refuse_an_impossible_due_date_without_touching_the_row`:

1. **Clean-state proof first** — `find_suppliers("", true)` returns one
   supplier and `supplier_statement("s1", 0, None)` returns an empty ledger
   *before* the malformed row exists.
2. **Both aging read paths refuse the impossible date** — after inserting the
   `2026-02-31` entry directly, `supplier_statement` and `find_suppliers` both
   return `Err(StoreError::InvalidPurchase)`.
3. **Read-only non-mutation proof** — a `SELECT due_on, amount_paise` before and
   after the refused reads is identical (`("2026-02-31", 1000)`), and
   `SELECT count(*) FROM local_supplier_entries` is still `1`. Nothing was
   normalised, rewritten or deleted.
4. **No production code changed** — `git diff f0ae829..3b17151` touches only
   `packages/local-store/src/purchasing_tests.rs`. `cargo fmt --check` passes
   (the test was formatted with the same rustfmt, edition 2021).

### 9.3 Exact-candidate workflow evidence (`3b17151`)

All eight pull-request workflows ran against `3b17151` and succeeded:

| Workflow | Run | Event | Result | Key steps / evidence |
| --- | --- | --- | --- | --- |
| Native local-store verification | `49530319294` | pull_request | ✅ success | `Native all-target tests (debug)`; `Native all-target tests (release)`; formatting check; artifact `r17-native-test-logs` sha256:`ae3e59be4f48007f81f30279d7e3c0bc130d097add0429c0dd602f1402af43e9` |
| Workspace browser review | `49530319285` | pull_request | ✅ success | `Test native billing and inventory in debug and release`; `Verify synthetic native scale and damaged-return recovery`; artifact `Sornio-workspace-review` sha256:`29c046fa389262683eb7ce491652840b27491e72b16d2fe07ff625f63c7b68d2` |
| macOS desktop workspace | `49530319269` | pull_request | ✅ success | `Native tests (debug profile)`; `Native tests (release profile)`; unsigned bundle built; artifacts `Sornio-macOS-unsigned-app` sha256:`e494872342196547de2fe333c8a5e395a3bc02e842bcdf1f54cd11222e1bd966`, `Sornio-Phase22-macOS-installed` sha256:`677963c98ef22f33c9bcddbc90b6b8ad8de46906a615cc0c6ea5fc3908495818` |
| Windows local workspace | `49530319465` | pull_request | ✅ success | `local-windows` incl. `Test encrypted storage, Windows vault and restart behavior`, `Test encrypted storage in the debug profile`, **`Audit the persisted purchasing state the installed app left behind`** (previously BLOCKED); `Phase 23 upgrade (0.3.0 -> 0.4.0), offline install & 10k/50k scale` incl. genuine 0.3.0→0.4.0 in-place upgrade, offline install, 10k-product/50k-invoice scale; `Installed nonzero GST and persisted financial audit` (.NET) — all ✅. Artifacts: `Sornio-Phase23-Evidence` sha256:`30ae4b0d7af929eaa4d25c9964d7fe241d56e1e21a317285df8186f6dbd3a661`, `Sornio-Installed-GST-Evidence` sha256:`7874c0a1de671f708ba5fb007efbccc490c057a14a1efd57613d525750f7a41d`, `Sornio-Local-Workspace-Review` sha256:`5ded1cdbe1854efa4afcc95e3f035cc2ff0c6e1451ae768dbc9dcf80c48258fd`, `Sornio-Local-Native-Captures` sha256:`5cf8a4c0b158cc551015eca06c928019d3b2b22da5fe3482dd6530ce7299e453`, `Sornio-GST-Unqualified-Installer-Input` sha256:`30f6f1a614b334c66129dbc02d65a5aa0430ce05f23d51ba5856dc6a20748445` |
| CI (lint, types, build, SQLCipher, audit) | `49530319261` | pull_request | ✅ success | `Historical SQLCipher compatibility (4.6.1 to 4.20.0)`; `Dependency audit` incl. the new `Audit mobile companion dependencies including build tooling`; artifact `Sornio-historical-sqlcipher-fixture` sha256:`04d8c5f4e703e7e2f416874c10ffeb08f2d72ec453236fd1be1de80cf216a637` |
| Replication PostgreSQL | `49530319321` | pull_request | ✅ success | Real PostgreSQL concurrency; native SQLCipher envelopes over TLS into PostgreSQL |
| Mobile companion | `49530319342` | pull_request | ✅ success | Contracts, types, security; Android debug; iOS simulator compile; headless runtime; iPhone & iPad interactive + simulator acceptance. Artifacts incl. `Sornio-iPhone-UI-Acceptance` sha256:`6c93aa0e412c86c204649fcc9c6885e12425a30be3ee716c6484ea313c22c004`, `Sornio-iPad-UI-Acceptance` sha256:`2387081051c2bb00b18e65f6a1103982d10b6dda0eca8b0cda3af01a856cad3a` |
| Android review package | `49530319262` | pull_request | ✅ success | Contract tests; navigation boundary |

Push-event runs on the same SHA: CI `49530310929` ✅, Native local-store
`49530310936` ✅, Workspace browser `49530311019` ✅. The push-event Windows run
`49530310946` was still running when this record was finalised; the identical
SHA's PR run `49530319465` is green and is what §9.3 relies on.

Documentation-only follow-up `c54a1ee` (findings register F-17; one file,
`docs/security/findings-register.md`): CI `49536039562`, Replication
`49536039557`, Android `49536039820`, Native local-store `49536039574`,
Workspace browser `49536039662`, macOS `49536039632`, Mobile companion
`49536039586` all ✅; Windows `49536039687` was queued behind the `3b17151` run
at the time of writing. `git diff 3b17151 c54a1ee` is a single documentation line (the F-17 row in
`docs/security/findings-register.md`); no gate reads that file.

### 9.3a Branch head vs qualified candidate (R29 convention)

The green workflows are at **`3b17151`**, the code candidate. Every later head
in R30.1 has added only documentation: `f0ae829` → `3b17151` is the single test
file `packages/local-store/src/purchasing_tests.rs`; `3b17151` → `c54a1ee` is
one line of `docs/security/findings-register.md`; later commits touch only
`docs/reviews/R30-DELIVERY.md` and `docs/security/{posture,findings-
register}.md`. **No `src/`, `packages/`, `apps/`, `.github/workflows/` or
`supabase/` path differs** between `3b17151` and the branch head, so the
product code the qualification covers is unchanged. Before relying on this
record, re-run `git diff --name-only 3b17151..HEAD` and confirm it is
documentation only.

### 9.3b Docs-only follow-up heads

Documentation commits made after `3b17151` (`c54a1ee`, `521b5f8`, `f2a9e8a`,
`20663d4`) each trigger their own PR workflow set, because `pull_request` path
filters match the whole PR diff against its base rather than the last commit.
The `3b17151` runs in §9.3 remain the exact-candidate evidence; the
documentation-head runs are supplementary. As of finalisation the `20663d4` set
was in progress (Replication PostgreSQL `49554221472` already passed), and the
`c54a1ee`/`f2a9e8a`/`521b5f8` sets were being superseded by the newer head.
This is not claimed as a failure or a pass for the docs heads; it is recorded
so a reader knows which runs to trust for the code.

### 9.4 Successful result comparison (historical vs new)

| Check | `f0ae829` (historical) | `3b17151` (new evidence) |
| --- | --- | --- |
| Linux native all-target debug/release | ❌ 1 failed (`431/1/9`) | ✅ pass |
| Windows native debug/release + vault | ❌ 1 failed (`434/1/9`) | ✅ pass |
| macOS native debug/release | ❌ 1 failed (`433/1/9`) | ✅ pass |
| Windows persisted purchasing audit | ⚠️ BLOCKED downstream | ✅ pass |
| Workspace browser review | ❌ | ✅ |
| Phase 23 upgrade / offline install / 10k-50k scale | not reached | ✅ |
| Installed nonzero GST + financial audit | not reached | ✅ |
| `legacy_v25` restore + GST date tests | ✅ on Linux/Windows | ✅ |

### 9.5 Workflow trigger gaps

Re-checked for this candidate: all eight workflows ran on the pull request
because they match base `arena/11e110cf-sornio` (PR #231's head) and the
push-event pattern `arena/*`. `r17-native-verify.yml` (Native local-store)
additionally runs on push. No trigger was changed in R30.1; the §8.4 gap table
remains as recorded, and `windows-desktop.yml` / `macos-desktop.yml` installed
acceptance that needs a signed or interactive session is still a blocked runner
note, not a silent pass.

### 9.6 What R30.1 did not do

- No merge to `main`; no commercial distribution.
- No frontend redesign; no new feature; no migration.
- No speculative workspace-recovery logic for the Windows BLOCKED audit — it
  cleared by itself once the native compile passed; nothing was added for it.
- The 22 moderate mobile dev-tool advisories and the F-13 gate-coverage gaps
  from R30 remain open as recorded.

### 9.7 Release readiness

**releaseReady = false.** R30.1 clears the native qualification blocker and
provides exact-candidate evidence on Linux, macOS and Windows, but the eleven
outstanding gates of §5 (physical iPad/Safari, 125–150% Windows scaling,
printer/scanner/cash drawer, durable protected hosting, commercial distribution
and signing, installer retention, workflow trigger gaps, human usability study,
installed-Windows finance-report gallery, installed-Windows resolution sweep,
installed-Windows expenses UI) are unchanged and open, and no external
penetration test has been performed (§7).

## 10. Highest-priority unaddressed backend security controls (next round)

These are the controls from the release gate (`docs/security-release-gate.md`)
and the R30 review that remain **unimplemented or unverified** after R30.1.
Each is listed with the evidence that it is missing today. Nothing here was
started in R30.1.

1. **Cloud audit-trail integrity and actor binding (highest).**
   `supabase/schema.sql:333-337` gives every business member `SELECT` and
   `INSERT` on `audit_logs` with only a business-membership check — no role
   check and no binding of `actor_user_id` to `auth.uid()`. A cashier or
   auditor can therefore insert an audit row that names another user as the
   actor through PostgREST, and there is no hash chain or immutability trigger
   on the cloud table (the local `lib/security/audit.ts` chain has no cloud
   equivalent). Separately `app/api/team/route.ts:118-131` writes audit notes
   best-effort and swallows failures, so an invite/role change can commit with
   no audit record. Next round: a forward migration that restricts `INSERT` to
   owner/manager (or a `SECURITY DEFINER` function that stamps the actor),
   adds `BEFORE UPDATE/DELETE` immutability triggers, and makes the
   security-relevant writes transactional with the action; plus a
   `verify:replication`/database gate covering it.

2. **Step-up (fresh re-authentication) for sensitive operations.**
   The release gate requires fresh owner confirmation for bank/UPI
   destinations, tax identity, invitations, plan activation and destructive
   operations. There is no re-auth step anywhere: no `aal2`/MFA/recent-auth
   check exists in `app/api/team/route.ts`, `app/api/profile/route.ts`,
   `app/api/subscription/route.ts` or `app/api/platform/keys/route.ts` — they
   authorise on session role alone. Next round: a shared `requireRecentAuth()`
   helper (Supabase `amr`/`aal` or a signed short-lived confirmation cookie)
   applied to those four mutation families, with tests.

3. **Platform key issuance is un-logged and single-factor.**
   `app/api/platform/keys/route.ts` issues plan activation keys gated only by
   `DUKAANOS_PLATFORM_ADMIN_IDS` (`lib/plans/platform-server.ts:4-7`) and
   writes **no** `audit_logs` record (no audit call in that file). Next round:
   record every issuance/revocation on an append-only platform audit trail,
   require step-up (#2), and alert on issuance outside business hours.

4. **Server-side security alerting.** The release gate asks for alerts on
   repeated failed authentication, owner privilege changes and unusual
   financial mutations. Today the only monitor is client-side
   (`lib/security/monitor.ts`) and rate-limit strikes live in process memory
   (`lib/security/rate-limit.ts:32,218`). Next round: derive server-side alerts
   from `audit_logs` + `auth.audit_log_entries` with thresholds, and a durable
   store for the limiter (`RateLimitStore` is the seam).

5. **Gate coverage for the new surface (F-13 carry-over).** Add invariants so
   the next round cannot drift: `security.txt` brand line, a pinned-`uses:`
   check for workflows, an appearance-cookie-transport assertion, README count
   parity, and an `audit_logs` RLS/immutability assertion.

6. **Repository settings (not code).** `main` branch protection and required
   checks from the release gate P0 are GitHub settings, not files; they were
   not changed in R30 or R30.1 and remain an owner action.
