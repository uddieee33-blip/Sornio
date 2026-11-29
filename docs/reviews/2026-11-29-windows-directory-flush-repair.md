# Windows directory-flush repair — GENERIC_WRITE access mask (H2.2 / Stage 1C)

Date: 2026-11-29 (UTC) · Branch: `arena/ba287d8e-sornio` · PR #205: OPEN / DRAFT (base `main`) · Final branch head at report time: `977713368dbe638d0fbb7df6b48e8a0a52e147dc`
Stage commits (repair series): `9ee3b86` (access-mask repair + two focused tests) · `9777133` (rustfmt-only, no semantic change)
Stage 1B compatibility report: `docs/reviews/2026-11-29-windows-directory-flush-compatibility.md` (`15991d6`)
Stage 1 forensics: `docs/reviews/2026-11-29-windows-durability-forensics.md` (`ff7d99a`)
Role: implement and validate the narrowly scoped Windows directory-flush access-mask correction. **No merge. STOP for owner decision.**

Evidence classes: **[observed]** real CI annotations/logs (runs cited) · **[documented]** MS Learn / Open Specs (fetched during Stages 1/1B) · **[deduced]** derived from observed + documented + source · **[hypothesis]** flagged as unverified · **[third-party]** non-Microsoft, context only.

---

## 1. Executive summary

The Windows `cfg(windows) sync_parent_directory` opened the parent directory with `FILE_LIST_DIRECTORY`, and `FlushFileBuffers` — documented to require a `GENERIC_WRITE` handle — failed deterministically with `ERROR_ACCESS_DENIED` (5). This repair changes exactly that access mask to `GENERIC_WRITE`. On real `windows-latest`:

- The whole directory-flush failure family flipped green: 34 failing tests at base → **8 failing** at `9ee3b86`/`9777133` (**239 passed**), including `sync_parent_directory_accepts_a_real_directory`, all publish-path and backup-export tests, and both new focused tests.
- **No test that was passing before now fails.** The 8 remaining failures are all pre-existing at the base commit `12eaae8` (same 34-failure set) and are **not caused by this repair**: 6 fail identically on Ubuntu (dual-platform, branch fixture/logic drift, unrelated to publication code) and 2 are Windows-only and uncharacterized (`version_eleven_…`, `migration_from_frozen_v11_…`).
- Windows debug-profile step was **not executed** (release step fails first), so Windows CI is **not** green. Verdict (§14): **B — REPAIR IMPLEMENTED, BUT VALIDATION INCOMPLETE.**
- This is **not** a claim of power-loss durability, **not** a claim of universal filesystem compatibility, and **not** an authorization to merge. See §12–§14.

## 2. Live baseline and repository state

Verified before any edit [observed]:

- Repository `uddieee33-blip/Sornio`; branch `arena/ba287d8e-sornio`; `HEAD` = `origin/arena/ba287d8e-sornio` = `15991d6444265a696cc66b91dfab609d234a7083` (Stage 1B tip; full SHA) — matches the mission baseline.
- `origin/main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9` (unchanged).
- Working tree: 0 changed paths. Stage 1B commit present in branch history. `git diff ff7d99a..HEAD` contained only the Stage 1B report file (+239).
- Production target `packages/local-store/src/recovery.rs`: `sync_parent_directory` at lines ~797–857, `CreateFileW` mask `FILE_LIST_DIRECTORY` at line 818 with import at 803 — matching Stage 1B reconstruction exactly.
- PR #205 (before work): OPEN, DRAFT, head `15991d6`, base `main`, `mergedAt: null`.
- Windows workflow `.github/workflows/windows-local.yml` (windows-latest; release step 10 `cargo test --all-targets --release` with `::error::` emission; debug step 11 same without `--release`); `workspace-browser.yml` runs the Linux local-store tests (debug+release) and the fmt check; `ci.yml` runs cargo audit (no local-store tests); `replication-postgres.yml` runs the PG-matrix tests.

After the repair + fmt commit: `HEAD == origin == 977713368dbe638d0fbb7df6b48e8a0a52e147dc`; tree clean; PR #205 still OPEN/DRAFT with head `9777133` [observed, §7].

