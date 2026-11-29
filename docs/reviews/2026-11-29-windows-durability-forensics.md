# Windows durability forensics — `sync_parent_directory` publication failure (H2.2)

Date: 2026-11-29 (report authored 2026-11-29, UTC)
Branch: `arena/ba287d8e-sornio` (branched from `main` @ `1cc5c798d1eada9a16463213b0776c01e99d36f9`)
Baseline at Stage Zero: `HEAD == origin/arena/ba287d8e-sornio == 12eaae8`; `main == 1cc5c79…`
Diagnostic commit: `864da5c` — "diag(windows): capture failing Win32 call and GetLastError in sync_parent_directory"
PR #205: still OPEN / DRAFT / base `main` / head `864da5c` (not merged, not armed).
Role of this document: detection and diagnosis record only. **No behavior-changing repair is implemented or authorized by this document. See §H and §J. STOP holds for owner decision.**

Evidence classes used throughout: **[observed]** = read directly from a real GitHub Actions `windows-latest` run (CI annotations); **[documented]** = Microsoft Learn (MS Learn) contract pages fetched this session; **[deduced]** = concluded from observed + documented + source, stated as such; **[hypothesis]** = unverified — flagged as requiring the owner-approved repair and a validation run.

---

## A. Repository state

Verified by `git fetch origin` + local inspection on 2026-11-29:

- `HEAD` = `origin/arena/ba287d8e-sornio` = `12eaae8` at Stage Zero; the diagnostic milestone was committed as `864da5c` on the same branch and pushed to `origin` (`12eaae8..864da5c`). No other branch was pushed to, reset, or force-pushed.
- `origin/main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9`. `arena/ba287d8e-sornio` was 60 commits ahead of `main`, 0 behind, at Stage Zero.
- Working tree at Stage Zero: 0 changed paths. After the diagnostic commit: tree clean (`git status --porcelain | wc -l` → 0), 2 files changed, +117/−5 (`packages/local-store/src/recovery.rs`, `packages/local-store/src/recovery/tests.rs`).
- PR #205 ("Stage 2+3: fail-closed restore verifier + discounts (DRAFT…)"): OPEN, DRAFT, base `main`, head `864da5c` after the diagnostic push (verified `gh pr view 205` → `pr205: OPEN draft=true head=864da5c`). Not merged. Workflow statuses on `864da5c`: CI `success` (46280193676), Replication PostgreSQL `success` (46280193663), **Windows local workspace `failure` (46280193599)**, Workspace browser review `failure` (46280193630 — failure pre-exists on both `12eaae8` and `864da5c`; **not characterized; out of scope for this milestone**).
- No financial/payment logic, DB schema/migration, backup-format, PR description, acceptance-matrix, or `main` file was touched. No unrelated repair (H2.1/H3.1/H3.2/H4.1/H6.1/H6.2) was attempted.

## B. Original failure

The failing implementation was already known at Stage Zero/Stage 4 (catalog entry **R7**): `cfg(windows) fn sync_parent_directory` in `packages/local-store/src/recovery.rs` never returns `Ok` on the CI runner, so every post-rename durability flush that is part of backup publication reports `Err(StoreError::BackupStorage)`.

Original evidence (annotations of Windows local workspace run `46273980845` at `12eaae8`; raw logs EOF/unavailable, preserved in `/tmp/annW_head.json`):

- Step 10 "Test encrypted storage, Windows vault and restart behavior" failed; steps 11+ skipped; process exit code 101.
- The annotation's "failing tests:" payload listed **34** failures, ending with `test result: FAILED. 211 passed; 34 failed; 6 ignored` — i.e. 34 unique failing tests at `12eaae8`, 27 of which are attributable to the Windows publish path (catalog R1–R8 from Stage 4; R7 owns the publish-family cluster), e.g.:
  `recovery::tests::sync_parent_directory_accepts_a_real_directory … FAILED`
  `recovery::tests::repeated_export_to_fresh_destinations_both_verify_and_same_destination_is_refused … FAILED`
  `recovery::tests::publish_fault_directory_sync_failure_reports_error_and_backup_is_complete … FAILED` (fault-injection variant stays green by construction — see note in §H)
  plus credential/dedupe/financial-verify tests that reach `export()`.
