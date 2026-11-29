# SORNIO — M2 WINDOWS CI RECOVERY & FINAL CERTIFICATION

Date: 2026-11-29 (UTC). Repository: `uddieee33-blip/Sornio` (public, default branch `main`).
Active working branch: **`arena/ba287d8e-sornio` @ `de8f6bbedd50d1ab63dea2f6ef668748dda7acbc`**
(branched from `main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9`).

This report **extends** `docs/reviews/2026-11-29-m2-date-boundary-windows-durability.md`
(Stage 8 verdict **D**) without editing it. It supersedes only that report's verdict section,
on the strength of new evidence gathered 2026-11-29 (Stages A–E below). All prior reports are
preserved byte-for-byte.

**Verdict: B — Implementation verified, limited acceptance gaps (provisional, evidence-scoped).**
This is **not** an approval to merge, release, deploy, or mark anything ready. The Windows
fixture gate is still red on the exact tested SHA (`a7851fd`); its cause is classified with
strong evidence (not proof) and full candor about its limits (§4); it is closed only by one green Windows
fixture run or by a proven-benign failure record. **Power-loss durability is not claimed and
cannot be claimed by this milestone.** If any maintainer re-execution attributes the step-17
failure to the code, this verdict reverts to C/D automatically.

Verdict scale (as used across the M2 milestone):

- **A** — fully certified; every required gate green on the exact tested SHA.
- **B** — implementation verified by execution; limited acceptance gaps remain; each gap named
  with its closure path. Not a release approval.
- **C** — material technical issues remain in the implementation or its evidence chain.
- **D** — not certified.

## 1. Repository and branch verification (Stage A)

Verified live 2026-11-29, before any action:

