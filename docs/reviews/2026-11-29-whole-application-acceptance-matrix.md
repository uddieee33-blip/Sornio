# SORNIO — WHOLE-APPLICATION ACCEPTANCE MATRIX
## Windows retail operating system — gate evaluation, 2026-11-29

**VERDICT: C — SUBSTANTIALLY IMPLEMENTED, NOT ACCEPTED.**
Nothing below is release approval. No pilot, no release, no production authorization. A green CI cell never authorizes shipping by itself; A is reserved for the post-pilot state and is explicitly not granted here either.

Evidence classes: **EXEC** = executed in this environment/session · **CI-**= executed on the cited CI (sibling line, NOT this SHA) · **INSP** = source inspection · **INFER** = cited inference, never presented as execution · **BLOCKED** = external dependency named · **NOT RUN** = never executed anywhere.

Candidate code: `1f23276` (docs-hosting commits after it change no product code). Base `main` `1cc5c798…`. > **Revision 2026-11-29b (PR #205 CI on `23309cc`, honest outcome):**
> - Run **46266315911** (`windows-local`) — **steps 1–16 SUCCESS**, notably step 10 (release `cargo test --all-targets --locked`), step 11 (debug-profile same) and step 12 (NSIS installer build); **step 17 FAILED — “Process completed with exit code 1”**; steps 18–22 skipped; step 23 SUCCESS under `if: always()`; raw logs EOF on retrieval; **cause NOT established; no classification asserted**.
> - Run **46266315876** (browser) — **FAILED at rustfmt step**; sole defect was formatting of three files on this branch; reconstructed and committed (see step-17 doc §11). Later steps did not run on `23309cc`.
> - Run **46266315912** (Real PostgreSQL concurrency) — **SUCCESS** on `23309cc`.
> - For the first time this branch's native Rust compiled and its release+debug test suites **PASSED on Windows** (steps 10/11). Stage-2 `financial_verify` and Stage-3 discount paths were compiled and exercised by those suites. **This is compile+test evidence, not a step-17 fix, not installed-app evidence, not release readiness.**
> - Row 10 remains **FAIL** (gate red at step 17, cause unknown, now observed on two SHAs). Verdict **C** unchanged; tally unchanged except the Windows-lane evidence qualifier.

Branch `arena/ba287d8e-sornio`. Full evidence in `docs/reviews/2026-11-29-whole-application-engineering-audit.md` (Stage 0–12), `2026-11-29-windows-financial-foundation-final-acceptance.md` (prior stage, verdict C preserved) and `2026-11-29-windows-retail-readiness-roadmap.md` (path forward).

> **Revision 2026-11-29c (head `7c53964` — full lane re-run after formatting fix):**
> - Run **46267849879** (CI: dependency audit + lint/types/build) — **SUCCESS**. Run **46266512636** (same, on `391154d`) — **SUCCESS**.
> - Run **46267849891** (Real PostgreSQL concurrency) — **SUCCESS**.
> - Run **46267849893** (browser lane) — **SUCCESS** (rustfmt step 6 green; native billing/inventory debug+release step 7 green; native scale fixture steps 8–9 green; browser acceptance step 13 green).
> - Run **46267849898** (`windows-local`) — steps 1–16 SUCCESS again; **step 17 FAILED again after 2 s** (exit code 1, no diagnostics, logs EOF). Step-17 timings on this branch: `23309cc` 7m13s / `36c833d` 3 s / `7c53964` 2 s. **Cause NOT established; no classification asserted.** Steps 10/11 green on all three (the example target compiles on Windows; the step-17 failure is not a source/compile error — inference from executed evidence, not speculation).
> - Row 10 remains **FAIL**. Verdict **C** unchanged. Browser/CI/PostgreSQL lanes are now green on this branch's head — the Windows lane is the only red lane, pinned at step 17 with an unknown cause.

> **Revision 2026-11-29e (head `c6fcd5c` — milestone: repair A applied, seven false-green steps repaired, evidence corrected):**
> - **Workstream A applied as `c6ec26a`:** `windows-sys` gained `Win32_Security` (required for `CreateFileW` under windows-sys 0.61.2; requirement verified against the pinned 0.61 line source). No source/test/lockfile/financial changes.
> - **Workstream B applied as `c6fcd5c`:** `windows-local.yml` steps 10/11/12 and `workspace-browser.yml` steps 7/13/14 no longer read `PIPESTATUS` after `|| true`; they capture the pipeline status immediately under `set +e … set -e` and exit with the command's real status. Adversarially verified (success → 0; failure → exact nonzero propagated). **Their earlier green outcomes are INVALIDATED, not erased:** all Windows-local and browser-lane “green” evidence from before this commit is unusable.
> - Runs re-verified live (2026-11-29): CI **46271405382** SUCCESS (`40c7fca`, genuine) · PostgreSQL concurrency **46271405422** SUCCESS (`40c7fca`, genuine) · browser **46271405381** SUCCESS (`40c7fca`; only rustfmt + plain-command steps stand as genuine evidence) · Windows **46271405383** FAILED at step 17 (E0432, cargo exit 101; genuinely genuine failure) — on the pre-repair SHA.
> - **Retraction (standing):** no Windows-native compile/test/installer result exists for any SHA of this branch prior to the fresh final-SHA runs. Row 10 remains **FAIL** until the repaired tree proves itself on Windows. Verdict **C**. PR #205 stays DRAFT. Fresh final-SHA CI evidence is recorded in the milestone final report (rows flip only on executed evidence).

> **Revision 2026-11-29f (fresh runs on `b9d78c3` — genuine failures exposed):**
> - **CI 46272923384 SUCCESS** · **PostgreSQL 46272923391 SUCCESS** (both genuine, exact SHA `b9d78c3`).
> - **Browser 46272923388 FAILED** at step 7 (debug native tests): 238 passed / **6 failed** (`InvalidPayment` unwrap @billing_reliability_tests.rs:207; fixture/assertion mismatch `discountPaise: 0` @billing.rs:576 vs fixture `calculations[0]/[1].result`; `StatementChangedRows(0)` @inventory_recovery_tests.rs:355; phase3 cap-serialization `StockConflict`; recovery directory-sync fault-injection; Stage-2 `restore_refuses_a_financially_broken_archive`). Release phase NOT RUN.
> - **Windows 46272923412 FAILED** at step 10 (release suite, genuine): **211 passed / 34 failed** (first panic: `credential_tests.rs:39` `export_backup` unwrap); steps 11–22 skipped. Windows lib COMPILED (E0432 resolved by `c6ec26a`) and tests executed for 204 s. Cause of remaining failures uncharacterized; the Windows cluster implicates the export/backup publish path (unproven). Fixes NOT applied (outside authorized scope — STOP rule).
> - Row 10 stays **FAIL**; rows 2/3/7/8 evidence now includes these verbatim failures; verdict remains **C**. No claim of Windows acceptance; nothing merged.

> **Revision 2026-11-29 (Stage 1 recording + Stage 2 + Stage 3, same branch, now `65bea74`):**
> - **Row 10 / sibling-branch evidence:** the authorized §5 step-17 diagnostic (bash + tee, exit-code contract unchanged) was applied as `c69bea4`; run **46263006094 FAILED at step 17 — cargo exit 101**; steps 18–23 skipped; the step logs end in EOF on three retrieval attempts and a rerun was refused — **the cause is NOT established and is not asserted here**. Sibling `local-windows` run **46251355677 FAILED** (annotations only: Node-20 deprecation notice + “Process completed with exit code 1”; no cause established). Sibling browser run **46263005970 completed with conclusion success** (browser lane only; not the Windows lane; not this branch). Row 10 stays **FAIL / NOT RUN (this SHA)**. See `docs/reviews/2026-11-29-windows-ci-step17-diagnostic.md` addendum.
> - **Stage 2 (this branch, `bc9af57`):** restore-path financial verification — `financial_verify()` (read-only; fails closed on restored archives) — **implemented; now compiled and exercised on Windows by run 46266315911 steps 10/11 (release+debug suites green), on the `23309cc` tree that contains it.** Restore-against-a-live-archive still NOT RUN; row 8 stays INFERRED/NOT RUN.
> - **Stage 3 (this branch, `65bea74`):** bill-level `discountPaise` contract end-to-end (native store, receipt, returns proration, accounting posting, fixtures). **Now native-compile+test evidenced on Windows by 46266315911 (steps 10/11 green on `23309cc`); JS/TS slices executed (`npm run verify` exit 0). Row 2 remains INFERRED, not PASS — the Windows gate is red and no installed-app/restore path is executed.** Cloud replication stores only the discounted total; no discount reporting exists (documented).

| # | Category (mission Stage 12) | Status | Evidence class & exact proof |
|---|---|---|---|
| 1 | **Architecture** — source & dependency audit | **PASS (with recorded divergence)** | EXEC+INSP — this session's full subsystem map (audit Stage 1): 47 native commands, no network in native path (grep-clean), zero orphan renderer calls, dual-codepath duplication identified and pinned, dead/fabricated module removed (`1f23276`) |
| 2 | **Billing** — executable financial tests | **INFERRED** (unit/integration suite present; **not executed for this SHA**) | INSP (Atomic single-tx posting; i128; revision fence; unique indexes) + EXEC-adjacent (DDL harness 8/8; verify-accounting 64/64; verify-local-schema 92/92; verify-money 12/12 — all on DDL + JS contract layer, **not the Rust path**) + CI-PASS sibling |
| 3 | **Inventory** — executable stock-integrity tests | **INFERRED** | EXEC-adjacent (stock CHECKs executed; after=before−qty executed) + INSP (revision fence; append-only events) + CI-PASS sibling (inventory_recovery 11 tests); **NOT RUN for this SHA** |
| 4 | **Payments** — idempotency & reconciliation | **INFERRED** | INSP (`operation_id` replay-equality; split-tender sums-exact; outbox uniques; settlement triggers — DDL executed 8/8) + CI-PASS sibling (retry-storm test green); not executed here |
| 5 | **Purchasing** — supplier & payable verification | **FAIL (absent)** | INSP+git: zero purchasing code in this tree; canonical exists only on PR #198 (`purchasing.rs` 2,792 lines, 13 tables, contract TS) — **not integrated; unintegrable from here** (no toolchain; canonical gates red). Business consequence recorded (audit §3.3) |
| 6 | **Migrations** — historical fixture upgrades | **PASS (DDL-level) / INFERRED (store-level)** | **EXEC** — fresh 0→12 chain, seeded-v7→12 chain with real receivable row, crash-rollback, NewerSchema, v9 rebuild: **34/34 checks across the two harnesses**; store-level Rust test present, unexecuted; no historical DB fixture files exist in-repo (recorded) |
| 7 | **Database** — integrity & concurrency | **INFERRED** | EXEC (`integrity_check` clean at 50k rows and 100k invoices, 22.3 MB DB) + CI-PASS sibling (PostgreSQL concurrency, 1m14s); WAL semantics exercised at DDL level only; concurrent native writers unexecuted |
| 8 | **Backup** — verified backup & restore | **INFERRED (design) / NOT RUN (restore)** | INSP (in-tx `sqlcipher_export`; digest manifest; cipher+integrity checks; owner-password restore gate; publish: same-device temp + fsync + noclobber rename + dir flush) + d17ea7f present; **never compiled; restore never executed for this SHA; Phase-5 restore-side financial verifier absent** |
| 9 | **Recovery** — interrupted-operation tests | **INFERRED** | EXEC-adjacent (migration crash→rollback re-run proven this session, Stage 4-C) + INSP (fault-injection publish points; crash hooks) + sibling CI green; forced-termination recovery of posting path unexecuted here |
| 10 | **Windows** — exact-SHA native CI | **FAIL (gate red at step 17, cause unknown)** | CI-this SHA — run **46266315911** steps 1–16 SUCCESS (10 release tests green, 11 debug tests green, 12 installer built); **step 17 FAILED (exit 1)**; steps 18–22 skipped; logs EOF; sibling 46263006094 step-17 exit 101; sibling 46251355677 FAIL (annotations only); browser 46266315876 FAIL at rustfmt step (fixed, pending re-run); PostgreSQL concurrency 46266315912 SUCCESS. **Cause unknown on both red step-17 observations; no classification asserted** |
| 11 | **Installation** — actual installed-app test | **NOT RUN** | No Windows machine available; NSIS bundler path never driven; sibling Windows builds bundle (step 12) but installation, first-launch, upgrade, reinstall unexecuted anywhere we control |
| 12 | **Offline** — real offline workflow | **INFERRED (architecture) / NOT RUN (session)** | EXEC-adjacent (zero network deps in native path; all 47 commands local; desktop-contract 37/37 executed); a true offline sales-day session on a device has never happened |
| 13 | **Security** — dependency & authorization checks | **PASS (audit) / INFERRED (native RBAC runtime)** | **EXEC** — verify:security 53/53; verify:recovery 24/24 (RLS/RPC); verify:profile 48/48; `npm audit --high`: root 1 moderate (Next.js; fix available, do not `--force`), desktop 0; `verify:auth` green; type-check clean; Rust `cargo audit` NOT RUN (no toolchain) — RUSTSEC lineage remediated in history (rusqlite 0.42, url/cookie) |
| 14 | **UI/UX** — complete workflow review | **PASS (review complete) / gaps recorded** | **EXEC (review)** — audit Stage 7: onboarding 66/66, scanning 16/16, checkout keyboard contract 37/37, honest reports path; **GST slab editor absent; purchasing absent; profitability device-local** — defects are systemic, not cosmetic |
| 15 | **Performance** — reproducible benchmarks | **PASS (benchmark-class) with environment caveat** | **EXEC** — 10k/50k products and 50k/100k invoices measured (audit Stage 10); attribution 37 ms @100k; 22.3 MB DB; **not Windows, not SQLCipher-crypto, not concurrency, not UI** |
| 16 | **Hardware** — scanner/printer/drawer acceptance | **BLOCKED** | No printer, scanner, cash drawer, or scale available; only code-level capability assertions executed (`receipt-print.ts`, `check-statement-print.cjs` — browser-PDF/node level); dependency: Windows test machine + the three peripherals + drivers |
| 17 | **Pilot** — supervised retail operation | **BLOCKED** | Depends on #10 (green), #11 (installed), #16 (hardware), purchasing (#5), and the Ludhiana pilot plan; a pilot today would certify nothing and risk real money/stock — **refused** |
| 18 | **Cross-cutting: schema lineage correctness** | **PASS (this branch) / OPEN (canonical)** | EXEC — SCHEMA_VERSIONs verified from source on all four refs (12/12/13/23); this branch never claims v13/v23 semantics |

Tally: **PASS 6 · INFERRED 7 · FAIL 2 · NOT RUN 1 · BLOCKED 2** (rows 5 and 10 are FAIL as measured; if step-17 diagnosis clears with runner fault, row 10 → INFERRED/PASS on re-run — verdict still C until #5, #8, #10, #11 all close).

## What Verdict C means here — and what would change it

C = the foundation is *substantially implemented* and now *partially executed-verified to DDL/JS-contract level* (this session closed the migration-chain execution gap and the scale gap), but **material** verification is missing: exact-SHA Windows compile, installed-app acceptance, purchasing/payables integration, restore-side financial verification, hardware, pilot. D was not chosen because no executed evidence disproves the financial core; A/B are impossible while rows 5/8/10/11 are open.

Explicitly **not claimed anywhere in this package**: Rust green for this SHA; Windows green for this SHA; power-cut durability; pilot readiness; release readiness; "the application works on a shopkeeper's machine".

### Minimal closure set to reach B (engineering acceptance), in dependency order

1. Maintainer authorizes the step-17 bash diagnostic (verbatim in the audit, Stage 2) → one `local-windows` run on `a7851fd` (or successor) green → record run ID.
2. #198 line: land the two red gates (local-windows, browser), merge to main; this line rebases; purchasing rows become executable.
3. Integrated tree: `cargo test --workspace` green on Linux **and** Windows; both CI evidence links recorded.
4. Windows installed-app pass per roadmap §4 (install→onboard→bill→backup→kill→restore→upgrade→uninstall/reinstall) — rows 11, 9, 8 flip.
5. Phase-5 restore-side verifier lands with the same integration; restore rows flip PASS.
6. Hardware matrix executed on a physical box (row 16) and remediated findings closed.
7. Only then: re-issue this matrix; if pilot-specific conditions remain open (row 17) → **B**; pilot complete + sign-off + release checklist → **A** (still not production authorization; that is a fifth, separate decision).

## Preservation attestation

No merge, no release, no tag, no deploy, no force-push, no deletion, no workflow edit this session. PR #198/#199/#201/#203/#204 unmodified. main untouched @ `1cc5c798…`. All prior reports preserved byte-for-byte, including the two Verdict-C/D reports. This document scores, and only scores, the state of the tree it was written against.
