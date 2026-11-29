# Stage 1H — Windows Physical Bench Execution Package

**Status:** prepared, NOT executed. No bench machine, hardware, or candidate bytes exist on the authoring host.
**Prepared:** 2026-11-30 (UTC) by release-preservation review.
**Parent evidence:** Stage 1F physical bench gate (`docs/reviews/2026-11-30-stage-1f-physical-bench-gate.md`, commit `e21ed67`) — its §5–§11 protocol is the source of truth for test steps and financial rules; this package consolidates it into a human-executable runbook with explicit gate language and capture discipline. Do not improvise beyond it.
**Authority:** this package authorizes no pilot, no release, no distribution, no purchase. Bench execution requires the owner/ops dependencies in the Stage 1G report §I (blocker register) — in particular a Windows 11 + Windows 10 client machine, and a candidate artifact retrieved **before 2026-12-06T21:45:02Z** (or a freshly authorized rebuild).

**Status vocabulary (every test uses exactly one):** `PASS` · `FAIL` · `NOT RUN` · `BLOCKED` · `NOT IMPLEMENTED` · `NOT APPLICABLE`.
A `PASS` exists only when its required evidence exists **and can be independently inspected by someone who was not the operator** (photos/video + hashes + logs in the evidence pack). "The screen looked right" is never a PASS.

---

## 0. Candidate identity and readiness preconditions (Gate 0)

**The candidate that evidence points to (as of 2026-11-30):**

| Field | Value |
|---|---|
| Product / version | Sornio Local Review 0.3.0 (`com.sornio.localreview`, NSIS currentUser, WebView2 `offlineInstaller`) |
| Source commit | `43c41d0327182d929420fb7cda4b4c373a7a21ec` (`43c41d0`) — `arena/ba287d8e-sornio` |
| Workflow run | Windows local workspace, run `46310338410` (`pull_request`, 2026-11-29, conclusion `success`) |
| Artifact name / ID | `Sornio-Local-Workspace-Review` / ID `15331385569`; 303,187,903 bytes (~289.1 MiB) |
| Artifact digest (runner-attested) | `sha256:36398b1ac3896525d82103f907e2b5841d27a5b820ce26a16909d96274e041bc` |
| Captures artifact | `Sornio-Local-Native-Captures` / ID `15331410561`; 1,415,661 bytes; digest `sha256:2c0b648714ab2d130ae2fcd05cc16ec35da64817010a9c74fcd26e5bd44f0378` |
| **Expiry (hard deadline)** | **2026-12-06T21:45:02Z (installer) / 21:45:11Z (captures)** |
| Inner file (expected, unverified byte-level) | `Sornio Local Review_0.3.0_x64-setup.exe` (per workflow glob `apps/desktop/src-tauri/target/release/bundle/nsis/*-setup.exe`) |
| Authenticode | **UNSIGNED** (SmartScreen first-run warning expected; verifier records observation only) |

**Preconditions — every one must be true, or stop:**