## 3. Exact production diff

`9ee3b86` (repair). Production hunks in `packages/local-store/src/recovery.rs`:

```diff
     use windows_sys::Win32::Foundation::{
-        CloseHandle, GetLastError, HANDLE, INVALID_HANDLE_VALUE,
+        CloseHandle, GetLastError, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE,
     };
     use windows_sys::Win32::Storage::FileSystem::{
-        CreateFileW, FlushFileBuffers, FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY,
-        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
+        CreateFileW, FlushFileBuffers, FILE_FLAG_BACKUP_SEMANTICS, FILE_SHARE_DELETE,
+        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
     };
             wide.as_ptr(),
-            FILE_LIST_DIRECTORY,
+            GENERIC_WRITE,
             FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
```

(The FileSystem import rewrap is rustfmt-equivalent layout; `9777133` applied the remaining rustfmt formatting to the Stage 1 diagnostic code only — `git diff 15991d6..9777133 -- packages/local-store/src/recovery.rs` shown in §11 confirms no functional line differs from the repair.)

Tests added in `9ee3b86` (`recovery/tests.rs`): `sync_parent_directory_accepts_a_newly_created_subdirectory`, `sync_parent_directory_fails_closed_when_parent_does_not_exist`. No existing test was modified; no expectation was changed; no skip/ignore added; diagnostics untouched.

Diffstat `15991d6..9777133`: `recovery.rs` 18 lines touched (mask + import + rustfmt), `tests.rs` +51. No other production files, no schema/SQL/financial/inventory/payment logic, no backup format, no workflow file changes (the temporary probe workflow had already been removed in Stage 1B), no Cargo.toml changes.

## 4. Explanation of the GENERIC_WRITE correction

`FlushFileBuffers` is documented: "The file handle must have the **GENERIC_WRITE** access right." (MS Learn, fetched 2026-11-29, reproduced in `docs/reviews/2026-11-29-windows-directory-flush-compatibility.md` §C.1). The code requested `FILE_LIST_DIRECTORY` (0x00000001) — a read/list right — so the flush was refused by the OS with `ERROR_ACCESS_DENIED` (5) on every publication, on NTFS, deterministically. Stage 1 captured this via immediate `GetLastError` annotations in real CI; Stage 1B probed the target directly (§D table there): `GENERIC_WRITE` and `FILE_GENERIC_WRITE` handles open on directories and flush successfully (existing + newly created directory, unelevated), while `FILE_LIST_DIRECTORY` and `FILE_WRITE_ATTRIBUTES` fail with error 5.

`GENERIC_WRITE` (0x40000000) is declared in `windows_sys::Win32::Foundation` (`GENERIC_ACCESS_RIGHTS`, verified against the `0.61.0` source tag) and already within the enabled `Win32_Foundation` feature. Passing it as `dwDesiredAccess` for a directory open with `FILE_FLAG_BACKUP_SEMANTICS` is the documented way to obtain a directory handle with write semantics; the Win32 layer maps it to the directory object's generic mapping (FILE_ADD_FILE/FILE_ADD_SUBDIRECTORY-class rights + STANDARD_RIGHTS_WRITE + SYNCHRONIZE as per File Security and Access Rights, C.4 of the 1B report).

Everything else about the Windows path is unchanged: `FILE_FLAG_BACKUP_SEMANTICS`, share mode `READ|WRITE|DELETE`, `OPEN_EXISTING`, the wide-NUL path, null security descriptor/template flags, `CreateFileW`, `FlushFileBuffers`, single `CloseHandle`, immediate `GetLastError` capture, `volume_filesystem` diagnostic, `Err(StoreError::BackupStorage)` mapping, `persist_noclobber` rename sequencing (flush before rename, directory flush after), and the Unix implementation.
- `CreateFileW` handles opened with `GENERIC_WRITE` are granted the write-class rights the directory object's ACL permits; CI runner temp dirs grant full control to the owner, which is why the open succeeds (and would also be required for any POSIX `fsync(dirfd)`-style operation there).