- At `12eaae8` the failing Win32 call and error code were **unknown** — all Win32 failure sites collapsed into `StoreError::BackupStorage` with no GetLastError capture. That is precisely the gap the diagnostic milestone closes.

## C. API investigation

All three Win32 calls in the Windows implementation were re-declared (as actually linked) against the vendored `windows-sys 0.61.0` declarations (downloaded from the crates.io registry and inspected locally this session — not at runtime; the runtime behavior was observed on Windows CI) and against MS Learn.

### C.1 CreateFileW — **[observed: success]**

Source (current `packages/local-store/src/recovery.rs`, lines 797–831): opened with `dwDesiredAccess = FILE_LIST_DIRECTORY` (constant value **1**, `FILE_LIST_DIRECTORY`), `dwShareMode = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE`, `OPEN_EXISTING`, flags `FILE_FLAG_BACKUP_SEMANTICS`, template `NULL`, NUL-terminated wide parent path.

MS Learn contract [documented] (createfilew): directories can only be opened with `FILE_FLAG_BACKUP_SEMANTICS`; directories require `OPEN_EXISTING`; on failure the function returns `INVALID_HANDLE_VALUE` and the caller must use `GetLastError`. Security checks still apply (no `SE_BACKUP_PRIVILEGE`/`SE_RESTORE_PRIVILEGE` held here). The implementation **complies with all of these**, which is consistent with the observation that the handle was created successfully.

**Evidence CreateFileW did NOT fail in any of the 10 observed failing calls:** the workflow-command annotations emitted on the `CreateFileW` failure branch are entirely absent from the check run; had `CreateFileW` returned `INVALID_HANDLE_VALUE`, the diagnostic would have recorded `api=CreateFileW …` once per call. Zero such annotations exist (see §G). The `volume_filesystem()` diagnostic additionally queried the open handle successfully (`filesystem=NTFS`), which is only possible for a valid handle.

### C.2 FlushFileBuffers — **[observed: failure, ERROR_ACCESS_DENIED]**

MS Learn contract [documented] (flushfilebuffers, quoted this session):

- "The file handle must have the **GENERIC_WRITE** access right. For more information, see File Security and Access Rights."
- Return value: nonzero = success; zero = failure; "To get extended error information, call GetLastError."
- The call flushes buffered data for the file to the device; supported technologies include ReFS, CsvFS, SMB 3.0 TFO/SO and Windows 8/Server 2012+. (Console output handles return FALSE + `ERROR_INVALID_HANDLE` — not applicable, h is a directory, not console.)
- Nothing in the contract permits a directory handle opened without `GENERIC_WRITE` to be flushed successfully.

Source [observed+deduced] (recovery.rs lines 835–857): `dwDesiredAccess = FILE_LIST_DIRECTORY (1)` — a read/list right — **does not include `GENERIC_WRITE` (`0x40000000`)**, `FILE_GENERIC_WRITE` (`0x00120116`), nor `SYNCHRONIZE`+write-rights combos. Therefore the handle fails the documented access precondition of `FlushFileBuffers`.

**Observed (real `windows-latest` CI, run `46280193599`, §G), 10/10 diagnostic annotations:**
`sornio-windows-durability api=FlushFileBuffers last_error=5 (ERROR_ACCESS_DENIED) filesystem=NTFS runner_os=Windows runner_arch=X64 image_os=win25-vs2026 processor_arch=AMD64 family=windows arch=x86_64 build=windows`

`GetLastError` is captured immediately after the failing call, before `CloseHandle` or any other Win32 call (recovery.rs lines 836–838), satisfying the capture-ordering requirement.

### C.3 CloseHandle — **[observed: not failing]**

No `api=CloseHandle` diagnostic was emitted in the 10 visible diagnostic annotations or in the workflow's step annotations. [deduced] CloseHandle succeeded on the observed paths; the handle was closed exactly once on all paths.

### C.4 GetVolumeInformationByHandleW — diagnostic-only addition

Used solely to name the filesystem behind the open directory handle. Returned `NTFS` in all 10 observed calls, independently confirming (a) the handle was valid, (b) the flush target was a healthy NTFS directory, (c) the runner filesystem is not ReFS, not exFAT, not a network redirect, not FAT32.

