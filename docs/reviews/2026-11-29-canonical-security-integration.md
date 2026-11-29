# SORNIO — Canonical Security Remediation Integration — Evidence Report

Date: 2026-11-29. Repository: `uddieee33-blip/Sornio` (public, default branch `main`).
Task class: controlled integration — evidence preparation and rehearsal only.
No PR branch was pushed, merged, closed or marked ready by this task.

**Verdict: C — READY FOR MAINTAINER PUSH** (merge rehearsed locally, clean; every
check that can be run without pushing the PR branch is green; remote mutation not
authorized by the tasking, so the integration is NOT in the PR and there is no CI
result for the integrated commit yet).

Do not read this report as release or production readiness. Physical Windows POS
hardware acceptance, Authenticode signing/notarization and release validation remain
separate, outstanding milestones.

## 1. Repository and branch identity

| Item | Verified value |
|---|---|
| Repository | `uddieee33-blip/Sornio`, `origin` = `https://github.com/uddieee33-blip/Sornio.git` |
| Working checkout | `/home/user/Sornio`, branch `arena/ba287d8e-sornio`, HEAD `354efafd2503f8cf20d45ca7f3a186d3d9d0d28b`, tree clean |
| Remote base | `origin/main` = `1cc5c798d1eada9a16463213b0776c01e99d36f9` |
| Canonical PR head branch | `origin/arena/7a055bf0-sornio` = `5848b348703d59c35bfcb06848d20053c4c350b6` (PR #204) |
| Remediation branch | `origin/arena/ba287d8e-sornio` = `354efafd2503f8cf20d45ca7f3a186d3d9d0d28b` |
| Authenticated actor | `uddieee33-blip` (repository owner; OAuth scope includes admin). Permissions ≠ authorization — see §13 |
| Toolchain observed | git 2.39.5, Node v22.22.3, npm 10.9.8; **no cargo/rustc in this environment**; PostgreSQL server not available locally |

Nothing changed upstream relative to the previous report: all four refs above match
their previously reported values exactly.

## 2. Starting and resulting commit hashes

- Remediation branch tip (integration source): `354efafd2503f8cf20d45ca7f3a186d3d9d0d28b`
- Canonical PR #204 branch tip (integration target): `5848b348703d59c35bfcb06848d20053c4c350b6`
- **Rehearsed merge commit (LOCAL ONLY, not pushed, not published): `2b7ae63fc658660d8a7ccc031d24303cb10e1a39`**,
  created in a disposable local worktree at `/tmp/canonical-rehearsal` on local branch
  `rehearsal/canonical-integration-2026-11-29`. Both parents verified:
  `HEAD^1 = 5848b348703d59c35bfcb06848d20053c4c350b6` (canonical PR head),
  `HEAD^2 = 354efafd2503f8cf20d45ca7f3a186d3d9d0d28b` (remediation).
- After a maintainer-authorized push (§13), the remote PR head will be whatever merge
  commit the maintainer's clone creates — typically a different SHA than the rehearsal
  commit. The rehearsal proves tree content, not a specific SHA.

## 3. Merge-base and ancestry evidence

| Query | Result |
|---|---|
| `git merge-base origin/main origin/arena/7a055bf0-sornio` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` |
| `git merge-base origin/main origin/arena/ba287d8e-sornio` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` |
| `git merge-base origin/arena/7a055bf0-sornio origin/arena/ba287d8e-sornio` | `1cc5c798d1eada9a16463213b0776c01e99d36f9` |
| `git merge-base --is-ancestor 1cc5c79 origin/arena/7a055bf0-sornio` | yes (canonical branched from `main` there) |
| `git merge-base --is-ancestor 06a9431 origin/arena/ba287d8e-sornio` | yes (battery-fix commit is part of remediation history) |
| Commits on canonical branch not on remediation | 46 |
| Commits on remediation branch not on canonical | 21 |
| Either branch moved since the previous report | **No** (all four refs byte-identical to reported values) |
| PR #203 head contained in PR #204? | yes — `git merge-base origin/arena/475a4866-sornio origin/arena/7a055bf0-sornio` = `a3c8b18…` = PR #203 tip |

Changed files vs merge-base:

- Remediation side (6 files): `apps/desktop/src-tauri/Cargo.lock` (M), `packages/local-store/Cargo.toml` (M),
  `packages/local-store/Cargo.lock` (M), `scripts/verify-native-sqlite.mjs` (A),
  `docs/reviews/2026-11-28-rustsec-2026-0459-remediation.md` (A),
  `docs/reviews/2026-11-29-rustsec-final-verdict.md` (A). 857 insertions, 49 deletions.
- Canonical side (~250 files): cashier-safe hydration, reader/publisher authorization, IV2-003/004
  rotation + lookup index, Phase-5 recovery work, CI workflow edits (`ci.yml`, `replication-postgres.yml`,
  `windows-local.yml`), verifier scripts, and evidence documents. No Cargo files.
- Overlap: **exactly one path**, `scripts/verify-native-sqlite.mjs`. Blobs are byte-identical
  on both sides (`355100230d32f6a6b0a05c39b78ad6ccd287353c`, identical md5
  `89393408f9de13106282cc0f85dc52f8`). The merge conflicted **add/add solely on the
  file mode bit** (remediation `100755`, canonical `100644`; `main` does not carry the file).
  Resolution: kept the byte-identical content and the canonical mode `100644`, matching the
  PR branch's reviewed tree and the convention of every other `scripts/*.mjs` (all `100644`).
  The workflow invokes it via `node scripts/verify-native-sqlite.mjs`, so the mode is
  behavior-neutral; nothing else in the conflict needed judgment. All other hunks merged cleanly.

`git merge-tree --write-tree` (independent of the worktree rehearsal) also reports a clean
merge with the identical single same-blob file at the only overlapping path.

Rehearsed merge invariants (all verified post-merge, tree `2b7ae63`):

- Parents = canonical head and remediation head (see §2).
- Diff vs canonical = exactly the 5 remediation-scope files; `.github/workflows/` identical
  to canonical (0-line diff).
- Diff vs remediation = exactly the canonical scope (215 paths).
- Cargo files byte-identical to remediation branch (0-line diff for `Cargo.toml`,
  `packages/local-store/Cargo.lock`, `apps/desktop/src-tauri/Cargo.lock`).
- `scripts/verify-native-sqlite.mjs` = blob `355100230d…` (unchanged content).
- Evidence files present; `.github/workflows/native-lockfile.yml` correctly absent (deleted by design).
- Merge-base of merged tree with `origin/main` is still `1cc5c79` — no unexpected `main` movement.
- `git status` clean.

## 4. Changed-file summary of the remediation (what the PR gains)

| Path | Kind | What it does |
|---|---|---|
| `packages/local-store/Cargo.toml` | M | `rusqlite 0.37 → 0.42`, features unchanged (`bundled-sqlcipher-vendored-openssl`) |
| `packages/local-store/Cargo.lock` | M | Cargo-regenerated: rusqlite 0.42.0, libsqlite3-sys 0.40.0, sqlcipher-src `420.0.0+sqlcipher-4.20.0-sqlite-3.54.1-libtomcrypt-1.18.2`, rsqlite-vfs 0.2.0, sqlite-wasm-rs 0.6.3, hashlink 0.12.2, hashbrown 0.17.1 |
| `apps/desktop/src-tauri/Cargo.lock` | M | Cargo-resolved `url 2.5.8 → 2.5.9` (RUSTSEC-2026-0592), `cookie 0.18.2 → 0.18.3` (RUSTSEC-2026-0594), `form_urlencoded 1.2.2 → 1.2.3`, plus one Cargo-decided edge flip (`cssparser-macros 0.7.1` → `syn 2.0.119`) |
| `scripts/verify-native-sqlite.mjs` | A (byte-identical to canonical copy) | CI gate: asserts the SQLite that will actually be compiled (≥ 3.54.0), that SQLCipher (not plain SQLite) is the build, that rusqlite is declared exactly once (local-store), and that desktop still path-depends on local-store |
| `docs/reviews/2026-11-28-rustsec-2026-0459-remediation.md` | A | rusqlite/SQLCipher remediation evidence (stages, CI runs, adversarial verification) |
| `docs/reviews/2026-11-29-rustsec-final-verdict.md` | A | previous final verdict (this report extends, does not modify, it) |

No unrelated dependency changes slipped in: both lockfile diffs contain only the
ancestry of the bumped packages plus the one Cargo-decided `syn` edge.

## 5. Dependency audit results for both lockfiles

**Cannot be re-executed in this environment** (no cargo). Evidence used instead, strongest first:

1. CI run `46241943023` (branch `arena/ba287d8e-sornio` @ `06a9431`, 2026-11-29T08:18Z,
   conclusion **success**): job `bump-advisories` (job id `141280487616`) re-applied the two
   advisory bumps by Cargo and ran `cargo audit` on both lockfiles; job `resolve`
   (`141280487557`) ran `node scripts/verify-native-sqlite.mjs`, `cargo check --locked --all-targets`
   and `cargo test --locked`.
2. Machine-readable audit attachments were published on evidence branch
   `ci/native-lockfile-06a9431` (ref still present on origin; **not** deleted by this task).
   Re-verified today directly from that tree:
   - `apps/desktop/src-tauri/audit-rustsec.json`: `"vulnerabilities":{"found":false,"count":0,"list":[]}`,
     `settings.ignore:[]`, advisory DB last-updated 2026-11-28T09:03 (1571 advisories),
     452 dependencies locked. Only informational `unmaintained`/`unsound` warnings
     (chrono, proc-macro-error, glib, rustix) — same class as before the bump, none of which
     are security fixes for newly introduced dependencies.
   - `packages/local-store/audit-rustsec.json`: `"vulnerabilities":{"found":false,"count":0,"list":[]}`,
     `settings.ignore:[]`, 109 dependencies locked.
3. The merged tree's Cargo files are byte-identical to the remediation branch (§3), so the
   audited graph is the integrated graph. The canonical PR's own later edits to
   `Cargo.lock`: none (§3).
4. No suppression anywhere: no `[advisories]` ignore config, no `audit.toml`, no `--ignore`
   invocations in workflows (the only `--ignored` occurrences are `cargo test -- --ignored`
   filters in `replication-postgres.yml`); `ci.yml`'s audit gate is unchanged on the canonical
   branch (verified 0-line diff of `.github/workflows/` between canonical and merged tree);
   `verify-native-sqlite.mjs` content identical to the canonical copy.

**Expected audit outcome on the integrated branch: zero unresolved vulnerabilities in both
lockfiles.** This is inherited, verified CI evidence, not a fresh local cargo-audit run
(which is impossible here). The first post-push CI run (§13) must confirm it — see §8.

## 6. Compiled SQLCipher / SQLite versions (integrated tree)

`node scripts/verify-native-sqlite.mjs` executed in the merged tree — **10 checks passed**:

- packages/local-store/Cargo.lock: libsqlite3-sys `0.40.0` ≥ 0.39.0
- apps/desktop/src-tauri/Cargo.lock: libsqlite3-sys `0.40.0` ≥ 0.39.0
- both lockfiles build `sqlcipher-src` `420.0.0+sqlcipher-4.20.0-sqlite-3.54.1-libtomcrypt-1.18.2`
- **compiled SQLite 3.54.1 ≥ 3.54.0 in both lockfiles**
- rusqlite declared exactly once (local-store @ `0.42`); desktop crate still path-depends on local-store
- `bundled-sqlcipher-vendored-openssl` retained; lockfiles agree on the native build
- script itself reports `skip cargo-audit absent (CI runs it as a separate step)`

`cargo`-compiled version assertion happens in CI (`resolve` job, run 46241943023); the
amalgamation header was verified in CI to SQLite `3.54.1` / SQLCipher `4.20.0 community`
(battery annotations). Fixture A's historical engine was verified in CI from its actual
amalgamation header: SQLite **3.46.1** with `CIPHER_VERSION_NUMBER 4.6.1`.

## 7. Legacy SQLCipher fixture evidence

Genuine fixtures, created by actually-built historical engines (not relabelled databases):

- **Fixture A (shipping engine).** CI cloned the workspace at `main` `1cc5c79`
  (`git checkout 1cc5c79`), whose lockfile pins rusqlite 0.37 → libsqlite3-sys 0.35.0.
  CI confirmed from the compiled amalgamation header in the registry cache:
  `libsqlite3-sys-0.35.0/sqlcipher/sqlite3.c -> SQLite 3.46.1 | #define CIPHER_VERSION_NUMBER 4.6.1`.
  A `legacy-creator` release binary built from that exact source created
  `/tmp/legacy-fixtures/a/fixture.db` and seeded a fresh encrypted database
  (owner provisioned, draft saved, two catalogue items, one cash invoice at 5% tax,
  inventory receipts acknowledged).
- **Fixture B (SQLCipher 4.19 engine).** `git archive` of the remediated source at `06a9431`,
  `rusqlite = 0.41` pinned, lockfile regenerated by Cargo → libsqlite3-sys 0.39.x,
  `sqlcipher-src =419.0.6` (`sqlcipher-4.19.0-sqlite-3.53.4-libtomcrypt-1.18.2`); built and run
  the same creator against `/tmp/legacy-fixtures/b/fixture.db`.

Battery (ephemeral CI-only `__legacy_battery` module; never committed; injected into
`packages/local-store/src/lib.rs` at CI time) — run `46241943023`, job `legacy-fixture`
(job id `141280487328`), with fixtures on disk:

- `cargo test --locked … __legacy_battery -- --list` listed exactly 2 tests:
  `legacy_sqlcipher_419_fixture_battery`, `legacy_sqlcipher_461_fixture_battery`.
- **`test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 213 filtered out; finished in 13.92s`**
  (annotation `battery-result:` in run 46241943023).

Per-check results against the remediated engine (SQLCipher 4.20.0):

| # | Check | Fixture A 4.6.1 | Fixture B 4.19.0 |
|---|---|---|---|
| 1 | Open fixture; `PRAGMA cipher_version` non-empty | PASS — `4.20.0 community` | PASS — `4.20.0 community` |
| 2 | Read draft/history/products/invoice as seeded (draft revision=1 "Legacy Fixture Bakery"; saved copies 1; products 2, `BREAD-WHT-001` `stock_milli=23000`; invoice `total_paise=9450`, tender Cash, tax 500bp) | PASS | PASS |
| 3 | Write + commit (`BATT-TEST-001`, id `battery-write-0001`) | PASS | PASS |
| 4 | `PRAGMA wal_checkpoint(TRUNCATE)` | PASS — `busy=0 log_frames=0 checkpointed=0` | PASS — same transcript |
| 5 | Encrypted backup export (`.sorniobackup`, 471 040 B each) | PASS | PASS |
| 6 | Backup digest verified by `preview_backup` (file_sha256 matches export) | PASS | PASS |
| 7 | Restore: post-backup doomed row (`DOOMED-001`) is absent afterwards; products 3 → 2; invoices stay 1; receipt + safety copy recorded | PASS | PASS |
| 8 | Reopen after checkpoint and after restore; `user_version` stays **12** (no migration triggered) | PASS | PASS |
| 9 | Wrong 64-hex key rejected (`Store::open` fails) | PASS | PASS |
| 10 | Corrupted page-1 copy rejected (byte 100 XOR 0x40) — fail-closed | PASS | PASS |
| — | Backup archive not openable with the DB key; raw fixture bytes: no `SQLite format 3\0` magic, no tenant plaintext | PASS | PASS |
| — | `journal_mode=wal`, `foreign_keys=ON`, `user_version=12` no-op migration | PASS | PASS |

Traceability:

- Workflow run `46241943023`, head `arena/ba287d8e-sornio` @ `06a943153d05b4048f05581a66794ee44a2e0076`
  (= `git rev-parse 06a9431^{commit}`), workflow path `.github/workflows/native-lockfile.yml`,
  event `push`, created 2026-11-29T08:18:04Z, conclusion success.
- Artifact `legacy-sqlcipher-evidence-06a943153d05b4048f05581a66794ee44a2e0076`
  (REST artifact id **15302188753**, 1 891 641 bytes, **expires 2027-02-27T08:18:04Z**) contains the
  fixture copies, `battery-461.txt`, `battery-419.txt`, backup archives, creator logs and
  export/restore logs. The artifact name embeds the exact tested commit.
- `::notice::battery-461.txt and battery-419.txt present`; per-line annotations show
  `battery-419.txt: open legacy DB … cipher_version=4.20.0 community`, the full transcript, etc.
  The full 4.6.1 transcript line-level detail is inside the artifact (annotations only carry a
  prefix; both report files were asserted present by the workflow before publish).

**Explicit limitation (unchanged):** no genuine pre-v12 **partial-migration** fixture exists.
Every historical build migrates to v12 on first open, and the current DDL is not idempotent by
design, so a rewound `user_version` would be synthetic. That case is **NOT tested** and must not
be claimed. Fresh-database migration correctness (v0 → v12) is covered by the repo's unit tests
and CI; nothing about it changed with the rusqlite bump.

## 8. Full test matrix

Legend: **P** passed · **F** failed · **S** skipped · **B** blocked by environment · **N** not executed

| Layer | Check | Where | Result |
|---|---|---|---|
| Merged tree | `npm ci` (433 pkgs) | local, `/tmp/canonical-rehearsal` | **P** |
| Merged tree | `npm run verify` (domain, native invoice 45/13, checkout, mobile 63, windows-foundation 81, **replication 148**) | local | **P** (exit 0) |
| Merged tree | `npm run lint` (eslint) | local | **P** — 0 problems |
| Merged tree | `npm run typecheck` | local | **P** |
| Merged tree | `npm run typecheck:native` | local | **P** |
| Merged tree | `npm run build` (Next) | local | **P** |
| Merged tree | `node scripts/verify-native-sqlite.mjs` | local | **P** — 10/10 |
| Merged tree | `cargo check --locked --all-targets` | local | **B** (no cargo) |
| Merged tree | `cargo test --locked` (Linux) | local | **B** (no cargo) |
| Merged tree | `cargo test --release` / MSVC Windows debug+release | local | **N** (Windows only; CI) |
| Merged tree | `cargo audit` (both lockfiles) | local | **B** (no cargo) — CI evidence §5 |
| Merged tree | PostgreSQL replication/RLS/least-privilege/publisher/reader acceptance | local | **B** (no PG server) |
| Merged tree | new integrated commit CI (any job) | GitHub | **N** — nothing pushed (§13) |
| Remediation branch | same stack, run `46241943023` (6 jobs) | CI | **P** all 6 |
| Canonical PR @ 5848b34 | mac/linux web checks, Real PostgreSQL concurrency, browser, local-windows | CI (PR rollup, re-verified 2026-11-29) | **P** |
| Canonical PR @ 5848b34 | **Dependency audit** | CI (PR rollup) | **F** — native `cargo audit` fails on RUSTSEC-2026-0592/-0594 and the compiled-SQLite floor fails on amalgamation 3.46.1; npm-audit steps 5–6 **P**. Expected to turn green on the integrated head (url 2.5.9 / cookie 0.18.3 / 3.54.1), **not yet demonstrated** |
| Canonical PR + bumps (bytes == merged tree) | PG fidelity: ingest races, RLS, least-privilege, Publisher 55, Reader 105, outbox export, TLS→PG, HTTPS acks, governance (106) | CI job `canonical-fidelity-linux`, run `46241943023` | **P** |
| Canonical PR + bumps | MSVC `cargo check --all-targets --locked` | CI job `canonical-windows-check`, run `46241943023` | **P** |
| Remediation | Windows MSVC release+debug `cargo test --all-targets --locked` | CI job `windows-local-tests`, run `46241943023` | **P** |
| Remediation | legacy fixture battery (§7) | CI job `legacy-fixture`, run `46241943023` | **P** |
| PR #204 | local-windows (windows-local.yml, base-filter = legacy branches/main only) | CI | attached to 5848b34 via dispatch; **will not auto re-fire** on the arena head — maintainer may dispatch it |
| Supabase Preview | — | CI | **S** (no secret/config; never verified) |

A green result on `354efaf` (remediation) alone is explicitly **not** treated as sufficient
here; the merged tree is byte-identical to the canonical+bump combination already exercised by
`canonical-fidelity-linux` and `canonical-windows-check` in run `46241943023`, but the
integrated commit has **no CI of its own yet**.

## 9. CI workflow and run IDs

| Run | Head SHA | Branch | Workflow | Conclusion |
|---|---|---|---|---|
| `46241943023` | `06a943153d05b4048f05581a66794ee44a2e0076` | `arena/ba287d8e-sornio` | `.github/workflows/native-lockfile.yml` (engineering, since deleted) | **success** |
| `46240995258` | `05d9408…` | same | same | failure (battery compile fixed in 06a9431) |
| `46240373660` | `2494441…` | same | same | failure (battery never compiled; assert added) |
| `46234922107` (Stage 1) | `13f15dc…` | same | same | success (advisory bump stage) |
| PR #204 rollup @ `5848b34` | — | `arena/7a055bf0-sornio` | `ci.yml` (+ dispatched `windows-local.yml`) | all **P** except **Dependency audit F** |
| PR #203 rollup @ `a3c8b18` | — | `arena/475a4866-sornio` | `ci.yml` | all **P** except **Dependency audit F** (same root cause) |

Job IDs (run 46241943023): legacy-fixture `141280487328`, windows-local-tests `141280487518`,
canonical-windows-check `141280487549`, canonical-fidelity-linux `141280487556`,
resolve `141280487557`, bump-advisories `141280487616`.

Artifact: `legacy-sqlcipher-evidence-06a943153d05b4048f05581a66794ee44a2e0076`, REST id
**15302188753**, 1 891 641 B, expires 2027-02-27. Evidence branch `ci/native-lockfile-06a9431`
@ `f388042…` carries the two audit JSONs (0/0 vulnerabilities). No artifacts or evidence
branches were deleted.

## 10. PR #204 — state and resulting head

- **Unchanged**: state `OPEN`, `isDraft: true`, base `main`, head branch
  `arena/7a055bf0-sornio` @ `5848b348703d59c35bfcb06848d20053c4c350b6`, mergeable,
  mergeStateStatus `UNSTABLE` (sole red check: Dependency audit — the advisories this task
  eliminates).
- **Resulting head after maintainer-authorized integration**: the merge commit produced on
  push; rehearsal tree `2b7ae63fc658660d8a7ccc031d24303cb10e1a39` is the exact verified content.
- Integration was **NOT pushed** by this task (§13).

## 11. PR #203 — state, confirming it remains untouched

- **Unchanged**: state `OPEN`, `isDraft: true`, base `main`, head `arena/475a4866-sornio` @
  `a3c8b18f2b8c304f5e57a880d65582e4a580f44a`, mergeable. Its checks mirror PR #204
  (Dependency audit **F** from the same two advisories). It is strictly contained in PR #204
  (`merge-base(203, 204) = a3c8b18`). Not closed, not edited, not marked ready.

## 12. Remaining caveats and release blockers

1. **No CI exists for the integrated commit.** Every post-push claim must come from the new
   head's checks (ci.yml auto-fires on PR synchronize: Lint/types/build, Real PostgreSQL
   concurrency, browser, Dependency audit). `windows-local.yml` will NOT auto-fire (base filter
   = legacy branches); dispatch manually if wanted (`gh workflow run windows-local.yml --ref
   arena/7a055bf0-sornio`).
