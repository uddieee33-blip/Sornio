# Stage 1F — Physical Bench Gate: Real Windows Retail Acceptance

**Date:** 2026-11-30 (UTC)
**Repository:** https://github.com/uddieee33-blip/Sornio
**Branch:** `arena/ba287d8e-sornio` @ `60e0fda005bfde4508b4765152bf44c4204724f0` (`60e0fda`)
**PR #205:** OPEN / DRAFT / unmerged — base `main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9`
**Class tags:** VERIFIED · PARTIALLY VERIFIED · NOT VERIFIED · BLOCKED · NOT RUN · NOT IMPLEMENTED

**Verdict up front: BLOCKED.** This environment contains no Windows workstation, no installed Sornio build, and no shop hardware (§2, §3). No physical bench gate was executed, and none is claimed. What *is* established: the live baseline, the artifact-level provenance of the current installer candidate (§4), a complete, executable physical bench protocol (§5–§11), the independently re-verified product-gap ledger (§12), and the exact access dependencies that unblock execution (§15). Nothing in this document substitutes for a physical run; nothing in it weakens the bar.

**This stage did not**: merge or release; change branch protection; modify application code, tests, the acceptance harness, fixtures, or workflows; fabricate hardware results; purchase or requisition hardware; perform any power-interruption experiment.

---

## 1. Live repository baseline (verified 2026-11-30)

