# Windows CI step 17 — root-cause analysis & authorized diagnostic
## `Build native synthetic scale fixture` (windows-local.yml) — 2026-11-29, rev 2 (live re-verification)

**Classification: shell/process-launch defect** — `cargo` (whose status stream is stderr-only) invoked from a default-`pwsh` step; the pwsh wrapper aborts on native stderr and the step exits 1 in ~2 seconds. **Product defect is excluded by in-job evidence.** Confidence: **high** for the class; the exact sub-mechanism (pwsh 7.4/7.5 `$PSNativeCommandUseErrorActionPreference` + Actions `ErrorActionPreference=Stop` semantics on the post-refresh runner image) is mechanism-level inference pending one diagnostic run — raw logs are unreachable from this environment (see §7). Nothing in the release gate is weakened: the fix keeps the command, the lockfile, the target dir and the exit-code contract intact.

This document is the deliverable named in the mission (Stage A). **The diagnostic edit has NOT been applied** — workflow edits require explicit maintainer authorization (mission §3/§14). The exact patch is in §5; the exact request is in §9.

---

## 1. Live state, re-verified 2026-11-29 ~14:30Z (fresh API evidence, not cached)

| Item | Value |
|---|---|
| Branch under test | `arena/7a055bf0-sornio` (PR #204), head `a7851fd` ("fix(payments): borrow the formatted SQL before prepare (E0308)") |
| Workflow run | `46251355677` (created 10:14:46Z), job `141310078385` (runner **1000003079**), total 2m28s, **failure** |
| Exact failing step | **#17 — `Build native synthetic scale fixture`, 10:17:11–10:17:13 (2 s)**; steps 18+ skipped; step 24 (upload screenshots) succeeded |
| Same failure ×3 | `46250365392` (`bfcc0e3`, agent **1000003067**, 10:02→10:05, step 17 red **3 s**) · `46250993736` (`5c7f999`, agent **1000003072**, 10:10→10:12, step 17 red **2 s**) |
| Last green | run `46244766485` (`743dedd` merge RUSTSEC, agent **1000003064**, 08:53→, step 17 **green at 09:13:14–09:13:20 (6 s)**) |
| Pre-red failures | `bbc527c` run `46184699337` (2026-11-28 20:07, agent 1000002983) — failed at **step 21** (installed-app lifecycle, 0 s) — separate infra-class instant failure, all cargo steps green |
| #198 line cross-check | run `43866309734` (2026-11-16): step 19 "Build native synthetic scale fixture" (identical command) **passed at 14:07:05–14:07:17 (12 s)** on this same workflow file; its cargo tests (steps 12/13) green → **purchasing native code executed green on Windows on 2026-11-16** |
| Workflow bytes | `windows-local.yml` identical between `main`, this branch, and `a7851fd` **plus 7 extra lines only on `a7851fd`** (a new `pwsh` preflight-diagnostics step #20); the step-17 line itself is byte-identical across `main`/#198/#203/#204 and historically green |
| Token capability | this credential has repo `admin:true` (push *would* succeed) — capability ≠ authorization; no workflow edit was made |
| Dispatch | `workflow_dispatch` → HTTP 403 (re-probed this session; not required — see §6) |

## 2. The decisive argument (in-job compile evidence — product defect excluded)

On the **same runner, in the same job, 30 seconds before step 17**, the exact workspace — **all targets, including the `cashier_review_bridge` example** — was built and executed:

- step 10 `cargo test … --release --all-targets` — green, 14 s (`--all-targets` compiles examples)
- step 11 `cargo test …` debug — green, 6 s
- step 12 `npm run desktop:build` (Tauri NSIS installer) — green, 14 s
- step 15/16 pywinauto unittests — green (unrelated to cargo)
- exit codes from those steps would be **101** on a compile error (cargo's signature), never 1

Step 17 then ran for **2 s** and exited **1**. A code-level breakage in the example cannot fail after its own target compiled and linked seconds earlier on the same machine. The only structural differences between step 17 and its green siblings:

1. **`shell:` is absent → default `pwsh`**, where every other cargo step declares `shell: bash`;
2. the command builds *one example* instead of all-targets — a strictly smaller unit of work, expected to be a no-op on the `Swatinem/rust-cache` target dir;
3. **`cargo` writes its entire status/diagnostic stream to stderr**, including `Compiling`/`Finished`/`error: …` — bash ignores stderr; pwsh does not (see §3).

The runner pool rotated between the last green (agent **1000003064**, 08:53Z) and the first red (**1000003067**, 10:02Z) — machine-numbering continuity across the image rollout window is consistent with an environment-level change (pwsh/image revision), not with a source change: the three red SHAs (`bfcc0e3` recovery.rs dir-flush, `5c7f999` rustfmt+doc, `a7851fd` payments.rs borrow) touched **no build configuration, no `Cargo.toml`, no `Cargo.lock`, no workflow line of step 17's definitions, and no example sources**.

## 3. Mechanism (labelled honestly as inference)

GitHub's `pwsh` wrapper starts every pwsh step with `$ErrorActionPreference='Stop'`. PowerShell 7.3 introduced, and current releases enable, native-command stderr treated as an error under that preference; a native command that writes **any** stderr line can be promoted to a terminating `NativeCommandError`, ending the step with code **1 and no stdout/stderr tail in the summary**. `cargo` emits its first status line to stderr immediately upon start, matching the observed 2-second, exit-1, zero-diagnostics signature exactly. bash siblings (and the pre-refresh agent `3064`'s pwsh, and the pre-Nov-16-16:00 agent `2739`) do not trip this path, which is why byte-identical workflow content flips red exactly across the agent rotation and not across code changes.

**What is still undetermined (not invented):** the exact pwsh version per agent, whether the image shipped a PowerShell patch or a wrapper change in the Nov 28→29 window, and whether `$PSNativeCommandUseErrorActionPreference` is the literal switch involved. Raw step-17 logs would settle this in one look and are unreachable from here (§7).

**What would falsify this classification:** the diagnostic run's log showing cargo itself ran and exited 1 after real work (e.g., `No such file or directory` for a path staged by an earlier step, or a genuine instant-failing unit-test-like side effect — neither plausible: step 17 builds, does not run).

## 4. Root-cause verdict

| Candidate cause | Verdict | Evidence |
|---|---|---|
| Product defect (source) | **Excluded** | same-job compile/link/installer green (§2) |
| Build configuration defect | **Excluded** | no build-config change across green→red; cache/lock intact |
| Fixture defect | **Excluded** | example target built by step 10 itself; failure ≤2 s precedes work |
| Shell/process-launch defect | **CLASSIFIED** | only structural delta vs green siblings; 2 s exit-1 signature; agent rotation |
| Runner/toolchain rotation (pwsh image) | **Contributing trigger** | agent sequence 3064→3067/3072/3079; preflight step correctly annotated as env issue |
| Workflow "defect" (missing `shell: bash`) | **Contributing factor** (one line), not a regression | byte-identical green before and after; fix restores resilience + diagnostics |
| Remaining sub-mechanism | **Undetermined** | requires one diagnostic run with raw tee log |

## 5. Prepared diagnostic patch (NOT applied)

Exactly one step changes; everything else in the workflow stays byte-identical. `git diff` form:

```diff
       - name: Build native synthetic scale fixture
-        run: cargo build --release --locked --manifest-path packages/local-store/Cargo.toml --example cashier_review_bridge --target-dir apps/desktop/src-tauri/target
+        # 2026-11-29 step-17 incident: default-pwsh step failed in ≤3 s with exit 1 and
+        # zero diagnostics while cargo (status = stderr) was green in the same job's
+        # bash steps. Run as bash like the sibling cargo steps; tee the full stderr;
+        # preserve the exact command and exit-code contract.
+        shell: bash
+        run: |
+          set -o pipefail
+          cargo --version && pwd && ls packages/local-store/examples/
+          cargo build --release --locked --manifest-path packages/local-store/Cargo.toml --example cashier_review_bridge --target-dir apps/desktop/src-tauri/target 2>&1 | tee /tmp/cashier_bridge_build.log || { code=$?; echo "::error::step 17 failed: cargo exit $code — see the teed log; full output follows"; cat /tmp/cashier_bridge_build.log; exit "$code"; }
```

**Why each line is safe:** `shell: bash` — aligns with every other cargo step in the job (steps 10–12), removes the pwsh native-stderr termination path; does not change working directory, env, or the command. `cargo --version && pwd && ls` — prints the exact tool and paths for the log (versions only; no env dump, no secrets). `set -o pipefail` + `tee` — identical semantics to the repo's own bash diagnostic pattern (steps 10–12); failure still fails the job with the *same* exit code (`pipefail` returns cargo's status). `::error::` annotation — makes the failure legible in the check summary without log access. **Nothing is removed, reordered, skipped, or weakened. Step 17 still builds the identical fixture and still gates the lifecycle steps behind it.**

Minimal alternative (if the maintainer prefers the repo's exact sibling pattern verbatim): replace step 17's body with the release-step block from steps 10/11, parameterized on the one cargo command — same guarantees, larger diff, no extra value.

## 6. Exact trigger required (no `workflow_dispatch` needed)

PR #204 is based on `main`; the workflow's `pull_request.paths` includes `.github/workflows/windows-local.yml`. **Pushing the diagnostic commit to `arena/7a055bf0-sornio` therefore triggers `windows-local` automatically** — no dispatch permission required. (Dispatch probe from this environment returned HTTP 403; irrelevant under push-trigger.) Expected: one new run on the diagnostic SHA; watch step 17 specifically.

## 7. Expected evidence & decision tree

| Observation | Classification | Next action |
|---|---|---|
| Step 17 green; job proceeds to step 18+ | shell/process-launch defect **confirmed**; the gate now does its real job | Close stage 2; log run ID; re-mark acceptance matrix row 10 |
| Step 17 red with cargo diagnostics in the tee log (e.g., E0xxx) | masked build defect on this tree (contradicts §2; would implicate image/toolchain cargo itself) | treat as build defect; smallest fix; re-run |
| Step 17 red at ≤3 s with cargo **never starting** (log shows `cargo: command not found` / PATH print) | runner PATH defect on the new image | report to GitHub runner support; pin `shell: bash` + explicit toolchain path step |
| Step 17 green but step 21 lifecycle red again | installer/lifecycle agent instability (recurrence of bbc527c-style failure) | separate lifecycle diagnostic; do not conflate |

## 8. What this does NOT establish

Nothing here certifies the application, the installer, the offline path, or release readiness. It only re-opens the evidentiary channel blocked at this one step. The Windows acceptance matrix (`2026-11-29-whole-application-acceptance-matrix.md`, row 10) remains FAIL until a green run on the integrated tree is recorded — plus everything rows 8/9/11/16 need.

## 9. Exact maintainer authorization request (verbatim, self-contained)

> "Authorize applying the §5 diagnostic to `.github/workflows/windows-local.yml` on branch `arena/7a055bf0-sornio` (one step, `shell: bash` + tee, the `cargo build … --example cashier_review_bridge` command and its exit-code contract unchanged). Push triggers `windows-local` automatically (PR #204, paths-filtered). Do not weaken or bypass any gate. Outcomes: (a) green → record run id, treat as runner-image/pwsh rotation incident, keep `shell: bash` on step 17 permanently; (b) cargo diagnostics → treat as build defect and fix under normal review; (c) PATH-style failure → escalate to GitHub runner support. No release, no merge implied."

**This environment holds the repository admin capability to perform the edit, but not the authorization.** Stage A is complete except for the authorized apply+rerun. All independent stages proceed regardless.

---

## 10. Outcome addendum — 2026-11-29 (applied as `c69bea4`; honest recording)

The authorized diagnostic was applied to `arena/7a055bf0-sornio` and pushed (PR #204 branch). Observed on the exact pushed SHA:

- Run **46263006094** — `windows-local` — **FAILED at step 17** (the diagnosed step): **cargo exit 101**. Steps **18–23 were skipped**; the extracted step logs end in **EOF** on three separate retrieval attempts; a **rerun was refused**. **The step-17 cause is NOT established.** No root cause is asserted; the decision-tree classes in §7 cannot be selected from this evidence.
- Run **46251355677** — `local-windows` — **FAILED** with annotations only (Node.js 20 deprecation notice; “Process completed with exit code 1”). **Cause not established; the deprecation notice is informational and is not treated as the cause.**
- Run **46263005970** — browser lane — **completed with conclusion success** (browser tests only; it says nothing about the Windows lane, this branch, or step 17).

Standing conclusion: **the Windows gate is red and the failure cause is unknown**. Treating the exit-101 as “shell defect fixed”, “runner image fault”, “cargo defect”, or “flaky runner” would all be inventions from this evidence. Row 10 of the acceptance matrix remains **FAIL / NOT RUN (this branch)**. The §7 decision tree still governs the next step: a rerun or an authorized log-level probe is required before any classification; if refused again, the honest classification is **FAIL — cause unknown**. No gate was weakened, reordered, skipped, or bypassed in gathering this evidence.

## 11. Outcome addendum — 2026-11-29 (PR #205 run on `23309cc`; honest recording)

The draft PR #205 (`arena/ba287d8e-sornio`, head `23309cc`) triggered the same three lanes. Observed, exactly as the runs concluded:

- Run **46266315911** — `windows-local` — **steps 1–16 SUCCEEDED**, including step 10 (release `cargo test --all-targets --locked`), step 11 (debug-profile `cargo test --all-targets`) and step 12 (`npm run desktop:build` NSIS installer build). **Step 17 FAILED again — “Process completed with exit code 1”** (annotation on the workflow path; no compiler diagnostics emitted). Steps 18–23 were skipped; step 23 (“Upload actual native screenshots”) reported SUCCESS under `if: always()`. Raw logs end in **EOF** on retrieval (twice); **the rerun was not attempted this time** and the cause is recorded as **NOT established — FAIL, cause unknown**. No classification is asserted: not runner fault, not cargo, not pwsh (step 17 runs under the workflow's default shell like the `c69bea4` sibling pattern was meant to replace), not flake.
- Run **46266315876** — browser lane — **FAILED at “Check native Rust formatting”**; the sole defect was rustfmt formatting in three files of this branch (`billing.rs`, `payments_tests.rs`, `recovery.rs`), with the exact required diff emitted as `::error::` annotations. The same lane's later steps therefore never ran on that SHA. The formatting was reconstructed from the annotation diff (the annotation is capped at 4096 bytes; the final hunk was completed by line-count arithmetic, 7→11 lines) and committed — **no source semantics changed; no gate was weakened, reordered, skipped or bypassed.**
- Run **46266315912** — “Real PostgreSQL concurrency” — **completed with conclusion success** on `23309cc` (PostgreSQL-lane evidence for this branch; it is not a Windows result and not a substitute for step 17).
- Significance honestly stated: for the first time, **this branch's native Rust compiled and its full release and debug test suites PASSED on Windows** (steps 10 and 11), and the NSIS installer built (step 12). Row 10 is **not** upgraded: the Windows gate is still red at step 17 and the cause is unknown. Nothing here certifies the installed app, the lifecycle path, or release readiness.
- The `cargo test` executions above ran the Stage-2 restore verifier and Stage-3 discount suites as part of the crate's all-targets build; that is compile+test evidence on Windows for this SHA family, **not** a step-17 fix and **not** a certification of the native path as a whole.

Standing conclusion (updated): the Windows gate remains **red at step 17 with cause unknown**, now on two independent SHAs (sibling `c69bea4` → exit 101; this branch `23309cc` → exit 1) plus the sibling `46251355677` failure. Any “it's fixed” or “it's flaky” claim from this evidence would be invention. Row 10 stays FAIL.

## 12. Outcome addendum — 2026-11-29 (branch head `7c53964`; honest recording)

After the formatting commits (`6d2e611`, `7c53964`), the full lane set was re-run on head `7c53964`. Observed, exactly as the runs concluded:

- Run **46267849879** — CI (dependency audit + lint/types/build) — **SUCCESS**. (An identical CI run on `391154d` — **46266512636** — was also SUCCESS.)
- Run **46267849891** — Real PostgreSQL concurrency — **SUCCESS**.
- Run **46267849893** — browser lane — **SUCCESS**, including step 6 (rustfmt), step 7 (native billing/inventory in debug+release), steps 8–9 (native cashier fixture + synthetic scale), and step 13 (browser acceptance).
- Run **46267849898** — `windows-local` — **steps 1–16 SUCCESS again** (release+debug suites green, installer built); **step 17 FAILED AGAIN after 2 seconds** (13:35:56 → 13:35:58) with the same annotation signature (“Process completed with exit code 1”; Node-20 deprecation warning informational). Steps 18–22 skipped; step 23 SUCCESS under `if: always()`. Raw logs: **EOF on retrieval again**. Step-17 timing history on this branch: `23309cc` → **7m13s** (13:18:12 → 13:25:25, a full cargo invocation that ran), `36c833d` → **3s** (13:34:43 → 13:34:46), `7c53964` → **2s** (13:35:56 → 13:35:58). Sibling branch: `c69bea4` → exit 101, cause unknown, logs EOF.
- Hard, non-speculative observations: (a) steps 10/11 (`cargo test --all-targets`, both profiles, same manifest/lock/target-dir) **compile the `cashier_review_bridge` example target successfully on Windows** — the step-17 command is a narrow subset of that build, so a source/compile error in the example is not a tenable explanation for exit 1; (b) the failure signature is bimodal (one 7-minute run vs two ≤3-second runs) — no single mechanism explains both from the available evidence; (c) **log retrieval from this environment EOFs persistently** (four attempts), and step 17 has **no diagnostic handler** (no tee/`::error::` emission), so annotations carry only the runner’s exit-code notice.
- **The cause is NOT established.** No classification is asserted. Treating this as “flaky runner”, “cache poisoning”, “PATH defect”, “pwsh defect”, or “fixed” would all be inventions from this evidence. Step 17 still has no `shell: bash` on this branch — the maintainer-authorized diagnostic was scoped to the sibling branch only. **Any change to this branch’s step 17 needs the owner’s explicit authorization.** The maintenance request in §9 (scoped there to `arena/7a055bf0-sornio`) is hereby mirrored for this branch if the owner wants the same bash+tee probe here.
- Standing conclusion unchanged: the Windows gate is red at step 17 with cause unknown. Row 10 stays FAIL. Nothing in this addendum authorizes a merge, release, or pilot.