- [ ] **P0.1** Owner/ops authorize retrieval and execution of the candidate on the designated machine(s).
- [ ] **P0.2** Artifact downloaded on a network that can reach GitHub (the sandbox that authored this package could not: `productionresultssa30.blob.core.windows.net` returned `EOF` — see Stage 1G §C). Record who downloaded it, when, on which machine.
- [ ] **P0.3** Independent hashes recorded **on the bench PC** before any install: `Get-FileHash -Algorithm SHA256 .\Sornio*setup.exe` and archive size in bytes; compare to the digest above. **Do not install on mismatch.** Record the exact inner installer SHA-256 (not just the archive) after extraction — the archive digest and the installer digest are different objects; both go in the evidence pack.
- [ ] **P0.4** Evidence pack directory created (e.g. `D:\bench-evidence\YYYY-MM-DD\`), writable, not under the install dir.
- [ ] **P0.5** Camera/phone available; screen recorder if available (preferred for installs and financial reconciliation).
- [ ] **P0.6** The Windows machines are client SKUs (Windows 10 / Windows 11 Home|Pro|Education). **Windows Server does not satisfy this package.** Record `winver` output verbatim.
- [ ] **P0.7** Test data policy accepted: all data synthetic, clearly marked, never real customer/financial data.

**If the artifact expired unretrieved:** the 0.3.0 candidate is gone forever. Do **not** reconstruct version metadata into a fake old installer. The only legitimate route is a freshly authorized CI rebuild (see Stage 1G §A2), which produces a *new* candidate with a new run ID and new digests — re-run this Gate 0 against it. The `43c41d0` evidence set then applies only to its own bytes.

---

## 1. Machine configuration checklist (per machine, one row each)

| # | Windows 11 + WebView2 present | Windows 11, WebView2 absent | Windows 10 client |
|---|---|---|---|
| SKU / build (`winver`) | | | N/A if not claimed |
| Arch / RAM / free disk | | | |
| Admin rights for test user | | | |
| WebView2 present + version (`msedgewebview2.exe` path/version) | | must be ABSENT (verify `Program Files (x86)\Microsoft\EdgeWebView` empty/missing) | record |
| Outbound isolation mechanism (offline NIC / firewall block of `sornio-desktop.exe` + `msedgewebview2.exe`) | | | |
| USB ports free | | | |
| Ability to install/uninstall | | | |
| Logs/screenshots writable to evidence dir | | | |
| Owner/operator permission recorded | | | |
| Operator (name, role) | | | |

Windows 11 + WebView2-absent is the Gate for `runtimeAbsentOfflineInstall` (Stage 1E D9). It **must** be a genuinely runtime-absent machine (fresh Windows 11 install or a wiped VM image), not merely "uninstalled by hand" without record. One physical machine may cover multiple configurations only if each configuration is independently re-established and documented (e.g., snapshot rollback between runs). A single machine never covers the Windows 10 claim.

---

## 2. Clean installation procedure (per machine)

1. Disconnect network (or apply the P0 firewall block). Record mechanism.
2. Run the installer interactively. Capture: SmartScreen prompt (photo), UAC (photo), install screens (photos/video), completion screen.
3. Locate `sornio-desktop.exe` (expected under `%LOCALAPPDATA%\Programs\com.sornio.localreview\`); record exact path; record inner installer SHA-256 (from P0.3).
4. First launch → first-run setup (business name `BENCH STORE SYNTHETIC`, owner PIN of your choosing — record it only as "chosen/recorded by operator", do not print PINs in the pack).
5. Verify local DB created under the app data directory; record file names, sizes, `-wal`/`-shm` presence, `user_version` via app backup UI or a second machine with the SQLCipher key (expected 12).
6. Verify offline usability: workspace opens, products list renders, no network required.
7. Close fully (not just minimize); reopen; app state persisted.
8. Uninstall via Add/Remove Programs; **data directory must still exist** (uninstall preserves owner data under `…\com.sornio.localreview`); record. Reinstall; verify prior state reopens.

Pass criteria: no error; hashes match P0.3; SmartScreen behavior documented; data survives uninstall/reinstall.
**WebView2-absent machine:** additionally verify the bundled offline installer actually installed the runtime (launch succeeds; `msedgewebview2.exe` present afterwards). If install fails without runtime, that is a FAIL of Gate W-ABSENT, not a workaround opportunity.

---

## 3. Offline retail workflow (Gate O, machine = §2 machine)

Synthetic dataset (legally synthetic; on-screen marking `BENCH SYNTHETIC`):

| Item | Value |
|---|---|
| `RICE-1KG` | unit price ₹42.50 = 4250 paise; opening stock 10000 milli-units (10.000 kg); tax 5% on taxable base |
| Discount test | ₹50.00 = 5000 paise |
| Customer | `Bench Customer One`, phone `9999999999` (synthetic) |

Execute in order; for **every** sale, screenshot the UI result AND record persisted state (§5 reconciliation):

1. Workspace opens offline; search `RICE-1KG`; if absent create it; record operation id.
2. Create customer `Bench Customer One`.
3. **Cash sale S1** — 2.000 kg, no discount → assert invoice `S-…`, `subtotal`, `tax 5%`, `total`, ledger (`cash +total`, `revenue −subtotal`, `tax_payable −tax`), stock 10000→8000, revision 1→2, `∑ ledger = 0`.
4. **UPI-recorded sale S2** — recorded UPI tender; payment method `upi`, status pending; verify clearing postings; **no network call possible** (offline).
5. **Split-tender sale S3** — cash + UPI parts; first submit parts ≠ total (expect refusal `InvalidPayment`), then exact split (expect accept); verify cash vs `upi_clearing` postings.
6. **Credit sale S4** — credit ₹5,579.00 for Bench Customer One; verify `receivables` posting, customer balance, credit-limit enforcement (attempt over-limit → refused `CreditLimit`), `due_on` = created_at + credit_days (IST business-day terms).
7. **Partial repayment** — ₹2,000.00 against S4; verify balance decrement, repayment ledger row, journal, audit; overpayment → refused.
8. **Return/refund** — return 1 kg from S1; verify refund quote proration net of allocated discount; repeat with discounted sale S5 (₹50.00 discount) then return — refund must be net of allocated discount; verify `refund_payable`, stock restock, retry idempotency.
9. **Restart test** — Task Manager → End task after S3; relaunch; all sales present; balances/stock correct; last audit intact.
10. **Reopen invoice** from history for each sale; figures match persisted totals.
11. **Receipt** — attach a real printer (if available, §7) and print; verify paper output; **a print dialog alone is NOT a PASS of the receipt gate.**
12. **Export backup** `.sorniobackup`; carry to second PC/profile; restore-preview; diff financial tables pre/post (§6).

Failed/refused operations must leave **zero** partial state: re-check counts/stock/balance after each refusal.

---

## 4. WebView2-present vs WebView2-absent matrix

Execute §2–§3 on the WebView2-present machine (Gate N-W2P) and, if available, on the WebView2-absent machine (Gate N-W2A). Differences observed go in the pack verbatim. If the runtime-absent machine is unavailable: Gate N-W2A = BLOCKED (this is Stage 1E decision D9; CI has never exercised it).

---

## 5. Financial reconciliation (mandatory, per transaction)

For S1–S5 + repayment + return, reconcile **all** of: UI result · persisted invoice (`id`, `total_paise`) · payment records · customer balance · stock movement · ledger/audit (exported backup `details`) · restore preview on second PC.

**Invariants (any violation ⇒ stage FAIL):** integer paise everywhere; tax on pre-discount base; discount < subtotal; revenue net of discount; ledger sums to ₹0 per invoice; `expected_revision` fence aborts double-stock; duplicate `operation_id` refused; refund prorated net of allocated discount.

**Interruptions (process-level only, never mains power):** Task Manager End Tree at (a) after checkout dialog opens, (b) at confirm, (c) mid-refund, (d) mid-backup export, (e) mid-restore. After each: relaunch; no partial financial state; store opens without repair prompt.
Fault-injection flags exist only in test builds (`SORNIO_RECOVERY_CRASH_PHASE`, `#[cfg(test)]`) — the installed build has none; do not attempt to set them.

---

## 6. SQLCipher integrity, backup & restore (P0)

1. **Baseline backup B1** before destructive steps: record source path, SHA-256, size, `-wal`/`-shm` sizes, UTC, app version, observed `user_version` (expected 12).
2. **Battery:** B2 after §3; B3 after §5 interruptions; B4 after §7 if hardware available. Record SHA-256 + size each.
3. **Restore verification (mandatory)** on second PC/profile: restore B2 → verify invoice count, `SUM(total_paise)`, `SUM(stock_milli)` per product, `SUM(balance)` customers, `SUM(ledger paise) = 0`; pre/post equal. Record figures verbatim in the pack.
4. **Tamper test** — corrupt one byte in a *copy* of B2; restore must refuse (typed error); original workspace untouched; record refusal message verbatim.
5. **Wrong-passphrase test** → `InvalidRecoveryPassword`; record message verbatim.
6. **Interrupted export** — kill during backup export; relaunch; store opens; prior backups still restorable.
7. **WAL note** — `journal_mode=WAL`, `synchronous=FULL`; after clean exit `-wal` merged/absent; record. Full checkpoint-corruption fuzz: **NOT RUN anywhere** (CI proves Rust-level paths only).
8. **Retention** — backups land outside install dir and survive uninstall; re-verify physically.
9. **v11 fixture** — a v11-schema backup restored onto this build: preview must migrate and accept; if no v11 archive can be produced on the bench, mark NOT RUN and say so. v12 archive onto older build must refuse `NewerSchema` — NOT APPLICABLE to this build (it is v12).

**Power-loss durability is out of scope for this package.** It requires a separately approved, qualified controlled setup operated by a qualified person (UPS-backed cut rig or equivalent) with owner sign-off **before** any mains interruption is attempted. A Task Manager kill is not a power-cut test and must never be reported as one.

---

## 7. Hardware acceptance

### 7.1 USB HID barcode scanner (wedge)
1. Enumerates in Device Manager as HID keyboard (no special driver expected). Record make/model.
2. Sales screen scan field: 10 successive scans of `BENCH-*` barcodes auto-confirm; quantity increments; no double-add.
3. Unknown barcode → recorded-but-unresolved line or refusal (record exact behavior); never a phantom product.
4. Scan with wrong focus → no mutation anywhere (stock/ledger unchanged).
5. 100-scan counter-speed burst; log result; any duplicates/lost scans ⇒ FAIL with log.
6. ESC-POS/drawer: N/A (see 7.3).

### 7.2 Thermal printer (58mm / 80mm)
1. Attach printer; install vendor driver; record make/model/driver version.
2. Print receipt from the app: record that paper emerged; layout readable at actual width; names/quantities, totals, tax/payment breakdown present.
3. The browser print dialog opening is **not** a PASS. Paper + readability is the evidence.
4. Test both widths if both printers available; one width suffices only if the other marked NOT RUN.

### 7.3 Cash drawer
**NOT IMPLEMENTED** — verified by source scan (no ESC/POS, RJ11, OPOS, drawer-kick code path anywhere in the product). This package contains no drawer test. Until owner decision D8 authorizes implementation **and** acceptance exists, the drawer gate is `NOT IMPLEMENTED`. Do not fabricate a "drawer passed" line under any circumstance.

### 7.4 USB backup storage
Export backup to USB stick; unmount/remount; restore from USB copy on second PC (per §6); record SHA-256 of the file on the stick. Removable-media restore is otherwise untested anywhere.

---

## 8. Upgrade drill

**Precondition: a genuine previous-version installer exists.** As of 2026-11-30 none does (no tags, no releases, no v0.2 artifact anywhere; see Stage 1G §F). Therefore:

- If before bench day the owner cuts and **retains** a previous release (e.g. v0.3.0 as first permanent artifact), execute: install previous → populate via §3 subset → run new installer over it → reopen → verify invoice count, `SUM(total_paise)`, stock, customer balances identical → backup → restore → byte-compare exports. Record `NewerSchema` behavior for an older build refusing a newer store.
- Otherwise: **Gate UPGRADE = BLOCKED (no previous-version installer).** Do not manufacture one; do not simulate via schema tests and call it an upgrade.

---

## 9. Windows compatibility matrix

| Claim | Evidence required | Status if unavailable |
|---|---|---|
| Windows 11 (23H2+, Home|Pro) | §2–§6 execution on that physical client | BLOCKED |
| Windows 10 (22H2 client) | §2–§6 execution on that physical client | BLOCKED (not claimable from Win11 or CI) |
| Runtime-absent install | §2 on WebView2-absent machine | BLOCKED |
| Per-user (non-admin) account operation | §2–§3 standard-user | BLOCKED |
| Offline startup | §2 item 6 + §3 | verified at CI; physical NOT RUN |
| Restart / uninstall-reinstall / data preservation | §2 items 7–8 + §3 item 9 | verified at CI (same-version); physical NOT RUN |
| WebView2 dependency behavior | presence vs absence outcomes | NOT RUN |

**No Windows 10 or Windows 11 compatibility claim of any kind may be made — including "should work" — until this matrix has physical evidence.** Windows Server CI evidence is supporting engineering evidence only and never satisfies any row above.

---

## 10. Evidence capture checklist (per machine)

- [ ] Gate 0 hashes, sizes, dates, operator identity (no secrets/PINs in pack)
- [ ] `winver`, CPU/RAM/disk, WebView2 presence + version, network isolation mechanism
- [ ] SmartScreen/UAC/install photos/video; install path; inner installer SHA-256
- [ ] DB file inventory + `user_version` observation; `-wal` observations
- [ ] Per-sale screenshots + persisted-state dumps (§5 tables filled)
- [ ] Refusal messages verbatim (over-limit, overpayment, split mismatch, tamper)
- [ ] Backups B1–B4: SHA-256 + size + timestamp each; restore figures verbatim
- [ ] Printer make/model/driver/paper width + photo of printed receipt (if §7.2)
- [ ] Scanner make/model + 100-scan log (if §7.1)
- [ ] USB stick restore log (if §7.4)
- [ ] Uninstall/reinstall log + data-preservation observation
- [ ] Upgrade log (only if §8 precondition met; else BLOCKED line, verbatim)
- [ ] Pack index `EVIDENCE-INDEX.md` with per-gate PASS/FAIL/BLOCKED/NOT RUN/NOT IMPLEMENTED/NOT APPLICABLE and one line of evidence pointer each

---

## 11. Fail conditions and rollback boundaries

**Stage FAIL (any one):** ledger sum ≠ 0 on any sale; stock/balance mismatch vs ledger; refused operation leaves partial state; backup restore mismatch; tampered archive accepted; wrong-passphrase accepted; WebView2-absent install fails; uninstall loses owner data; refund not prorated net of discount.

**Stop immediately (do not attempt repair):** wrong inner installer hash (P0.3); unexpected network traffic from the app process (record + stop); SQLCipher open failure; any data-corruption observation; printer/scanner damage or mains-risk condition.

**Boundaries:** bench machines are disposable test machines; never bench on a machine holding real shop data; no repairs may be applied to the product during a bench run — defects are recorded with repro + severity and handed to the owner. Rollback = uninstall + restore from B1 on a wiped machine. Never delete the evidence pack; never hand-edit captured logs.

---

## 12. Final acceptance decision criteria

| Decision | Criteria |
|---|---|
| **GO (bench pass)** | §2–§6 PASS on Win11 (both WebView2 dispositions if claimed) and Win10 (if claimed); §7.1/§7.2 PASS if hardware provisioned, else explicitly BLOCKED/NOT RUN recorded; zero unresolved FAILs; evidence pack complete and independently inspectable. |
| **CONDITIONAL** | Core billing/financial/durability gates PASS; bounded non-critical gaps documented (e.g., receipt readability at 58mm marginal) with explicit owner sign-off. |
| **NO-GO** | Any §11 FAIL; or evidence pack incomplete such that a PASS cannot be inspected. |
| **BLOCKED** | No machine / no candidate bytes / no hardware — exactly the state as of 2026-11-30 (Stage 1G verdict). |

**A pilot is not authorized by this document, by any PASS in it, or by any CI state.** Pilot authorization requires owner sign-off after the bench GO and the decision ledger (Stage 1G §E) resolved — including D8 (drawer scope), D9 (runtime-absent), D13 (signing), and the carry-over D1/D2/D7.

---

*Prepared for human execution. If anything in this package conflicts with the Stage 1F report, the Stage 1F report governs test intent; bring the conflict to the owner — do not improvise.*