| Fact | Value | Class |
|---|---|---|
| Working tree | clean; `## arena/ba287d8e-sornio` | VERIFIED |
| HEAD (live) | `60e0fda005bfde4508b4765152bf44c4204724f0` — *60e0fda*, Stage 1E docs commit | VERIFIED |
| Commits ahead of merge-base | 82; **89 changed files, +8086/−661** (`git diff --stat origin/main..HEAD`) | VERIFIED |
| `origin/main` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` | VERIFIED |
| PR #205 | OPEN, DRAFT, MERGEABLE, `mergeStateStatus=UNSTABLE` (60e0fda's Windows run pending at query time), 82 commits / 89 files, title still stale ("Windows 34 test failures…" — repaired) | VERIFIED |
| PR head check-runs at `43c41d0` (latest fully-verified head) | Lint `141495058786` ✔ · Dependency audit `141495059217` ✔ · Real PostgreSQL `141495058907` ✔ · browser `141495058746` ✔ · local-windows `141495059004` ✔ · Supabase Preview skipped | VERIFIED |
| `60e0fda` (docs-only delta) | Replication PostgreSQL `46314191671` ✔; CI (`46314191696`) completed/success; browser (`46314191790`) and Windows local workspace (`46314191670`) **in_progress at write time**; not claimed green | VERIFIED (observed) |
| Stage-1E report present at HEAD | `docs/reviews/2026-11-30-stage-1e-desktop-release-gate-reconciliation.md` (commit `60e0fda`) | VERIFIED |
| Schema version | `SCHEMA_VERSION = 12` — WAL, `synchronous=FULL`, `NewerSchema` fail-closed on newer DBs, `recursive_triggers=ON`, `cipher_memory_security=ON` (`packages/local-store/src/lib.rs:154,175-181`) | VERIFIED (source) |
| App/installer version | 0.3.0 (product triple consistent): `apps/desktop/package.json` 0.3.0 · `apps/desktop/src-tauri/Cargo.toml` 0.3.0 · `tauri.conf.json` 0.3.0 (`verify:windows-release` enforces this) | VERIFIED (source) |
| Installer mode | Tauri 2 NSIS, `currentUser`, `webviewInstallMode: offlineInstaller` (WebView2 offline installer bundled); `identifier com.sornio.localreview` | VERIFIED (source) |
| Product vs not-the-product | Product = `apps/desktop` ("Sornio Local Review", `sornio-desktop.exe`, NSIS `*-setup.exe`); `desktop/windows` ("Sornio Hosted Preview") is online-only and manual-dispatch only (`docs/windows-product-entry-point.md`, enforced by `scripts/verify-windows-release.mjs`) | VERIFIED |
| Releases / tags | **None.** `git tag` empty; `gh release list` empty | VERIFIED — no prior installer exists anywhere |
| CI environment | GitHub-hosted `windows-latest` — Windows **Server** SKU, ephemeral; browser lane `ubuntu-latest` | VERIFIED (documented) |

**Baseline verdict:** repository state permits documentation work only; nothing about this environment permits a physical bench. The latest *complete* Windows green evidence is `43c41d0` (run `46310338410`); `60e0fda`'s runs were in flight when recorded and are not claimed.

---

## 2. Windows host availability (Stage 1F §2)

| Candidate | Available? | Evidence |
|---|---|---|
| Physical Windows 10/11 workstation | **No** | none attached/provisioned to this environment |
| Clean Windows user account / VM | **No** | this sandbox is `Linux e2b.local 6.1.158+ x86_64`; `lsusb` absent; no `wine`, no `qemu-system-x86_64`; no virtualization access |
| GitHub-hosted `windows-latest` | Exists but **not usable for interactive bench acceptance** | ephemeral CI runners only; artifact bytes unreachable (§4) |
| Prior installer available locally or downloadable | **No** | artifacts expire 2026-12-06 (§4) and the artifact CDN is unreachable from this sandbox: `gh run download` → `productionresultssa30.blob.core.windows.net: EOF` — egress outside the allowed set |

**Consequence (mission §13 rule):** every execution gate in §5–§11 is **NOT RUN — BLOCKED** on a real Windows host. No substitution with cloud CI was made or implied.

**What IS available:** the artifact metadata API (`api.github.com`) — sizes, names, expiry, SHA-256 of the artifact archives; check-run annotations from a green Windows run; and the full source tree. That is enough for §4 (provenance), §9 (upgrade analysis) and the appendices — and nothing more.

## 3. Hardware inventory (Stage 1F §2)

| Hardware | Requirement | Status | Manufacturer/Model | Connection | Driver | Product integration |
|---|---|---|---|---|---|---|
| USB barcode scanner | HID keyboard-wedge | **NOT AVAILABLE** | — | USB (assumed wedge class) | n/a | **Implemented, untested**: wedge burst-detection capture in web frontend (`components/scanning/barcode-scanner.tsx`); the desktop checkout is a keyboard-first surface and accepts wedge input as typed text; no bench validation |
| Thermal printer | 58mm or 80mm | **NOT AVAILABLE** | — | typically USB/BT | vendor driver | **Not native**: print output via `window.print()` with print-CSS layouts (`receipt-print.ts`, `a4|58mm|80mm`); code itself notes returning from the dialog does not prove paper came out; **no ESC/POS, no driver integration** — receipt workflow unverified |
| Cash drawer | only if implemented | **NOT IMPLEMENTED** | — | would be RJ11 via printer kick or USB | — | **NOT IMPLEMENTED — verified by source scan** (no `ESC/POS`, `RJ11`, `OPOS`, `drawer`, `pule/kick` in `apps/desktop`, `packages`, `lib`, `apps/mobile`): zero integration; do not represent as supported |
| USB backup storage | backup/restore drill | **NOT AVAILABLE** | — | USB mass storage | n/a | Backup export to arbitrary user-chosen path is implemented (`.sorniobackup`); restore is implemented and fail-closed; untested on removable media |
| Windows workstation | physical machine | **NOT AVAILABLE** | — | — | — | see §2 |

**Answer to "is the cash drawer supported?": No.** Implementation does not exist; acceptance is NOT IMPLEMENTED, not merely untested.

## 4. Installer provenance (the actual artifact that would be bench-tested)

Source run: **Windows local workspace, run `46310338410`, head `43c41d0`** (the most recent fully-green Windows head at the time of this review; `60e0fda`'s Windows run was in flight — see §1).

| Item | Evidence | Class |
|---|---|---|
| Artifact `Sornio-Local-Workspace-Review` | 303,187,903 bytes (~289 MiB), created 2026-11-29, **expires 2026-12-06T21:45:02Z**, artifact digest `sha256:36398b1ac3896525d82103f907e2b5841d27a5b820ce26a16909d96274e041bc` | VERIFIED (API) |
| Artifact `Sornio-Local-Native-Captures` | 1,415,661 bytes, same run; digest `sha256:2c0b648714ab2d130ae2fcd05cc16ec35da64817010a9c74fcd26e5bd44f0378`; contains screenshots + `windows-evidence-verification.json` + installer manifest | VERIFIED (API metadata; bytes unreachable) |
| Artifact members (expected from workflow) | `apps/desktop/src-tauri/target/release/bundle/nsis/*-setup.exe` + `installer-manifest.json` (name/bytes/SHA-256 of installer **and** installed EXE separately, commit SHA, run id) | VERIFIED (workflow source) |
| Installer file name pattern | `Sornio Local Review_0.3.0_x64-setup.exe` (Tauri NSIS) — **not byte-inspected**; filename not independently observed from the sandbox | PARTIALLY VERIFIED |
| Installer SHA-256 | **Not obtainable in this environment** (artifact CDN EOF; §2). The *runner* verified on-device consistency: `check-windows-evidence.py` requires `artifact.artifactSha256 == sha256(file)`, `manifest.installerSha256 == sha256(file)`, size match, and `execution=='passed'`, else the job fails — and the job concluded success. The value itself lives in the undownloadable captures artifact | PARTIALLY VERIFIED (runner-attested; not re-verified) |
| Version/identifier/mode | 0.3.0 · `com.sornio.localreview` · NSIS currentUser · WebView2 `offlineInstaller` · capabilities `local-workspace` · restrictive CSP (`object-src 'none'`, `frame-src 'none'`) | VERIFIED (source) |
| Authenticode | `Get-AuthenticodeSignature` is **recorded** (`signatureObservation`), never asserted valid; verifier hard-codes `signedConsumerReleaseVerified: false` | VERIFIED (by design) — **unsigned consumer artifact**; SmartScreen first-run warning expected |
| Product vs Hosted Preview | distinct names/installers; `verify-windows-release.mjs` asserts single product NSIS producer; Windows hosted preview cannot publish as product | VERIFIED (source + CI) |
| Installer startup in CI (idle machine blocked internet) | 9 lifecycle notices recorded on the green run: `install`, `installed offline fixture`, `snapshot stopped application data`, `uninstall and data preservation`, `same-version reinstall`, `reinstalled offline reopen with original credentials`, `final uninstall`, plus `spaces stage`, `stale second` (stale-record and spaces-in-path stages) | VERIFIED (cloud runner only) |
| Debug-profile debug assertions | debug leg green, `619873` captured bytes, Strawberry Perl MSWin32 | VERIFIED (cloud) |
| Consumer upgrade installer (v0.2→v0.3) | **No v0.2 artifact exists anywhere (§1: no tags, no releases)** | NOT IMPLEMENTED / BLOCKED |

**Provenance verdict:** the installer candidate is a real, CI-built, runner-attested artifact whose *build-and-lifecycle* claims are cloud-verified only. Release to any person requires (a) in-person artifact retrieval (or a reproduction build), (b) SHA-256 recorded on the bench PC against the manifest, (c) the full §5–§11 protocol executed there. Nothing about it has been installed on any computer this reviewer controls.

**Bench protocol — download step (operator, not this environment):**
1. On a shop PC with internet, sign in to GitHub → run `46310338410` → download `Sornio-Local-Workspace-Review` (~289 MB) **before 2026-12-06T21:45Z** or it is gone; if expired, rebuild from the exact head `43c41d0` on `windows-local.yml` and record the new run id + digest.
2. Record `sha256sum *-setup.exe` (or `Get-FileHash -Algorithm SHA256`), size in bytes, Windows build (`winver`), CPU, RAM, WebView2 presence/absence — before anything is installed.
3. Verify the two digests above match what was downloaded, and record both; if either mismatches, stop — do not install.

## 5. Clean-machine installation (Stage 1F §3) — NOT RUN

**Protocol (executable by field ops on the bench PC):**

1. **Machine:** Windows 10 and Windows 11 (both required for §11; start with 11). Fresh user account, or the clean VM snapshot if one is procured; note that GitHub's runner is **Windows Server** and its pass does not transfer (§11).
2. Disconnect or disable internet (or firewall-block the installer + WebView2 as the CI lane does). Record the mechanism.
3. Launch the installer **interactively** (not silently — record SmartScreen/UAC behavior): capture photos/video of every prompt; record installer file name, size, SHA-256 (from §4 step 2), and signature observation when SmartScreen shows one.
4. Complete installation; locate `sornio-desktop.exe` under `%LOCALAPPDATA%\Programs\...` (currentUser NSIS); record exact path; record whether WebView2 was auto-installed from the bundled offline installer or found already present (this is the only way to exercise `runtimeAbsentOfflineInstall`).
5. First launch → complete first-run setup (owner/business). Record time-to-first-screen. Verify a local SQLCipher database was created (default data dir as observed by the app/`com.sornio.localreview` under `%LOCALAPPDATA%`); record file names, sizes, `-wal`/`-shm` presence.
6. Verify internet-disabled usability: open workspace, list products (empty is fine), create one synthetic product `BENCH-RICE-1KG` ₹4250.00.
7. Close to tray/exit completely; reopen; verify the product persists.
8. Uninstall via Add/Remove Programs; **verify the data directory still exists** (the documented policy: uninstaller preserves owner data in `…\com.sornio.localreview`); record both; reinstall; verify the product persists.
9. Pass criteria: steps 1–8 complete without error; artifact hash matches §4; SmartScreen behavior documented; zero network connections observed if monitoring (e.g., Resource Monitor filtered to `sornio-desktop.exe` while offline — must show none, or process must be fully functional without them).

**Results: NOT RUN.** Cloud evidence (build+lifecycle under firewall isolation) is VERIFIED as cloud evidence; it is not evidence about a physical machine, WebView2-absent install, or SmartScreen-on-first-run.

## 6. Offline retail workflow (Stage 1F §4) — NOT RUN

**Protocol (bench PC, internet disabled per §5):**

Synthetic dataset (legally synthetic — clearly marked on screen and in any artifacts): `RICE-1KG` unit price ₹42.50 = 4250 paise, opening stock 10000 milli-units (10.000 kg), tax 5% on taxable base; discount test ₹50.00 = 5000 paise.

1. Open business workspace (owner login). Search `RICE-1KG` — present. Create product if missing; record operation id.
2. Create customer `Bench Customer One` (phone `9999999999`).
3. **Cash sale #1** — qty 2.000 kg, no discount: assert UI success **and** persisted state (see §7 reconciliation): invoice `S-…` exists; `subtotal`, `tax` (5%), `total`; ledger: `cash +total`, `revenue −(subtotal−0)`, `tax_payable −tax`; stock 10000→8000; `revision` 1→2; `local_invoices` row; `local_billing_ledger` 3 rows; `∑ ledger = 0`.
4. **UPI sale #2** — recorded UPI tender. Verify payment record method=`upi`, status pending (not settled), and `receivables`/clearing ledger postings; verify no real network call is made (offline; UPI is a *recorded* tender only in this product).
5. **Split-tender sale #3** — cash + UPI parts summing exactly to invoice total; verify refused when parts ≠ total (expected refusal with `InvalidPayment`), then accepted with exact split; verify portions land in cash vs `upi_clearing` per the journal rules.
6. **Credit sale #4** — customer credit ₹5,579 for `Bench Customer One`: verify receivables posting with customer id, customer balance, credit-limit enforcement (attempt over-limit sale → `CreditLimit`), and `due_on` date = created_at + credit_days in IST business-day terms.
7. **Partial payment (repayment)** — record a ₹2,000 repayment against the credit sale; verify balance decremented, repayment ledger row, journal entry, audit row; overpayment → refused.
8. **Return/refund** — return 1 kg from sale #1; verify refund quote, proration net of discount (sale had none — repeat with a discounted sale #5: discount ₹50 on sale #1's item, then return — verify refund is net of the allocated discount), `refund_payable` ledger, stock restock, idempotency on retry.
9. **Restart test** — kill the app from Task Manager (End task) after sale #3; relaunch; verify all five sales present, customer balance correct, stock correct, last audit row intact.
10. **Reopen invoice** — open each sale from history; verify figures match persisted totals.
11. **Receipt (implemented path)** — print dialog on a real printer attached (see §10) — record that the dialog opened and **that paper was produced** with readable layout in 58/80mm; if no printer: mark NOT RUN.
12. **Reconciliation (mandatory):** after all operations, run the exported `.sorniobackup` through the app's own restore preview on a second machine/profile and diff financial tables pre/post (see §8). Bench is not complete without a byte-level restore check.

**Results: NOT RUN.** Rust-level equivalents of 2–8 are VERIFIED via CI (§7/§8). The installed-app workflow end-to-end on hardware is NOT VERIFIED.

## 7. Financial integrity — installed application (Stage 1F §5) — NOT RUN

**Equivalence target:** the installed binary embeds the same `sornio_local_store` verified in CI. The bench must demonstrate that equivalence on this machine rather than assert it from source. For every transaction in §6, reconcile **all** of:

| # | Compare | Source of truth |
|---|---|---|
| 1 | UI result | screenshot each step |
| 2 | Persisted invoice | app history + exported backup preview (identity: invoice `id`, `total_paise`) |
| 3 | Payment records | history / `local_retail_payments` via restore preview |
| 4 | Customer balance | credit screen = ledger-derived |
| 5 | Stock movement | product screen quantity |
| 6 | Ledger / audit | exported backup `details` + (second machine) restore preview |
| 7 | **Failed operation leaves no partial state** | after any refused operation (#3 mismatch split, #6 over-limit, #7 overpayment, #8 wrong refund), re-open history/stock/balance: counts unchanged vs before |

**Expected invariants (fail any → stage FAIL):** integer paise everywhere; tax on pre-discount base; discount < subtotal; revenue net of discount; ledger sums to ₹0 per invoice; `expected_revision` fence aborts double-stock; duplicate `operation_id` refused with conflict; refund = prorated net of allocated discount. These are the same invariants the Rust suite pins (`billing_reliability_tests`, `payments_tests`, `phase3_reliability_tests`, `date_boundary_tests`).

**Interruptions:** fault injection exists only for tests (`SORNIO_RECOVERY_CRASH_PHASE` / `PUBLISH_FAULT`, `#[cfg(test)]`). For the installed build, interruption is exercised at the **process level** only: Task Manager End Tree at (a) after checkout dialog opens, before confirm; (b) at confirm; (c) mid-refund; (d) mid-backup export; (e) mid-restore. After each: relaunch, verify no partial financial state, verify store opens without repair prompt. **Never** as a physical power cut (§8).

**Results: NOT RUN.** Cloud CI verifies invariants at the Rust level on Ubuntu+Windows (debug+release) — VERIFIED there; NOT VERIFIED on any physical installed copy.

## 8. Database durability and recovery (Stage 1F §6, P0) — NOT RUN

**This environment cannot open the SQLCipher database directly** (no key tooling claimed from here); durability acceptance therefore runs through the application's own export/restore path plus `check-install-data.py`-style byte comparisons.

**Protocol:**

1. **Integrity baseline** — before any destructive step, take backup #1. Record: source path, `SHA-256(file)`, `size(file)`, `size(-wal)`, `size(-shm)`, UTC timestamp, app version, `user_version` (via app backup UI or second machine with the SQLCipher key — record the value observed; expected 12).
2. **Backup battery** — create backups #2 (after §6 complete), #3 (after §7 interruptions), #4 (after §10 hardware, if hardware available). Record SHA-256 + size each.
3. **Restore verification (mandatory)** — on the second PC/fresh profile: restore #2 → verify: invoice count, `SUM(total_paise)`, `SUM(stock_milli)` per product, `SUM(balance)` of customers, `SUM(ledger paise) = 0` pre/post equal. Record exact figures in the report annex.
4. **Tamper test** — corrupt one byte in a copy of the backup → restore must refuse with typed error (`InvalidBackup`/`RecoveryFinancialInconsistent`/business mismatch as applicable), original workspace untouched; record the refusal message verbatim.
5. **Wrong-passphrase test** — restore with wrong recovery passphrase → `InvalidRecoveryPassword`; record message.
6. **Interruption during export** — kill during backup export (fault-inject only via Task Manager; no fault flags in production build) → relaunch → store opens; previous backups still restorable.
7. **WAL note** — the store runs `journal_mode=WAL`, `synchronous=FULL`; after every clean exit the `-wal` must be merged/absent. Record observation. Full-scale checkpoint corruption fuzz is NOT RUN anywhere (PARTIALLY VERIFIED at Rust level only).
8. **Backup integrity** — the restore path itself re-verifies (`financial_verify` fail-closed). Record that the installed app's preview shows the archive "healthy" and that a swapped-in financially-broken archive is refused — using a **second, separately exported but financially broken** archive created on the bench (delete ledger rows by exporting from a corrupted staging? — no: create the broken archive by exporting **before** applying a partial synthetic corruption is NOT possible with fail-closed export; instead use the CI-attested behavior `restore_refuses_a_financially_broken_archive_swapped_after_preview` as the test-level proof, and mark the installed-app tamper step (#4, one byte) as the bench-level proof). Do not fabricate a "swapped archive" step that cannot be executed safely on the bench.
9. **Historic fixtures** — restore of a v11-schema backup onto this build: preview must accept (migration path exercised); a v12 backup onto an older build must refuse (`NewerSchema`). Record both if a v11 archive can be exported (it can: export from the *running* app produces current-version archives only — so v11 archive must come from a staging build; if none is available, mark this item NOT RUN and say so).
10. **Retention** — verify backups land outside the install dir and survive uninstall (already L4-verified; re-verify physically here).

**Results: NOT RUN.** Rust-level durability: VERIFIED in CI (publish-fault injection, financial_verify fail-closed, crash-subprocess recovery, migration chain v6→v12, frozen-fixture compare). On physical Windows: NOT VERIFIED. **Power-loss durability (item deliberately separate): NOT RUN and would require a qualified rig + operator; it is not an application-restart test and must not be relabeled as one.**

## 9. Upgrade acceptance (Stage 1F §7) — BLOCKED

**Findings (independently re-verified):**

- There is **no v0.2 release of the product anywhere in the repository's reachable history**: `git tag` → empty; `gh release list` → empty; the Windows local workspace artifacts have ~7-day retention (current earliest 2026-12-06) and reference only this branch's builds. There is **no previous-version installer to upgrade from**. [VERIFIED]
- The in-repo schema chain (`user_version` 1…12) migrates old **databases** forward; it has no concept of an older **application** install over a populated store of schema 12. [VERIFIED — source]
- Tauri NSIS keys upgrades on product identifier `com.sornio.localreview`; `verify:windows-release` asserts version coherence across the product triple. Version-identity drift is guarded statically. [VERIFIED]
- `NewerSchema` fail-closed refusal (downgrade attempt) is test-verified: an install with `user_version = 13` is refused by this build. [VERIFIED — test `unsupported_schema_and_invalid_keys_are_rejected`]
- `NewerSchema` → any "v0.3 → v0.4" claim: **NOT IMPLEMENTED** (v0.4 does not exist).
- App-level **v0.2 → v0.3 upgrade**: no previous artifact exists to test it; until a v0.2 (or any earlier public) installer is produced and retained, the upgrade gate is **BLOCKED**, not merely unverified. [BLOCKED]
- **Partial evidence available now** (schema level): upgrade of a populated v11 store to v12 during first open — exercised by Rust migration tests (`version_eleven_backup_remains_verifiable_and_restorable_after_lan_migration`, `migration_from_frozen_v11…`) — VERIFIED at CI level; on the bench PC, only if a v11 store is produced (see §8.9). [PARTIALLY VERIFIED]
- **Rollback/downgrade behavior** (§ mission item "unsupported downgrade attempts fail safely"): `NewerSchema` covers app-newer→app-older refusal; NSIS same-version reinstall preserves data (L4-verified) — **not** a rollback mechanism; a failed upgrade leaves the app reinstallable but there is no documented automatic rollback to the previous app version. Record as gap. [PARTIALLY VERIFIED / gap]

**Unblock conditions (owner):** produce and **retain** a previous-version installer (cut v0.3.0 properly, keep it forever), or explicitly scope "no upgrade path yet — fresh install only" for the first pilot and write it into shop-facing docs. Then the bench protocol is: install previous → populate store (§6 subset) → run new installer → reopen → verify every figure (ledger sum = 0, invoice count, stock, customer balances identical) → backup → restore → byte-compare exports.

**Results: BLOCKED — no previous artifact exists.** No upgrade was performed; no compatibility claim is made in either direction.

## 10. Hardware acceptance (Stage 1F §8) — NOT RUN / NOT IMPLEMENTED (drawer)

**Barcode scanner (wedge) — NOT RUN (device unavailable).** Protocol when a device is provisioned (any ₹800-class USB HID wedge; manufacturer/model recorded on the bench):
1. Connect scanner; confirm Windows HID enumeration (Device Manager); no driver beyond inbox HID required.
2. Scanner-as-keyboard on the sales screen: select the scan field, scan 10 successive `BENCH-*` barcodes; each must populate the field and auto-confirm; verify quantity increments per scan (2 scans → 2 kg for continuous scanning if configured) without double-add.
3. Unknown code → recorded-but-unresolved line (or refusal — record exact behavior), never a phantom product.
4. Wrong-focus scan → no mutation anywhere (verify stock/ledger unchanged before acknowledging).
5. 100-scan burst at counter speed: count `operation_id`s created == 100 (or configured batch N), stock decremented exactly N × qty, no duplicates (`OperationConflict` must never silently appear — log any).
6. Mixed scanner+keyboard entry: manual typed code then wedge scan — both resolve identically.
7. Bluetooth wedge: same as 2–6 on BT pairing after reboot.
**Verdict now: NOT RUN.** Wedge logic exists in the web frontend; no evidence any device behaves as assumed, no evidence on WebView2 focus semantics, no evidence on Hindi/Telugu layout wedges.

**Thermal printer — NOT RUN (device unavailable).** When provisioned (record driver + port):
1. Install vendor driver; Windows print queue created; test page prints.
2. From the app: complete sale #1; print 58mm layout; physical receipt: logo/name legibility, `S-…` number, per-line totals, `Σ ledger`-equivalent footer (tax breakout), QR/barcode if present, paper cut honored.
3. 80mm layout; A4 statement; Hindi/Punjabi glyph rendering (`Sornio Gurmukhi`/`Nirmala UI`/`Raavi`/`Segoe UI` fallbacks — verify actual glyphs on paper, not just screen).
4. Reprint after restart; reprint during open dialog; cancel mid-job → app recovers (no stuck "printing" state), sale unaffected (receipt printing never mutates committed sale — verify by re-opening sale).
5. Two drivers minimum (USB and network) — record any model-specific failure as a product bug with repro.
**Verdict now: NOT RUN.** The implemented path is `window.print()` with page-width CSS; **this is not thermal-printer integration** (no ESC/POS, no paper-out handling, no drawer kick). Any claim that "receipts print" is a claim about the operator's print dialog on some printer with some driver — nothing more.

**Cash drawer — NOT IMPLEMENTED.** No code path opens a drawer. Protocol if D8 approves ESC/POS kick via printer: send `ESC p 0 25 250` on sale finalize (configurable), verify kick on two drawer/printer combos, verify does **not** kick on cancel/failed sale, and verify no kick when printer absent (skip silently, never fail the sale). **Today: record NOT IMPLEMENTED; do not list as supported; do not claim in shop materials.**

**USB backup storage — NOT RUN** (no device): run §8.2 backups to a FAT32 USB stick with spaces in path, unplug, restore on second PC, verify §8.3 equality. **Note:** the installer-lifecycle lane already covers spaces-in-path (`spaces stage`) on the install path, not on backup media.

**Windows input/keyboard matrix** — Hindi (INscript), Telugu, Punjabi (Gurmukhi) entry on the business-name field with IME active: NOT RUN.

## 11. Windows compatibility (Stage 1F §9) — NOT RUN (client SKUs)

| Claim | Evidence | Class |
|---|---|---|
| Runs on Windows 10 (client, any edition) | none — CI runs `windows-latest` = Windows **Server** SKU; nothing about 10/11 client behavior is evidenced | NOT VERIFIED |
| Runs on Windows 11 (client, Home/Pro) | none — same | NOT VERIFIED |
| Windows Server (as CI proxy) | installer build+offline lifecycle green ×4+ (`51d11b6`,`7446bb5`,`77253f7`,`ac403f2`,`43c41d0`) | VERIFIED (CI, Server SKU, ephemeral) |
| Administrator vs standard-user install | NSIS `currentUser` — designed for standard users; not bench-executed | PARTIALLY VERIFIED (config) |
| Install path with spaces | CI lifecycle `spaces stage` green | VERIFIED (CI) |
| Stale second copy / pre-existing data dir | CI lifecycle `stale second` green | VERIFIED (CI) |
| Credential handling (Windows Credential Manager) | production path `device::initialize` (cfg windows); synthetic-key bridge used in CI checks; ciphertext-preservation helper test green | PARTIALLY VERIFIED (helper test; physical key-lifecycle untested) |
| Offline startup | outbound firewall-blocked launch green (CI) | VERIFIED (CI) |
| WebView2 dependency | bundled offline installer (`webviewInstallMode: offlineInstaller`); runner **has** WebView2 preinstalled (it locates `msedgewebview2.exe` to firewall it); **runtime-absent case NOT exercised anywhere** | NOT VERIFIED on runtime-absent machines |
| Application restart | L4 vault-reopen + Rust crash tests | PARTIALLY VERIFIED (CI) |
| Uninstall/reinstall | L4 green (data preserved) | VERIFIED (CI, same-version) |

**Minimum matrix to claim compatibility (owner decision D13):** one Windows 10 (22H2, any edition) and one Windows 11 (23H2+ , Home or Pro) physical PC, both ≥ 8 GB RAM, one with WebView2 preinstalled and one without; standard-user account; each executes §5 and §6 end-to-end. Until then: **no Windows-10 or Windows-11 compatibility claim of any kind, including "should work."**

## 12. Known product gaps — independently re-verified (Stage 1F §10)

| # | Gap (from Stage 1E) | Re-verification result 2026-11-30 | Class |
|---|---|---|---|
| 1 | Runtime-absent WebView2 installation unverified | Reproduced: no test anywhere exercises install without WebView2; `REQUIRED_UNTESTED.runtimeAbsentOfflineInstall` still set; installer has the mode but it is unexercised | NOT VERIFIED |
| 2 | v0.2 → v0.3 upgrade unverified | Strengthened: **no v0.2 artifact exists at all** (§1 §9); gate BLOCKED | BLOCKED |
| 3 | Physical scanner acceptance | Not executed; device absent | NOT RUN |
| 4 | Physical printer acceptance | Not executed; `window.print()` ≠ receipt workflow | NOT RUN |
| 5 | Cash drawer unimplemented | Source scan confirms zero command/kick path | NOT IMPLEMENTED |
| 6 | Hard power-cut durability | Not executed; would need qualified rig; ordinary restart ≠ power-cut | NOT RUN |
| 7 | Windows compatibility matrix (10/11 client SKU) | CI is Windows Server only | NOT VERIFIED |
| 8 | Authenticode signing unresolved | Evidence verifier records signature observation; `signedConsumerReleaseVerified:false` hard-coded; no cert in repo | NOT VERIFIED (blocked on cert/decision D13) |
| 9 | Supplier/payables module unimplemented | No module (only `tax_payable`/`refund_payable` ledger accounts; supplier UI rows are demo data) | NOT IMPLEMENTED |
| 10 | LAN two-PC acceptance outstanding | Rust LAN-authority tests exist (`lan_authority`); no paired-PC drill ever run | NOT RUN |
| 11 | Supervised retail pilot blocked | Verifier hard-codes `consumerPilotDecision: 'blocked'`; pilot requires bench + D-gates first | BLOCKED |
| 12 | *(newly carried)* PR title stale ("Windows 34 test failures") | verified in `gh pr view` | VERIFIED (process) |
| 13 | *(newly carried)* No branch protection on `main` | Stage 1E §6: ruleset = deletion+non-fast-forward only; no required checks | VERIFIED (process) |
| 14 | Database WAL checkpoint corruption fuzz | not present anywhere | NOT RUN |
| 15 | Cash drawer decision pending (D8) | not taken | BLOCKED (decision) |

No gaps were "fixed" in this stage; none may be closed as a side effect of it.

### Final acceptance matrix (Stage 1F §11)

| Gate | Required evidence | Status |
|---|---|---|
| Clean Windows installation | Installed application on a clean machine | BLOCKED |
| Offline launch | Network-disabled workstation | BLOCKED (cloud: VERIFIED, not this gate) |
| Offline billing | Persisted transactions | BLOCKED (cloud/L2: VERIFIED) |
| Inventory | Persisted stock movements | BLOCKED (L2: VERIFIED) |
| Customer credit | Reconciled balances | BLOCKED (L2: VERIFIED) |
| Refunds | Financial reconciliation | BLOCKED (L2: VERIFIED) |
| Database integrity | SQLCipher verification | BLOCKED (L2/L4: VERIFIED; physical: NOT RUN) |
| Backup | Verified backup artifact (SHA-256, restore test) | BLOCKED (L2: VERIFIED; artifact-level: PARTIALLY VERIFIED §4) |
| Restore | Reconciled restored database | BLOCKED (L2: VERIFIED; physical: NOT RUN) |
| Upgrade | Historical migration evidence | BLOCKED (no previous release exists) |
| Scanner | Physical scan evidence | NOT RUN |
| Printer | Physical receipt evidence | NOT RUN |
| Cash drawer | Implemented integration evidence | NOT IMPLEMENTED |
| Restart recovery | Persisted-state comparison | BLOCKED (CI: VERIFIED; physical: NOT RUN) |
| Power-loss recovery | Qualified controlled test | NOT RUN (requires qualified rig + owner authorization) |
| Windows compatibility | Version-specific evidence (Win10 + Win11 client) | NOT VERIFIED |
| Code signing | Authenticode verification (valid chain, timestamp) | NOT VERIFIED (unsigned; no cert) |
| LAN two-PC workflow | Two physical clients | NOT RUN |

Every PASS-class claim above that was not executed is labeled accordingly; **there is no PASS in this table. No PASS exists to be claimed.**

## 13. Evidence index

**Live (this stage, 2026-11-30):**
- `git`: branch `arena/ba287d8e-sornio`, HEAD `60e0fda`, clean tree, 82 commits, 89 files, +8086/−661; merge-base `1cc5c79`; no tags; no releases.
- `gh pr view 205`: OPEN/DRAFT/MERGEABLE/UNSTABLE; `headRefOid` live re-read.
- `gh run list` (branch): heads `9777133`→`60e0fda` enumerated; `43c41d0` all green; `60e0fda` PostgreSQL ✔, others in flight at write time (recorded, not claimed).
- `gh api …/runs/46310338410/artifacts`: names/sizes/expiry/**digests** (`36398b1a…`, `2c0b6487…`) — the only integrity anchors reachable from here.
- `gh run download`: blocked — `productionresultssa30.blob.core.windows.net: EOF` (artifact CDN unreachable from sandbox). Recorded, not retried.
- Check-run annotations on `43c41d0` local-windows: all lifecycle stages listed §4; Rust debug pipeline exit 0 (`619873` bytes).
- Source-of-record: `apps/desktop/src-tauri/{Cargo.toml, tauri.conf.json}`, `apps/desktop/src/receipt-print.ts`, `apps/desktop/check-installer.ps1` (stages list §4/§5), `apps/desktop/check-windows-evidence.py` (`REQUIRED_PASSES`, `REQUIRED_UNTESTED`, `consumerPilotDecision: 'blocked'`), `components/scanning/barcode-scanner.tsx`, scans of `apps/desktop`+`packages` for drawer/ESC-POS (zero hits), `packages/local-store/src/lib.rs` (`SCHEMA_VERSION=12`).

**From prior stages (re-checked, not re-derived):** Stage 1D report (`60e0fda`'s parent `ac403f2` chain); Stage 1E report (`docs/reviews/2026-11-30-stage-1e-desktop-release-gate-reconciliation.md`); Windows Perl root-cause chain (`aded9c8`,`1c432f6` annotations); `c6fcd5c` fail-closed exit codes; browser-lane red/green matrix; stage-zero report §8 superseded.

**Bench-day capture list (when executed):** installer file + SHA-256/size; Windows build; photos of SmartScreen/UAC/install; `winver`; `where sornio-desktop.exe`; DB file inventory; backup files with SHA-256/sizes/count; `-wal` observations; screenshots per §6 step; restore-comparison table (§8.3) verbatim; printer device/driver/paper width per §10; scanner make/model/burst log; power-drill sign-off by qualified person if authorized (never by this agent); uninstall/reinstall log; upgrade log if §9 unblocked.

## 14. Final verdict (Stage 1F §12/§13)

**BLOCKED** — required physical environment and hardware are unavailable; no execution gate was run to completion; nothing was marked PASS; nothing was fabricated. This is not NO-GO: no executed gate failed, because no physical gate could be executed. It is not PASS/CONDITIONAL PASS either: those would require the bench. Cloud evidence (installer build, offline lifecycle, Rust suites, restore fail-closed paths) is VERIFIED *as cloud evidence only* and is explicitly labeled as such wherever it appears; it does not discharge §5–§11.

**Honesty note on the obvious temptation:** "it works on the runner" is not "it works on a shop PC," and a print dialog is not a receipt. This stage exists to stop those sentences from ever being written.

**Stage status:** report committed; PR #205 untouched (OPEN/DRAFT/unmerged); no code/config/protection changes; no hardware purchased or used; no power experiments.

## 15. Next engineering milestone (Stage 1F §15)

**M1 — Provision the bench (owner/ops, ~1 day):** one physical Windows 11 PC (Home or Pro, 8 GB+, WebView2 preinstalled **and** one without) **and** one Windows 10 machine if compatibility is to be claimed; one inventory of consumables on-site: wedge scanner, one 58mm and one 80mm printer with drivers, USB drive, a UPS-less power scenario **only** for a qualified operator with a proper rig (or a hardware power-cut plate), camera/phone for artifacts.

**M2 — Execute this report's protocol verbatim** on one clean machine first (§5→§6→§7→§8), then replicate minimum §5–§8 on the second OS/WebView2 disposition; log everything into the evidence index format (§13). Target: a dated `stage-1f-bench-results.md` with per-gate PASS/FAIL and artifact hashes.

**M3 — Unblock upgrade** by cutting and *retaining* v0.3.0 as the first permanent release artifact (or writing "no upgrade path; fresh install only" into shop docs). Without one of these, §9 stays BLOCKED forever.

**M4 — Owner decisions D8 (cash drawer scope, ESC/POS via printer), D13 (signing), D9/D10 (runtime-absent + upgrade authorizations)**, and the Stage 1E D1/D2/D7/D12 — none of which this stage may take.

**M5 — Only after M2 green on both OSes and M3 decided:** supervised retail day (Ludhiana pilot per roadmap Phase F), then financial pilot authorization. Nothing in this report authorizes a pilot.

**Explicitly not next:** browser-lane repairs beyond previously proposed D2; Windows code changes; CI green-chasing; merging #205; release.