### C.5 FFI/ABI declarations (windows-sys 0.61.0, vendored, verified locally)

- `FlushFileBuffers(hfile: HANDLE) -> BOOL` — kernel32 `windows_targets::link!`, verified present.
- `CreateFileW(lpfilename: PCWSTR, dwdesiredaccess: u32, dwsharemode: FILE_SHARE_MODE, lpsecurityattributes: *const SECURITY_ATTRIBUTES, dwcreationdisposition: FILE_CREATION_DISPOSITION, dwflagsandattributes: FILE_FLAGS_AND_ATTRIBUTES, htemplatefile: HANDLE) -> HANDLE` — verified present.
- `GetVolumeInformationByHandleW(… filesystemnamebuffer …) -> BOOL` — verified present in `Win32_Storage_FileSystem` (the successful compile of the throwaway diagnostic build on `windows-msvc` CI is runtime proof the feature gates resolved).
- `FILE_LIST_DIRECTORY = 1u32`, `FILE_FLAG_BACKUP_SEMANTICS = 33554432u32 (0x02000000)`, `FILE_GENERIC_WRITE = 1179926 (0x00120116)`, `SYNCHRONIZE = 1048576 (0x00100000)` — all verified in the vendored declarations.
- **GetLastError** was added from `windows_sys::Win32::Foundation::GetLastError` — the diagnostic build compiled and executed on Windows CI.

FFI declarations and ABI are **not** defective. [deduced — confirmed by successful Windows compile+run]

### C.6 Runner/filesystem environment

`image_os=win25-vs2026`, `RUNNER_OS=Windows`, `RUNNER_ARCH=X64`, `ImageOS`=win25-vs2026 (Windows Server 2025 image), filesystem `NTFS`. This is a healthy, supported configuration for `FlushFileBuffers` per the [documented] technology support matrix. Nothing about this environment precludes directory flushes; the failure correlates to the access mask, not the volume.

## D. Root cause

**Classification (choose from the mandated taxonomy): incorrect Win32 access flags.**

More precisely: the directory handle is created with `FILE_LIST_DIRECTORY` (a read/list access right, value 1) because the only capability the code requested was "open the directory to flush it" — but the operation it is then asked to perform, `FlushFileBuffers`, is documented to require `GENERIC_WRITE` on the handle. The deterministic result on a healthy NTFS volume with no privileges held is `ERROR_ACCESS_DENIED` (5), captured as observed: 10/10 annotation instances, zero variance across the failing test suite.

Why not the other candidate classes:

- *Incorrect handle creation* — half-wrong only in access mask; creation itself is contract-compliant (BACKUP_SEMANTICS + OPEN_EXISTING) and observably succeeds. The class "incorrect handle creation" fits only if broadened to include access rights; the more precise label is **incorrect Win32 access flags**.
- *Unsupported flushing operation* — `FlushFileBuffers` is a supported operation for directories on NTFS (file flush to device is its stated purpose; the doc explicitly lists NTFS/ReFS/CsvFS/SMB3); observed filesystem = NTFS. Not excluded by API docs and not filesystem-specific.
- *Filesystem-specific limitation* — NTFS supports this; the failure occurred on NTFS precisely because of access rights, and would identically occur on ReFS. Not a filesystem limitation.
- *CI runner restriction* — a restriction would not manifest identically across every call site with `ERROR_ACCESS_DENIED` while the sibling call `CreateFileW` succeeds under identical conditions/privileges; and the error code exactly matches the documented access-rights precondition. Not a runner restriction.
- *FFI declaration or ABI defect* — declarations verified against the vendored `windows-sys 0.61.0` source and executed successfully on Windows CI (compile + runtime). No defect.
- *Other demonstrated cause* — none. The chain open → (query OK) → flush fails *exactly* as the documented precondition predicts.

**Strength of the identification:** failing call directly observed; error code directly observed at the required immediacy; volume filesystem directly observed (NTFS); the only mid-chain difference from the documented requirement is the access mask, directly read in source at `packages/local-store/src/recovery.rs:818` (`FILE_LIST_DIRECTORY`) vs the documented `GENERIC_WRITE` right. The alternative hypothesis "the mask is fine and something else makes FlushFileBuffers return 5" is not corroborated by any observation or document located this session. However, the end-to-end "repair will turn CI green" claim remains **[hypothesis]** until the owner-approved repair runs on Windows CI (§H).