2. Dependency audit expected green after integration — **must be observed, not presumed**.
   If it fails, triage: genuine regression vs stale assertion vs infrastructure vs
   pre-existing unrelated issue. Do not edit thresholds or audit config to force green.
3. `Supabase Preview` — skipped (no secret); never verified.
4. Physical Windows POS hardware acceptance, Authenticode signing/notarization, release
   engineering — outstanding, out of scope, not claimed here.
5. Pre-v12-partial legacy fixture gap (§7) — NOT tested, by construction.
6. Local Rust toolchain absent — Rust checks above rest on CI, not on this workspace.
7. Raw CI logs are unreachable via log API (HTTP EOF recurrences); pass/fail is taken from job
   conclusions + check-runs annotations + published audit JSON, not from unverified log lines.
8. The two `ci/native-lockfile-*` evidence branches and stale annotations remain on origin by
   instruction (never deleted).
9. `npm audit` (build tooling) green at last check; only Rust advisories were in remediation
   scope; the PR's npm-audit steps were already green.
10. MSVC exit-101 flake in run `46194911533` never reproduced (3 consecutive green runs).

## 13. Exact authorization boundary encountered

The tasking forbids remote PR-branch mutation without **explicit** maintainer authorization
and explicitly warns that access to a Git remote is not authorization. The tasking contains an
explicit authorization procedure but **no affirmative authorization to push**. An OAuth token
with admin scope on the repository was present (`gh api user` → `uddieee33-blip`,
permissions admin/maintain/push = true). **Authorization was therefore not established; the push
was not executed.** Stopping here is the instructed behavior.