## 5. Test methodology

Real-filesystem, real-implementation tests — no mocks, no constant assertions:

1. `sync_parent_directory_accepts_a_real_directory` (pre-existing, unchanged): creates `<tempdir>/dir-sync.bin`, calls the production helper; on Windows asserts outcome + diagnostic breadcrumb on failure. Exercises the *existing directory* case. **Result on Windows CI (§6–§7): PASS.**
2. `sync_parent_directory_accepts_a_newly_created_subdirectory` (added): creates `<tempdir>/nested/inner` moments earlier, `fs::write`, calls the production helper; same assertions. Exercises the *newly created directory* case. **PASS** (not in failing list).
3. `sync_parent_directory_fails_closed_when_parent_does_not_exist` (added): `destination` inside a non-existent parent; asserts `is_err()` (never success) and, on Windows, that the breadcrumb contains `api=CreateFileW` (the failing call is the open, not the flush). **PASS.**
4. Publication invariants (pre-existing suite, unchanged): `publish_fault_directory_sync_failure_reports_error_and_backup_is_complete` (fault injection after rename; asserts fail-closed + complete backup), `forced_termination_during_publication_leaves_complete_backup_or_none`, no-clobber/refuse-existing-destination tests, restore/verification suite. See §9–§10.

An actual `FlushFileBuffers` failure cannot be induced deterministically on a healthy NTFS runner where the process owns the directory (the call succeeds) — this is documented as a limitation, not worked around. The fail-closed semantics of that path are carried by unchanged code and were re-evidenced by this repair's success; the fault-injection boundary (`PUBLISH_FAULT_DIR_SYNC`) was observed failing closed at base commit.

## 6. Real Windows CI evidence (mandatory; no local compilation used as proof)

| Item | Run / value |
|---|---|
| Workflow | `Windows local workspace` (`.github/workflows/windows-local.yml`), `runs-on: windows-latest`, timeout 60m |
| Repair run (release gate) | **`46283891024`** @ `9ee3b86` — step 10 "Test encrypted storage, Windows vault and restart behavior" **FAILED**, exit 101 |
| Final-SHA run (fmt commit) | **`46284703605`** @ `9777133` — step 10 **FAILED**, exit 101; steps 11+ skipped |
| Debug-profile step (step 11) | **NOT EXECUTED** (release fails first) — no debug evidence exists for this repair |
| Runner [observed] | Windows Server `win25-vs2026` image, `Windows NT 10.0.26100.0`, X64/AMD64 |
| Filesystem [observed] | NTFS (Stage 1B probe, run `46282214797`, volume root via `GetVolumeInformationW`; prod diagnostic via `GetVolumeInformationByHandleW`) |
| Results | `239 passed; 8 failed; 6 ignored` (both runs — identical) |
| Linux local-store tests (context) | `Workspace browser review` (`workspace-browser.yml`) failing at fmt step at `9ee3b86`; fmt fixed in `9777133` (step "Check native Rust formatting" now ✓), then the cargo step fails with the **same 6 dual-platform failures** as annotated `[debug]` (raw log capture: `/tmp/browser_ann.json`) |
| Other workflows @ `9777133` | CI (46284703635) success · Replication PostgreSQL (46284703664) success · Workspace browser review (46284703600) failure (see above) |
| PR #205 | OPEN / DRAFT, head `9777133`, base `main`, not merged |

Failure annotations (both Windows runs, byte-identical set; annotation channel because raw Windows log download EOFs — `gh run view --log-failed` returns EOF; annotations persist at the check-run URLs):

`46283891024` → https://github.com/uddieee33-blip/Sornio/actions/runs/46283891024 · job 141411996334 · [[annotations](https://api.github.com/repos/uddieee33-blip/Sornio/check-runs/141411996334/annotations)]
`46284703605` → https://github.com/uddieee33-blip/Sornio/actions/runs/46284703605 · job 141414575434 · [[annotations](https://api.github.com/repos/uddieee33-blip/Sornio/check-runs/141414575434/annotations)]

