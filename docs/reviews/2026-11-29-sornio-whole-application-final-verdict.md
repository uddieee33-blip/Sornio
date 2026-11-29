# SORNIO — Whole-Application Final Verdict
## Windows retail recovery, stage K — 2026-11-29, HEAD `7972562` · branch `arena/ba287d8e-sornio` · base `main` `1cc5c798`

**FINAL VERDICT: C — substantially implemented, not accepted.** Unchanged by intent; now carried by a materially larger evidence base. No pilot, no release, no marketplace, no production authorization. D was not chosen (no executed evidence disproves the financial core). B/A are impossible while rows 7, 8, 11, 14, 15, 16 are open.

Date/time zone note: all runs 2026-11-29 UTC. Candidate code now includes `93b767f` (Next 16.4.6) and `271f688`/`c0710da`/`7972562` (verifier + docs). Product code under acceptance: everything in `main..HEAD`, i.e. 32 code commits + fix commits `1f23276`, `48050a6`, `93b767f` (+ register pins). No main changes; no merges; no pushes to any branch but `arena/ba287d8e-sornio`; history untouched.

## Consolidated acceptance matrix (21 categories, required Stage-K set)

| # | Category | Status | SHA · environment · exact evidence | Remaining limitation |
|---|---|---|---|---|
| 1 | Repository integrity | **PASS** | `7972562` · tree clean pre-commit · `main` untouched @ `1cc5c798` · fast-forward pushes only | none |
| 2 | Architecture | **PASS (with divergence recorded)** | audit (this package) · zero network in native path (grep) · no orphan renderer calls · dual-codepath duplication identified (native engine vs web client) · fabricated module removed `1f23276` | web/native dual ledger divergence is architectural — not a silent defect, documented |
| 3 | Billing | **INFERRED** | JS contract 4,820 cases ✓; native `post_into` single-tx INSP; **native suite unexecuted here**; Windows green 2026-11-16 on purchasing line only | native compile+run of this SHA |
| 4 | Payments | **INFERRED** | split-tender sums-exact (INSP); op-id idempotency EXEC (37/37 desktop-contract); retry storms native unexecuted | native fuzz under Windows |
| 5 | Inventory | **INFERRED** | revision-fence + non-negative CHECK executed (harness 8/8); append-only events; oversell rollback ✓ | concurrent native writers unproven |
| 6 | Customer ledger | **INFERRED** | v8 backfill + v9 rebuild executed (12/12); JS khata settlement suite ✓; khata tables carry all constraints; **Rust tests not run here** | native execution; reconciliation UX |
| 7 | Supplier ledger | **FAIL (absent)** | not in tree; sibling green on Windows 2026-11-16 at exact head `98d285c`; integration audit written (`…supplier-payables-integration-audit.md`) | merge-order integration; see roadmap Phase C |
| 8 | Purchasing | **FAIL (absent)** | same | same |
| 9 | Expenses | **INFERRED** | expensesByCategory ✓ render; honest math (unclamped); client-side only (no native expense ledger) | native posting path absent (design choice; documented) |
| 10 | Financial reporting | **INFERRED** | profitability page derives real COGS from sale lines ✓; reports build (Next 16.4.6) ✓; figures device-local unless Supabase sync set | no Windows-scale render proof; attribution 37 ms @100k executed |
| 11 | Database migrations | **PASS (DDL-level)** | fresh 0→12, seeded v7→12 upgrade, crash-rollback→re-run, NewerSchema, v9 rebuild — **34/34 checks; `integrity_check` clean**; schema lineage read from source (12/12/13/23) | Rust execution + SQLCipher path + in-repo fixtures absent |
| 12 | Backup & restore | **INFERRED (design) / NOT RUN (restore)** | in-tx export + publish FFI **never compiled**; restore destructive path never executed on Windows; **operational verifier shipped** (`verify:restored-store`, 35 checks, tamper-proven) | native in-path verifier wiring (designed, §4 of integrity report); Windows restore test |
| 13 | Offline operation | **INFERRED** | zero network deps in native path; all 47 native commands local; no device-session executed | real offline day on hardware |
| 14 | Native Rust compilation | **NOT RUN** | no cargo/rustc/rustup; `static.rust-lang.org` outside sandbox allowlist; cannot claim or substitute | any Windows/Linux runner with the repo's own workflow (dispatch 403 from here) |
| 15 | Windows CI | **FAIL** | this branch: none exists; sibling #204 run 46251355677 step 17 red ×3 agents (`…067/072/079`, 2–3 s, exit 1, shell/process-launch defect — in-job cargo green proves build OK); `windows-local.yml` byte-identified; diagnostic prepared, awaiting authorization | A1 maintainer authorization → one green run |
| 16 | Windows installation | **NOT RUN** | NSIS bundler green at build level (sibling step 12); installer never executed against target | Phase D §4 procedure (exact, reproducible) prepared |
| 17 | Security | **PASS (audit) / INFERRED (native RBAC)** | `npm audit --omit=dev` **0** after next 16.4.6 (moderate advisory resolved; desktop 0); verify:security 53 · verify:recovery 24 · verify:profile 48 · typecheck clean; argon2id/zeroize INSP; Rust `cargo audit` NOT RUN (no toolchain) | installer signing absent — release blocker |
| 18 | Performance | **PASS (benchmark class)** | 10k/50k SKUs and 50k/100k invoices measured; checkout-shaped tx **0.22 ms**; integrity 42→111 ms; attribution 37 ms; 22.3 MB DB; RSS 68 MB | not Windows/SQLCipher/concurrency/UI; not a retail SLA |
| 19 | UI/UX | **PASS (review) / gaps recorded** | onboarding 66/66; scanning 16/16; keyboard POS contract 37/37; honest empty/unavailable states; GST labeled-unverified; suppliers gap admitted; demo flagged | Punjabi receipt on real printer untested; a11y not audited |
| 20 | Physical hardware | **BLOCKED** | none available; DP-001 protocol prepared; scanner/printer/drawer/scale matrix written | Ludhiana shop hardware |
| 21 | Supervised retail pilot | **BLOCKED (refused)** | would certify nothing while 7/8/14/15/16 open; pilot guide absent by design | A4/A5 authorizations + Phases A–E complete first |

