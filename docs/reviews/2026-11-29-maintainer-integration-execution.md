# SORNIO — PR #204 MAINTAINER INTEGRATION — EXECUTION REPORT

Date: 2026-11-29 (UTC). Repository: `uddieee33-blip/Sornio` (public, default branch `main`).
Authorization: the maintainer's explicit instruction for this task authorized the push of the
verified integration commit to `origin/arena/7a055bf0-sornio` only (PR #204). Nothing else was
authorized or mutated. PR #203 untouched. `main` untouched. No release, no deploy, no merge of
any pull request.

**Verdict: A — INTEGRATION COMPLETE, ALL REQUIRED CI GREEN** (all required checks on the
integrated head `743dedd` pass; see §10 for the exact scope of "required" and §12 for the
residual items that A does NOT cover).

## 1. Starting refs and SHAs (authoritative baseline — all re-verified before any mutation)

| Ref | Expected | Verified at start |
|---|---|---|
| `origin/main` | `1cc5c79…` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` ✓ |
| PR #204 branch `origin/arena/7a055bf0-sornio` | `5848b34…` | `5848b348703d59c35bfcb06848d20053c4c350b6` ✓ |
| PR #204 state | OPEN, draft, base `main` | OPEN, draft, base `main`, head == expected ✓ |
| Remediation branch `origin/arena/ba287d8e-sornio` | `47bcaec…` (expected moved tip after the evidence commit) | `47bcaecb9fb663c9bf64f7f1c3ebfde68394c4f7` ✓ |
| Rehearsed integration | `2b7ae63fc658660d8a7ccc031d24303cb10e1a39` | existed at execution start; deleted with its local worktree/branch after the authorized push (its tree is a strict subset of `743dedd`'s — diff = one docs file) |
| PR #203 branch `origin/arena/475a4866-sornio` | unchanged | `a3c8b18f2b8c304f5e57a880d65582e4a580f44a`, OPEN, draft ✓ |

No authoritative ref had moved unexpectedly; the remediation tip had moved since the rehearsal
only by the docs commit described in the prior report (`47bcaec`, added
`docs/reviews/2026-11-29-canonical-security-integration.md`).

## 2. Exact merge command and environment

Isolated disposable worktree on a new local branch, clean checkout of the PR head:

```
git worktree add -b integrator/pr204-merge-2026-11-29 /tmp/pr204-integration origin/arena/7a055bf0-sornio
cd /tmp/pr204-integration            # HEAD = 5848b34…
git merge --no-ff origin/arena/ba287d8e-sornio \
  -m "merge(native): integrate RUSTSEC-2026-0459/-0592/-0594 SQLCipher remediation …"
```

## 3. Conflict resolution evidence

Single conflict, exactly as rehearsed — `scripts/verify-native-sqlite.mjs`, **add/add, content
byte-identical, executable-bit only**:

- stage 2 (ours, canonical `5848b34`): mode `100644`, blob `355100230d32f6a6b0a05c39b78ad6ccd287353c`
- stage 3 (theirs, remediation `47bcaec`): mode `100755`, blob `355100230d32f6a6b0a05c39b78ad6ccd287353c`
- identical md5 `89393408f9de13106282cc0f85dc52f8`
- resolution: `chmod 644` (keep byte-identical content, keep canonical mode `100644`, matching
  every other `scripts/*.mjs` in the PR and the mode the canonical branch committed).
  The script's contents were not modified in any way. Re-verified after resolution:
  `git rev-parse HEAD:scripts/verify-native-sqlite.mjs` == `355100230d…`, mode `100644`,
  `git ls-files -u` empty.

No other conflicts. All workflow files remain canonical (`.github/workflows/` — 0-line diff vs
canonical). Cargo manifests/lockfiles match the remediation evidence exactly:

- `packages/local-store/Cargo.toml`, `packages/local-store/Cargo.lock`,
  `apps/desktop/src-tauri/Cargo.lock` — 0-line diff vs `origin/arena/ba287d8e-sornio`
  (byte-identical to the CI-audited, battery-tested remediation graph).
- Merged tree vs canonical: only the remediation-scope files (5 paths) changed.
- Merged tree vs remediation: only the canonical-scope files (215 paths).
- `git status` clean; merge-base of the merged tree with `origin/main` is `1cc5c79…`.

## 4. Resulting commit and parent SHAs

- Integration commit: **`743dedd115cda806979d3025ef4bf77ece43c20e`**
- Parents (verified): `^1 = 5848b348703d59c35bfcb06848d20053c4c350b6` (canonical PR #204 head),
  `^2 = 47bcaecb9fb663c9bf64f7f1c3ebfde68394c4f7` (remediation head)
- `git diff 2b7ae63..743dedd` = exactly `A docs/reviews/2026-11-29-canonical-security-integration.md`
  — i.e. the rehearsed tree plus the one docs commit on the remediation branch. No material
  difference from the rehearsal; nothing unexpected merged.

## 5. Push confirmation (authorized)

```
git rev-parse HEAD                      # 743dedd115cda806979d3025ef4bf77ece43c20e
git merge-base --is-ancestor origin/arena/7a055bf0-sornio HEAD   # fast-forward, yes
git push origin HEAD:refs/heads/arena/7a055bf0-sornio
#   5848b34..743dedd  HEAD -> arena/7a055bf0-sornio   (exit 0, non-forced)
```

Re-verified afterwards via the API and `git ls-remote`: PR #204 head is now `743dedd…`, state
OPEN, **still draft**, base `main`. PR #203 untouched (`a3c8b18…`, OPEN draft). `main` untouched
(`1cc5c79…`). The disposable worktree and its local branch were removed afterwards
(`git worktree remove --force`, `git branch -D integrator/pr204-merge-2026-11-29`); the SHA
remains on the remote as the PR head.

## 6. Actual post-push CI runs (all on `743dedd…`)

PR #204 check rollup after synchronize (queried 2026-11-29 ~09:05–09:35Z):

| Check | Workflow / run | Job id | Result |
|---|---|---|---|
| Lint, types, build | CI / `46244766501` | `141289295392` | **PASS** (1m59s) |
| Dependency audit | CI / `46244766501` | `141289295515` | **PASS** (4m31s) — step 9 "Audit native lockfiles" and step 10 "Verify the SQLite that will actually be compiled" both **success** |
| Real PostgreSQL concurrency | Replication PostgreSQL / `46244766498` | `141289295208` | **PASS** (1m44s) |
| browser | Workspace browser review / `46244766513` | `141289295204` | **PASS** (13m15s) — incl. `cargo fmt --check` local-store+src-tauri (6/6), native billing+inventory debug+release tests (7/7), crash fixture (8/8), scale verification (9/9) |
| local-windows | Windows local workspace / `46244766485` | `141289295237` | **PASS** (35m49s) — release-profile encrypted-storage tests (10/10), debug-profile encrypted-storage tests (11/11), independent NSIS installer build (12/12), Windows artifact evidence contract (16/16), scale + damaged-return recovery (18/18), installer preflight (20/20), installed-offline-app install/recovery/lifecycle verification (21/21), screenshots + installer checksum + lifecycle evidence (22/22), artifacts uploaded (23–24) |
| Supabase Preview | — | — | **SKIPPED** (no secret; never verified) |

The prior `Dependency audit` failure (native `cargo audit` on url/cookie + compiled-SQLite
floor 3.46.1 < 3.54.0 on the pre-integration tree) is **resolved and independently verified on
the integrated commit**: step 9 passes (url 2.5.9 / cookie 0.18.3), step 10 passes (compiled
SQLite 3.54.1). No audit suppression, threshold edit or ignore entry was introduced — the diff
is exactly the Cargo bumps.

`local-windows` did re-fire for this head (its `pull_request` base filter includes `main`). An
explicit `workflow_dispatch` is **not** needed for it here; it ran automatically.

## 7. Security acceptance matrix (re-confirmed against the integrated commit `743dedd`)

| Item | Evidence | Result |
|---|---|---|
| url ≥ 2.5.9 | `apps/desktop/src-tauri/Cargo.lock`: `url 2.5.9` | **PASS** |
| cookie ≥ 0.18.3 | `…/Cargo.lock`: `cookie 0.18.3` | **PASS** |
| form_urlencoded ≥ 1.2.3 | `…/Cargo.lock`: `form_urlencoded 1.2.3` | **PASS** |
| rusqlite / libsqlite3-sys / sqlcipher-src chain | `rusqlite 0.42.0` / `libsqlite3-sys 0.40.0` / `sqlcipher-src 420.0.0+sqlcipher-4.20.0-sqlite-3.54.1-libtomcrypt-1.18.2` in both lockfiles (byte-identical to the audited remediation branch) | **PASS** |
| Compiled SQLite ≥ 3.54.0 | `node scripts/verify-native-sqlite.mjs` in the integrated tree: **10/10 checks passed** (compiled SQLite 3.54.1) + CI job `Dependency audit` step 10 **success** | **PASS** |
| Both lockfiles audited | CI `Dependency audit` step 9 **success**; machine-readable JSONs on evidence branch `ci/native-lockfile-06a9431`: 0 found / 0 count, `ignore:[]`, both files | **PASS** |
| No advisory suppression anywhere | grep of the integrated tree: no `[advisories]` ignore config, no audit.toml, no `--ignore` in any workflow (only `cargo test -- --ignored`); `ci.yml` audit gate unchanged; `verify-native-sqlite.mjs` byte-identical to canonical copy | **PASS** |
| Legacy fixture evidence traceable | see §8 | **PASS (scoped — see limitation)** |
| Fixture A (4.6.1 / SQLite 3.46.1) and Fixture B (4.19.0 / SQLite 3.53.4) | CI run `46241943023`, battery **2/2 passed**, annotations + artifact `legacy-sqlcipher-evidence-06a943153d05b4048f05581a66794ee44a2e0076` (REST id **15302188753**, 1.89 MB, expires 2027-02-27) | **PASS** |
| Pre-v12-partial fixture | **NOT tested** — no genuine fixture exists by construction (every build migrates to v12 at first open). Remains explicitly untested; not claimed anywhere | **GAP (unchanged)** |
| Live `cargo audit` in this workspace | **not executed — no cargo/rustc available; reported as blocked, not performed** | **BLOCKED** |

## 8. Legacy fixture scope caveat (explicit)

The battery evidence (run `46241943023`, head `06a9431`) executed against the **pre-integration
lineage**. The integrated tree's `packages/local-store` is the canonical Phase-5 codebase (IV2-003
restore-generation rotation, IV2-004 lookup index, final financial verifier, etc.) with the
rusqlite 0.42 bump — **27 files, +5,565 lines** differ from `06a9431`. The legacy battery was
**not** re-executed on `743dedd`. What *is* exercised on `743dedd`, on both Linux and Windows
(release + debug): the full native suite — including encryption, backup/restore, recovery
rotation and migration tests (`local-windows` steps 10–11, `browser` steps 6–9,
`replication-postgres` CI job). If airtight legacy-fixture evidence on the integrated commit is
required, the battery must be re-run there (the engineering workflow was removed by design;
re-running means restoring that workflow or driving the steps manually) — a discrete follow-up,
not performed here and not claimed.

## 9. Windows Foundation — investigation outcome (Phase 6)

**Method.** Code inspection of `recovery.rs` (export/preview/restore), `lib.rs` (Store::open,
migration sequence), `payments.rs`/`customers.rs` (business-day), plus the previously documented
findings (`docs/reviews/independent-audit-2026-10-31.md` M2). Rust tests cannot execute in this
workspace (no cargo) — recorded as blocked, not as passed.

| P0 item | Investigation result | Disposition |
|---|---|---|
| SQLCipher WAL backup correctness | Backup runs `sqlcipher_export()` **inside an Immediate write transaction** on the same connection (commit sees a consistent committed state incl. WAL content); export attached DB is set to `journal_mode=DELETE` + `synchronous=FULL`; archive integrity verified via `cipher_integrity_check`, `integrity_check`, `foreign_key_check`; `pages × 4096 == file size` enforced; digest verified; temp-file fsync + `persist_noclobber`; directory fsync is **unix-only** (`cfg(unix)`) — on Windows the publish path does not fsync the directory (documented gap, not a silent success claim) | No new defect found by inspection. Export/restore exercised green in CI on the integrated commit (`browser` steps 7–9 Linux; `local-windows` steps 10–11 Windows, release+debug). |
| Migration atomicity and recovery | All migrations run in **one** immediate transaction after the wrong-key read fails closed; re-lock re-read (`locked_version`) handles concurrent migration; `reconcile_startup` after commit stays fail-closed on ambiguous metadata | Correct by inspection; covered by existing suite; no change made |
| Date-boundary correctness | **Documented finding (M2)**: business day hard-pinned to IST via `date(…,'+330 minutes')`. Fixed minimally on branch `arena/ba287d8e-sornio` (commits `a64ff36`, `d237330`): named constant `crate::BUSINESS_DAY_UTC_OFFSET`, documented, applied to `today()`/`day_at()` and the duplicate in `customers.rs`; new `date_boundary_tests` pins the IST-midnight attribution boundary (18:29:59Z→same day vs 18:30:00Z→next day), fractional-second parsing, the impossible-calendar-date guard (verified SQLite rolls `2026-02-31` → `2026-03-03` via node:sqlite, and `valid_day` rejects via string mismatch), future/malformed rejection. Rust tests **not executed locally** (no cargo) — assertions verified against node:sqlite; execution deferred to CI. Commits are **not** in PR #204 (separate authorization required). |
| Encrypted database integrity | Wrong-key fail-closed read before any migration; `cipher_integrity_check` + `integrity_check` + `foreign_key_check` on backup validation; `cipher_memory_security`, `temp_store=MEMORY`; page/size check `4096` | Correct by inspection; no change made |
| Restore consistency | Fingerprint-at-preview vs restore check; fence + safety copy + receipt; `RecoveryChanged` fail-closed (observed and fixed during battery engineering); battery green at 06a9431 | No new defect found by inspection; battery scope caveat §8 |

**Date-boundary caveat for a follow-up:** remaining literal `+330 minutes` sites (customers.rs
migration `INSERT`, the `printf('+%d days',…)` due-date queries, the `strftime` report line, and
the two reporting `UNION` queries in payments.rs/customers.rs) were deliberately **not** touched —
zero behavioral diff, minimal blast radius. A per-shop configurable business timezone remains a
product decision (M2's actual recommendation) and is out of scope here.

**Other documented findings from the same audit (not fixed, recorded):**
- **H1** Cash-plus-credit split unsupported in one retail tender (very common Indian khata pattern).
- **C2** Multi-PC LAN does not exist as software (in-process model only).
- These are product features, not regressions from this integration; not touched.

**The Windows Foundation milestone itself cannot advance in this environment.** W-01..W-12 require
a physical Windows workstation with the offline installer, NTFS ACL inspection, an offline trading
day, Owner recovery on a lockout machine — none obtainable on a hosted runner. H-13..H-15 (scanner,
printer, cash drawer) are hardware. The `local-windows` job validates the *engineering installer*
on a runner — it is not the foundation acceptance record and is not claimed as one.

## 10. Final CI state and verdict inputs

Required checks (the ones attached to PR #204), all genuinely executed on `743dedd`:
Dependency audit **PASS** (steps 5–6 npm, 9 cargo-audit both lockfiles, 10 compiled-SQLite
gate), Lint/types/build **PASS**, Real PostgreSQL concurrency **PASS**, browser **PASS**
(incl. cargo fmt gate and native debug+release suites on Linux), local-windows **PASS**
(35m49s — Windows MSVC release+debug encrypted-storage suites, independent NSIS installer,
installed-offline-app install/recovery/lifecycle verification), Supabase Preview **SKIPPED**
(no secret; unverified, never claimed).

**Verdict: A — INTEGRATION COMPLETE, ALL REQUIRED CI GREEN.**

## 11. Exact CI outcome for `local-windows` (run `46244766485`, job `141289295237`)

Conclusion **success** (2026-11-29, 35m49s). Every step success, including: step 10 release
encrypted-storage suite, step 11 debug-profile suite (overflow checks + debug assertions),
step 12 independent NSIS installer build, step 16 Windows artifact evidence contract, step 17
synthetic scale fixture, step 18 native scale and damaged-return recovery, step 20 installer
preflight diagnostics, step 21 installed offline app + recovery + lifecycle preservation
(installer, offline verification with outbound traffic blocked by Windows Firewall rules,
force-kill/relaunch), step 22 screenshots/checksum/lifecycle evidence, steps 23–24 artifact
uploads (`Sornio-Local-Workspace-Review`, `Sornio-Local-Native-Captures`).

## 12. Remaining Windows Foundation blockers / release blockers

1. **Physical Windows workstation acceptance (W-01..W-12)** — not performed; cannot be performed
   here; not claimed. Foundation gates cannot pass on hosted runners by design of the acceptance
   package.
2. **Hardware acceptance (H-13/H-14/H-15: scanner, thermal printer, cash drawer)** — not performed;
   not claimed.
3. **Authenticode signing / release packaging** — not started; not claimed.
4. **Supabase Preview** — skipped; no secret; unverified.
5. **Legacy SQLCipher battery on the integrated commit** — not re-executed (§8); explicitly
   scoped, not claimed for `743dedd`.
6. **Date-boundary remediation (`a64ff36`, `d237330`)** — on `arena/ba287d8e-sornio` only, NOT in
   PR #204; needs separate maintainer authorization to integrate (another `--no-ff` merge) and CI
   to execute its (locally unrun) Rust tests.
7. **Per-shop business-timezone configuration** — product decision outstanding (M2).
8. **Pre-v12-partial legacy fixture** — untested by construction (§7).
9. **`ci/native-lockfile-*` evidence branches** — still on origin by instruction; not deleted.
10. **Windows directory fsync** (§9, backup publish on `cfg(unix)` only) — documented gap.
11. **`Cargo.lock` manual-edit hazard** — canonical branch's `verify-native-sqlite.mjs` is the
    required gate; do not bypass.

## 13. PR #203 state

Unchanged: OPEN, draft, base `main`, head `a3c8b18f2b8c304f5e57a880d65582e4a580f44a`,
mergeable. Note: PR #204 contains PR #203, so PR #203's two advisory findings are now fixed by
this integration as well. Not closed, not modified, not merged. Maintainer call whether to close
it after PR #204 lands.

## 14. Exact next maintainer actions

1. The CI portion of the integration milestone is complete: every required check on
   `743dedd` is green (§6/§11). Review PR #204 on the normal review path and merge it when
   satisfied — this task did not, and must not, merge it.
2. `local-windows` concluded green — there is no outstanding failure to triage. If any future
   regression surfaces: triage infrastructure vs genuine regression; **do not** weaken tests or
   audits to restore green.
3. Decide on the date-boundary follow-up (`arena/ba287d8e-sornio` @ `d237330`): authorize a
   second `--no-ff` integration into PR #204 (or a successor branch) if wanted; its Rust tests
   require the CI toolchain to execute.
4. Decide on closing PR #203 after PR #204 (it is fully contained).
5. Schedule the Windows Foundation workstation acceptance (W-01..W-12) and hardware gates
   (H-13..H-15) — separate milestone, requires physical machines.
6. Do not release until W/H gates and Authenticode signing/release validation complete.