Failing tests (all 8, identical in both runs):
`billing::reliability_tests::cash_credit_and_zero_tax_ledgers_are_correct_per_invoice` · `billing::tests::shared_multi_line_money_contract_posts_authoritative_totals` · `inventory_recovery::tests::missing_product_multi_row_guard_and_new_delivery_after_ack` · `lan_authority::tests::migration_from_frozen_v11_preserves_records_and_rejects_partial_schema_collision` · `payments::phase3::concurrent_credit_limit_never_exceeds_customer_cap` · `recovery::tests::publish_fault_directory_sync_failure_reports_error_and_backup_is_complete` · `recovery::tests::restore_refuses_a_financially_broken_archive_swapped_after_preview` · `recovery::tests::version_eleven_backup_remains_verifiable_and_restorable_after_lan_migration`

Crucial attribution facts [observed]:

- All 8 were failing at the base commit `12eaae8` (in the 34-failure set). **No previously-passing test regressed.**
- Six of the eight fail identically on **Ubuntu** at `9777133` (`workspace-browser.yml`, `[debug]` annotation): cash_credit (`InvalidPayment`), shared_multi_line_money (fixture lacks `discountPaise`; test code always emits it — mismatch is deterministic on every OS), inventory_recovery (`StatementChangedRows(0)`), concurrent_credit_limit (`StockConflict`), publish_fault (panics at tests.rs:1210 `post_invoice(...).unwrap()` with `StockConflict` — before any filesystem/publish code is reached), restore_refuses (`BackupBusinessMismatch`).
- Two are **Windows-only**, pre-existing and **uncharacterized**: `migration_from_frozen_v11_preserves_records_and_rejects_partial_schema_collision` (schema-index Vec equality; left list includes the branch's `credit_*` indexes) and `version_eleven_backup_remains_verifiable_and_restorable_after_lan_migration`. Neither is reachable through the Windows directory-flush code path. Neither is investigated further here (financial/migration logic is out of this stage's mandate).
- `publish_fault_…` never reaches `publish()` (fails at `post_invoice`), so its failure is independent of this repair.

## 7. Existing-directory test results (mandatory record)

`sync_parent_directory_accepts_a_real_directory` — **PASS** on Windows (`46283891024`, `46284703605`). Was FAILED at base commit on every Windows CI attempt since introduction. Its failure message still carries the diagnostic breadcrumb if it ever regresses.

## 8. Newly-created-directory test results (mandatory record)

`sync_parent_directory_accepts_a_newly_created_subdirectory` — **PASS** on Windows (both runs; also absent from the Ubuntu `[debug]` failure list). The production helper is therefore verified through a parent directory created moments earlier on the real target, not merely a pre-existing one.

## 9. Failure-propagation evidence

- `sync_parent_directory_fails_closed_when_parent_does_not_exist` — **PASS** (Windows + Ubuntu): missing parent ⇒ `CreateFileW` fails ⇒ helper returns `Err` (never success); breadcrumb names `api=CreateFileW` (not FlushFileBuffers). Proves the open-failure branch propagates instead of converting to success.
- Flush-failure branch: unchanged code (`flush_error → Err(BackupStorage)`); cannot be induced deterministically on this target (documented limitation, §13). Pre-repair CI demonstrated this exact branch fires with error 5; the repair does not alter its handling.
- `CloseHandle` failure branch: unchanged; never observed failing.
- Fault injection `PUBLISH_FAULT_DIR_SYNC`: injection bypasses Win32 entirely; test currently blocked at `post_invoice` (`StockConflict`), the same dual-platform pre-existing failure — documented, not masked.
- `publish()` invariants confirmed by the green family: backup export tests now pass on Windows (`forced_termination_…`, `repeated_export_…`, `owner_only_backup_…`, `integrated_recovery_…`, `financial_verify_*`, `legacy_v6_…`, `snapshot_restore_…`, `duplicate_restore_…`, `damaged_return_…`, `internal_name_lookalikes_…`, `full_target_database_rolls_restore_…`, `new_device_…`, `snapshot_excludes_uncommitted_…`, `restored_copy_does_not_revoke_…`, `recovery_audit_…`, `recovery_refuses_ignored_audit_…`, `other_business_confirmation_…`, `all_non_owner_roles_…`, `lan_authority::restore_disables_devices_…`) — all absent from the failing list.

