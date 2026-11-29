# SORNIO — M2 DATE-BOUNDARY + WINDOWS BACKUP-PUBLICATION DURABILITY — STAGE 8 VERDICT REPORT

Date: 2026-11-29 (UTC). Repository: `uddieee33-blip/Sornio` (public, default branch `main`).
Report branch: `arena/ba287d8e-sornio` @ **`0209ed43b5e96b321e2a8cf4bcabaeaddf41eb0d`**
(branched from `main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9`).
Sibling branch carrying the identical M2 change set: `arena/7a055bf0-sornio` (PR #204 head
`a7851fda89582f5dc08207f947e659f677c0ac7c`).

**Verdict: D — the M2 milestone is NOT certified.** One required CI check
(`local-windows`) fails on the exact tested SHA for a cause that has not been established,
and the Rust change set on this branch has never been executed by any toolchain. Four of
five required checks are green on the exact tested SHA; nothing here is released, deployed,
marked ready, or merged. PR #204 remains OPEN/DRAFT; PR #203 untouched; `main` untouched.

**Verdict scale (as used across this milestone's reports):**
- **A** — integrated AND every required check green on the exact tested SHA; nothing claimed
  beyond that evidence.
- **B** — integrated; every required check green after a failure shown to be infrastructure
  with code-attributable checks green; caveats recorded.
- **C** — change set complete and content-verified (diffs/rehearsal), but required CI evidence
  is missing or pending on the exact SHA.
- **D** — at least one required check fails on the exact SHA with a cause that is not
  established (and no green run exists for that check on that SHA). Not a certified milestone.
- **E** — a regression or defect attributable to the change set; revert required.

---

## 1. Git / PR state (all verified live, 2026-11-29, after the push in §8)

| Ref | SHA | Status |
|---|---|---|
| `origin/main` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` | unchanged all session |
| `arena/ba287d8e-sornio` (this branch) | `0209ed4` | clean tree; pushed 2026-11-29 (`335cda1..0209ed4`) |
| PR #204 (`arena/7a055bf0-sornio`, base `main`) | `a7851fd` | OPEN, **DRAFT**, MERGEABLE |
| PR #203 (`arena/475a4866-sornio`, base `main`) | `a3c8b18f2b8c304f5e57a880d65582e4a580f44a` | OPEN, DRAFT, contained in #204 — not closed, not modified |
| Supabase Preview | — | SKIPPED (no secret; never verified, never claimed) |

**Branch relationship.** `merge-base(this branch, PR #204 head) = 47bcaec`; the branches
diverged and neither contains the other. This branch = `main` + the RUSTSEC/SQLCipher
remediation chain + the two date-boundary pin commits (`a64ff36`, `d237330`) + the
maintainer-integration docs + the four M2 commits listed in §2 (cherry-picked). PR #204
contains the same M2 content merged with a canonical Phase-5/schema-v13 codebase
(`743dedd`). A three-way merge of this branch into PR #204 (or into `main`) is expected to
be conflict-free for every M2 path, because the four cherry-picks carry the same patches.
Verify with `git merge-tree --write-tree` before any such integration; do not assume.

**No push was made to any branch other than `arena/ba287d8e-sornio`. No PR was closed,
edited, marked ready, or merged. `origin/main` is untouched.**

## 2. What changed on this branch (vs `335cda1`)

Four commits, authored in the PR #204 session and cherry-picked here without changes to
their content (authorship and author dates preserved; new SHAs):

| This branch | PR #204 twin | Content |
|---|---|---|
| `68bcc3c` | `4430608` | test(date-boundary): expanded IST business-day regression coverage; remaining production `+330 minutes` literals routed through `crate::BUSINESS_DAY_UTC_OFFSET` (payments.rs, customers.rs); `date_boundary_tests.rs` 88 → 389 lines |
| `d17ea7f` | `bfcc0e3` | fix(recovery): flush the owning directory on backup publication (Windows too) + cfg(test) failure-injection + `crash_point("publishing")` + `Cargo.toml`/`Cargo.lock` gain `windows-sys 0.61.2` for `sornio-local-store` |
| `aa6ad95` | `5c7f999` | style(native): rustfmt over the M2 change set; fix E0753 mid-file inner doc comment in `date_boundary_tests.rs` |
| `0209ed4` | `a7851fd` | fix(payments): `tx.prepare(&sql)?` (E0308, rusqlite 0.42 `prepare(&self, sql: &str)`) |

File-level verification on this branch at `0209ed4`:

- `date_boundary_tests.rs`, `packages/local-store/Cargo.toml`, `packages/local-store/Cargo.lock`:
  **byte-identical** to the CI-verified sibling (`a7851fd`).
- `payments.rs`, `customers.rs`, `lib.rs`: **differ only by pre-existing canonical
  Phase-5/schema-v13 deltas that this branch never contained** — specifically: the
  `#[allow(clippy::too_many_arguments)]` attributes + doc comments (`return_invoice`,
  `csv_row`, `entry`), the `CorrectClose`/`Reopen` pattern restructure, the `CustomerRow`
  type alias, `SCHEMA_VERSION` 13 vs 12, the `RecoveryActive`/`RecoveryInterrupted`/
  `RecoveryOwnership`/`RecoveryCorrupt`/`FinancialInconsistency` error variants, the
  `migrate_v13` / `reconcile_startup` calls, and `remove_v13_for_legacy_test` call sites.
  **No M2-relevant hunk differs** (zero `330 minutes` literals; `BUSINESS_DAY_UTC_OFFSET`
  referenced 6×/5× in payments.rs/customers.rs; `tx.prepare(&sql)?` present).
- `recovery.rs`: the durability block (`publish_fault`, `set_publish_fault`, `pay` fault
  stages 1/2/3, `crash_point("publishing")`, `sync_parent_directory` with the Windows
  `CreateFileW(FILE_FLAG_BACKUP_SEMANTICS)` + `FlushFileBuffers` FFI and unchanged
  cfg(unix) `File::open + sync_all` path) is **identical** to the sibling; the remaining
  whole-file delta is the absent Phase-5 state machine (`SCHEMA_VERSION 12` vs 13), which
  predates and is unrelated to M2.
- `recovery/tests.rs`: the failure-injection tests appended by the durability commit are
  **identical** to the sibling; the remaining delta is Phase-5 hunks only.

Verification executed on this tree: `node scripts/verify-native-sqlite.mjs` →
**10/10 checks passed** (both lockfiles agree; compiled SQLite 3.54.1 ≥ 3.54.0;
`bundled-sqlcipher` build asserted; rusqlite 0.42.0 / libsqlite3-sys 0.40.0 /
`sqlcipher-src 420.0.0+sqlite-3.54.1`).

**Not done on this branch (by environment, stated openly):** no Rust toolchain exists in
this workspace, and no workflow triggers for `arena/ba287d8e-sornio` (push triggers only
`main`; pull-request triggers only the listed stack bases), so the change set on **this**
branch has never been compiled or tested anywhere. Every compile/test claim in this report
refers to the sibling SHA `a7851fd` in CI. The cherry-pick integrity proof above is
typographic, not computational.

## 3. M2 finding and remediation recap

**Audit finding (M2, independent audit 2026-10-31).** Business-day attribution was hard-pinned
to IST via scattered `date(...,'+330 minutes')` literals — correct for the launch market, but
silent and untested.

**Remediation (this branch and sibling).**

- `crate::BUSINESS_DAY_UTC_OFFSET` (lib.rs) — named, documented constant; blast radius and the
  product-decision caveat (per-shop business timezone) recorded in the doc comment.
- `today()`/`day_at()` (payments.rs) and the duplicated helper (customers.rs) route through it.
- All remaining production `'+330 minutes'` literals (payments.rs reporting/cash-day matching;
  customers.rs due-date arithmetic, statement rendering, migration backfill) now format through
  the constant. Source pin: no production source may contain `'330 minutes'` or `'localtime'`;
  both shapes are asserted by the test module. `payments_tests.rs` contains a `'+330 minutes'`
  leader inside a test fixture string; it is not a production attribution path and is outside
  the pin's scan scope (scan list is `["payments.rs", "customers.rs"]`).
- `date_boundary_tests.rs` now pins, executable-ly: the IST-midnight attribution boundary
  (18:29:59Z → same day vs 18:30:00Z → next day) with milliseconds, month-end/year-end
  boundaries, leap day (2028 and common 2027), US DST transition dates (2026-03-08,
  2026-11-01), explicit numeric offsets (positive/negative), cross-notation instant
  equivalence, full timestamp round-trip through open/reopen, date-range queries straddling
  IST midnight, and replication/backup round-trip stability. Expected values derive from the
  fixed UTC+05:30 offset, never from the implementation. The impossible-calendar-date guard
  (SQLite normalizes `2026-02-31` → `2026-03-03`) is pinned via string mismatch in `valid_day`.
- **Explicit non-goal (unchanged):** a configurable per-shop business timezone remains a
  product decision and is not part of this remediation.

## 4. Windows backup-publication durability — what changed, what is and is not claimed

**Change.** `publish()` in `recovery.rs` now performs, on every platform:

1. `sync_all()` the temporary file;
2. atomic, **non-replacing** rename into the destination (`persist_noclobber`) — an existing
   destination is never overwritten or replaced;
3. durability of the rename itself: flush the **owning directory**'s metadata via
   `sync_parent_directory()`. Windows implementation: `CreateFileW` on the parent directory
   with `FILE_FLAG_BACKUP_SEMANTICS` + `FlushFileBuffers` (the supported NTFS/ReFS
   directory-metadata flush; `std` cannot open directories, and tempfile 3.27.0's Windows
   `persist()` uses `MoveFileExW` **without** `MOVEFILE_WRITE_THROUGH` — verified against
   the tempfile source). Unix path unchanged byte-for-byte (`File::open` + `sync_all`).

Failure at stage 3 is reported as `BackupStorage`; the complete, fully-written file remains
at the destination but **directory durability is unconfirmed and the backup is never reported
as a verified success on that path**. Callers must surface the error.

**Failure-injection coverage (cfg(test) only; absent from release builds).** Fault `1` =
temp-flush stage; fault `2` = pre-rename stage; fault `3` = post-rename directory-sync stage;
`crash_point("publishing")` forced-termination seam between rename and directory flush. New
tests cover: temp-write failure, flush failure, pre-rename failure, post-rename
directory-sync failure with complete-backup verification and restart recovery, existing-
destination preservation on the fault and real noclobber paths, repeated publication,
nonexistent-parent rejection, real-filesystem `sync_parent_directory`, and a subprocess
forced-termination-during-publication test asserting the destination is either absent or
verifies end-to-end.

**What is NOT claimed (unchanged and binding):** **no power-loss durability claim is made.**
There is no Windows filesystem power-cut/failure harness; `FILE_FLAG_BACKUP_SEMANTICS` +
`FlushFileBuffers` is the strongest directory-metadata flush available to us and is not a
proof of physical write-through of every device/cache layer. Release-grade power-loss
certification on Windows requires a dedicated FS/power-cut test before such a claim can be
made. (This report's earlier evidence documents remain authoritative.)

## 5. CI evidence on the exact tested SHA — the sibling `a7851fd` (PR #204)

All runs queried live on 2026-11-29 (~10:14–10:35Z):

| Check | Run / Job | Result | Evidence |
|---|---|---|---|
| browser | `46251355680` / `141310078514` | **PASS** (10m27s) | step 6 `cargo fmt --check` (both crates) PASS 10:15; step 7 native debug+release suites PASS 10:21:49 (genuine re-execution; E0308 fixed); step 8 fixture PASS 10:21:50 (1s, cache-hit); step 9 synthetic scale verification PASS 10:22:01; step 13 browser acceptance PASS; step 14 desktop UI + all `check-*` steps PASS |
| Real PostgreSQL concurrency | `46251355685` / `141310078553` | **PASS** (1m14s) | genuine compile on this SHA (the 5c7f999-era E0308 is gone) |
| Dependency audit | `46251355679` / `141310130569` | **PASS** (4m40s) | both lockfiles, `cargo audit` 0 findings; compiled-SQLite gate 10/10 |
| Lint, types, build | `46251355679` / `141310130772` | **PASS** (2m27s) | — |
| **local-windows** | `46251355677` / `141310078385` | **FAIL** (2m28s) | steps 10 (release encrypted storage) PASS 14s; 11 (debug profile) PASS 6s; 12 (NSIS installer) PASS 14s; 13–16 PASS (Python tooling, ciphertext preservation helper, artifact evidence contract 1s); **step 17 "Build native synthetic scale fixture" FAIL 10:17:11 → 10:17:13, exit code 1, no compiler diagnostics**; step 18 skipped |
| Supabase Preview | — | SKIPPED | no secret; unverified |

**Browser step 8 vs Windows step 17 (same command, different runner).** `cargo build
--release --locked --manifest-path packages/local-store/Cargo.toml --example
cashier_review_bridge --target-dir apps/desktop/src-tauri/target` (windows-local; the browser
workflow builds the same example in debug with the default target dir):

| SHA | browser step 8 (Linux) | local-windows step 17 |
|---|---|---|
| `bfcc0e3` (durability) | PASS (09:03) | PASS (09:13:14→09:13:20) |
| `5c7f999` (rustfmt; E0308 latent) | FAIL ~1s, exit 101 (10:10:56→57) | FAIL ~2s, exit 1 (10:12:25→27, job `141308960758`) |
| `a7851fd` (E0308 fixed) | **PASS** (10:21:50, 1s cache-hit) | **FAIL ~2s, exit 1** (10:17:11→13) |

On `5c7f999` the failures were consistent with the latent E0308 defeating any recompilation
(PG concurrency failed the same way and pinpointed `payments.rs:1990`; fixed by `a7851fd`).
With E0308 fixed, the Linux/bash fixture build re-executed green while the Windows/pwsh step
failed identically to its `5c7f999` invocation, ~2s, exit 1, zero compiler output.

**Unresolved on `a7851fd`:** step 17's exit code is **1**, not cargo's error code (101), and the
annotation carries only "Process completed with exit code 1." The step is a bare `run:` with no
`shell: bash`, no `tee`, and no `::error::` capture (unlike steps 10/11, which DID capture and
pass). Raw logs are not retrievable from this environment (the results-receiver/productionresults
blob endpoints are unreachable; `gh api .../logs` returns an empty body/EOF). The same step
**passed on `bfcc0e3` with the same command, lockfile and target dir**; steps 10–16 on the same
runner (same shared `apps/desktop/src-tauri/target`) passed on both heads.

Leading hypothesis (stated as a hypothesis, not a finding): the bare `pwsh` step failed to
launch cargo at all — e.g., a runner-image/PATH defect specific to `pwsh` on that image —
which would produce exit 1, ~2s, and no diagnostics, and would match the step passing when
run under `shell: bash`. Secondary hypotheses, with disconfirming evidence noted:
(i) `--locked` lockfile mismatch — disconfirmed by step 10/11 compiling from the same lockfile
minutes earlier and by the unchanged manifest since `main`; (ii) poisoned shared `target/`
cache — disconfirmed for the library/bins (10–16 green), and could not produce exit 1;
(iii) a genuine code/toolchain defect introduced by `aa6ad95`/`0209ed4` — considered and
discounted for step 17 (its inputs are untouched since `bfcc0e3`, where it passed), though it
cannot be fully excluded without the logs. **No root cause is established; the failure is not
claimed to be a code defect, and it is not claimed to be harmless infrastructure.** Both
statements would be inventions at this evidence level.

**Evidence discipline applied.** green-on-a-cache-hit was not accepted alone for Stage 3: the
browser job re-ran both native suites (step 7) substantially on this SHA, and the PG/audit/lint
jobs compiled the tree cleanly. The single un-executed node on this SHA is the Windows fixture
build (and consequently its downstream step 18). This report therefore cannot upgrade the
verdict past D.

## 6. This branch's verification status — `0209ed4`

Executed here:

- `git` cherry-pick sequence with full 3-way merges (no manual resolution needed);
- per-file byte-equality / hunk-equivalence audit vs the CI-verified sibling (§2);
- source-pin invariants re-checked on this tree: no `'330 minutes'` in payments.rs /
  customers.rs; no `'localtime'`; `BUSINESS_DAY_UTC_OFFSET` referenced; E0753-shaped mid-file
  `//!` header replaced by regular comments; no `//!` outside module heads;
- `node scripts/verify-native-sqlite.mjs` → 10/10 passed;
- `npm`-side gates unaffected by these Rust-only changes (they were green on this lineage in
  the prior session and are not re-run here; stated, not asserted).

**Not executed here:** any Rust compile, `cargo fmt --check`, any Rust test, any Windows code
path. No toolchain; no CI trigger for this branch. The Rust evidence quoted in §5 belongs to
`a7851fd` (Linux bash/release+debug, Windows sync paths untested). The cfg(windows) FFI in
`sync_parent_directory` has **never been compiled or executed on any machine this project
controls** — it is CI-tested only inasmuch as the Windows jobs exercise the `publish()` path
and would fail-closed otherwise; the FFI block itself was validated by review only.

## 7. Remaining blockers / explicit non-goals

1. **`local-windows` step 17 (and downstream 18) red on `a7851fd`; root cause unestablished.**
   Until green (or conclusively infrastructure with the code path re-executed green), the M2
   milestone cannot be certified. (Blocks A.)
2. **The M2 change set on this branch has no compiling evidence.** A re-integration of this
   branch into PR #204/main re-couples it to CI execution; until then treat this branch as
   content-reviewed, not verified.
3. **Windows power-loss durability** — not claimed; no Windows FS/power-cut harness exists.
4. **Per-shop business timezone configuration** — product decision outstanding (M2's actual
   recommendation; deliberately not implemented here).
5. **Pre-v12 (partial) legacy fixture** — untested by construction (every build migrates to
   v12/v13 at first open); unchanged.
6. **Legacy SQLCipher battery** — not re-executed on the integrated SHA; the integrated tree's
   local-store differs from the battery-tested lineage; scoped, not claimed (§8 of the
   maintainer-integration report remains authoritative).
7. **Supabase Preview** — skipped (no secret); unverified.
8. **H1** (cash-plus-credit split tender) and **C2** (multi-PC LAN is in-process only) —
   product features, not regressions; out of scope; unchanged.
9. **PR #203** — contained in #204; maintainer decision to close after #204 lands.
10. **Windows Foundation (W-01..W-12), hardware gates (H-13..H-15), Authenticode signing and
    release packaging** — separate milestones, require physical machines; not started; not
    claimed.

## 8. Push record (this session)

- `arena/ba287d8e-sornio`: `335cda1..0209ed4` (fast-forward, non-forced), verified after push;
  then this report (`0209ed4..`). See git history for the exact report commit.
- `gh run rerun 46251355677 --failed` attempted and refused ("cannot be rerun; its workflow
  file may be broken"); no substitute actions taken, nothing merged, nothing re-fired.
- Nothing else pushed anywhere. `main`, PR #204, PR #203, evidence branches — untouched.

## 9. Exact verdict and re-test criteria

**Verdict: D — not certified.** Defined inputs: four required checks green on `a7851fd`
(browser, PostgreSQL concurrency, dependency audit, lint/types/build), one red
(`local-windows`, step 17, exit 1, cause unestablished), no green `local-windows` run for that
SHA, and no toolchain/CI execution of the M2 change set on this branch.

This milestone may be re-recorded as **B or A** only in a follow-up report, and only after:

1. `local-windows` is green for the tested head — either a re-run of run `46251355677`
   (failed job only) or any subsequent head producing the same steps 17–18 green; or
2. step 17's failure is root-caused and eliminated on the tested head (re-run required anyway);
   the fix, if any, must not weaken tests, audit or workflow gates.

Recommended (maintainer-visible) diagnostic if a re-run is green-but-flaky or red again with no
diagnostics: convert step 17 (and its Linux twin in `workspace-browser.yml`, step 8) to the
same `shell: bash` + `tee` + `::error::` capture pattern used by steps 10/11, so the failing
output becomes visible in the check record. That is a workflow edit on the PR branch and a
change to shared infrastructure — **it was not performed here** and requires the maintainer's
explicit go-ahead.

Until then: **PR #204 stays draft, nothing merges, no release, no deploy.**

## 10. Maintainer actions (exact next steps)

1. Re-obtain Windows evidence for `a7851fd` (or a new head): `gh run rerun 46251355677
   --failed` was attempted on 2026-11-29 and **refused by GitHub** ("run 46251355677 cannot
   be rerun; its workflow file may be broken"). Fallbacks, in order of least invasiveness:
   (a) the maintainer pushes any new head to the PR branch and lets PR synchronize re-fire
   `windows-local`; (b) the maintainer triggers `windows-local` via `workflow_dispatch`
   (available in the workflow; `gh workflow run` is 403 in this environment); (c) after an
   explicit maintainer decision, a diagnostic-only workflow edit (step 17 → `shell: bash`
   + `tee` + `::error::` capture) on the PR branch so the next run is self-describing.
   Do NOT close/merge the PR to force re-evidence; do NOT weaken any gate.
2. If green → re-record the verdict (B at worst, A if all steps green with evidence links) in a
   follow-up addendum referencing the exact head; proceed with the normal PR #204 review path.
3. If red with visible diagnostics → triage infrastructure vs genuine defect on the step-17
   evidence; do not weaken any gate; report back.
4. Decide on the diagnostic workflow edit (§9) only if the re-run is silent again.
5. Optional: this branch (`0209ed4`) now carries the complete M2 change set; if the maintainer
   wants it integrated elsewhere, use an authorized `--no-ff` merge and verify with
   `git merge-tree --write-tree` first — no conflicts are expected for M2 paths.
6. Track the Windows Foundation milestone separately (physical hardware required).
7. Do not release, deploy, or merge until the Foundation gates and signing complete.

## Appendix — exact identifiers

- This branch: `arena/ba287d8e-sornio`; pre-session tip `335cda1`; new tip **`0209ed4`**
  (`68bcc3c` ← PR `4430608`; `d17ea7f` ← PR `bfcc0e3`; `aa6ad95` ← PR `5c7f999`;
  `0209ed4` ← PR `a7851fd`).
- Sibling/PR #204: head **`a7851fd`**; base `main` `1cc5c79`; PR #204 merge-base with this
  branch `47bcaec`; remediation merge `743dedd` (parents `5848b34` = pre-M2 PR head,
  `47bcaec` = remediation head).
- Runs (a7851fd): browser `46251355680` (job `141310078514`) **PASS**; local-windows
  `46251355677` (job `141310078385`) **FAIL** step 17 exit 1; dependency audit + lint
  `46251355679` (jobs `141310130569` PASS 4m40s / `141310130772` PASS 2m27s); PostgreSQL
  concurrency `46251355685` (job `141310078553`) **PASS** 1m14s; 5c7f999 parallel runs
  `46250993699`/`-711`/`-736` (fail) / `-716` (pass); bfcc0e3 runs (green for step 17,
  browser step 8).
- Step 17 annotations: only "Process completed with exit code 1." (`.github`); raw logs
  unreachable from this environment (results-receiver / productionresults* hosts; `gh api
  .../logs` returns empty/EOF).
- Environment caveats: no cargo/rustc in this workspace; Windows runner shells differ across
  steps (bash vs pwsh); raw-log retention is finite — this report exists so the failure is
  attributable when raw logs expire.