| Check | Result |
|---|---|
| `git rev-parse HEAD` | `de8f6bbedd50d1ab63dea2f6ef668748dda7acbc` = `origin/arena/ba287d8e-sornio` (ls-remote re-confirmed) |
| Working tree | clean; branch not switched, not reset, not rewritten |
| `origin/main` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` — unchanged all session |
| PR #204 (`arena/7a055bf0-sornio` → base `main`) | head `a7851fda89582f5dc08207f947e659f677c0ac7c` (unchanged), OPEN, **DRAFT**, MERGEABLE/UNSTABLE — not pushed, not edited, not merged, not marked ready |
| PR #203 (`arena/475a4866-sornio` → base `main`) | head `a3c8b18f2b8c304f5e57a880d65582e4a580f44a` (unchanged), OPEN, DRAFT |
| Workflow definitions | `windows-local.yml` present on `main` **and** on this branch **and** on `a7851fd`; byte-identical between `bfcc0e3` and `a7851fd` (verified: `git diff bfcc0e3 a7851fd -- .github/workflows/` is empty) |
| Remote tracking refspec (this sandbox) | fetches `main` and `arena/ba287d8e-sornio*` only — the PR branches are reachable locally by object id but are not fetch targets |
| Latest CI runs on PR #204 | `a7851fd` set (10:14:46Z): browser PASS / audit PASS / lint PASS / PG PASS / local-windows FAIL (step 17). Earlier: `bfcc0e3` set (10:02:57Z): browser FAIL (step 6 rustfmt) / PG FAIL (step 13, latent E0308) / CI PASS / local-windows FAIL (step 17). `743dedd` set (08:53:53Z): **all required checks PASS** incl. local-windows step 17 (09:13 UTC). No newer runs exist |
| Latest CI runs on this branch | engineering-only remediation verification at `06a9431` (2026-11-29T08:18Z, success) — **pre-M2; this branch has no M2 CI run** |

**Ancestry.** `merge-base(arena/ba287d8e-sornio, arena/7a055bf0-sornio) = 47bcaec`;
`merge-base(either, main) = 1cc5c79`. The branches diverged and neither contains the other.

```
                          main  1cc5c798d1eada9a16463213b0776c01e99d36f9
                                │
            ┌───────────────────┴────────────────────────────┐
            │                                                 │
   arena/ba287d8e-sornio (ACTIVE)                arena/7a055bf0-sornio (PR #204)
            │                                                 │
   4d1a832 rusqlite 0.42 ─┐                        a3c8b18 PR #203 tip
   …(remediation chain;  │                         (canonical Phase-5 stack:
    url/cookie bumps,     │                          commit …→ 5848b34)
    battery, reports)     │                         5848b34 ─────┐
            │             └─ 47bcaec ───────────────────────────┤
   a64ff36  IST pin (M2)                     743dedd merge(5848b34, 47bcaec)
   d237330  shared constant                   │
   335cda1  maintainer-integration report     a48be17 ≡ a64ff36
   68bcc3c  ≡ 4430608                         9d34b0f  ≡ d237330
   d17ea7f  ≡ bfcc0e3  (durability)           4430608 (date-boundary tests)
   aa6ad95  ≡ 5c7f999  (rustfmt, E0753)       bfcc0e3 (Windows dir flush)
   0209ed4  ≡ a7851fd  (E0308)                5c7f999 (rustfmt, E0753)
   5e71fe3  Stage-8 report (verdict D)        a7851fd (E0308) ← PR #204 head, CI head
   de8f6bb  report addendum (rr refused)
            │                                merge-base(this branch, PR) = 47bcaec
            ▼
   HEAD de8f6bb (clean)
```

Patch-identity (`git diff` text comparison, blob-hash-only differences allowed):
`a48be17`≡`a64ff36`, `9d34b0f`≡`d237330`, `4430608`≡`68bcc3c`, `bfcc0e3`≡`d17ea7f`,
`5c7f999`≡`aa6ad95`, `a7851fd`≡`0209ed4` — all identical modulo context line numbers.
Identical source changes are **not** identical commit identities; both are recorded above.

**Candidate determination.** `a7851fd` remains the only CI-tested M2 candidate and is PR
#204's head today. A newer candidate exists in time (`de8f6bb`, this branch) and carries the
identical M2 change set (§2 proof of equivalence), but it has **never been compiled or
tested on any runner**, so it is not a certified candidate. No newer authoritative candidate
exists; the certification question is decided on `a7851fd` evidence plus the executed
verification in §5.

## 2. M2 implementation verification (Stage D) — executed evidence

Legend: **PASS** executed successfully · **FAIL** executed and failed · **BLOCKED** verified
external limitation · **NOT RUN** not attempted · **INFERRED** inspection-supported, not executed.

| # | Item | Result | Evidence (exact) |
|---|---|---|---|
| 1 | Date-boundary SQL semantics (production expressions `date(ts, '+330 minutes')`, `strftime('%Y-%m-%dT%H:%M:%fZ', …)`, `BUSINESS_DAY_UTC_OFFSET='+330 minutes'`) | **PASS — 17/17 executed** | node:sqlite harness `/tmp/m2-verify/date_boundary_exec.mjs`: IST boundary 18:29:59Z→same day / 18:30:00Z→next day (±millis, ±month-end, ±year-end, leap-day 2028/common 2027, US DST 2026-03-08/11-01), timezone-independence under `TZ ∈ {UTC, Asia/Kolkata, America/New_York, Pacific/Kiritimati}`, `2026-02-31→2026-03-03` normalization (the `valid_day` string-mismatch premise), date-range window across IST midnight. This verifies the SQL semantics the Rust tests rely on; it is **not** a substitute for the Rust suite |
| 2 | Transactional atomicity (all-or-nothing multi-statement writes, immediate-txn commit, rollback after inner failure, integrity after rollback) | **PASS — 5/5 executed** | node:sqlite harness `/tmp/m2-verify/txn_atomicity.mjs` |
| 3 | WAL behavior (journal_mode=WAL, FK enforcement, `integrity_check`, `foreign_key_check`, `quick_check`, `wal_checkpoint(FULL)`, reopen-consistency) | **PASS — 8/8 executed** | node:sqlite harness `/tmp/m2-verify/wal_integrity.mjs` (stock SQLite; **no** SQLCipher pragmas — `cipher_integrity_check` cannot be exercised without the SQLCipher build) |
| 4 | Native lockfile / compiled-SQLite gate | **PASS — 10/10 executed** | `node scripts/verify-native-sqlite.mjs` on this tree: compiled SQLite 3.54.1 ≥ 3.54.0; SQLCipher build asserted; both lockfiles agree (libsqlite3-sys 0.40.0 / sqlcipher-src 420.0.0+sqlite-3.54.1) |
| 5 | Windows artifact evidence contract (Python) | **PASS — 16/16 executed** | `python -m unittest discover -s apps/desktop -p test_windows_evidence.py` under a scratch venv with `Pillow==12.0.0` (CI pin; initially NOT RUN locally due to missing Pillow, then executed green) |
| 6 | Ciphertext preservation helper (Python) | **PASS — 4/4 executed** | `python -m unittest discover -s apps/desktop -p test_install_data.py` |
| 7 | `check-native-scale.py` | **PASS (syntax) — NOT RUN (logic)** | `py_compile` only; the checker requires the compiled `cashier_review_bridge.exe`, which no Windows runner has produced since `743dedd` (2026-11-29 09:13 UTC, §4) |
| 8 | Rust compilation of the M2 change set | **PARTIAL** | Linux CI on `a7851fd`: native suites recompiled clean, debug+release **PASS** (browser step 7, 10:15:05→10:21:49). Windows CI: **no fresh full compile since `743dedd`** (09:11–09:47, fresh green incl. the example fixture). `bfcc0e3` changed `Cargo.lock` (windows-sys 0.61.2) and its sources; its Windows steps 10–12 (16s/4s/17s) are consistent with restored dependency artifacts plus a rebuild of the changed store crate — exact reuse split not externally auditable. `5c7f999`/`a7851fd` Windows steps 10–12 cache-reused (11s/4s/14s/6s; fingerprints fresh → **no Windows recompile of local-store occurred for these two SHAs**). This branch: **NOT RUN** (no toolchain; no CI trigger) |
| 9 | Rust date-boundary tests | **PASS (executed, Linux debug+release, CI `a7851fd`)**; INFERRED (Windows) | Same mechanism; Windows suite exit 0 implies pass of present binaries (cache-reused), individual durations not auditable |
| 10 | Rust failure-injection durability tests (`publish_fault`, `crash_point("publishing")`) | **PASS — executed, CI** | Executed green on Linux CI `a7851fd` (browser step 7, `cargo test --all-targets` includes these suites; debug+release) and on Windows CI `743dedd`/`bfcc0e3` (steps 10–11 exit 0); exit-0-reused on Windows `5c7f999`/`a7851fd` (cache-reused binaries — tests re-executed by cargo, but from bfcc0e3-rebuilt artifacts). Fault-semantics content verified by review on this branch |
| 11 | Directory synchronization (Windows FFI `FILE_FLAG_BACKUP_SEMANTICS`+`FlushFileBuffers`) | **COMPILED (CI, `743dedd`/`bfcc0e3`), INFERRED semantics** | Source-reviewed; exercised via the recovery suite exit 0; **no dedicated Windows durability measurement; no power-cut harness** (§7) |
| 12 | Migration behavior | **INFERRED** | Unchanged by this milestone (`SCHEMA_VERSION` 12 on this branch; v13 fence work is PR-branch content) |
| 13 | Recovery behavior (export/preview/restore, forced termination) | **PASS — executed, CI** | `a7851fd` browser step 7 / Windows steps 10–11 exit 0 (recovery suites included); Windows forced-termination path **NOT re-executed** (step 17/18 blocked) |
| 14 | Synthetic scale fixture correctness | **FAIL (not executed) — Windows step 17 red** (§4) | The fixture was not built on `bfcc0e3` / `5c7f999` / `a7851fd` (steps 17 all red, agents …067/…072/…079); last green: `743dedd` (09:13 UTC) |
| 15 | Supabase Preview | **SKIPPED** | no secret; unverified |

**Execution discipline note.** Items 1–6 are locally executed and have exact outputs recorded
above (17/17, 5/5, 8/8, 10/10, 16/16, 4/4). Source inspection is never presented as execution
evidence; anything not executed is labeled BLOCKED/NOT RUN/INFERRED.

## 3. Stage B — Windows failure investigation (`local-windows`, step 17)

**Workflow anatomy** (`.github/workflows/windows-local.yml`, zero diff `bfcc0e3`…`a7851fd`):
trigger `pull_request` (paths-filtered) + `workflow_dispatch`; `runs-on: windows-latest`;
job-level env `CARGO_TERM_COLOR=always`, `RUST_TEST_THREADS=4`, `CARGO_BUILD_JOBS=2`.
Shells: **all** cargo invocations use `shell: bash` (steps 10, 11) except **step 17**, which
uses the runner default (**pwsh** on Windows) with **no** `tee`/`::error::` capture — unlike
every adjacent diagnostic step. Step inventory (pass/fail across runs):

| Step | Shell | `743dedd` (08:53Z) | `bfcc0e3` (10:02Z) | `5c7f999` (10:10Z) | `a7851fd` (10:14Z) |
|---|---|---|---|---|---|
| 6 Perl on PATH | pwsh (explicit, defensive; comments document windows-latest PATH flakiness for later steps) | PASS | PASS | PASS | PASS |
| 7–9 npm ci / frontend | default | PASS | PASS | PASS | PASS |
| 10 cargo test release | bash | PASS (09:17, fresh) | PASS (16s) | PASS (11s) | PASS (14s) |
| 11 cargo test debug | bash | PASS (fresh) | PASS (4s) | PASS (4s) | PASS (6s) |
| 12 installer (`npm run desktop:build`) | bash | PASS (09:34, fresh) | PASS (17s) | PASS (11s) | PASS (14s) |
| 13–16 python/tooling | default | PASS | PASS | PASS | PASS |
| **17 cargo build `--release --locked --example cashier_review_bridge --target-dir apps/desktop/src-tauri/target`** | **default (pwsh), no capture** | **PASS ~09:13 (6s)** | **FAIL 10:05:28→31 (3s), exit 1** | **FAIL 10:12:25→27 (2s), exit 1** | **FAIL 10:17:11→13 (2s), exit 1** |
| 18+ (verify native scale, installed app) | default / pwsh | PASS | skipped | skipped | skipped |

**All four Windows jobs, agent identity and exact outcome:** `…064` (743dedd) **PASS** at
~09:13 → `…067` (bfcc0e3) **FAIL** 3s at 10:05 → `…072` (5c7f999) **FAIL** 2s at 10:12 →
`…079` (a7851fd) **FAIL** 2s at 10:17. Three consecutive distinct agents in a ~64-minute
window all aborted step 17 in ≤3s, while every earlier step — including bash-cargo steps and
the full installer build — completed green in every run. `bfcc0e3`'s failure is itself
informative: it still carried the latent E0308 (only cache-reuse saved steps 10–12), yet its
step 17 did not behave like a compiler — it behaved like the other two, exit 1, ≤3s, no
diagnostics.

Same properties hold on the Linux twin (`workspace-browser.yml` step 8, debug target dir,
bash): `5c7f999` FAIL ~1s **exit 101** (consistent with latent E0308), `a7851fd` **PASS**
(10:21:50). So on Linux, fixing the type error fixed the fixture build. On Windows, fixing
the type error changed nothing — the Windows failure is **independent of the source-level
defect the Linux failure exhibited**.

**Classification (evidence-bounded, not overstated):**

1. **Not an application defect** — no evidence of a source-caused failure: the step's inputs
   (workflow file, manifest, lockfile, example source) are byte-identical across all four
   runs; cargo's own error exit is **101**, not 1; zero compiler diagnostics were emitted in
   any failing run; and the same crate executed fresh end-to-end on `743dedd` under the
   identical command at 09:13.
2. **Not a test-harness defect** — step 17 builds the fixture; no test is involved; step 18
   (the verifier) never ran.
3. **Runner/environment defect (strong evidence), with a contributing workflow configuration
   defect** — the pass/fail boundary falls between 09:13 and 10:05 UTC on an unchanged
   workflow and unchanged source: three distinct agents failed ≤3s with exit 1 and no output,
   exactly the signature of the step's process dying before cargo could operate — default
   **pwsh** resolving `cargo` from the agent's inherited environment. On `windows-latest`
   this is a documented-in-repo hazard (the workflow's own Perl step exists because tools
   intermittently vanish from later-step PATH on this image), and `dtolnay/rust-toolchain`
   appends `CARGO_HOME\bin` to `GITHUB_PATH` only when rustup is **not** preinstalled — so
   bash-resolvability and pwsh-resolvability of cargo can diverge exactly as observed (every
   bash cargo step in every run, green; the single pwsh cargo step, red). The image-roll
   explanation is **not** supported (win25/20261124.341 rolled 2026-11-25, before the green
   pass; its changelog lists no Rust change); the ~10:00 UTC boundary is observed but not
   self-explanatory — most consistent with a rollout/rotation of the `windows-latest` agent
   pool during that morning.
4. **Not conclusively provable from here** — raw step-17 logs are irretrievable (GitHub
   log/blob hosts unreachable from this sandbox; `curl` to the signed blob URL fails at the
   TLS handshake / NXDOMAIN; the API only yields annotations: "Process completed with exit
   code 1." (`.github`)). The failure is **reproduced** (three times) but **not reproducible
   on demand** (no Windows in this sandbox); the decisive experiments — one green step-17 run
   on this exact SHA, or a `shell: bash` conversion with unchanged failure — cannot be
   performed in-session.

**Exactly stated:** a runner/PATH-launch failure on the default pwsh shell affecting only the
one cargo step not running under `shell: bash`, onset between the `743dedd` green run
(09:13 UTC) and the `bfcc0e3` red run (10:05 UTC), three agents, unchanged source and
workflow. *Runner/environment defect (strong evidence, not conclusively proven) + workflow
configuration defect (contributing, remediable).* **Not** a defect in the M2 change set;
**not** established harmless either — the only clean close is a green re-execution (§5, §9)
and/or the maintainer-authorized diagnostic edit (§4, §9).

## 4. Stage C — CI recovery attempt (what was available, what happened)

Goal: execute `windows-local` against `arena/7a055bf0-sornio` so it checks out exactly
`a7851fd`, on identical source, providing the decisive mutation against §4's hypothesis.

Pre-flight checks (all performed):

- Workflow file exists on the **default branch** `main` ✔ (dispatch prerequisite satisfied);
- `a7851fd`'s copy of `windows-local.yml` declares `workflow_dispatch` ✔; no `inputs:` block
  (dispatch runs default-branch config semantics against the selected ref);
- Checkout for dispatch = the selected ref → **tested SHA would be `a7851fd`** (head unchanged);
- `pull_request` event (the existing red run) checks out `refs/pull/204/merge` — note this
  distinction when comparing any future dispatch run;
- Credential capability probes: `GET /repos/…/actions/permissions` → **403**
  "Resource not accessible by integration"; `GET /repos/…/actions/permissions/workflow` →
  **403**; `GET /repos/…/actions/workflows` → **404** (permission-scoped credential, no
  Actions read);
- **Dispatch attempt**: `gh workflow run windows-local.yml --ref arena/7a055bf0-sornio` →
  **HTTP 403 — "Resource not accessible by integration"** (`…/actions/workflows/396609582/dispatches`).
  No run was created; nothing was dispatched, pushed, or re-fired.
- `gh run rerun 46251355677 --failed` → refused earlier ("cannot be rerun; its workflow file
  may be broken"); re-verified unchanged today (§Appendix).

**Outcome: dispatch is not available to this credential.** No workflow file was edited
(an edit is permitted only after explicit maintainer authorization, which was not given), no
commit was fabricated to trigger CI, and no third-party runner was used.

**Minimum action to unblock (maintainer):** one of

1. (UI) Actions → "Windows local workspace" → "Run workflow" on `arena/7a055bf0-sornio` —
   requires any maintainer session with Actions write; nothing else; **expected tested SHA:
   `a7851fd`**; or
2. `gh workflow run windows-local.yml --ref arena/7a055bf0-sornio` with an Actions-enabled
   token; or
3. push any new head to the PR branch (PR synchronize re-fires `windows-local` automatically);
4. If the maintainer suspects the runner, or wants permanent immunity: authorize a
   **diagnostic-only** workflow commit on the PR branch converting step 17 (and its Linux
   twin) to the same `shell: bash` + `tee` + `::error::` pattern as steps 10/11. That is a
   shared-infrastructure edit and was deliberately **not** performed here.

## 5. Updated acceptance matrix (Stage E)

| Gate | Required evidence | Status |
|---|---|---|
| Rust compilation | Actual compiler execution | **PASS (Linux CI `a7851fd`, debug+release)** · **Windows: no fresh compile since `743dedd`; `a7851fd` Windows steps 10–12 cache-reused** · this branch: NOT RUN |
| SQLite tests | Executed test results | **PASS** (CI native suites `a7851fd`; local SQL-semantics 17/17, 8/8, 5/5) |
| Date-boundary tests | Executed test results | **PASS** (CI Linux debug+release `a7851fd`; local semantics harness 17/17; Windows: exit-0 via cache-reused binaries — INFERRED per-test) |
| Windows native fixture | Actual Windows runner | **FAIL — UNRESOLVED** (`bfcc0e3`, `5c7f999`, `a7851fd`, exit 1 each, ≤3s; §4). Last green: `743dedd` (09:13 UTC) |
| Browser | Exact-SHA CI | **PASS** — `a7851fd`, run `46251355680` (10m27s), job `141310078514` |
| PostgreSQL concurrency | Exact-SHA CI | **PASS** — `a7851fd`, run `46251355685` (1m14s), job `141310078553` |
| Dependency audit | Exact-SHA CI | **PASS** — `a7851fd`, run `46251355679` (4m40s), jobs `141310130569` / `141310130772` (audit + verifier 10/10) |
| WAL recovery | Executed failure/recovery tests | **PASS (partial)** — SQLite-level WAL/checkpoint/integrity executed locally 8/8; Rust crash/publish-fault suites executed green in CI (`a7851fd` step 7, browser; `bfcc0e3` Windows steps 10–11). **Windows forced-termination end-to-end: NOT re-verified** (step 17/18 blocked) |
| Windows directory durability | Native Windows evidence | **PARTIAL / INFERRED** — the flush path compiled and executed inside the Windows suites (exit 0); no dedicated durability-measurement harness; FFI `FILE_FLAG_BACKUP_SEMANTICS`+`FlushFileBuffers` is review-verified + compile-verified only |
| Power-loss durability | Physical or valid dedicated harness | **BLOCKED — not claimed** (no FS/power-cut harness exists for Windows; `MoveFileExW` without `MOVEFILE_WRITE_THROUGH` in tempfile's `persist()`; `FlushFileBuffers` on the directory is the strongest supported lever, not a physical write-through proof) |

## 6. Outstanding risks

1. **Windows fixture gate unresolved** — the milestone's headline acceptance artifact
   (`cashier_review_bridge.exe` + native scale + damaged-return recovery) does not exist on
   any host for `a7851fd`; everything downstream (step 18 verification, installed-app lifecycle
   checks) is blocked with it.
2. **PATH flakiness class may recur under pwsh** in any default-shell step invoking a
   preinstalled toolchain; the Perl-step precedent shows this is a known, recurring hazard on
   `windows-latest` for this repository.
3. **Cache-reused test binaries on Windows** (`a7851fd` steps 10–12 never recompiled): the
   Windows evidence for *this exact SHA* rests on artifacts built at `743dedd` (fresh green
   09:11–09:47) plus cache-reuse on `bfcc0e3` (store crate recompiled — `Cargo.lock` changed,
   steps green); Windows-specific code paths (`cfg(windows)` FFI, `.exe` layout) received
   fresh end-to-end execution at `743dedd` (green, incl. the example fixture) and at `bfcc0e3`
   (store crate rebuilt; fixture step red for §4 reasons).
4. **This branch uncompiled** — `de8f6bb` never met a toolchain; the M2 set is proven only via
   the sibling twin. If this branch is ever merged/cherry-picked elsewhere, re-verify there.
5. **Power-loss durability absent** by construction of the environment; the report language in
   all M2 docs stays within the directory-flush claim boundary.
6. **Log retention** — the failing step's raw logs expire; after expiry §4/§Appendix becomes
   the authoritative record.
7. **Per-shop business timezone** — product decision; unchanged; the IST pin is correct for the
   launch market only.

## 7. What this report does NOT do (binding)

No merge, no release, no deploy, no force-push, no history rewrite, no branch/PR deletion, no
reset of the active branch, no PR modification, no ready-marking, no unauthorized workflow
edit, no fabricated evidence, no power-loss claim, no certification language stronger than
B-provisional, no editing of prior reports.

## 8. Certification verdict (final, evidence-scoped)

**Verdict: B — Implementation verified, limited acceptance gaps.**

- **Verified (by execution):** M2 date-boundary remediation semantics (17/17 local + CI Linux
  debug+release on `a7851fd`); transaction/WAL/integrity primitives (13/13 local); native
  lockfile/SQLCipher posture (10/10); Python Windows-evidence contracts (20/20 local; CI
  steps 15–16 on `a7851fd`); browser E2E (`a7851fd`); PostgreSQL concurrency (`a7851fd`);
  dependency audit (`a7851fd`); lint/types/build (`a7851fd`); Rust durability fault-injection
  suites (compiled+executed green in CI at `743dedd` and `bfcc0e3`, reused green on `a7851fd`); exact
  M2 content equivalence between `de8f6bb` and CI-tested `a7851fd` (§1, §2).
- **Limited acceptance gaps (all named, none silently waived):** (i) Windows native fixture
  gate red on `a7851fd` with a strong-evidence runner/environment classification that is
  **not proven** — closure: one green dispatch run on the PR branch (maintainer action, §4),
  or the §4-identified diagnostic edit + green run; (ii) power-loss durability **BLOCKED** —
  closure: a dedicated Windows FS/power-cut harness (physical machine) — out of scope of this
  environment permanently, or until such hardware exists; (iii) this branch never compiled —
  closure: any CI execution on a PR carrying this branch, or maintainer dispatch on it;
  (iv) FFI durability semantics INFERRED from suite green, not harness-measured.

**Why not A:** two hard gates cannot be evidenced (Windows fixture; power-loss).
**Why not D:** every implementation-facing gate that could execute is green; the single red
gate's failure signature (exit 1, ~2s, pwsh-default, zero diagnostics, unchanged workflow,
bash-green siblings, cargo error code mismatch) implicates the runner boundary, not the
implementation; no evidence in this milestone supports an implementation defect.
**Why not C:** there is no evidence of material technical issues in the implementation;
declaring C would manufacture a defect the evidence does not contain.
**Residual honesty clause:** if the maintainer's re-run attributes step 17 to the code, this
report's verdict reverts to **C/D**, and the M2 change set must be re-triaged against that
evidence. B is the evidence-bounded ceiling today — not a release blessing.

## 9. Minimum actions to close the remaining gaps (maintainer)

1. UI or token dispatch → `windows-local` on `arena/7a055bf0-sornio`; expect tested SHA
   `a7851fd`; a green run closes gap (i) and licenses upgrading this report to **A** (all gates
   green) via a short addendum, or at minimum retires the only red gate.
2. Optional but recommended: authorize the diagnostic workflow edit (step 17 → `shell: bash` +
   capture) to make any future recurrence self-describing.
3. Schedule (physical) Windows power-cut/FS harness work before any power-loss durability
   language; until then no public claim may exceed "directory-metadata flush implemented and
   recovery suites green".
4. Decide on this branch's disposition (its M2 twin `a7851fd` is what CI proved; if this
   branch is to ride along in a future integration, re-execute CI on the receiving branch).
5. PR #204 stays draft; PR #203 unchanged; merge only after gap (i) closes.

## 10. Exact identifiers (Appendix)

- Active branch: `arena/ba287d8e-sornio` @ `de8f6bbedd50d1ab63dea2f6ef668748dda7acbc`
  (clean at the time of Stage A verification; pushed `…..de8f6bb` earlier this session:
  `335cda1..0209ed4..5e71fe3..de8f6bb`). This report is committed on top of `de8f6bb` in the
  immediately following commit — the branch tip therefore advances by exactly that report
  commit; no other file changes.
- Sibling/PR #204: head `a7851fda89582f5dc08207f947e659f677c0ac7c` (unchanged; verified
  `ls-remote` 2026-11-29).
- Runs (a7851fd): browser `46251355680`/job `141310078514` PASS; local-windows
  `46251355677`/job `141310078385` FAIL step 17; PG `46251355685`/job `141310078553` PASS;
  CI `46251355679`/jobs `141310130569`+`141310130772` PASS. (bfcc0e3: browser `46250365428`
  FAIL step 6 fmt; PG `46250365426` FAIL step 13; CI `46250365478` PASS; local-windows
  `46250365392`/job `141306983550` FAIL step 17 @10:05:28→31. 5c7f999: browser
  `46250993711` FAIL step 6 fmt/7; local-windows `46250993736`/job `141308960758` FAIL
  step 17 @10:12:25→27. 743dedd: browser `46244766513` PASS; PG `46244766498` PASS; CI
  `46244766501` PASS; local-windows `46244766485`/job `141289295237` PASS, step 17
  @09:13:14→09:13:20.)
- **Erratum for the earlier report** (`docs/reviews/2026-11-29-m2-date-boundary-windows-durability.md`):
  its §3 table and §5/Appendix claim the fixture step "passed on `bfcc0e3` (09:13:14→09:13:20)".
  That green point was actually **`743dedd`** (job `141289295237`); `bfcc0e3`'s step 17 FAILED
  (3s, exit 1, 10:05:28→31). The earlier report is preserved unedited; its D-verdict inputs are
  strengthened, not weakened, by the correction.
- Rerun refused: `gh run rerun 46251355677 --failed` → "cannot be rerun; its workflow file
  may be broken". Dispatch refused: `gh workflow run windows-local.yml --ref
  arena/7a055bf0-sornio` → HTTP 403 "Resource not accessible by integration"
  (`workflows/396609582/dispatches`); read endpoints 403/404 (permission-scoped credential).
- Runner agents: `…064` (743dedd) — step 17 PASS; `…067` (bfcc0e3) — FAIL (3s);
  `…072` (5c7f999) — FAIL (2s); `…079` (a7851fd) — FAIL (2s); all `windows-latest`,
  GitHub-hosted pool; the pass/fail boundary falls between ~09:13 and ~10:05 UTC on an
  unchanged workflow and unchanged source.
- Log endpoints: `GET /actions/jobs/141310078385/logs` → signed blob URL
  (`productionresultssa15.blob.core.windows.net/…se=…11:05:46Z…`) → `curl` TLS handshake
  failure/host unresolvable; annotations: "Process completed with exit code 1." (`.github`).
- Image check: Windows Server 2025 image roll `win25/20261124.341` (released 2026-11-25) predates
  the green passes; its changelog lists no Rust change — image-roll explanation unsupported.
- Executed locally: node v22.22.3 (`node:sqlite`, experimental), Python 3.11.2 + venv Pillow
  12.0.0; harnesses `/tmp/m2-verify/{date_boundary_exec,wal_integrity,txn_atomicity}.mjs`
  (not committed to the repo — this report is the record).