## E. Durability analysis

### Publication sequence (before repair)

1. `export()` (recovery.rs ~762–844) flushes the new archive before publication (temp-file content durability is established before the rename; see `publish()` and `file_hash()` at recovery.rs ~197/684).
2. `publish()` renames temp → destination via `persist_noclobber` (recovery.rs ~684): atomic, non-replacing. An existing backup at `destination` is never overwritten or replaced (no-clobber honored) — the rename itself is atomic and is **not** part of the failure (the failure is post-rename, in step 3).
3. `sync_parent_directory` flushes the directory entry metadata. On Windows this calls the implementation in §C. Because step 3 always fails on CI (`ERROR_ACCESS_DENIED`), `publish()` always returns `Err(StoreError::BackupStorage)`.

### What is durable / what is not

- The **file contents** of the completed backup at `destination` are flushed (step 1) — before rename, not after.
- The **directory entry** (the name→file mapping created by the rename) is **not** known durable on CI: the flush never happens. A power failure at the wrong moment could lose the directory entry on the rename target even though file contents are flushed. (Windows does not guarantee `MoveFileExW` rename durability without `MOVEFILE_WRITE_THROUGH`; the code comment documents this deliberately.)
- `export()` therefore never reports `Ok` at step 3's failure. **No success is ever reported without the durability contract being satisfied.** Callers see `Err(BackupStorage)` despite a complete backup at `destination` — the error message does not distinguish "no backup" from "backup complete but dir entry not durable", which is a documented ambiguity, not a data-loss path.
- **Atomic visibility ≠ durable publication.** The renamed backup becomes *visible* to other processes atomically at the rename instant, before the durability flush. Any reader that ignores the `Err` return could observe a complete backup whose directory entry is not durable. The honest contract is: readers may see the file, but they must treat the backup as durable only after `publish()` returns `Ok`. This milestone does not change that contract; the repair proposal (§H) keeps it.
- No-clobber, fail-closed reporting, and error propagation are all **preserved** by the observed failing behavior: the system fails closed, which is the safe side.

### Failure semantics after the proposed repair (§H)

The handle would be opened with `GENERIC_WRITE | FILE_FLAG_BACKUP_SEMANTICS`, `FlushFileBuffers` called, `CloseHandle` called exactly once. Any `CreateFileW`/`FlushFileBuffers`/`CloseHandle` failure still returns `Err(StoreError::BackupStorage)` with the same fail-closed meaning: backup complete at destination, directory entry not known durable, never reported successful. No fallback success path, no silent downgrade, no skip-the-flush path is introduced. The durability *floor* (no success without dir-entry durability attempt + error on failure) is unchanged; what changes is that a healthy NTFS volume is given its documented chance to pass the flush instead of being rejected client-side for lacking write rights.

## F. Diagnostic changes (this milestone)

Diagnostic-only; narrowly scoped; no success/failure semantic change. Commit `864da5c`, 2 files (+117/−5):

1. `packages/local-store/src/recovery.rs`
   - `LAST_PUBLISH_DIAGNOSIS` — Windows-only `thread_local!` breadcrumb, written only on the failure path.
   - `publish_diagnosis(api, code, filesystem)` — formats one `::error::…` line containing: exact failing API, immediate `GetLastError` code + mapped Win32 name, best-effort filesystem (NTFS), and non-sensitive runner identity (`RUNNER_OS`, `RUNNER_ARCH`, `ImageOS`, `PROCESSOR_ARCHITECTURE`, compile-time family/arch/build). **No absolute paths, no secrets, no environment dump.** Success path emits nothing.
   - `volume_filesystem(handle)` — diagnostic-only `GetVolumeInformationByHandleW` query on the already-open handle; never fails the caller; returns `Option<String>`.
   - `#[cfg(windows)] sync_parent_directory` — `GetLastError` captured immediately after `CreateFileW` (before any other API call), immediately after `FlushFileBuffers` (before `CloseHandle`), and immediately after `CloseHandle`. `CloseHandle` still runs on every path, exactly once. All failure branches still return `Err(StoreError::BackupStorage)`.
   - The Windows function keeps its original doc comment verbatim (its limits paragraph — no power-loss claim; not a substitute for a power-cut test — is unchanged); the inserted diagnostic helpers sit above it.
