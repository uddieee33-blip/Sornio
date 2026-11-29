# Sornio — Windows installed-app readiness & durability review
## Stage F of the whole-application recovery — 2026-11-29, candidate `c0710da`

**Bottom line: the installed Windows application has never passed acceptance on any branch of this repository.** The closest evidence is build-level (NSIS bundle compiles and packages on Windows CI) and a 2026-11-16 cargo-tests-green run on the purchasing line. The installed-app lifecycle check failed there, and on the sibling #204 line it was skipped behind the red step 17. This document states exactly what is proven, what is CI-only, and the reproducible physical procedure required to ever claim it.

## 1. What is established (by code review — not execution)

| Mechanism | Path | Established |
|---|---|---|
| Atomic publish rename | `publish()` (recovery.rs:473) — temp file **on the same volume** → `sync_all()` → `persist_noclobber` (no replacing rename) → `sync_parent_directory()` | Unix: `File::open(dir).sync_all()` ✓. **Windows: `CreateFileW(FILE_FLAG_BACKUP_SEMANTICS)` + `FlushFileBuffers` + `CloseHandle` with zero-check error semantics** — fails closed; documented honestly in-tree as *not* a power-cut guarantee |
| Atomic replace on restore | `restore()` — full wipe inside ONE writer tx + `sqlcipher_export` from attachment; pre-restore safety copy exported before any destructive action; fingerprint + `expected.current_fingerprint` re-check inside the tx; confirmation phrase required | Code-reviewed; fault-injection points present (`crash_point("restore")`, publish faults) — **unexecuted here** |
| WAL checkpointing | `PRAGMA journal_mode=WAL`, `temp_store=MEMORY`, `busy_timeout` set in `open()`; `wal_checkpoint(TRUNCATE)` after export-sensitive operations (executed in fixture work — 0.003 s at 100k invoices) | Behavior Linux-executed; SQLCipher inline same, not separately executed |
| SQLCipher | rusqlite 0.42 bundled + vendored sqlcipher-openssl pinned; `cipher_memory_security=ON`; in-tx `sqlcipher_export` (never file-copy of an open DB) | Code-reviewed; **never compiled on a controlled machine; never opened on Windows** |
| Interrupted migration | Full rollback demonstrated (chain C) — nothing committed; re-run completes | **Executed** (stock SQLite; Rust path not) |
| Backup confidentiality | snapshots encrypted (same secret class as live store); no plaintext export path exists in code | Code-reviewed |
| Process-crash recovery (not power loss) | `kill -9` WAL harness executed today: 50 committed rows survive + `integrity_check` ok after reopen | **Executed (Linux; simulated termination ≠ power-cut)** — clearly labelled limitation |
| Windows-specific FFI | `#[cfg(windows)] sync_parent_directory` | **Never compiled anywhere in evidence**; bytes never reviewed by a Windows compiler here |

## 2. What Windows CI has actually shown (run IDs, this mission)

| Run | Branch/SHA | Windows steps outcome |
|---|---|---|
| 43866309734 (2026-11-16) | #198 `98d285c` | cargo tests (release+debug) **green incl. purchasing**, installer **green**, scale-fixture step **green (12 s)**, lifecycle step 23 **red (7m23s)**, purchasing-audit step 24 red (1 s, cascade) |
| 46184699337 (2026-11-28) | `bbc527c` | all cargo steps green; **step 21 (lifecycle) failed at 0 s** — infra-class instant failure, image-rotation window |
| 46244766485 (2026-11-29 09:13Z) | #204 `743dedd` | step 17 green (6 s), job green |
| 46250365392 / 46250993736 / 46251355677 (2026-11-29) | #204 `bfcc0e3`/`5c7f999`/`a7851fd` | steps 10–12 green ×3 jobs (**same runner compiles the whole workspace incl. examples seconds before step 17 red (2–3 s, exit 1)**) — shell/process-launch defect, see step-17 diagnostic |
| This branch | `arena/ba287d8e-sornio` | **NO CI AT ANY SHA** (workflow triggers enumerated; push triggers nothing) |

**Consistent conclusion: no installed-app acceptance has ever passed end-to-end — anywhere, on any branch.**

## 3. Exact reproducible physical acceptance procedure (Windows)

Prereqs: two clean Windows 10 and Windows 11 VMs (or one shop PC + one VM), NSIS artifact from a CI run (SHA-256 recorded), admin once for install, scanner/printer/drawer optional per §5.