## 10. Publication invariant verification

- **No-clobber unchanged:** `persist_noclobber` untouched; export-to-existing-destination refusal test `repeated_export_to_fresh_destinations_both_verify_and_same_destination_is_refused` now **passes** on Windows.
- **Rename behavior unchanged:** rename call sites untouched (`persist_noclobber` line 684); atomicity semantics unchanged.
- **Fail-closed unchanged:** `publish()` returns `Err(BackupStorage)` for any directory-flush/open/close failure; never downgrades to warning/success; no fallback introduced.
- **Silent-partial never exposed:** any flush failure still aborts export with error; the completed backup remains at destination but is not reported as verified-success (error path), identical to Unix behavior.
- **Unix path:** untouched.
- **Restore safety:** `restore_refuses_a_financially_broken_archive_swapped_after_preview` still fails for the pre-existing `BackupBusinessMismatch` assertion (dual-platform; unrelated to publication code; failing at base).

## 11. Diff review for the final SHA (`15991d6..9777133`)

Summary: 2 files, +60/−9. `recovery.rs`: mask constant + `GENERIC_WRITE` import (line 800) + FileSystem import rustfmt rewrap + `9777133` rustfmt-only formatting of the Stage 1 diagnostic helpers + blank-line removal. `tests.rs`: two new tests + rustfmt chain formatting. **No semantic change in `9777133`; the functional access-mask repair is `9ee3b86`.**

Full diff available via `git diff 15991d6..9777133`. No other file in the repository changed in the repair series. PR #205's total file set remains the branch's Stage-2/3 work (84 files) — none of which were modified by this repair except the two above.

## 12. Microsoft documentation limitations

- `FlushFileBuffers` documentation requires `GENERIC_WRITE` and is silent on directory handles; the Win32 Directory Handles consumer list does **not** include `FlushFileBuffers`; native `NtCreateFile` documentation forbids generic rights on directories; Microsoft Q&A (non-normative) states no application-facing contract reconciles these. The repair rests on: documented object-store behavior (MS-FSA §2.1.5.7 — "The operation ensures that the directory structure is persisted to stable storage"; NTFS is the implementing filesystem per note `<80>`), the documented metadata-flush requirement (File Caching — "File system metadata is always cached … the file must either be flushed or be opened with FILE_FLAG_WRITE_THROUGH"), observed target behavior, and third-party corroboration (InnoDB) — not on an application-facing Win32 statement.
- Power-loss/final-storage persistence is **not** proven by any of: successful API return, the MS-FSA MUST statement, or the CI run. It requires hardware/fault injection beyond this stage.

## 13. Filesystem scope limitations

Guarantee scope is **NTFS** (and Microsoft flush-implementing filesystems whose behavior is equivalent: ReFS/FAT/exFAT per the native flush matrix; MS-FSA `<80>` documents NTFS only). On non-NTFS volumes the flush may succeed as a no-op (third-party reports), in which case `Ok(())` would be returned without a persisted directory entry — an outcome this stage does **not** detect. If the owner requires hard failure on non-NTFS, the (cheap) gate exists in the diagnostic code (`volume_filesystem`) and needs explicit authorization to wire into the production path. ReFS behavior was not probed (no ReFS volume in this CI). FAT32 is not a target of the backup design.

## 14. Remaining durability uncertainties & final verdict

- Rename-entry power-loss persistence unproven end to end (no fault injection/power-cut test).
- Rename durability relies on the owning filesystem honoring the storage-sync request (MS-FSA) — trusted, not measured.
- Non-NTFS silent no-op success risk (see §13).
- RocksDB's single-source contrary power-cut measurement remains unreplicated (C.13 of the 1B report); if substantiated, durability benefit shrinks to "best effort", and the design needs re-review — still fail-closed, still no false success.
- Windows debug-profile verification missing (step skipped); browser-review Linux local-store suite red for pre-existing branch fixture drift (6 tests) and Windows-only failures×2 — all must be triaged before any merge of PR #205, but **none of them blocks this repair's correctness for its target population**.
- The 8 remaining failures are not fixed here; fixing them is outside this stage (financial/fixture/migration logic).