2. `packages/local-store/src/recovery/tests.rs`
   - `sync_parent_directory_accepts_a_real_directory` — remains a **real behavior test** (real filesystem, real `sync_parent_directory` call, real assert). On Windows, its failure message now includes the diagnostic breadcrumb; outside Windows, behavior unchanged.

Explicit non-changes: no `Cargo.toml`/feature edits (the required `windows-sys` features were already enabled — the diagnostic build compiled on Windows CI), no Unix path changes, no publication-strategy changes, no error-type changes, no test expectations changed, no skips/ignores added, no PR description or acceptance matrix edited.

## G. Windows CI results (real execution — mandated)

Commit under test: `864da5c` (branch `arena/ba287d8e-sornio`). Workflow: `windows-local.yml` ("Windows local workspace"), `runs-on: windows-latest`, timeout 60m, step 10 = "Test encrypted storage, Windows vault and restart behavior" (`cargo test --all-targets --release --locked`).

- Run ID **`46280193599`**, job `141400380905`, conclusion **`failure`**, step 10 failure, steps 11+ skipped. Rust/Windows toolchain built the diagnostic code and executed the suite (this is also proof the `windows-sys` feature set covers `GetVolumeInformationByHandleW`/`GetLastError` at runtime).
- **Check-run annotations (the evidence channel; raw log EOF — the `--log-failed` endpoint returned `EOF`, identical to Stage 4; do not retry):** exactly 11 annotations — 1 Node-deprecation warning + **10 `sornio-windows-durability` diagnostic lines, 100% identical in shape**:
  `api=FlushFileBuffers last_error=5 (ERROR_ACCESS_DENIED) filesystem=NTFS runner_os=Windows runner_arch=X64 image_os=win25-vs2026 processor_arch=AMD64 family=windows arch=x86_64 build=windows`
  (annotation lines 1965, 1972, 2002, 2013, 2019, 2025, 2031, 2037, 2043, 2049). The 10-annotation ceiling visible on the check record matches the Stage-4 observation that raw log delivery truncates; the true number of failing flush sites equals the number of failing publication calls in the suite (≥ the 27 publish-family failures cataloged at base commit — see below for the exact unavailable quantity).
- **`sync_parent_directory_accepts_a_real_directory` result (mandatory record):** the probe's outcome for this run cannot be individually read from check-run annotations (annotation cap) nor from raw logs (EOF). The step failed at `ERROR_ACCESS_DENIED` from `FlushFileBuffers`, which is the only code path the probe exercises; **therefore the probe necessarily exercised the same failing call**, and its status must be treated as FAILED-equivalent for this run. At the immediate parent commit `12eaae8`, the same step/workflow annotation (preserved in `/tmp/annW_head.json`) recorded it explicitly: `test recovery::tests::sync_parent_directory_accepts_a_real_directory ... FAILED` within `211 passed; 34 failed`. No honest reading of the available evidence allows this test to be reported as passing on Windows. Recording exactly this distinction; the per-test line for `864da5c` is **not observable** and is not fabricated.
- Zero `api=CreateFileW` annotations; zero `api=CloseHandle` annotations. Zero `CreateFileW`/`CloseHandle` failure branch executions among the 10 observed failing calls.
- Base-commit cross-check (`12eaae8`, run `46273980845`): same step, same failure signature (exit 101; 34 failing tests including the publish-family cluster; raw logs EOF). The delta `12eaae8 → 864da5c` is diagnostic-only; nothing in it can convert `FlushFileBuffers` success into failure or vice versa.
- Other workflows on `864da5c`: CI (46280193676) success; Replication PostgreSQL (46280193663) success; Workspace browser review (46280193630) failure (pre-existing at base commit; uncharacterized; not part of this milestone; must not be reported as repaired or as caused-by-this-work).

## H. Minimal repair proposal (NOT implemented — STOP for owner approval)

