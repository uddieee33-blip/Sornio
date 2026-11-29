# Stage 1G — Release Preservation & Physical Bench Enablement

**Date:** 2026-11-29T22:0xZ (commands issued 2026-11-29T21:59Z–22:2xZ UTC; today's session date) — all timestamps UTC.
**Repository:** https://github.com/uddieee33-blip/Sornio
**Branch:** `arena/ba287d8e-sornio` @ `e21ed67cacbc86ae9f9705039bd569e2fbd43057` (`e21ed67`)
**PR #205:** OPEN / DRAFT / unmerged — base `main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9`
**Class tags:** VERIFIED · PARTIALLY VERIFIED · NOT VERIFIED · BLOCKED · NOT RUN · NOT IMPLEMENTED · NOT APPLICABLE

## A. Executive verdict

**BLOCKED — partially enabled, execution impossible.**

Everything that can be established from this environment has been established and is recorded here; nothing physical was executed and none is claimed. The Stage 1H execution package (`docs/reviews/2026-11-30-stage-1h-windows-bench-execution-package.md`) is written and operator-ready, but the bench cannot begin: **(1)** no Windows machine (10 or 11, any configuration) is available — confirmed directly with the owner on 2026-11-30 (all four access questions answered *no*); **(2)** no candidate installer bytes are retrievable from this environment (artifact CDN `productionresultssa30.blob.core.windows.net` returns `EOF`; host is outside the sandbox egress allow-list); **(3)** the current 0.3.0 candidate expires **2026-12-06T21:45:02Z** — if the owner cannot download it before then, it is gone and only an authorized fresh rebuild can produce a new (different) candidate.

This is not NO-GO (no executed gate failed — no gate could be executed) and not READY (the machine and the candidate are both unavailable). PARTIALLY ENABLED would overstate it: nothing physical can start today. **BLOCKED.**

**What IS delivered:** live baseline (§B), artifact preservation analysis with exact IDs/digests/expiry and rebuild feasibility (§C, §A2), bench access matrix (§D), owner decision ledger D1/D2/D7/D8/D9/D13 (§E), upgrade feasibility (§F), evidence-verifier audit with bounded weaknesses and unauthorized proposals (§G), the Stage 1H package (§H), a 10-blocker register (§I), and the final acceptance matrix with zero fabricated PASS values (§J). One documentation deliverable was created for enablement (the Stage 1H package); no application, installer, CI, schema, branch-protection, or release state was changed.

**This stage did not:** merge PR #205; create tags/releases; change workflows; change protection; modify code/tests/fixtures; request certificates; purchase hardware; contact third parties; perform any power experiment.

---

## B. Verified live baseline (timestamped)

Verified live 2026-11-29T21:59Z–22:2xZ UTC unless noted. Sources: `git`, `gh pr`, `gh api`, `gh run list`.

| Fact | Value | Class |
|---|---|---|
| Branch / HEAD | `arena/ba287d8e-sornio` @ `e21ed67cacbc86ae9f9705039bd569e2fbd43057` | VERIFIED |
| Working tree | clean (`git status --porcelain` empty) at stage start; only `docs/reviews/2026-11-30-stage-1f-physical-bench-gate.md` was untracked, and it was committed as `e21ed67` (this stage re-verified HEAD after push) | VERIFIED |
| Remote branch SHA | `e21ed67…` == local HEAD (`git push` 60e0fda..e21ed67; `gh pr view` headRefOid matches) | VERIFIED |
| Base / merge-base | `main` `1cc5c798d1eada9a16463213b0776c01e99d36f9`; merge-base == `main` HEAD | VERIFIED |
| Commits / files vs base | 83 commits; **90 changed files, +8393/−661** (`gh pr view 205`) | VERIFIED |
| PR #205 | OPEN, DRAFT, MERGEABLE, `mergeStateStatus=UNSTABLE`, `reviewDecision=""`, headRefName `arena/ba287d8e-sornio`, base `main` | VERIFIED |
| PR #205 checks (live) | Lint/types/build ✔ · Real PostgreSQL ✔ · Dependency audit ✔ · Supabase Preview skipped · **browser = COMPLETED/FAILURE** · **local-windows = IN_PROGRESS** | VERIFIED |
| `e21ed67` runs | CI `46314830959` ✔ · Replication PG `46314830990` ✔ · browser `46314831038` (completed/failure — recorded; consistent with known flake pattern; owner decision D2 still open) · **Windows local workspace `46314830982` in_progress at write time — not claimed** | VERIFIED (observed) |
| `60e0fda` runs | PG `46314191671` ✔ · CI `46314191696` ✔ · browser `46314191790` completed/**failure** · Windows `46314191670` in_progress at Stage 1F write time | VERIFIED (observed; browser red recorded, not waived) |
| Latest fully-green Windows head | `43c41d0327182d929420fb7cda4b4c373a7a21ec` (`43c41d0`), run `46310338410`, conclusion success, 2026-11-29T21:07Z (all check-runs green: Lint `141495058786` ✔, audit `141495059217` ✔, PG `141495058907` ✔, browser `141495058746` ✔, local-windows `141495059004` ✔) | VERIFIED |
| Schema / app version | `SCHEMA_VERSION = 12` (WAL, `synchronous=FULL`, `recursive_triggers=ON`, `cipher_memory_security=ON`, `NewerSchema` fail-closed; `packages/local-store/src/lib.rs:154`) · product triple 0.3.0 (`apps/desktop/package.json`, `Cargo.toml`, `tauri.conf.json`; identifier `com.sornio.localreview`) | VERIFIED (source) |
| Tags / Releases | **none** (`git tag` → 0; `gh release list` → empty, re-verified this stage) | VERIFIED |
| CI Windows SKU | GitHub-hosted `windows-latest` = Windows **Server** (ephemeral) — supporting evidence only, never client evidence | VERIFIED (documented) |
| PR #205 title | stale ("Windows 34 test failures…") — carried, still unfixed, not this stage's call | VERIFIED |
| Phase-23 lineage (discovered this stage) | PR **#201** (`arena/677ba59c-sornio` → base `repair/windows-foundation-ci-20261119`, OPEN/DRAFT, 65 files, created 2026-11-24) carries an **0.4.0** product with a CI job "Phase 23 upgrade (0.3.0 → 0.4.0), offline install & 10k/50k scale" (run `45635688125`, marked PASS by that PR's own description), a signed-handoff doc set, and its **own** 0.4.0 artifacts (e.g. run `45497694920`, head `319dda8f`, 304,372,204 B, exp `2026-12-01T23:22:05Z`; run `45635688125` artifacts exp `2026-12-02T16:36:48Z`). **Unmerged; not adopted; not verified; does not provide v0.2; not a substitute for the 0.3.0 candidate.** Out of scope for this branch; merging `#198 → #199 → #201` is an owner decision this stage does not touch. | VERIFIED (existence + metadata only; claims unaudited) |

**Discrepancy note (important):** Stage 1F §9 stated "v0.4 does not exist." Live re-query this stage shows version 0.4.0 *does* exist on the unmerged Phase-23 lineage (PR #201 and its CI artifacts). The Stage 1F conclusion's substance is unchanged — there is no *released* v0.4.0 and no v0.2 installer anywhere — but the flat statement was imprecise and is corrected here. Stage 1F's file is deliberately **not rewritten** (authorization covers the Stage 1G report + Stage 1H package only).

---

## C. Artifact preservation report

### C.1 The candidate — exact identity

| Field | Value | Source |
|---|---|---|
| Name / ID | `Sornio-Local-Workspace-Review` / artifact ID **`15331385569`** | `gh api …/actions/runs/46310338410/artifacts` |
| Source run / commit | Run **`46310338410`** (Windows local workspace, `pull_request`, head `43c41d0327182d929420fb7cda4b4c373a7a21ec`, created 2026-11-29T21:07:19Z, conclusion `success`) | `gh api …/actions/runs/46310338410` |
| Size | **303,187,903 bytes** (~289.1 MiB) | artifacts API |
| Digest (runner-attested) | **`sha256:36398b1ac3896525d82103f907e2b5841d27a5b820ce26a16909d96274e041bc`** | artifacts API |
| Created / expires | created 2026-11-29T21:45:02Z; **expires 2026-12-06T21:45:02Z** | artifacts API |
| Inner file (expected) | `Sornio Local Review_0.3.0_x64-setup.exe` (Tauri NSIS glob `…\bundle\nsis\*-setup.exe`); installer-bytes/SHA-256 + installed-EXE SHA-256 recorded in `installer-manifest.json` (undownloadable) | workflow source `windows-local.yml` §Upload |
| Companion captures | `Sornio-Local-Native-Captures` / ID **`15331410561`**; 1,415,661 B; digest `sha256:2c0b648714ab2d130ae2fcd05cc16ec35da64817010a9c74fcd26e5bd44f0378`; exp 2026-12-06T21:45:11Z | artifacts API |
| Authenticode | **UNSIGNED** — signature is observed, never asserted valid; verifier hard-codes `signedConsumerReleaseVerified: false` | verifier source + Stage 1F §4 |
| Contents | per workflow: one `*-setup.exe` + `dist/native-review/installer-manifest.json` (name/bytes/SHA-256 of installer and installed EXE, commit SHA, run id) | workflow source |

### C.2 Independent retrieval — attempted and failed (exact failure)

Two independent download attempts this stage (`gh run download 46310338410 --dir /tmp/stage1g/artifact`, at 2026-11-29T22:00Z and a TCP-probe-informed re-attempt at 22:2xZ after `bash /dev/tcp` to the CDN port succeeded). Both failed identically and immediately:

```
error downloading …: Get "https://productionresultssa30.blob.core.windows.net/actions-results/…/artifacts/….zip?…": EOF
```

- **Failure class:** egress restriction / proxy EOF at the HTTPS layer — `productionresultssa30.blob.core.windows.net` is **not** in the sandbox allow-list (allowed: `github.com`, `codeload.github.com`, `api.github.com`, `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`). Raw TCP connect probes to the host returned success, but the HTTP exchange `EOF`s — consistent with a filtering proxy, not with an expired artifact (expiry is 2026-12-06T21:45Z; the signed URL's `se=2026-11-29T22:10Z` expiry was minutes away and is regenerated per attempt).
- **Artifact is not claimed corrupt, missing, or altered.** The digest above is runner/API-attested metadata only; **no independent SHA-256 of the bytes exists** — the sandbox cannot produce one.
- The Stage 1F download failure is confirmed, not retried beyond the two attempts documented here (one of which followed a changed observation — TCP success — and still EOFed). Further retrieval attempts from this host are pointless.
- Owner answered (2026-11-30): **cannot** download the artifact on a bench machine either; no bench PC exists.

### C.3 What independent verification would look like (for the bench)

Recorded in the Stage 1H package Gate 0: download on an authorized machine with GitHub access → `Get-FileHash -Algorithm SHA256` on the archive and on the inner installer **after extraction** → compare against API digest above (archive) and against `installer-manifest.json` (inner installer + installed EXE, recorded independently of the archive) → stop on any mismatch. Until one such comparison exists, the candidate has **runner-attested integrity only**.

### C.4 Rebuild feasibility (A2)

**Local rebuild: not feasible.** No Rust toolchain/cargo/rustc in this environment; Node v22.22.3 vs required `24.x` (`engines` in root and desktop package.json; `.github/workflows` uses `node-version: 24`); no Tauri/NSIS on Linux; `packages/local-store` targets Windows MSVC + vendored OpenSSL (needs Strawberry Perl MSWin32); 17 GB free disk / 2 CPUs. A local "rebuild" is not possible and no approximation was attempted.

**Cloud rebuild (a *new* candidate): feasible in principle, not byte-reproducible, not authorized to start.** The inputs are public in-repo: exact commit `43c41d0`, `npm ci` at both lockfiles (lockfileVersion 3), `stable` Rust (unpinned channel — the runner resolves it at run time), Tauri 2 offline bundle likely fetching the WebView2 offline installer at build time (a mutable upstream input), NSIS via Tauri. Any rebuild therefore: (a) produces a **different** artifact (new run ID, new digest), (b) cannot be claimed to be "the Stage 1F candidate", (c) still cannot be verified here (CDN egress), (d) still cannot fix the absence of a Windows bench. Preparing the procedure, not executing it, is the A2 deliverable:

1. With owner authorization, on `arena/ba287d8e-sornio` at `43c41d0` (read-only; no source edits), trigger `.github/workflows/windows-local.yml` (`workflow_dispatch` is wired in the workflow) or push a no-op documentation commit to re-fire `pull_request`.
2. Record run id, artifact id, digest, byte size, expiry, and per-class results; ingest failures exactly as they occur; do **not** tune the build to green.
3. Bench-verify the new candidate identically to this package Gate 0; the old `46310338410` evidence applies only to old bytes.
4. **Do not publish, tag, or distribute the result; no release is authorized.**

**Missing/mutable build inputs (reproducibility blockers, enumerated):** unpinned `stable` Rust toolchain; WebView2 offline installer fetched by the Tauri bundler at build time (version drifts); NSIS toolchain as provisioned by `tauri-cli ^2.0.0`; GitHub runner image drift; `Swatinem/rust-cache` restored artifacts can skip recompilation nondeterministically; Node 24.x minor drift. None of these can be removed without changing the installer/workflow, which is out of scope.

### C.5 Retention strategy (for future candidates — design only, no repo policy changed)

Minimal, auditable procedure for the first retained release artifact (owner must authorize; nothing here creates a release):

1. Cut from an exact commit on `main` **only after owner GO for release** (none given).
2. Record: commit SHA · workflow run id + attempt · artifact name/id · archive SHA-256 · byte size · per-class CI results at that SHA · **inner installer SHA-256** · installed-EXE SHA-256 · build timestamp (UTC) · toolchain manifest (node, rustc, tauri-cli, NSIS) · signature status observed by verifier · retention location (GitHub artifact is ≤ 90 days even for `workflow_dispatch`; a durable store — owner's bucket/release asset — is required for permanence) · retention expiry · independent-verification status (`unverified` until a bench PC hashes it).
3. Store the manifest (e.g. extend `docs/reviews/release-evidence-manifest-YYYY-MM-DD.json` schema) in Git; bytes in durable storage; digests in both.
4. Never claim "release" until the artifact is archived durably **and** independently hashed on a separate machine.
5. Precedent in-repo showing the failure mode this prevents: `docs/reviews/release-evidence-manifest-2026-11-02.json` records candidate fc927d6 / artifact `13125467927` (222,747,503 B, created 2026-11-02T08:12:58Z, **expired 2026-11-09**, digest `fcca65a4…`) with `durableArchival.archivedToDurableStore=false`, retention 7 days — that 0.3.0-lineage candidate is equally unrecoverable today. The 2026-11-30 candidate repeats the same single-point-of-loss pattern.

---

## D. Bench access report (owner-confirmed 2026-11-30)

| Configuration / hardware | Status | Evidence / note |
|---|---|---|
| Windows 11 client (WebView2 present) | **UNAVAILABLE** | Owner: no (2026-11-30) |
| Windows 11 client (WebView2 absent) | **UNAVAILABLE** | same |
| Windows 10 client | **UNAVAILABLE** | same |
| Windows Server (CI) | supporting evidence only | `windows-latest` ephemeral, Server SKU — never client evidence |
| USB HID barcode scanner | **UNAVAILABLE** | owner: none on site/available |
| Thermal printer 58/80 mm (+ driver) | **UNAVAILABLE** | owner |
| USB backup storage | **UNAVAILABLE** | owner |
| Cash drawer | **NOT IMPLEMENTED** (unchanged — zero ESC/POS/OPOS/RJ11 code; confirmed by fresh source scan this stage) | source |
| Owner/operator permission for any bench | **NOT GRANTED** (no machine exists to authorize) | owner answer |

Required configurations from the mission: Win11+WebView2 (Required) · Win11−WebView2 (Required) · Win10 (Required) — **0 of 3 present**. The mission configuration matrix is therefore UNAVAILABLE, not "partially covered by CI." Do not substitute cloud CI; it was not substituted.

---

## E. Owner decision ledger (reconciled against Stages 1D/1E/1F)

Not approved by silence; recommendations are carried, never adopted. "Engineering can proceed without it?" = can any *authorized* work advance meaningfully.

| ID | Original question | Stage 1 recommendation (not adopted) | Current evidence | Consequence if unresolved | Eng. can proceed? | Owner auth. required |
|---|---|---|---|---|---|---|
| **D1** | Keep `cash_credit` fixture? | KEEP (Stage 1D) | Fixture exists since `8f9e92b`; still pinned; no countervailing evidence | CI coverage ambiguity persists | No (blocked on confirmation) | Yes |
| **D2** | Browser harness remedy | (a) one-line `waitUntil: 'load'` (recommended) / (b) accept 5-of-11 flake in writing / (c) instrument tracing | Live: browser lane **red at `60e0fda` and `e21ed67`** (completed/failure) — 5-of-11 flake pattern holds; D2 still open | No browser green will ever mean anything; PR #205 stays UNSTABLE | No for browser claims; yes for everything else | Yes |
| **D7** | Branch protection on `main` | require `CI` + `Windows local workspace` (+ path-filtered replication); browser non-required; D7 delegates policy only | `main` protection: `protected=false`; only ruleset = deletion+non_fast_forward (Stage 1E §6) — zero required checks | Any green/red posture is advisory; merge has no enforced gate | No — policy is owner's; code changes forbidden | Yes (also Stage 1E D11/D12) |
| **D8** | Cash-drawer scope (ESC/POS via printer) | approve ESC/POS kick, or explicitly descope and say so shop-facing | Source scan (this stage): zero implementation; `window.print()` only | Permanent NOT IMPLEMENTED; pilot scope excludes drawer | No for drawer; yes for rest | Yes |
| **D9** | WebView2 runtime-absent offline install test | dedicated clean VM/self-hosted job, or accept as open risk for pilot | Only ever exercised on runners that *have* WebView2; `REQUIRED_UNTESTED.runtimeAbsentOfflineInstall='untested'` | First real WebView2-absent install is unproven at every level | No — D9 resolution gates Gate N-W2A | Yes |
| **D13** | Authenticode signing | procure EV/OV cert + secrets so workflow can sign; or formally accept unsigned-for-review-only | `signedConsumerReleaseVerified` hard-coded false; SmartScreen warning expected; no cert anywhere | Artifact stays UNSIGNED; SmartScreen blocks first-run trust | No signing possible without owner+CA | Yes |

Carry-overs explicitly **not** re-litigated here: D3 (merge posture — PR #205 stays DRAFT; no merge authorized), D5 (claim language — keep "GitHub-hosted windows-latest, cloud CI, same-version engineering review" qualifiers), D6 (120-min debug timeout), D10 (upgrade fixture — BLOCKED, §F), D11 (PR title), D12 (milestone = this physical bench), D4 (Stage-zero §8 superseded). Browser workflow stays supplementary; not repaired here; not promoted to release gate.

---

## F. Upgrade-gate feasibility (Workstream D, re-verified live)

| Check | Result | Class |
|---|---|---|
| Tags | none (`git tag` = 0, re-verified after `git fetch --tags`) | VERIFIED |
| GitHub Releases | none (`gh release list` empty, re-verified) | VERIFIED |
| Historical installer artifacts | 100+ artifacts enumerated across pages 1–2; **all** `Sornio-Local-Workspace-Review` are 0.3.0/0.4.0-lineage 7-day artifacts created 2026-11-02 → 2026-11-30; a 2026-11-02 candidate (`13125467927`, 222,747,503 B, digest `fcca65a4…`, exp 2026-11-09, `durableArchival:false`) is equally gone; **no 0.2.x installer artifact exists in any reachable artifact record** | VERIFIED |
| 0.4.0 lineage | exists only on unmerged PR **#201** (Phase 23) — 0.4.0 CI artifacts (e.g. `15042059041` exp 2026-12-02; `45497694920` head `319dda8f` exp 2026-12-01T23:22Z) — none retrieved; none a v0.2 | VERIFIED (existence/metadata) |
| Schema migration history | `user_version` 1→12 chain in source + CI tests (`version_eleven_backup_remains_verifiable…`, `migration_from_frozen_v11…`, `restore_refuses_a_financially_broken_archive_swapped_after_preview`) | VERIFIED at CI level only |
| Downgrade refusal | `NewerSchema` fail-closed on newer DBs (source + tests) | VERIFIED at CI level |
| Repo-hosted installers | none (`git ls-files` → zero `*-setup.exe`/`.msi`/`.nsis`) | VERIFIED |
| "Sornio Local Review 0.2.0" doc reference | `apps/desktop/README.md` line 1 — stale marketing text, not an installer; the 0.2.0-era app was never tagged or retained anywhere | VERIFIED (doc only) |

**Conclusion: a genuine v0.2 installer cannot be recovered. It does not exist in any reachable artifact, tag, release, or repository path. Upgrade acceptance (v0.2 → v0.3) is BLOCKED — permanently, unless the owner establishes a retained-previous-version strategy going forward (§C.5). Do not manufacture one by editing version metadata; do not count schema-migration tests as an installed-version upgrade.** A newly built installer (e.g. after a future v0.3.0 is cut and retained) can serve as the *base* of a future upgrade drill — it cannot retroactively become a historical v0.2.

**Retained-artifact strategy recommendation (owner decision required, not enacted):** from the *next* release onward, archive every cut installer to durable storage + record the §C.5 manifest; that is the only way any future `vN → vN+1` gate becomes testable. The current 0.3.0 candidate also falls into this category if an owner retrieves it before 2026-12-06.

---

## G. Evidence verifier audit (`apps/desktop/check-windows-evidence.py` + `check-installer.ps1`)

Scope: what the verifier actually proves, and where it cannot see. **No verifier changes were made.**

**What it is:** a consistency gate run on the Windows CI job *after* installation. It reads `installer-artifact.json`, `installer-lifecycle-result.json`, `installer-manifest.json`, four screenshots; re-hashes the installer; writes `windows-evidence-verification.json`.

**Claims backed by runner-attested evidence only (never physical):**
- `windowsEngineeringEvidence: 'passed'` — all `REQUIRED_PASSES` (`installedOfflineFixture`, `stoppedDataPreservedAcrossUninstall`, `sameVersionReinstallAndVaultReopen`, `finalUninstallPreservesData`) are produced inside `check-installer.ps1` **on the ephemeral windows-latest Server runner**, under an outbound firewall block. They verify the build's *engineering* behavior in CI — nothing about any physical machine.
- Installer integrity links: `artifactSha256 == sha256(file)`, `manifest.installerSha256 == sha256(file)`, `installerBytes` match, `installedExeSha256` well-formed, `commitSha` well-formed — all runner-self-consistent, all same-runner.
- `signatureStatus` — a non-empty **string observation** (e.g. `NotSigned`); the verifier never parses or asserts validity.

**Fail-closed properties (good, by construction — verified in source this stage):**
- Missing/unreadable/malformed evidence files → `ValueError` (job fails).
- Any `REQUIRED_PASSES` ≠ `passed` → fail.
- Any `REQUIRED_UNTESTED` ≠ exactly `untested` → **fail** — the untested gates (`actualVersionUpgrade`, `runtimeAbsentOfflineInstall`, `physicalPrinterScannerPowerLoss`) cannot silently flip to "passed".
- Screenshots must decode as PNG, ≥ 640×400, pixel-decode enforced (blocks fake/truncated headers).
- `consumerPilotDecision` hard-coded `'blocked'`; `signedConsumerReleaseVerified` hard-coded `False`; `reason` string pinned in output.

**Where CI could *appear* to over-claim (the dangerous class), and why it cannot inside the verifier:**
1. **OS SKU invisibility** — no field checks Windows edition. A Server run and a physical client run are byte-identical in verifier output. It cannot *certify client compatibility* — and therefore must never be cited as doing so. (Human misuse remains possible; discipline, not code, is the guard.)
2. **Evidence-directory agnostic** — verifier cannot bind its input dirs to a specific run/artifact IDs. Any self-consistent directory passes. A human could feed stale-but-consistent CI output and call it "latest". No integrity failure, but provenance claims must come from `installer-manifest.json`'s `workflowRunId` + the artifact API, cross-checked manually (as done in Stage 1F/1G).
3. **Replay, not freshness** — nothing timestamps-bound screenshots to the current run beyond the job's own writing; the runner is the sole writer, so replay would require runner compromise — out of scope to defend here, noted honestly.
4. **Signature** — an unsigned build can **never** be represented as signed by this verifier (`signedConsumerReleaseVerified` constant). Conversely `signatureStatus` being merely non-empty means a garbage string passes; minor.

**Does any field accidentally promote CI evidence into physical acceptance?** No field does — the verifier has no physical-acceptance concept at all; the risk is entirely at the human citation layer (calling `windowsEngineeringEvidence:'passed'` "physical acceptance" or "installed and verified on Windows" unqualified). Stage 1E D5 language remains the binding mitigation.

**Real defects discovered:** none that break fail-closed behavior. Minor observations only: (a) no host/SKU/winver captured; (b) no run-id/artifact-id binding; (c) `signatureStatus` content unvalidated. **Proposed smallest safe corrections (documentation-only proposals; NOT authorized, NOT implemented):** add optional `--expect-run-id` / `--expect-artifact-id` cross-checks against `installer-manifest.json`; emit `hostOs`/`winver` string into evidence JSON; validate `signatureStatus` against a known-observation grammar. Any of these is a verifier change and needs explicit owner authorization. Do not implement otherwise.

**Boundary statement (canonical):** CI/runner-attested evidence = engineering consistency of the bytes built in that run. Independent physical acceptance = the Stage 1H package executed on client-SKU hardware with human-captured evidence, independently re-hashable artifacts, and an inspectable pack. The verifier contributes the former only; it can never substitute for the latter, and this stage does not permit it to be cited as such.

---

## H. Stage 1H execution package

Created this stage: **`docs/reviews/2026-11-30-stage-1h-windows-bench-execution-package.md`** — consolidated, human-executable, self-contained (no dependency on this AI session), with Gate 0 candidate identity + hard download deadline (2026-12-06T21:45:02Z), machine matrix, WebView2-present/absent procedures, offline retail protocol with the exact Stage 1F synthetic dataset (RICE-1KG @ 4250 paise, 10.000 kg, 5% tax, ₹50.00 discount, Bench Customer One / 9999999999), financial reconciliation tables and invariants (no new values invented — Stage 1F governs), SQLCipher/backup/restore P0 suite, hardware acceptance (scanner wedge / thermal printer paper / USB backup), upgrade drill (only if a genuine previous installer exists — it does not; Gate UPGRADE stays BLOCKED), compatibility matrix, evidence capture checklist, fail conditions & rollback boundaries, and final decision criteria (GO / CONDITIONAL / NO-GO / BLOCKED).

It preserves the Stage 1F status vocabulary and the "UI success is never sufficient" rule, marks cash drawer NOT IMPLEMENTED, and states explicitly that no PASS may be recorded from dialogs, runners, or source scans.

---

## I. Blocker register

| ID | Description | Evidence | Owner/resource required | Dependency | Next action | Blocks Stage 1H? |
|---|---|---|---|---|---|---|
| BLK-1G-01 | No Windows 11 machine available (any WebView2 disposition) | Owner answer 2026-11-30 | Owner/ops: provision Win11 client ≥8 GB, admin-capable test account | — | Owner identifies machine + grants supervised test access | Yes |
| BLK-1G-02 | No Windows 10 client machine | Owner answer 2026-11-30 | Owner/ops | matrix claim | Owner decides whether Win10 claim is required for first pilot; if yes, provision | Yes (for Win10 gate only) |
| BLK-1G-03 | Candidate installer bytes unreachable; artifact expires 2026-12-06T21:45:02Z (8 days) | §C.2; artifacts API (all sibling artifacts expire same day) | Owner with GitHub access on a network permitting `*.blob.core.windows.net` | P0.2 | **Download before deadline**, or authorize fresh rebuild (§C.4, accepting different bytes/digest) — decision due before 2026-12-06 | Yes |
| BLK-1G-04 | No independent SHA-256 of candidate possible from authoring host | §C.2 | Owner/bench operator | BLK-1G-03 | On bench PC, hash archive + inner installer per Stage 1H Gate 0 | Yes |
| BLK-1G-05 | No hardware (scanner / thermal printer / USB storage) | Owner answer 2026-11-30 | Owner/ops: consumables | none | Source a wedge scanner, a 58/80 mm printer + driver, a USB stick; record make/model | Blocks hardware gates only (§7) |
| BLK-1G-06 | Cash drawer unimplemented | Verifier-adjacent source scan; 1F §12; D8 open | Owner decision D8 + authorized implementation + acceptance | D8 | Owner: approve scope or descope in writing | Blocks drawer gate (NOT IMPLEMENTED remains honest status) |
| BLK-1G-07 | No previous-version installer; v0.2→v0.3 BLOCKED; upgrade matrix otherwise untestable | §F | Owner: retained-artifact strategy or written "fresh install only" scope | none for current bench | Owner decision + (future) first retained release | Blocks upgrade gate only |
| BLK-1G-08 | Owner decisions D1, D2, D7, D8, D9, D13 outstanding | Stage 1E §13; Stage 1F §12/§15; this §E | Owner | — | Record decisions (even "accept risk" in writing) — D9 and D13 gate WebView2-absent install and signing respectively | D9/D13 block their gates; others block claims/process |
| BLK-1G-09 | PR #205 checks red/unstable (browser FAIL at `60e0fda` + `e21ed67`; local-windows in flight) | Live `gh pr view 205` | Owner D2; author of future fix (not this stage) | D2 | Owner picks D2(a)/(b)/(c); no browser repair authorized here | No (but gates merge posture, D3) |
| BLK-1G-10 | Artifact retention is 7 days end-to-end; no durable store; every candidate is disposable | §C.5; manifest 2026-11-02 precedent | Owner: durable bucket/release-asset policy | — | Authorize retention procedure; first durable archive after a future authorized release cut | No (process) |
| BLK-1G-11 | Phase-23 0.4.0 lineage unmerged, unaudited, artifacts expiring 2026-12-01/02 | §B; PR #201 metadata | Owner: decide `#198→#199→#201` disposition | — | Owner review; not this stage's call; do not merge from here | No (but shapes upgrade/signing options) |
| BLK-1G-12 | Power-loss durability environment | Stage 1F §8; Stage 1H §6 | Owner + qualified operator + approved rig | separate approval | Written authorization + qualified setup; never improvised | Yes for that gate only |

---

## J. Final acceptance matrix (no fabricated PASS; no implicit completion)

Statuses are for the bench gate as of 2026-11-30. "CI" cells are supporting evidence only.

| # | Gate | Required evidence | Status |
|---|---|---|---|
| 1 | Clean Windows installation | installed app on clean client | **BLOCKED** (no machine) |
| 2 | Offline launch | network-disabled client launch | **BLOCKED** (CI: VERIFIED-supporting only) |
| 3 | Offline billing | persisted transactions | **BLOCKED** (CI L2: VERIFIED-supporting) |
| 4 | Inventory | persisted stock movements | **BLOCKED** (CI: VERIFIED-supporting) |
| 5 | Customer credit | reconciled balances | **BLOCKED** (CI: VERIFIED-supporting) |
| 6 | Refunds | financial reconciliation | **BLOCKED** (CI: VERIFIED-supporting) |
| 7 | Database integrity | SQLCipher verification | **BLOCKED** (CI: VERIFIED-supporting; physical NOT RUN) |
| 8 | Backup | verified artifact SHA-256 + restore | **BLOCKED** (CI L2/L4: VERIFIED-supporting) |
| 9 | Restore | reconciled restored DB | **BLOCKED** (CI: VERIFIED-supporting; physical NOT RUN) |
| 10 | Upgrade v0.2→v0.3 | historical migration evidence on installed apps | **BLOCKED** (no previous-version installer exists — stronger than "unverified") |
| 11 | Scanner | physical scan evidence | **NOT RUN** (no device) |
| 12 | Printer | physical receipt evidence | **NOT RUN** (no device; `window.print()` ≠ receipt workflow) |
| 13 | Cash drawer | implemented integration evidence | **NOT IMPLEMENTED** |
| 14 | Restart recovery | persisted-state comparison | **BLOCKED** (CI L4: VERIFIED-supporting; physical NOT RUN) |
| 15 | Power-loss recovery | qualified controlled test | **NOT RUN** (requires qualified rig + owner approval) |
| 16 | Windows compatibility (10/11 client) | version-specific client evidence | **NOT VERIFIED** (CI is Server SKU) |
| 17 | Code signing | valid Authenticode chain + timestamp | **NOT VERIFIED** (unsigned; decision D13 open; no cert) |
| 18 | LAN two-PC workflow | two physical clients | **NOT RUN** |

**18 gates: 0 PASS · 0 CONDITIONAL PASS · 11 BLOCKED · 5 NOT RUN/NOT VERIFIED-class · 1 NOT IMPLEMENTED · 1 (upgrade) BLOCKED-by-absence.** There is no PASS to claim; none is claimed.

---

## 13. Commit & scope statement

Authorized files only: this report and the Stage 1H package. No application code, schema, migration, installer, workflow, protection rule, release, tag, or PR state was changed. PR #205 remains OPEN/DRAFT/UNMERGED. No secrets appear in this document. Bench is not authorized by this document.

## 14. Next milestone & owner action (Stage 1G §13)

**Stage 1H cannot begin. The single blocking action is yours, and it has a clock:** before **2026-12-06T21:45Z**, either (a) authorize and execute the candidate download on any GitHub-reachable machine and hand the bytes + hashes to the bench operator, or (b) authorize a fresh rebuild of `43c41d0` (new artifact, new digest — not the Stage 1F candidate) — or accept that the 0.3.0 candidate is lost and the next candidate must be cut deliberately. In parallel, decide D1/D2/D7/D8/D9/D13 (each a one-line written answer suffices) and confirm whether a Windows 10/11 client machine will be provisioned. Only then can `docs/reviews/2026-11-30-stage-1h-windows-bench-execution-package.md` be executed, and only after that may a supervised pilot be discussed.

*Reported honestly: a report explaining what is needed is not the same as having it. Right now, nothing physical exists.*