What remains is a single maintainer action. Recommended commands (reproduce the rehearsal
exactly, in a clean clone — the rehearsed commit `2b7ae63` exists only in this workspace and
is not on any remote):

```bash
git fetch origin
git checkout arena/7a055bf0-sornio
# or, equivalently, in a throwaway worktree:
#   git worktree add /tmp/pr204-integration origin/arena/7a055bf0-sornio && cd /tmp/pr204-integration
git merge --no-ff origin/arena/ba287d8e-sornio
# Expected conflict (add/add): scripts/verify-native-sqlite.mjs — content is byte-identical
# (blob 355100230d32f6a6b0a05c39b78ad6ccd287353c); only the executable bit differs.
# Resolution: keep the byte-identical content; keep mode 100644 (canonical's committed mode,
# repo convention for scripts/*.mjs). Nothing else conflicts.
git status   # expect: clean
git push origin arena/7a055bf0-sornio
```

Before pushing, re-verify remote refs have not moved since this rehearsal
(`origin/arena/7a055bf0-sornio` must still be `5848b34f…`-class value
`5848b348703d59c35bfcb06848d20053c4c350b6`, `origin/arena/ba287d8e-sornio` must still be
`354efafd2503f8cf20d45ca7f3a186d3d9d0d28b`, `origin/main` unchanged at `1cc5c79…`).
If any has moved: stop; do not overwrite; re-rehearse from the actual graph.
After the push: confirm PR #204 head and draft/open state, PR #203 untouched, base
unchanged; then watch the synchronize-triggered CI (§8, §12-1) and require the Dependency
audit to flip green before any further step.