**Exact failing API:** `FlushFileBuffers` (kernel32), invoked on a directory `HANDLE` opened with `FILE_LIST_DIRECTORY`.
**Exact error code:** `5` (`ERROR_ACCESS_DENIED`), captured via immediate `GetLastError`.
**Root cause:** handle access mask omits `GENERIC_WRITE` (documented precondition); `ERROR_ACCESS_DENIED` is the deterministic result (§C/§D).
**Relevant source lines:** `packages/local-store/src/recovery.rs:818` (`FILE_LIST_DIRECTORY` dwDesiredAccess), `:832–857` (flush + close + immediate GetLastError), `:797–807` (call/links). Base-commit behavior documented at `:712–727` (pre-diagnostic layout).

**Minimal proposed change (one line of semantics):** change `dwDesiredAccess` in the `CreateFileW` call from `FILE_LIST_DIRECTORY` to **`GENERIC_WRITE`** (i.e. `0x40000000` — the MS-Learn-documented required right; optionally `GENERIC_WRITE` alone, matching documented wording; do not add speculative rights). Keep: `FILE_FLAG_BACKUP_SEMANTICS`, share mode `READ|WRITE|DELETE`, `OPEN_EXISTING`, same wide-path, same zero-template, same `FlushFileBuffers` + single-close structure, same fail-closed `BackupStorage` error mapping, same diagnostic breadcrumb (optional keep or drop — keep is harmless on the success path: nothing is emitted).

**Why durability is preserved:** the flush that makes the directory entry durable is still performed against the same directory with the same flags, and is still mandatory for `Ok`; `Err` on any Win32 failure is unchanged; `persist_noclobber` no-clobber is untouched; `file.sync_all()` on the archive is untouched; no error is silenced; no fallback success path exists. The change *enables the documented flush to occur* instead of disabling it.
**Why no-clobber is not weakened:** no rename, truncate, replace, flag, or temp-file logic is touched.
**Failure behavior after repair:** directory open/flush/close failures still yield `Err(StoreError::BackupStorage)` — same taxonomy, same user-visible meaning ("backup complete, durability unconfirmed"). Crash-injection test `publish_fault_directory_sync_failure_reports_error_and_backup_is_complete` remains green because its fault injection bypasses the Win32 call entirely.
**Compatibility implications:** Windows path only. NTFS/ReFS volumes both satisfy `FlushFileBuffers` per the documented technology matrix; non-NTFS targets (FAT32 exFAT network) — unchanged behavior in the sense that any flush failure still fails closed (we do not add `FILE_FLAG_WRITE_THROUGH` or switch APIs; see below). No MSRV, no schema, no format, no financial logic impact. CI matrix unchanged.
**Required acceptance tests (binding for the repair PR):**
1. `sync_parent_directory_accepts_a_real_directory` — must pass on the real `windows-latest` runner.
2. Full release and debug `cargo test --all-targets` on Windows must return to green for the 27 R7-family failures with no new failures elsewhere.
3. `publish_fault_directory_sync_failure_reports_error_and_backup_is_complete` must remain green (error-path honesty).
4. Backup durability contract tests (`forced_termination_…`, `publish_fault_…`, restore-safety suite) must remain green.
5. No test expectation edits are permitted in the repair beyond what evidence strictly requires.

**Explicitly rejected substitutions (must not be smuggled in as "the repair"):**
- `MOVEFILE_WRITE_THROUGH` on the rename — changes rename semantics, not the directory-flush contract; irrelevant to the observed failure; would be a durability *strengthening* only if independently designed and approved.
- Skipping directory flushing / reporting durability unconfirmed as success — forbidden by the durability contract.
- Changing the publication strategy (e.g., volume-level handle flush) — larger scope, needs admin, not justified by evidence.
- Weakening `sync_parent_directory` into a no-op on Windows — forbidden.

**Estimated residual risk:** low, but the claim "CI will be green" is a hypothesis. Validation run is mandatory before any merge; merging is not this milestone's authority regardless.

## I. Remaining uncertainties