**Tally: PASS 6 · INFERRED 10 · FAIL 3 · NOT RUN 2 · BLOCKED 2** (rows count states, not severities; several categories split state).

## Commits this recovery (branch-local, all pushed)

`93b767f` next 16.4.6 + ecn (deliberate, not --force) · `271f688` restored-store verifier (35/35 healthy fixture; 5 tamper scenarios caught) · `c0710da` supplier-payables integration audit + step-17 diagnostic · `7972562` financial-integrity + installed-app readiness reports · `1f23276` F1 defect fix · `48050a6` regression pin. Prior: `c49bbc5` report pin · `e454d1f` whole-application index · `1f23276..7972562` = this mission.

## Every executed failure, blocked item, and unresolved issue

**Failed (by design, to prove detection):** 5 tampered fixtures correctly rejected — journal flip, invoice deletion, khata flip, mid-sequence deletion, top-row deletion + missing trigger. **Never bypassed.**
**Blocked:** Windows compile/CI execution (403 dispatch; no branch CI; toolchain absent); step-17 diagnostic application (authorization); Windows installation; power-cut test; hardware; pilot.
**CI red (sibling):** step 17 ×3 (root-caused; fix prepared), lifecycle step 23 (#198), step 21 0-s instant fail (`bbc527c`, infra-class), browser #198/#204 green/red respectively.
**Unresolved:** same as integrity report §6 — native Stage-B compile; native restore-verifier wiring + digest binding; ~~discounts design+scope~~ → **discounts implemented on this branch (Stage 3: bill-level `discountPaise` end-to-end), unproven — native CI + owner scope decision still required**; GST slab editor; per-supplier payable UX (post-merge); historical DB fixtures; NSIS/authenticode signing; legacy `.NET desktop/windows` host decision; `verify:*` never runs for this branch on CI.

## Maintainer authorizations required (exact, self-contained)

1. **A1 (blocks step 17):** apply the §5 diagnostic of `docs/reviews/2026-11-29-windows-ci-step17-diagnostic.md` to `.github/workflows/windows-local.yml` on `arena/7a055bf0-sornio` (one `shell: bash` + tee; same cargo command, same lockfile, same target dir, same exit-code contract). Push itself triggers the gate — no dispatch needed. **Do not weaken/skip/reorder the gate.** Outcomes pre-classified (audit §7).
2. **A2 (integration order):** merge sequence #198 (after step 23 + browser fixed) → #204 → this branch; NSIS-vs-Inno reconciliation.
3. **A3:** none pending (next bump executed: `93b767f`).
4. **A4/A5/A6/A7:** Ludhiana hardware rig + pilot selection + NSIS authenticode signing + integration-branch CI guard (optional) — as listed in the roadmap authorization ledger.
5. **Scope decisions (owner):** (a) invoice discounts — mechanism shipped Stage-3 (bill-level markdown, tax pre-discount, existing Sell permission) and needs your confirmation/sign-off (or request for a dedicated discount permission / per-line discounts); (b) GST slab/HSN editor; (c) deletion/retention policy of legacy .NET host; (d) supplier-payables sync scope (local-only vs replicate to cloud) after merge.

## Exact next action

**Maintainer executes A1** (authorize the step-17 shell diagnostic on `arena/7a055bf0-sornio` and let the push-triggered run land). While that runs, engineering (this assignment) proceeds on Phase A.3/B in parallel: obtain a local Rust toolchain on any maintainer-controlled Linux or Windows box (`rustup` static binaries are outside this sandbox's allowlist — a human must supply one or a runner), then `cargo test --workspace --locked` on the integrated tree, then Phase D installed-app acceptance, then re-issue this matrix. **Until A1 executes, no CI certification exists for any step-17-dependent claim.**

If any mandatory requirement remains unverified, say so: **verified = architecture, execute-only JS/DDL/SQL slices, dependency posture, migration-chain DDL fidelity, scale capability evidence, honest financial UI. Unverified = native compile, Windows execution, installed acceptance, hardware, pilot, supplier payables, discounts (implemented Stage-3, unexecuted natively), restore-side native verification. The 7/10 Windows target is NOT met; the path is specified, the gaps are named, nothing is hidden.**