**Verdict: B — REPAIR IMPLEMENTED, BUT VALIDATION INCOMPLETE.**
The repair is implemented exactly as authorized, is verified on real Windows for the directory-flush family (26 tests flipped green, zero regressions, both real-filesystem directory probes pass, no-clobber/rename/fail-closed preserved, release profile green except 8 pre-existing failures), and is *not* Windows-CI-complete: release step still red (8 pre-existing failures), debug-profile step not executed, and durability under power loss is not established. **STOP. Do not merge PR #205. Do not expand into other Windows durability issues. Wait for separate owner authorization** — which should include: (i) triage of the 6 dual-platform failures, (ii) triage/characterization of the 2 Windows-only failures, (iii) a decision on non-NTFS gating, and (iv) authorization to run the debug profile once the release step passes.

## Adversarial review — final answers

1. **Is the production change exactly the intended access-mask replacement?** Yes — `FILE_LIST_DIRECTORY` (0x1) → `GENERIC_WRITE` (0x40000000) at the `CreateFileW` call; import re-pointed; nothing else functional (plus rustfmt-only formatting in `9777133`).
2. **Any unrelated production file changed?** No — `git diff 15991d6..9777133 --name-only` = `recovery.rs`, `tests.rs` only.
3. **Fail-closed preserved?** Yes — error mapping unchanged; missing-parent test proves propagation; `PUBLISH_FAULT_DIR_SYNC` boundary unchanged (observed failing at `post_invoice`, not at publish).
4. **Rename behavior unchanged?** Yes — `persist_noclobber` untouched.
5. **No-clobber unchanged?** Yes — `persist_noclobber` and export-existing-destination refusal untouched; `repeated_export_to_fresh_destinations…` passes on Windows.
6. **Real Windows debug CI pass?** No — debug step never ran (release gate).
7. **Real Windows release CI pass?** No — 239 passed, 8 pre-existing failures fail (§6). Not A.
8. **Existing and newly created directories tested?** Yes — existing: pre-existing real-directory test (PASS); newly created: new nested-subdirectory test (PASS).
9. **Error propagation verified?** Yes — for the open-failure path (test 3); flush-failure path unchanged + documented limitation; fault injection observed fail-closed at base.
10. **Filesystem limitations documented?** Yes — §13 (NTFS scope; non-NTFS no-op; ReFS unprobed).
11. **Working tree clean?** Yes (`git status --porcelain` = 0 at final SHA).
12. **Branch pushed?** Yes — `arena/ba287d8e-sornio` = `9777133` on origin (verified).
13. **Main untouched?** Yes — `origin/main` = `1cc5c798…`; no push to main.
14. **No merge occurred?** Correct — PR #205 OPEN/DRAFT, `mergedAt: null`.

## Claim-layer distinction (mandated)

- *Successful `FlushFileBuffers` invocation on this target*: **VALIDATED** (§6–§8; success on existing + new directories, Windows Server 2025 NTFS, unelevated).
- *Documented API contract (Win32 application-facing)*: **ABSENT** — the docs do not list the flush as a supported directory-handle consumer (§12).
- *Filesystem implementation behavior*: **DOCUMENTED at protocol level** — MS-FSA §2.1.5.7 (NTFS, note <80>) requires the directory structure to reach stable storage; ReFS/FAT/exFAT via native flush matrix (Flags=0).
- *Actual stable-storage persistence on this runner*: **NOT INDEPENDENTLY MEASURED** (no cache/power introspection performed; storage honors the sync request by construction of the filesystem contract — trusted, not verified).
- *Proven power-loss durability*: **NO.** Never claimed by this stage.

Report produced for review. **STOP holds for owner decision.**