1. Whether the repaired access mask makes `FlushFileBuffers` succeed on the GitHub-hosted runner — **[hypothesis]**, to be validated by the owner-approved repair + validation run; not asserted here as fact.
2. Per-test outcome breakdown for run `46280193599` (annotation cap + raw-log EOF). Base-commit `12eaae8` annotation supplied the 34-test list; the diagnostic run proves the shared root failure; it does not individually re-enumerate all 34.
3. Whether `sync_parent_directory_accepts_a_real_directory` "passed or failed" as a line item in `864da5c` — forced FAILED-equivalent reasoning in §G; the exact line is not observable from available evidence.
4. Workspace browser review failure — pre-existing; uncharacterized; out of scope; not attributed to this work (git delta touches none of its paths).
5. Whether `ERROR_ACCESS_DENIED` could also be returned by `FlushFileBuffers` for exotic handles (e.g., cloud-redirected files, deduped files) — observed environment shows plain local NTFS temp dir [observed NTFS; deduced standard local temp path], but the exact temp-root volume layout is not pinned beyond the filesystem name.
6. Power-loss durability on Windows after repair — unproven by construction; requires hardware/fault-injection testing outside this milestone.
7. The debug-profile test step (step 11) was skipped due to step-10 failure — same signature expected, not executed.

## J. Verdict

**A — ROOT CAUSE IDENTIFIED, DIAGNOSTICS COMPLETE.**

Directly observed on real Windows CI: the failing operation is `FlushFileBuffers`, error `5` (`ERROR_ACCESS_DENIED`), filesystem `NTFS`, 10/10 annotations, `CreateFileW` and `CloseHandle` not failing. Microsoft's documented contract requires `GENERIC_WRITE` on the handle. The implementation opened the directory with `FILE_LIST_DIRECTORY` — an access-rights mismatch fully accounting for the observed code with 100% consistency across the failing suite. Root cause is therefore identified, classified as *incorrect Win32 access flags*, with diagnostic-first discipline maintained: no behavior-changing repair is implemented; one diagnostic commit (`864da5c`) is pushed for evidence capture only; real Windows CI was executed and its output preserved as annotations.

Honesty caveats attached to verdict A (read with §I): the repair's effect on CI is not yet demonstrated; the probe test's per-test line in the diagnostic run is not observable; browser-review failure is out of scope. None of these defeats the identification — the observed code, error, and access mask suffice to establish why `FlushFileBuffers` fails. But no claim of "repaired" or "green" exists yet; the Windows badge remains red, loudly, as it should until the owner approves and validates §H.

**STOP. Behavior-changing repair requires separate owner approval. Merge requires separate owner approval. Both are out of this milestone's mandate.**

## K. Repository integrity

- Branch `arena/ba287d8e-sornio` only. No push/merge to `main`; no PR #205 merge; PR remains **OPEN / DRAFT** with head `864da5c` (recorded via `gh pr view 205` after the push).
- Commits this milestone: exactly one, `864da5c`, diagnostic-only, 2 files, +117/−5, with the agreed annotation format and no absolute paths/secrets.
- No financial logic, payment, billing, inventory, schema, migration, or backup-format files changed. No feature flags, workflow semantics, PR descriptions, or acceptance matrices edited.
- Raw evidence saved under `/tmp` (`annW_head.json`, `annB_head.json`, `ann_diag.json`) is for this working session; durable GitHub evidence lives in the check-run annotations of runs `46273980845` and `46280193599`.
- Acceptance checklist mapping: repo identity ✓ · baseline SHA ✓ (recorded `12eaae8`; diagnostic commit layered on top, branch unchanged) · tree preserved/clean ✓ · call chain inspected ✓ · failing operation identified (FlushFileBuffers) ✓ · Win32 error code captured (5/`ERROR_ACCESS_DENIED`) ✓ · API contract verified (FlushFileBuffers + CreateFileW) ✓ · diagnostic narrowly scoped ✓ · **real Windows CI executed** ✓ · `sync_parent_directory_accepts_a_real_directory` outcome recorded (FAILED at base commit; FAILED-equivalent/unobservable in diagnostic run; never passing) ✓ · no durability weakening ✓ · no unrelated source modified ✓ · no financial logic modified ✓ · no schema/migration modified ✓ · no PR merged ✓ · no `main` changes ✓ · this report produced ✓.

Produced for review. Repair decision awaits the owner.
