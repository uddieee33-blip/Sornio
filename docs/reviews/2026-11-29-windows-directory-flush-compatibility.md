# Windows directory-flush compatibility verification — H2.2 / Stage 1B

Date: 2026-11-29 (report authored 2026-11-29, UTC)
Branch: `arena/ba287d8e-sornio`
Role of this document: close the remaining compatibility question from Stage 1 (H2.2) — whether `CreateFileW(GENERIC_WRITE | FILE_FLAG_BACKUP_SEMANTICS)` + `FlushFileBuffers` is valid for directory handles on the real Windows target and whether it preserves the backup durability contract. **Diagnostic-only stage: no production behavior repair is implemented or authorized here. STOP remains in force for §H's recommendation.**

Evidence classes: **[observed]** = real GitHub Actions `windows-latest` run output (check-run annotations) · **[documented]** = Microsoft Learn / Microsoft Open Specifications fetched this session · **[deduced]** = follows from observed + documented + source · **[hypothesis]** = plausible but unproven — flagged, never asserted as fact · **[third-party]** = non-Microsoft measurements/comments, used as context only, never as proof.

---

## A. Repository and PR state

Verified live on 2026-11-29 before any work:

- Repository: `uddieee33-blip/Sornio`; branch `arena/ba287d8e-sornio`; expected Stage 1 tip `ff7d99ae1c4767c198dd98883953a5a64ef80088` — matched `HEAD` and `origin/arena/ba287d8e-sornio` at stage start ([observed] `git rev-parse`).
- `origin/main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9` (unchanged) [observed].
- Working tree at stage start: 0 changed paths [observed].
- Stage 1 forensic report exists and was reviewed: `docs/reviews/2026-11-29-windows-durability-forensics.md` (branch tip `ff7d99a`) [observed].
- PR #205: **OPEN / DRAFT**, base `main`, not merged. Head at stage start `ff7d99ae1`; after this stage `f1a7c36` (probe-add → probe-fix → probe-remove; net tree diff vs `ff7d99a` is empty — verified `git diff ff7d99a..HEAD` = 0 lines) [observed].
- This stage pushed: `a002a98` (temporary probe, later removed), `5fa4df9` (probe bugfix, later removed), `f1a7c36` (cleanup removal). Production publication code untouched throughout: `git diff ff7d99a..f1a7c36 -- packages/ .github/workflows/windows-local.yml` is empty [observed].

## B. Existing implementation (unchanged; recorded for the record)

`packages/local-store/src/recovery.rs` @ `ff7d99a`:

- `publish()` (lines 657–695): stage 1 `storage(temp.as_file().sync_all()?)` (line 670) → stage 2 `temp.persist_noclobber(destination)` (line 684; atomic, non-replacing) → stage 3 `sync_parent_directory(destination)` (line 694). If stage 3 fails, the complete backup remains at `destination` and the caller receives `Err(StoreError::BackupStorage)` — never a silent success. Any existing-destination backup is never overwritten by stage 2.
- `#[cfg(unix)] sync_parent_directory` (698–705): `File::open` + `fsync`-equivalent (`sync_all`) — unchanged by this stage.
- `#[cfg(windows)] sync_parent_directory` (797–857), GNU-Linux-unavailable path, exercised by CI:
  1. `parent = destination.parent()` → UTF-16 NUL-terminated wide path.
  2. `CreateFileW(wide, dwDesiredAccess = FILE_LIST_DIRECTORY (0x00000001), dwShareMode = FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE (0x7), lpSecurityAttributes = NULL, dwCreationDisposition = OPEN_EXISTING (3), dwFlagsAndAttributes = FILE_FLAG_BACKUP_SEMANTICS (0x02000000), hTemplateFile = NULL)` (lines 813–824).
  3. `INVALID_HANDLE_VALUE` → immediate `GetLastError` → `publish_diagnosis("CreateFileW", code, …)` → `Err(BackupStorage)` (825–830).
  4. Diagnostic-only `volume_filesystem(handle)` — `GetVolumeInformationByHandleW` → `NTFS` on the CI target (833).
  5. `FlushFileBuffers(handle)` (835) → on `0`, immediate `GetLastError` captured **before** `CloseHandle` (836–841).
  6. `CloseHandle(handle)` exactly once on every path (843) → on `0`, immediate `GetLastError` (844–848).
  7. Any of CreateFileW/FlushFileBuffers/CloseHandle failure → `Err(StoreError::BackupStorage)`; otherwise `Ok(())` (850–857).