1. **Clean boot.** Fresh VM from snapshot; verify no Sornio dirs (`%LOCALAPPDATA%/com.sornio.localreview`, `%APPDATA%/sornio`). Download `Sornio-Setup-*.nsis.exe`; record SHA-256; SmartScreen behavior captured.
2. **Install.** Per-user install (no admin required after first launch — `WebView2` bundled offline — verify the installer makes no network calls: run under an offline NIC or with `netsh advfirewall` outbound block; install must still succeed).
3. **First launch.** Onboarding: owner → business → UPI QR → optional GSTIN. Kill the app mid-onboarding; relaunch; state recovery honesty (no fake "resume" across a wiped draft).
4. **Catalogue.** Create 25 products incl. one weighted (kg) + one loose/looseMode; barcode-scan two of them in (keyboard-wedge); verify revision counters and SKU uniqueness (duplicate SKU must be rejected).
5. **Bill (offline).** Airplane mode ON. Sell: cash ₹100 mixed basket; UPI ₹250; khata ₹500 to new customer; split 2-line with quantity decimals; then **scan → crash (Task Manager → End Task) before payment completes** → relaunch → exactly-one-sale outcome (F8 recovery shows one unresolved checkout, replay produces the sale once, stock deducted once).
6. **Stock & ledger truth.** Verify stock after=before−qty for every fixture transaction (or via `npm run verify:restored-store -- <decrypted-export>`).
7. **Backup.** Settings → create encrypted backup (direct-to-USB destination); record file SHA-256; verify snapshot opens only with the recovery passphrase (attempt wrong passphrase → typed refusal, no crash).
8. **Kill -9 under write load.** Loop 20 bills; kill during the 12th; relaunch; `integrity_check` (app may expose via diagnostics or verify tool); ledger shows exactly the committed set, never duplicates/missing rows; revision counters intact.
9. **Power-cut (physical rig ONLY).** UPS-backed PSU with hard-switch or controlled PDU: pull power mid-bill ×3 (idle, mid-write, mid-backup). Relaunch each time. Record: file intact vs truncated vs recoverable; ledger reconciled vs lost; report exactly which scenario lost data (a lost committed bill here = **STOP — durability bug**; a lost uncommitted bill is acceptable physics). **A simulated kill is not this test and must never be reported as power-cut evidence.**
10. **Restore.** Restore the §7 backup over the live store; confirm: all sales reappear, khata balances exact, revision counters as of backup; restore refusal on tampered snapshot (bit-flip one byte) with typed error, not partial wipe.
11. **Upgrade in place.** Install v(N) over populated v(N−1) store: post-upgrade figures identical (ledger paise, stock mm, revision=N); if schema bump present, run upgrade and re-verify via the restore verifier.
12. **Offline day simulation.** Full retail day in airplane mode (20 bills, 2 returns, 3 khata settlements); reconnect; verify outbox drains to replication endpoint; zero local data loss; cloud shows matching totals.
13. **Uninstall/reinstall.** Uninstall; confirm user data disposition per documented policy (kept-under-%LOCALAPPDATA% vs removed); reinstall; restore the §7 backup; figures identical.
14. **Evidence pack.** Collect: installer SHA-256, install log, screenshots (onboarding/bill/backup/restore screens), verifier output, the three power-cut transcripts, VM configs. Deliver as `docs/reviews/…-windows-installed-app-evidence.md` with run/machine IDs.

## 4. Power-cut reality statement

Nothing in this environment, in CI, or in any artifact to date establishes power-loss durability. Windows + NTFS + `FlushFileBuffers` + same-volume atomic rename gives a *strong design*; only item 9 executed a real power cut can promote it to an *established claim*. Until then every durability sentence in Sornio docs carries this caveat implicitly; it is now carried explicitly.

## 5. Hardware matrix (real shop-counter devices, Ludhiana)

Barcode scanner (USB HID keyboard-wedge, any mainstream 1D): scan speed/accuracy on item GST-free vs HSN labels · thermal receipt printer 58/80 mm (vendor driver, raw ESC/POS via `receipt_print` path; verify Punjabi/Hindi glyph rendering or honest latin fallback) · cash drawer (printer RJ11 kick-pulse on first bill) · scale input (if weighted sales used). Failure mode to record: any peripheral requiring proprietary drivers documented as "bring-your-own-driver" — never silently swallowed.

## 6. Honest claim ledger

| Claim | State |
|---|---|
| "Installer builds on Windows CI" | Proven (multiple runs; step 12-equivalents green) |
| "App launches & installs cleanly" | **Never proven** |
| "Kill -9 recovery works" | Code-proven + Linux simulation; Windows unproven |
| "Power-cut durability" | **Never tested, never claimed until §3.9 passes** |
| "Backup→restore round trip on Windows" | Code-proven design; Windows execution pending |
| "Upgrade preserves data" | Upgrade-path unit tests exist (sibling green incl. v22→v23); installed-upgrade pending |