## 14. Final verdict

**C — READY FOR MAINTAINER PUSH.**

- Ancestry verified from real refs; clean, conflict-free-beyond-a-mode-bit merge rehearsed;
  integrated tree passes every locally executable gate (`npm run verify` incl. 148 replication
  checks, lint, typechecks, build, native-SQLite diagnostic 10/10).
- Security remediation verified in the integrated tree: `url 2.5.9`, `cookie 0.18.3`,
  `form_urlencoded 1.2.3`, rusqlite 0.42 / libsqlite3-sys 0.40.0 / sqlcipher-src 420.0.0,
  compiled SQLite 3.54.1 ≥ 3.54.0, both lockfiles byte-identical to the CI-audited remediation
  graph (0/0 vulnerabilities), no advisory suppression anywhere.
- Legacy SQLCipher compatibility is genuinely evidenced (4.6.1 and 4.19.0 fixtures, battery
  2/2 passed, run 46241943023, artifact 15302188753).
- Remote mutation **not** performed: explicit maintainer authorization was not established, by
  design of this tasking. PR #204 remains OPEN/DRAFT at `5848b34`; PR #203 untouched; `main`
  untouched; no release, no deployment, no merge of any PR.
- The moment the maintainer runs the §13 commands and the post-push CI reports green
  (Dependency audit in particular), verdict advances to A ("INTEGRATED — CI GREEN"); if the
  Dependency audit or any other check fails on the new head, verdict is B with each blocker
  named. Neither is claimed now.

Nothing in this report asserts release or production readiness.