- Diagnostic breadcrumb `LAST_PUBLISH_DIAGNOSIS` + `publish_diagnosis` (709–757) and the real-probe test `sync_parent_directory_accepts_a_real_directory` in `recovery/tests.rs` (1272–1293) — unchanged this stage.
- Windows CI re-established this signature deterministically at base commit and in Stage 1 diagnostics: every failing call site reports `FlushFileBuffers → GetLastError = 5 (ERROR_ACCESS_DENIED)` on NTFS (§D/§G).

## C. Microsoft documentation

All links fetched 2026-11-29.

### C.1 FlushFileBuffers (Win32) — the failing call
URL: https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-flushfilebuffers
> "The file handle must have the **GENERIC_WRITE** access right." … "If the function succeeds, the return value is nonzero. If the function fails, the return value is zero. To get extended error information, call GetLastError."
Support matrix: SMB 3.0 / CsvFS / ReFS — supported (Windows 8+ / Server 2012+).
[documented] — Nothing in the document mentions directory handles either way; it does not bless or forbid them. The GENERIC_WRITE requirement is stated for `hFile` unconditionally.

### C.2 Directory Handles (Win32) — the supported-consumer list
URL: https://learn.microsoft.com/en-us/windows/win32/fileio/obtaining-a-handle-to-a-directory
> "To obtain a handle to an existing directory, call the **CreateFile** function with the **FILE_FLAG_BACKUP_SEMANTICS** flag. You can pass a directory handle to the following functions."
Listed consumers: BackupRead, BackupSeek, BackupWrite, GetFileInformationByHandle, GetFileSize, GetFileTime, GetFileType, ReadDirectoryChangesW, SetFileTime.
**FlushFileBuffers is not listed.** [documented] — the Win32 application-facing docs do not name it as a supported consumer of directory handles.

### C.3 CreateFileW / FILE_FLAG_BACKUP_SEMANTICS — opening directories
URL: https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew (sections "Directories", "FILE_FLAG_BACKUP_SEMANTICS", "Caching Behavior")
> "You must set this flag to obtain a handle to a directory. A directory handle can be passed to some functions instead of a file handle."
> "To open a directory using **CreateFile**, specify the **FILE_FLAG_BACKUP_SEMANTICS** flag … Appropriate security checks still apply when this flag is used without **SE_BACKUP_NAME** and **SE_RESTORE_NAME** privileges."
> "only the **OPEN_EXISTING** value is valid for _dwCreationDisposition_ for this use case."
> "When using **CreateFile** to open a directory during defragmentation of a FAT or FAT32 file system volume, do not specify the **MAXIMUM_ALLOWED** access right … Specify the **GENERIC_READ** access right instead."
[documented] — directories open with `FILE_FLAG_BACKUP_SEMANTICS` under normal security checks; `GENERIC_READ` is explicitly blessed for directories; `GENERIC_WRITE` is not forbidden anywhere in the document (only `MAXIMUM_ALLOWED` is restricted, and only on FAT/FAT32 defrag context).

