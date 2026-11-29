# Three-way comparison — this branch vs PR #198 vs PR #204 (no merges)
## Stage 4 of the mission — 2026-11-29 · mechanical facts only; no conflict resolution attempted

Evidence classes: **GIT** = `git` object algebra on fetched refs this session · **gh** = GitHub API via `gh` · **MT** = `git merge-tree --write-tree` (in-memory virtual merge; working tree untouched). Nothing below is a merge recommendation. No branch was switched, rebased, or pushed by this stage.

## 1. The three candidates

| | this branch (`arena/ba287d8e-sornio`, PR #205 draft) | PR #198 (`arena/9bbe1260-sornio`) | PR #204 (`arena/7a055bf0-sornio`) |
|---|---|---|---|
| Base | `main` @ `1cc5c798` (PR #145 merge) + remediation block + 28 commits | `main` @ `1cc5c798` directly | remediation block @ `47bcaecb`; base `main` |
| Tip | `23309cc` | `98d285c` | `c69bea4` |
| Commits vs its base | 50 vs `main` (22 remediation + 28 session) | 100 | 76 (22 shared remediation + 54) |
| Δ vs `main` | 79 files, +6,027 / −594 | 383 files, +60,246 / −2,374 | 222 files, +90,362 / −266 |
| Draft? | yes | no | yes |
| Mergeable per gh | yes (draft) | yes | yes |
| CI state | `local-windows` run **46266315911 in progress** at time of writing (step 7); browser 46266315876 pending; postgres 46266315912 pending | (not fetched this stage — see #198 checks directly; not re-measured here) | step-17 diagnostic run **46263006094 FAILED exit 101** (cause unknown, see step17 doc §10); sibling browser 46263005970 **success**; sibling `local-windows` 46251355677 FAILED (annotations only) |
| Native compile evidence (this branch) | **NONE yet** — PR #205 run pending | unknown from this stage | 46263006094 red at the build step; other steps skipped |

## 2. Topology (GIT)

```
main @ 1cc5c798 ───────────────┬──────────────────────────────┐
                                │                              │
                     remediation block (22 commits)   #198 Phase 22 (100 commits)
                     1cc5c798..47bcaecb              v23 · dialog harness · installer
                                │
                    ┌───────────┴───────────┐
             this branch (28 commits)   #204 (54 commits)
             Stage 2 native verifier,   Windows runtime hardening,
             Stage 3 discounts,         step-17 CI diagnostic c69bea4,
             session recovery work      M2/date-boundary/IST work,
                                       CI workflow edits
```

- `merge-base(this, #198) = 1cc5c798`; `merge-base(#198, #204) = 1cc5c798`; **shared trunk = main at the #145 merge.**
- `merge-base(this, #204) = 47bcaecb` — the remediation integration commit. The 22-commit remediation block is **identical history** in this branch and #204 (same SHAs; not a cherry-pick replay).
- Origin `main` still equals `1cc5c798`; none of the three is on `main`.

## 3. Conflict surfaces (MT — virtual merge, no working-tree writes)

**this branch ↔ #204** — both modified 17 post-fork files; hard conflicts in 4:

- `package.json` · `packages/local-store/src/billing.rs` · `packages/local-store/src/recovery.rs` · `packages/local-store/src/recovery/tests.rs`
- Both sides touched (soft conflicts, same files, resolvable): `Cargo.lock`, `Cargo.toml`, `checkout.rs`, `customers.rs`, `customers_tests.rs`, `date_boundary_tests.rs`, `lan_authority/tests.rs`, `lib.rs`, `payments.rs`, `payments_tests.rs`, `phase3_reliability_tests.rs`, `replication.rs`
- Semantics: this branch's `billing.rs` changes are the Stage-3 discount field (`discountPaise`, `Invoice` payload, revenue leg); #204's are the M2/date-boundary/rustfmt work. Same-line edits in `billing.rs` and `recovery.rs` will need a human merge — both changes are needed; neither subsumes the other.

**this branch ↔ #198** — hard conflicts in 6:

- `apps/desktop/src-tauri/Cargo.lock` · `apps/desktop/src/CheckoutPanel.tsx` · `package.json` · `packages/local-store/Cargo.toml` · `packages/local-store/src/billing.rs` · `packages/local-store/src/payments_tests.rs`
- Note `CheckoutPanel.tsx`: this branch adds the discount input/recovery wiring; #198 reworks the panel for the Windows foundation. Resolving blind is not acceptable — needs a real integration pass with the Windows harness in front of it.

**#198 ↔ #204** — hard conflicts in **20** (worst pair; includes `.github/workflows/ci.yml`, installer harness files, `schema-fingerprint.json`, `fixtures/recovery-v12-schema.json` (add/add), `billing.rs`, `recovery.rs`, `scripts/verify-local-schema.py`, `scripts/verify-replication.mjs`). The two sibling lines are mutually exclusive without a designed integration; basing the final tree on either without the other loses that side's work.

**Triple intersection** (files all three change): `Cargo.lock`, `package.json`, `Cargo.toml`, `billing.rs`, `billing_reliability_tests.rs`, `checkout.rs`, `customers.rs`, `customers_tests.rs`, `lan_authority/tests.rs`, `lib.rs`, `payments.rs`, `payments_tests.rs`, `phase3_reliability_tests.rs`, `recovery.rs`, `recovery/tests.rs` (16) — mostly dependency files + the native billing/recovery core. `billing.rs` is common ground to all three.

## 4. What each side has that the others lack (GIT/INSP)

| Capability | this branch | #198 | #204 |
|---|---|---|---|
| Stage 2 — fail-closed native restore-side financial verifier (`financial_verify`, `StoreError::RecoveryFinancialInconsistent`) | **yes (`bc9af57`), uncompiled** | no | no (its `recovery.rs` is the publication/durability work) |
| Stage 3 — bill-level discount end-to-end (contract, native, receipt, returns proration, accounting) | **yes (`65bea74`), uncompiled** | no | no |
| Phase 22 — v23 Windows foundation (dialog harness, installer, Windows acceptance tooling) | no | **yes** | no |
| M2 payments/date-boundary/IST hardening + extensive native test growth + CI workflow edits | shares design intent at the fork (same remediation base) but **not #204's 54 post-fork commits** | no | **yes** |
| Step-17 Windows CI diagnostic | n/a | n/a | **yes (`c69bea4`), outcome FAILED exit 101, cause unknown** |
| Rustsec 0.42 lockfile remediation | **yes (shared @ 47bcaecb)** | no (its lockfiles conflict) | **yes (shared @ 47bcaecb)** |

## 5. Honest conclusions

1. **No branch is mergeable to `main` today on evidence terms.** This branch's native code is unexecuted; #204's Windows gate is red with unknown cause; #198 is non-draft with unknown CI state measured here.
2. The **richest correct integration path** (not an authorization) is: remediation base (`47bcaecb`, common to this branch and #204) as the integration trunk, then a three-phase integration — #204's Windows-runtime hardening, then this branch's Stage 2+3 (discount contract + restore verifier) **with #204's CI gates passing on the integrated tree**, then #198's Phase-22 foundation rebased onto that — because #198 conflicts most broadly and should be integrated last with the harness in place. This is a recommendation for the maintainer, not executed.
3. `billing.rs` is the one file all three must merge by hand. It is the highest-risk merge in the repository right now.
4. None of this changes the acceptance matrix verdicts; row 10 stays **FAIL / NOT RUN (this branch)** until PR #205's `local-windows` run reports (and even then, green compile ≠ acceptance).

**Not done (deliberately):** no rebase, no merge, no conflict resolution, no push of any other branch, no workflow edits. Any integration requires explicit owner authorization.