### C.4 Generic access rights mapping (Win32 security model)
URL: https://learn.microsoft.com/en-us/windows/win32/fileio/file-security-and-access-rights
> "The following are the generic access rights for files and directories:" — **FILE_GENERIC_WRITE** maps to **FILE_APPEND_DATA | FILE_WRITE_ATTRIBUTES | FILE_WRITE_DATA | FILE_WRITE_EA | STANDARD_RIGHTS_WRITE | SYNCHRONIZE** ("Write access").
Constants (values), corroborated via the File Access Rights Constants page and SDK headers: **FILE_GENERIC_WRITE = 0x00120116**, **SYNCHRONIZE = 0x00100000**, **GENERIC_WRITE = 0x40000000**, **FILE_LIST_DIRECTORY = 0x00000001** [documented].
Directory meanings of the mapped specific rights (File Access Rights Constants — https://learn.microsoft.com/en-us/windows/win32/fileio/file-access-rights-constants): **FILE_WRITE_DATA** on a directory object = "the right to create a file in the directory (FILE_ADD_FILE)"; **FILE_APPEND_DATA** = "the right to create a subdirectory (FILE_ADD_SUBDIRECTORY)". The generic mapping is defined for files **and directories** — for a directory, FILE_GENERIC_WRITE effectively confers add-file/add-subdirectory + WRITE_ATTRIBUTES + WRITE_EA + SYNCHRONIZE (+ STANDARD_RIGHTS_WRITE). [documented]

### C.5 NtCreateFile (native layer) — the restrictive statement
URL: https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntcreatefile
> "Do not specify FILE_READ_DATA, FILE_WRITE_DATA, FILE_APPEND_DATA, or FILE_EXECUTE when you create or open a directory."
> "Note: _Generic_ access rights can only be specified for a file; they cannot be specified for a directory."
> For directories the caller may specify FILE_LIST_DIRECTORY and FILE_TRAVERSE.
[documented — native API] — applies to direct native calls. The Win32 layer maps GENERIC_* via the object's generic mapping before this layer is reached; Microsoft does not reconcile this statement with the Win32 tables in C.4. This is the strongest documented argument *against* the flush on directory handles; it is a kernel-layer contract statement, not a statement about what Win32 grants in practice (§D).

### C.6 NtFlushBuffersFileEx (native, Windows 8+) — flush validity on directories
URL: https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntflushbuffersfileex
> Flags = 0 (normal): "File data and metadata in the file cache will be written, and the underlying storage is synchronized to flush its cache. Windows file systems supported: **NTFS, ReFS, FAT, exFAT**."
> "**FLUSH_FLAGS_FILE_DATA_SYNC_ONLY** … This flag is not valid with volume or **directory handles**. Windows file systems supported: NTFS."
> Return contract: **STATUS_ACCESS_DENIED** — "The file does has neither write or append access."
[documented] — the native flush **recognizes directory handles** (one flag is explicitly invalid for them) and the Flags=0 normal mode is documented for NTFS/ReFS/FAT/exFAT; its documented access precondition is write-or-append access.

### C.7 MS-FSA §2.1.5.7 "Server Requests Flushing Cached Data" — filesystem-level semantics
URL: https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fsa/0de7dc40-9627-437e-a4df-c4696cdc3d02 (Open Specs; applies to Windows Client/Server per Appendix A)
> "The object store MUST flush all persistent attributes for Open.File to stable storage." … "If Open.Stream.StreamType is DirectoryStream: Flush file system metadata associated with Open.File" … "Flush the underlying physical storage."
> "The operation ensures that the directory structure is persisted to stable storage. [<80>]"
The [<80>] product-behavior reference is carried in Appendix A (https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fsa/4e3695bd-7574-4f24-a223-b4679c065b63) and, per Microsoft's Q&A answers on this exact question, identifies NTFS as the file system that implements this directory-persistence behavior. [documented — object-store/filesystem protocol level, e.g. for SMB; it is a MUST-level requirement on the file system, not a Win32 application call contract.]

### C.8 File Caching (Win32) — metadata is always cached
URL: https://learn.microsoft.com/en-us/windows/win32/fileio/file-caching
> "File system metadata is always cached. Therefore, to store any metadata changes to disk, the file must either be flushed or be opened with FILE_FLAG_WRITE_THROUGH."
[documented] — a rename creates/updates directory metadata; caching it is the default; flushing the owning directory is the targeted mechanism.

### C.9 FILE_FLAG_WRITE_THROUGH and renames
URL: https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew#caching_behavior
> "A write-through request via FILE_FLAG_WRITE_THROUGH also causes NTFS to flush any metadata changes, such as a time stamp update **or a rename operation**, that result from processing the request."
[documented] — write-through flushes NTFS metadata changes resulting from *the handle's I/O processing*. A rename performed via `MoveFileExW` is not an I/O request on the temporary-file handle; the sentence's scope does not cover the rename's directory-entry persistence. (Also note: temp files are typically deleted after rename, so that path cannot qualify as a directory-flush mechanism.)

### C.10 MoveFileExW + MOVEFILE_WRITE_THROUGH — the tempting but weaker alternative
URL: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-movefileexw
> "**MOVEFILE_WRITE_THROUGH**8 (0x8) — The function does not return until the file is actually moved on the disk. Setting this value guarantees that a move performed as a copy and delete operation is flushed to disk before the function returns. The flush occurs at the end of the copy operation."
[documented] — the explicit guarantee is worded for **copy+delete (cross-volume) moves**; same-volume atomic renames — which is what the no-clobber publication relies on — are **not** explicitly covered. MOVEFILE_WRITE_THROUGH is not documented to persist the rename's directory entry on NTFS. It must not be substituted for a directory flush.

### C.11 MS-SMB2 §3.3.5.11 — protocol-level analog
URL: https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-smb2/026984f6-38af-4408-8200-50557eb0a286
> "If the Open is on a directory and Open.GrantedAccess includes neither **FILE_ADD_FILE** nor **FILE_ADD_SUBDIRECTORY**, the server MUST fail the request with STATUS_ACCESS_DENIED."
[documented] — the network-protocol twin of the flush operation requires add-file/add-subdirectory write-class rights on directory handles; FILE_SERIAL rights `FILE_LIST_DIRECTORY`/`FILE_WRITE_ATTRIBUTES` do not satisfy it. This mirrors the observed Win32 behavior (§D).

### C.12 Microsoft Q&A — Microsoft's stated position (not an API contract; quoted for candor)
URLs: https://learn.microsoft.com/en-us/answers/questions/6057877/supported-user-mode-ntfs-directory-flush-and-durab · https://learn.microsoft.com/en-us/answers/questions/6057938/supported-non-administrative-ntfs-namespace-durabi · https://learn.microsoft.com/en-us/answers/questions/6043125/windows-ntfs-supported-user-mode-directory-flush-a
> "The FlushFileBuffers reference requires GENERIC_WRITE, but it doesn't address directory handles or describe persistence of a preceding directory-entry removal. The access-right requirements also conflict."
> "NtFlushBuffersFileEx(FileHandle, 0, …) is documented to flush file data and metadata and synchronize underlying storage. It supports NTFS … but its documented error contract requires write or append access." … "There is no supported user-mode directory-flush sequence … Observed success with another access mask … would therefore be implementation behavior, not the requested published contract."
[documented position, non-normative] — Microsoft's field answer is that no *application-facing* documented contract reconciles the directory-open restrictions with the flush access precondition. This is material to the risk register; it does not change the machine-checkable facts of §D.

### C.13 Third-party measurements (context only — never proof)
- MySQL InnoDB PR #895 (mysql/mysql-server): "FlushFileBuffers() on a directory handle works if the handle was opened with GENERIC_WRITE and FILE_FLAG_BACKUP_SEMANTICS. We measured this on real Windows without elevation… MS-FSA §2.1.5.7, product note <80>… 'ensures that the directory structure is persisted to stable storage', implemented by NTFS only; other filesystems return STATUS_SUCCESS and do nothing." [third-party]
- RocksDB PR #15682 (meta/rocksdb): "the E17/E21 measurements show that the ordinary Win32 directory-handle flush issues the flush IRP but does not persist the relevant MFT/directory-index metadata on the tested configurations, so no durability outcome is claimed on any filesystem." [third-party, conflicting and unreplicated here — power-cut testing is outside this milestone]

## D. Real Windows probe results (mandatory)

Isolated temporary probe (`tools/windows-flush-probe/probe.ps1` + minimal workflow `windows-flush-probe.yml`), P/Invoke directly against kernel32, no product code involved. Artifacts removed after capture (cleanup commit `f1a7c36`). Raw logs for these runs are likewise unreachable (EOF, same as Windows local workspace runs); the check-run **annotations** are the evidence channel and persist on the check runs.

- Run 1: `46282098241` @ `a002a98` — success (exit 0), annotations captured (filesystem query bug: env line showed `filesystem=unavailable(err=144)`).
- Run 2 (bug-fixed): **`46282214797`** @ `5fa4df9` — success (exit 0), annotations captured (`/tmp/probe_annotations.json`), env `filesystem=NTFS`.
- Run URL: https://github.com/uddieee33-blip/Sornio/actions/runs/46282214797

Environment [observed]: `runner_os=Windows`, `runner_arch=X64`, `image_os=win25-vs2026`, `arch=AMD64`, `os=Microsoft Windows NT 10.0.26100.0`, filesystem **NTFS** (via `GetVolumeInformationW` on the probe volume root). No elevation (standard GitHub-hosted runner service account).

Probe matrix — requested mask → result (both an existing directory [`%TEMP%` root] and a newly created empty directory) [observed]:

| Requested access mask | Share | Disposition | Flags | Handle open | FlushFileBuffers | Immediate GetLastError | CloseHandle |
|---|---|---|---|---|---|---|---|
| `FILE_LIST_DIRECTORY` (0x00000001) — today's value | READ\|WRITE\|DELETE | OPEN_EXISTING | BACKUP_SEMANTICS | ok (existing) · ok (new) | **fail · fail** | **5 (ERROR_ACCESS_DENIED) · 5** | ok · ok |
| `GENERIC_WRITE` (0x40000000) — proposed | READ\|WRITE\|DELETE | OPEN_EXISTING | BACKUP_SEMANTICS | **ok · ok** | **ok · ok** | 0 · 0 | **ok · ok** |
| `FILE_GENERIC_WRITE` (0x00120116) — mapped set | READ\|WRITE\|DELETE | OPEN_EXISTING | BACKUP_SEMANTICS | ok · ok | **ok · ok** | 0 · 0 | ok · ok |
| `FILE_WRITE_ATTRIBUTES` (0x00000100) | READ\|WRITE\|DELETE | OPEN_EXISTING | BACKUP_SEMANTICS | ok · ok | **fail · fail** | **5 (ERROR_ACCESS_DENIED) · 5** | ok · ok |

Detailed captured lines (run 2): `case=existing mask=GENERIC_WRITE open=ok flush=ok flush_err=0 close=ok close_err=0`; `case=new mask=GENERIC_WRITE open=ok flush=ok flush_err=0 close=ok close_err=0`; `case=existing mask=FILE_GENERIC_WRITE open=ok flush=ok …`; `case=new mask=FILE_GENERIC_WRITE open=ok flush=ok …`; `case=existing|new mask=FILE_LIST_DIRECTORY open=ok flush=fail flush_err=5 …`; `case=existing|new mask=FILE_WRITE_ATTRIBUTES open=ok flush=fail flush_err=5 …`; `env … filesystem=NTFS`.

Facts established by the probe (no interpretation beyond the record):

1. Directories open successfully on this target with `FILE_LIST_DIRECTORY`, `GENERIC_WRITE`, `FILE_GENERIC_WRITE` and `FILE_WRITE_ATTRIBUTES` — `open=ok` in all eight cases.
2. `FlushFileBuffers` succeeds on a directory handle **only** when the handle carries write-class rights (`GENERIC_WRITE` / `FILE_GENERIC_WRITE`). With read/list-class masks (`FILE_LIST_DIRECTORY`, `FILE_WRITE_ATTRIBUTES`) it fails with `ERROR_ACCESS_DENIED` (5) — the exact failure observed in production CI (10/10 diagnostics in Stage 1).
3. The same result holds for an existing directory and for a freshly created directory.
4. `CloseHandle` succeeds on every path.
5. No elevation is required for the `GENERIC_WRITE` open + flush.
6. The target volume is NTFS.

A successful `CreateFileW` is not by itself evidence that `FlushFileBuffers` is supported — the two are reported independently above; the flush result, not the open result, is the gate.

Cross-check: Stage 1 production diagnostic (run `46280193599` @ `864da5c`) — same runner class, same failure signature (`FlushFileBuffers` → 5) before this probe; after the probe the production code remains unchanged, so the branch diff vs `ff7d99a` is empty.

## E. Durability analysis — atomic visibility versus crash durability

- **Atomic visibility.** `persist_noclobber` (`MoveFileExW` semantics, no `MOVEFILE_REPLACE_EXISTING`) makes the complete backup visible at `destination` atomically and never replaces an existing backup. That is a *namespace visibility* guarantee, not a *persistence* guarantee. Other threads may observe the file before any durability flush runs.
- **What file sync covers.** Step 1 (`temp.as_file().sync_all()` before rename) makes the *contents* of the new backup durable. It does nothing for the directory entry created by the rename.
- **What the directory flush covers.** On NTFS (and per [documented] C.7/C.8), file-system metadata is always cached; the only mechanism that forces it to stable storage is a flush of the owning filesystem object or a write-through open. `FlushFileBuffers(directory handle)` is the targeted mechanism; MS-FSA §2.1.5.7 defines the object-store behavior as mandatory ("MUST flush … Flush the underlying physical storage … ensures that the directory structure is persisted to stable storage"), with NTFS as the implementing filesystem (<80>) [documented, protocol level].
- **Rename ≠ durable.** [documented] C.10: `MOVEFILE_WRITE_THROUGH` guarantees the copy+delete flush case, not the atomic-rename case. `MoveFileExW` without it (what `persist_noclobber` uses) documents no persistence guarantee for the rename at all. Without a directory flush, a power loss after "export succeeded" could lose the name binding even with contents flushed — precisely the gap `sync_parent_directory` exists to close.
- **Sornio's contract mapping.** "Never report a successful publication without satisfying the durability contract" ⟹ the dir-entry flush must be attempted and must succeed before `Ok(())`; any failure ⟹ `Err(BackupStorage)` (backup complete at destination, durability unconfirmed, caller must not claim verified backup). The proposed mechanism change does not alter this mapping; it eliminates a *client-side access-rights refusal* so the flush is actually delivered on healthy NTFS.
- **What is NOT established** [hypothesis/residual]: (i) power-loss behavior of this exact call sequence (no filesystem-level fault injection was executed); (ii) behaviour on non-NTFS volumes — [documented/third-party] reports say the flush succeeds as a no-op there, i.e. `Ok(())` would be returned without a persisted entry; (iii) application-facing Win32 statement binding `FlushFileBuffers` to directory handles — [documented gap, C.12]; (iv) RocksDB's contrary measurement (C.13) is unreplicated here.

## F. Alternative mechanisms (evaluated, none implemented)

| # | Mechanism | Exact API semantics & documented guarantee | Limitations | No-clobber preserved? | Post-crash guarantee? | Windows compat | FS-specific? | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | `FlushFileBuffers(dir HANDLE opened GENERIC_WRITE + FILE_FLAG_BACKUP_SEMANTICS)` | Win32 flush of a directory handle; precondition GENERIC_WRITE [documented]; filesystem-level behavior: directory metadata → stable storage [documented MS-FSA §2.1.5.7, NTFS <80>]; succeeds on target NTFS (§D, existing + new dir, unelevated) | Not in Win32 Directory Handles consumer list (C.2); no application-facing contract (C.12); non-NTFS = silent no-op success (third-party/Q&A); power-cut unproven (E) | **Yes** — rename path untouched | **NTFS: yes, at object-store level (MS-FSA MUST); other FS: no** | Windows 8+ / Server 2012+ matrix; XP+ for the call itself | Yes — guarantee is NTFS-scoped | **Recommended (owner approval)** |
| 2 | `MoveFileExW` + `MOVEFILE_WRITE_THROUGH` for the rename | Same-volume rename stays atomic; flag adds "does not return until the file is actually moved on the disk"; guarantee wording covers copy+delete moves only [documented C.10] | Not documented for rename directory entry ⇒ cannot be cited as equivalent to (1); also changes temp-file→persist_noclobber semantics (out of this stage's authorization) | Depends on flag set (REPLACE_EXISTING must stay absent) — but equivalence unproven | **Unproven for renames** — must not be assumed | XP+ (flag documented) | No | **Rejected as substitute** |
| 3 | Open temp file `FILE_FLAG_WRITE_THROUGH` | NTFS flushes metadata changes "such as … a rename operation, that result from processing the request" [documented C.9] | Scope is the handle's own I/O; rename is not a request on the temp handle; temp file is typically deleted/moved out of existence | Yes (no change to rename) | **Unproven for our rename** — ambiguous contract | XP+ | NTFS-only semantics | **Rejected as primary** |
| 4 | `FlushFileBuffers(volume HANDLE, GENERIC_WRITE)` | Flushes **all** open files on the volume; **requires administrative privileges** [documented, FlushFileBuffers remarks — C.1 (Stage 1 §C.1)] | Elevation requirement breaks least-privilege runner model; blast radius = whole volume; huge scope for one backup | Yes | Strong, but disproportionate | XP+ (admin) | NTFS/any Microsoft FS | **Rejected (scope/privilege)** |
| 5 | `ReplaceFileW` publication strategy | Atomic replace with backup semantics; different operation entirely | Changes publication strategy; forbidden by mission; solves replacement of existing files, not dir-entry durability | Changes semantics of destination handling | Not documented for rename dir entry either | XP+ | NTFS recommended | **Out of scope** |
| 6 | `NtFlushBuffersFileEx(FileHandle, 0, …)` | Native flush; Flags=0 documented: data+metadata written, storage synchronized, NTFS/ReFS/FAT/exFAT [documented C.6]; FLUSH_FLAGS_FILE_DATA_SYNC_ONLY explicitly invalid for directory handles; STATUS_ACCESS_DENIED w/o write/append access | Native-only; Microsoft Q&A: no documented access mask reconciling directory-open restrictions with flush precondition; higher complexity; **no capability the Win32 flush lacks on our measured target** | Yes | Same object-store behavior as (1) | **Windows 8+** | No (Flags=0) | **Rejected (complexity, no added evidence)** |
| 7 | `FSCTL_*` / `FSCTL_LOCK_VOLUME` etc. | Volume-level control codes | Requires volume privileges/locking; denies other processes; unacceptable | n/a | Not applicable | XP+ | FS/driver-specific | **Rejected** |
| 8 | Status quo — keep failing closed forever | Never claims durability; always `Err(BackupStorage)` | Backup export unusable on Windows; current 34-failure red CI; no durability gained | Yes | **None on Windows** | n/a | n/a | **Rejected** |

No option provides a *better-documented* rename-durability guarantee than (1); none is implemented here.

## G. Decision

**A — GENERIC_WRITE + FlushFileBuffers VALIDATED** (scope: NTFS / Microsoft-supported flush implementations).

Evidence that forces this choice, with caveats stated at equal strength:

- [observed] Directory handles open with `GENERIC_WRITE` + `FILE_FLAG_BACKUP_SEMANTICS` on the real Windows target (existing and new directory), and `FlushFileBuffers` then returns **success** (existing and new), `CloseHandle` succeeds, with no elevation, on Windows Server 2025 build 26100, AMD64, volume filesystem **NTFS** (§D).
- [observed] The current mask (`FILE_LIST_DIRECTORY`) fails exactly as in production CI — flush error 5 — while `FILE_GENERIC_WRITE` also flushes successfully. The failure and the fix are symmetric and reproducible on the target.
- [documented] `FlushFileBuffers` requires GENERIC_WRITE on `hFile` (C.1); the directory handle-open mechanism is `FILE_FLAG_BACKUP_SEMANTICS` (C.3); the generic→specific mapping exists for files **and directories**, mapping to add-file/add-subdirectory-class rights (C.4); the filesystem-level operation persists the directory structure to stable storage (MS-FSA §2.1.5.7, NTFS <80>) (C.7); flushing metadata is the documented way to persist metadata changes (C.8); the native flush recognizes directory handles and excludes only one flag (C.6); the SMB analog gates flush on add-file/add-subdirectory rights (C.11). There is **no closure** of the native "no generic rights for directories" statement against Win32 practice — both are documented, neither is retracted, and the Win32 layer empirically authorizes the open.
- **Why not B:** the proposed repair is demonstrably not invalid on the target — the exact call sequence succeeds (§D). "Invalid/unsupported" is contradicted by direct observation.
- **Why not C:** the evidence is not "insufficient" — it is three-layered (real execution + Win32/native docs + filesystem protocol spec) and self-consistent. What remains open is (i) absence of an application-facing Win32 statement listing FlushFileBuffers as a directory-handle consumer, (ii) absence of a power-loss proof, (iii) non-NTFS semantics, (iv) RocksDB's contrary single-source measurement. These are residual risks to be accepted explicitly by the owner, not evidentiary blanks. They are written into §H and §I without mitigation-by-omission.

Caveats binding any owner approval of the repair:

1. The guarantee is **NTFS-scoped**. Non-NTFS volumes may report success without persistence — the repair's value there is zero, and the durability claim must be documented as NTFS (or flush-capable filesystem) only. (Optional, owner decision at repair time: gate success on the queried filesystem name and fail closed otherwise — cheap via the existing diagnostic query; this would *reduce* false-success risk at the cost of cross-FS portability.)
2. The **application-facing contract gap** (C.12 Directory Handles list; Microsoft Q&A) remains. The repair relies on documented object-store semantics + observed behavior, not on a Win32 app-contract statement.
3. The flush remains **mandatory** and failure still returns `Err(BackupStorage)` — no success path is added or implied.

## H. Recommended next action

One narrowly scoped recommendation:

> **Owner decision requested:** if — and only if — the owner accepts the NTFS scope and the residual risks of §G/§I, approve a dedicated repair milestone whose entire change is:
> `packages/local-store/src/recovery.rs`, in `#[cfg(windows)] sync_parent_directory`, change `dwDesiredAccess` from `FILE_LIST_DIRECTORY` to **`GENERIC_WRITE`** (0x40000000), keeping `FILE_FLAG_BACKUP_SEMANTICS`, `FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE`, `OPEN_EXISTING`, the `FlushFileBuffers` + single-`CloseHandle` structure, the immediate `GetLastError` captures, the diagnostic breadcrumb, the fail-closed `Err(StoreError::BackupStorage)` mapping and the untouched Unix path — no other production lines, no tests weakened, no PR #205 merge.
> Acceptance before any merge claim: real `windows-latest` run of both cargo test steps (release + debug) green for the R7 family (including `sync_parent_directory_accepts_a_real_directory`), `publish_fault_directory_sync_failure_reports_error_and_backup_is_complete` remains green, no new failures elsewhere, and PR #205 remains DRAFT until the owner separately approves merge.

If the owner does not accept the NTFS scope or the application-facing contract gap, the honest fallback is **not** to repair: keep publication fail-closed on Windows and design a separate, explicitly-authorized external durability mechanism (e.g., a filesystem-scoped guard or a documented NTFS-only publication mode). Do **not** substitute MOVEFILE_WRITE_THROUGH, drop the directory flush, downgrade the error to a warning, or silence failures.

This stage authorizes nothing by itself. STOP holds.

## I. Remaining uncertainties / risk register

1. **Power-loss proof absent.** No filesystem-fault injection or power-cut testing was performed; neither this probe nor any referenced source demonstrates end-to-end rename persistence under power loss. NTFS metadata write ordering is trusted per MS-FSA §2.1.5.7, not measured.
2. **Non-NTFS volumes**: expected silent-success no-op (third-party/Q&A); not probed; must gate or be disclosed at repair time (owner decision).
3. **Application-facing Win32 contract**: not listing FlushFileBuffers as a directory-handle consumer (C.2) and Microsoft Q&A's "implementation behavior, not published contract" framing (C.12); monitor for documentation changes.
4. **RocksDB counter-measurement** (C.13): not replicated; if substantiated, the repair would still be correct-fail-closed for success semantics but the durability benefit would shrink to "documented best effort"; would require design re-review.
5. **ReFS**: documented filesystem support for the flush exists (CreateFileW/NtFlushBuffersFileEx matrices, MS-FSA <80> is NTFS-specific; ReFS behavior under the same call was not probed — would need a ReFS volume target).
6. **Per-test breakdown** of the diagnostic Windows run remains annotation-capped (as recorded in the Stage 1 report); not needed to answer this stage's question.
7. **Remaining red CI**: Windows local workspace (46280193599) and Workspace browser review (46280193630) remain failing by design — the production failure this repair would fix is untouched until owner approval.
8. **Stage 1 report** (`docs/reviews/2026-11-29-windows-durability-forensics.md`) said the repair effect was a hypothesis — this stage upgrades mechanical feasibility to validated-on-target, not durability end-to-end.

## J. Acceptance criteria (Stage 1B)

- [x] Live baseline verified (branch, HEAD=`ff7d99a`, origin/main=`1cc5c798…`, PR #205 OPEN/DRAFT, tree clean).
- [x] Stage 1 report reviewed.
- [x] Production implementation unchanged (`git diff ff7d99a..f1a7c36` = 0 lines; only temporary probe artifacts, later removed).
- [x] Microsoft documentation checked (Win32 CreateFileW/FlushFileBuffers/MoveFileExW/File Caching/File Security & Access Rights/Directory Handles; native NtCreateFile/NtFlushBuffersFileEx; Open Specifications MS-FSA §2.1.5.7 + Appendix A <80>; MS-SMB2 §3.3.5.11; Microsoft Q&A cited as position, not contract).
- [x] Directory access masks investigated (FILE_LIST_DIRECTORY, GENERIC_WRITE, FILE_GENERIC_WRITE, FILE_WRITE_ATTRIBUTES).
- [x] Real Windows probes executed (runs `46282098241`, `46282214797`; P/Invoke, both directory types, no mocks, no compile-only evidence).
- [x] Win32 errors captured immediately after the calls (GetLastError before CloseHandle and before any other API call).
- [x] Durability semantics distinguished from atomic visibility (§E).
- [x] Alternative mechanisms evaluated (§F, 8 candidates).
- [x] Temporary diagnostic artifacts cleaned up (probe + workflow removed in `f1a7c36`; `git diff ff7d99a..HEAD` is empty).
- [x] This compatibility report committed and pushed to `arena/ba287d8e-sornio`.
- [x] PR #205 remains OPEN/DRAFT (head `f1a7c36`).
- [x] No merge; no `main` changes; no behavior repair.

## K. Repository integrity

Final state after this stage: branch `arena/ba287d8e-sornio` @ `f1a7c36`; `origin/main` untouched (`1cc5c798…`); PR #205 OPEN/DRAFT; tree clean; production publication code byte-identical to Stage 1 (`git diff ff7d99a..f1a7c36` = 0 lines); financial/payment/inventory/schema/migration/backup-format untouched; workflows: only probe workflow added+removed; `windows-local.yml` untouched.
Stage commits: `a002a98` + `5fa4df9` (temporary probe) → `f1a7c36` (removal). Net effect on the tree: none.

Produced for review. **STOP — the proposed repair is not implemented. It awaits explicit owner decision per §H.**
