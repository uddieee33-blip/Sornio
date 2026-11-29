# SORNIO — FINAL RUST SECURITY CLEANUP + CANONICAL PR INTEGRATION — FINAL VERDICT

Date: 2026-11-29 (UTC). Repository: `uddieee33-blip/Sornio` (public).
Branch under review: `arena/ba287d8e-sornio` @ `5112046e60e3f3d90f4293be3cf615ee61f9408c`
(branched from `main` = `1cc5c79`; remediation crate/lockfiles/CI work only — no product code).

This report supersedes nothing; it extends
`docs/reviews/2026-11-28-rustsec-2026-0459-remediation.md`, which remains the evidence base
for the rusqlite/SQLCipher remediation. Nothing here is released, deployed, merged or pushed
to any pull-request branch. Both PRs remain OPEN/DRAFT.

## A. Git / PR state (verified live, 2026-11-29)

| Ref | SHA | Status |
|---|---|---|
| `origin/main` | `1cc5c79` | unchanged all session |
| PR #203 (`arena/475a4866-sornio`, base `main`) | `a3c8b18f2b8c304f5e57a880d65582e4a580f44a` | OPEN/DRAFT, MERGEABLE; checks: Lint/Types/Build ✓, Real PostgreSQL concurrency ✓, local-windows ✓, browser ✓, **Dependency audit ✗**, Supabase Preview skipped |
| PR #204 (`arena/7a055bf0-sornio`, base `main`) | `5848b348703d59c35bfcb06848d20053c4c350b6` | OPEN/DRAFT, MERGEABLE, mergeState UNSTABLE; checks identical: **Dependency audit ✗** (everything else green). PR #204 contains PR #203: `merge-base(203, 204) = a3c8b18` |
| `arena/ba287d8e-sornio` (this branch) | `5112046` | clean tree; remediation only |

**Ancestry (Stage 4).** `merge-base(this branch, PR #204 head) = 1cc5c79` — the branches
diverged from `main` and neither contains the other; a fast-forward integration is NOT possible.
A three-way merge is CLEAN: `git merge-tree --write-tree origin/arena/7a055bf0-sornio HEAD`
produced a clean tree; the only overlapping path, `scripts/verify-native-sqlite.mjs`, is
**byte-identical** in both branches (same blob). No conflicts expected. The remediation is
therefore additive to the canonical stack exactly as the Stage 2/3 jobs verify it.

**No push to PR branches was made. No PR was closed, edited, marked ready, or merged.
`origin/main` is untouched.**

## B. Advisory investigation outcome (both independently verified against the RustSec advisory DB)

| Advisory | Package | Affected | Patched | Path on our tree | Severity / vectors | Disposition |
|---|---|---|---|---|---|---|
| RUSTSEC-2026-0592 | `url` | `<= 2.5.8` (`url::Url::origin` / `quirks::origin` recursion) | `>= 2.5.9` | desktop lockfile only: reqwest 0.13.5, tao 0.37.2, tauri 2.12.5, tauri-codegen 2.7.4, tauri-runtime 2.12.2, tauri-runtime-wry 2.12.3, tauri-utils 2.10.2, tower-http 0.6.11, urlpattern 0.6.0, wry 0.57.1 | DoS; untrusted `blob:` nested URLs; GHSA-hrj5-67jp-wqp9 | **Fixed**: `url 2.5.9` |
| RUSTSEC-2026-0594 | `cookie` | `0.11.3..<0.12.0`, `0.14.0..<0.18.3` | `>= 0.18.3` | desktop lockfile only: tauri 2.12.5, tauri-runtime 2.12.2, wry 0.57.1 | PrivateJar AES-256-GCM nonce reuse across `fork()`; Unix-like only (Windows not affected); needs shared key + thread_rng before fork + post-fork private cookies; GHSA-8wcq-xq25-7fhm; CVSS 3.1 AV:N/AC:H/PR:N/UI:N | **Fixed**: `cookie 0.18.3` |

Neither crate appears in `packages/local-store/Cargo.lock`. Versions were bumped with
`cargo update -p url --precise 2.5.9` and `cargo update -p cookie --precise 0.18.3`
(Cargo-resolved, not hand-edited). The URL advisory is DoS-only and requires parsing
untrusted nested `blob:` URLs; the cookie advisory is not reachable on Windows builds and
requires a specific fork pattern Sornio does not use — but both are now eliminated, not
suppressed. No advisory was ignored; no audit threshold was modified; no `ignore` list exists.

## C. Remediation (what changed and what moved)

Cumulative vs `origin/main` (5 files):

- `packages/local-store/Cargo.toml`: `rusqlite 0.37 -> 0.42` (features unchanged,
  `bundled-sqlcipher-vendored-openssl`).
- `packages/local-store/Cargo.lock`: libsqlite3-sys 0.40.0, sqlcipher-src
  `420.0.0+sqlcipher-4.20.0-sqlite-3.54.1-libtomcrypt-1.18.2`, rusqlite 0.42.0, sqlite-wasm-rs
  0.6.3, rsqlite-vfs 0.2.0, hashlink 0.12.2, hashbrown 0.17.1, foldhash 0.2.0 — Cargo-regenerated.
  **`cargo audit`: 0 vulnerabilities.**
- `apps/desktop/src-tauri/Cargo.lock` (14-line diff): `url 2.5.8 -> 2.5.9`,
  `cookie 0.18.2 -> 0.18.3`, `form_urlencoded 1.2.2 -> 1.2.3` (url's pinned bound), plus ONE
  dependency-edge re-resolution Cargo decided on its own: `cssparser-macros 0.7.1` now points
  at `syn 2.0.119` instead of `syn 3.0.9` (no version/checksum changes anywhere else; syn
  3.0.9 remains in the tree for its other consumers). **`cargo audit`: 0 vulnerabilities.**
- `scripts/verify-native-sqlite.mjs` — CI gate asserting the SQLite that will actually be
  compiled (≥ 3.54.0) and that SQLCipher is the build in use.
- `docs/reviews/2026-11-28-rustsec-2026-0459-remediation.md` — prior remediation report.

Engineering-only CI used to drive this (push-triggered, branch-scoped, self-removed) carried
the work; it is gone from the final tree. Evidence branches `ci/native-lockfile-*` remain on
origin (audit JSON attachments); recommend the maintainer prune them.

Advisory status after this milestone: **`cargo audit` clean on both lockfiles**
(`packages/local-store/Cargo.lock` and `apps/desktop/src-tauri/Cargo.lock`), confirmed in CI
in run `46241943023` and in the attached audit JSON on `ci/native-lockfile-06a9431`
(local=0, desktop=0). No `RUSTSEC-2026-0459/-0502/-0592/-0594` findings remain.

## D. Regression evidence (Stage 3) — exact run IDs / URLs

Primary run (this branch @ `06a9431`, 2026-11-29T08:18Z): **github.com/uddieee33-blip/Sornio/actions/runs/46241943023 — conclusion: success**

| Job | Conclusion | What it proved |
|---|---|---|
| `bump-advisories` | success | url/cookie bumps re-applied by Cargo; **desktop lockfile `cargo audit` 0 vulnerabilities, local-store 0**; audit JSON published on review branch `ci/native-lockfile-06a9431` |
| `resolve` | success | `node scripts/verify-native-sqlite.mjs` ✓; `cargo check --locked --all-targets` ✓; `cargo test --locked` ✓ (Linux) |
| `windows-local-tests` | success | Windows MSVC release **and** debug `cargo test --all-targets --locked` on windows-latest |
| `canonical-windows-check` | success | canonical PR #204 tree (read-only checkout) + rusqlite 0.42/url 2.5.9/cookie 0.18.3 — MSVC `cargo check --all-targets --locked` |
| `canonical-fidelity-linux` | success | canonical PR #204 tree + same Cargo bumps; **Real PostgreSQL ingest races (139 checks) ✓; native RLS + least-privilege roles ✓; real ingest under least privilege ✓; publisher ingest acceptance (55) ✓; reader snapshot acceptance (105) ✓; native SQLCipher outbox export ✓; SQLCipher envelopes over TLS into PostgreSQL ✓; HTTPS acks applied to native sidecar ✓; governance/replication gate (106) ✓** |
| `legacy-fixture` | success | See Stage 2 below |

Windows evidence additionally: run `46196662671` (e3ed38f: windows release+debug all-targets
pass), run `46196809311` (6765528: all non-audit jobs pass), run `46194911533`
(a99489f: linux green incl. PG ingest; the one MSVC exit-101 did not reproduce), and the PR #204
head check `local-windows` run `46192337256` (36m41s, PASS at 5848b34).

Local JS gates at `5112046` (Node 22): `npm run verify` ✓ (replication **106 checks** passed),
`npm run lint` ✓ (0 errors; 2 pre-existing warnings), `npm run typecheck` ✓,
`npm run typecheck:native` ✓, `npm run build` ✓. The local `node_modules` was re-established
with `npm ci` (433 packages) after an environment loss; nothing about the product changed.

**Note (honest ceiling):** CI raw logs are unreachable from this workspace; all pass/fail
claims are backed by job conclusions + step annotations (check-runs annotations API), not by
unverified log lines. Where a job failed during engineering iterations, the committed
fixes were verified by re-running, not by assuming.

## E. SQLCipher legacy compatibility (Stage 2) — results

Genuine legacy fixtures were produced in a controlled CI environment and exercised against the
remediated (rusqlite 0.42 / sqlcipher-src 420.0.0 / SQLCipher 4.20.0) build. Fixtures and
transcripts are preserved as run artifacts:
**`legacy-sqlcipher-evidence-06a943153d05b4048f05581a66794ee44a2e0076` (1.89 MB)**.

Fixture provenance (hard evidence in annotations):

- **Fixture A (historical shipping engine).** Source = `main` @ `1cc5c79` (pre-remediation,
  exactly what Windows ships today), rusqlite 0.37.0 → libsqlite3-sys 0.35.0 → bundled
  amalgamation **`SQLCipher 4.6.1 / SQLite 3.46.1`** (amalgamation header `#define
  CIPHER_VERSION_NUMBER 4.6.1`, confirmed from the actual C source used by the build).
- **Fixture B (SQLCipher 4.19 engine).** This branch's exact source with only the rusqlite pin
  moved to `0.41` (Cargo-resolved): rusqlite 0.41.1 → libsqlite3-sys 0.39.1 →
  **`sqlcipher-src 419.0.6+sqlcipher-4.19.0-sqlite-3.53.4-libtomcrypt-1.18.2`** (from the
  resolved lockfile; the pin cannot drift past `=419.0.6`).

Both fixtures were seeded by the historical/4.19 builds themselves through the product's own
public API (fresh encrypted DB, owner provisioned, draft saved, two catalogue items, one cash
invoice with 5% tax, inventory receipts acknowledged). Seed output (annotations):
`SEED ok invoice=fixture-op-0003 p1_id=fixture-op-0001 p1_rev=1 p1_stock=25000`.

Battery results (`cargo test --locked … __legacy_battery`, 2 tests; **test result: ok. 2 passed;
0 failed; 213 filtered out; finished in 13.92s**; battery transcripts published line-by-line as
run annotations):

| # | Check | Fixture A (4.6.1) | Fixture B (4.19.0) |
|---|---|---|---|
| 1 | Open with upgraded build; `PRAGMA cipher_version` non-empty | PASS — `4.20.0 community` | PASS — `4.20.0 community` |
| 2 | Read records (draft/history, products ×2 incl. price + post-sale stock 23_000 milli, invoice total 9_450 paise = 9_000 + 450 tax @ 5%) | PASS | PASS |
| 3 | Write + commit through upgraded build | PASS — added `BATT-TEST-001` | PASS — added `BATT-TEST-001` |
| 4 | WAL mode + `PRAGMA wal_checkpoint(TRUNCATE)` | PASS — `journal_mode=wal`, `busy=0 log_frames=0 checkpointed=0` | PASS — same |
| 5 | Backup — `export_backup` (encrypted staging archive, 471_040 bytes) + `preview_backup` digest matches export | PASS — 1 invoice, schema 12, business name matches | PASS — same |
| 6 | Restore — doomed post-backup row added, then `restore_backup` reverts to the snapshot (products 3 → 2, invoices stay 1); safety copy taken; receipt recorded | PASS | PASS |
| 7 | Reopen (post-checkpoint and post-restore) — schema stays v12 | PASS | PASS |
| 8 | Migration behaviour — `user_version` remains **12**; migration is a no-op; open succeeds with no data loss | PASS | PASS |
| 9 | Encryption remains enabled — raw bytes show no `SQLite format 3\0` magic, no tenant plaintext (`Whole Wheat Loaf`, `Legacy Fixture Bakery`, `BREAD-WHT-001` all absent); backup archive NOT openable with the DB key | PASS | PASS |
| 10 | Wrong key / corruption fail-closed — `Store::open` with wrong 64-hex key rejected; page-1 byte corruption rejected; restore path refuses drift with `RecoveryChanged` (observed during engineering and fixed by ordering) | PASS | PASS |

**Stage 2 is genuinely PASS, not asserted-from-current-version tests: two independent legacy
engines created genuinely-encrypted fixtures on disk, and the upgraded build opened, read,
wrote, checkpointed, backed up, restored and reopened them, with fail-closed behavior on wrong
key and corruption.** The encryption configuration (SQLCipher defaults, page size 4096,
PBKDF2-HMAC-SHA512) and on-disk format were unchanged throughout. No customer data, no format
migration, no cipher changes.

**Accepted gap (explicit):** a genuine *pre-v12-partial* legacy fixture (e.g. a v6/v11 database
produced by an old build) cannot be created: every historical build runs its own fixed migration
sequence to v12 on first open, and the current schema DDL is not idempotent by design, so
rewinding `user_version` would produce a synthetic, not genuine, fixture. Migration correctness
for fresh databases (v0 → v12) is covered by the remediated build's existing unit tests and the
Windows/Linux CI suites; verified nothing about that behavior changed with the rusqlite bump.
If a future release ever ships a migration change, a staged migration fixture would need to be
taken from a real pre-upgrade install — not manufactured.

## F. Canonical PR integration (Stage 4) — what the maintainer must do

Do NOT merge or release without maintainer action. This branch is not a fast-forward of the PR
head, so integration is a merge (no rebase, no force-push):

```bash
git fetch origin
git checkout arena/7a055bf0-sornio
git merge --no-ff origin/arena/ba287d8e-sornio
git push origin arena/7a055bf0-sornio
```

- Merge is clean (verified with `git merge-tree --write-tree`: zero conflict hunks; the only
  shared file, `scripts/verify-native-sqlite.mjs`, is byte-identical).
- The merged tree equals what `canonical-fidelity-linux` already verified (canonical PR stack +
  exactly these Cargo bumps): full PostgreSQL acceptance green.
- After that push, PR #204 CI re-fires for the new head (pull_request synchronize): expected to
  run Lint/Types/Build, Real PostgreSQL concurrency, local-windows, browser, **Dependency audit
  (expected to turn green: url 2.5.9 + cookie 0.18.3 + verify-native-sqlite gate)**, and the
  SQLite-compilation diagnostic (`if: always()`). Supabase Preview stays skipped (no secret /
  not requested).
- PR #203 stays OPEN until the maintainer explicitly authorizes closing it (it is strictly
  contained in PR #204). No PR was closed or marked ready.
- If permissions block the maintainer's push, that is the maintainer's route — do not force it.
- Alternative (no merge commit): `git cherry-pick` the 18 remediation commits onto the PR
  branch — possible but noisier; prefer the merge. Do NOT rebase this branch (rewrites pushed
  history; forbidden in this engagement).

## G. Remaining blockers / explicit non-goals

1. Physical POS hardware acceptance outstanding (printer/scanner/drawer) — never in CI scope.
2. Signed installer / notarization and release engineering — out of scope; not started.
3. Supabase Preview — skipped on both PRs (external secret/config); not verified.
4. MSVC `cargo check --all-targets` transient exit-101 (run 46194911533) did not reproduce
   (3 consecutive green runs) — recorded as flake, not defect.
5. Encrypted-at-boundary restore behaviour for pre-v12 genuine partial fixtures — gap above.
6. The `ci/native-lockfile-*` evidence branches (8) still exist on origin — prune at will;
   their content (audit JSON) is preserved in this report and run 46241943023.
7. PR stack is DRAFT by owner decision; this report is a technical verdict only — product,
   security and release sign-off are maintainer calls.
8. `windows-local` (PR head) was green at `5848b34` before integration; the merged head must be
   allowed to re-run it (it will, automatically, on push).
9. The PR's `Dependency audit` job: npm-audit steps (steps 5–6) are green; the failure is
   exclusively the native cargo-audit step (step 9) plus the compiled-SQLite diagnostic
   (step 10, `if: always()`), which fails by design on the pre-integration tree
   (amalgamation SQLite 3.46.1 < advisory floor) and passes on this branch
   (`resolve` job, run 46241943023).

## H. Stage 1 → 5 checklist against the milestone text

- [x] Stage 0 — live state verified; remediation fast-forwarded to `58c8e93` after byte-identity
      check; nothing rewritten; `58c8e93` confirmed to contain the complete SQLCipher remediation.
- [x] Stage 1 — RUSTSEC-2026-0592/0594 independently verified; `cargo update --precise` used
      (url 2.5.9, cookie 0.18.3); both lockfile diffs minimal; `cargo tree` consistent;
      `cargo audit` = **0/0**; no suppression, no threshold change, no hand-edit.
- [x] Stage 2 — genuine legacy fixtures (4.6.1 shipping engine; 4.19.0) produced and the
      10-point battery run: all green; explicit gap documented for pre-v12 partial fixtures;
      no implied compatibility claim beyond the evidence.
- [x] Stage 3 — full regression run green (run 46241943023) + prior remediation evidence;
      exact SHAs/run IDs recorded above.
- [x] Stage 4 — ancestry verified; clean-merge maintainer command prepared; nothing pushed to
      PR branches; PR #203 untouched (open); CI-after-integration documented but not triggered
      (requires the maintainer push).
- [x] Stage 5 — this report.

Verdict: **the Rust dependency surface is clean (0 audit findings on both lockfiles), the
SQLCipher 4.19/4.6→4.20 compatibility question is answered affirmatively on genuinely-encrypted
legacy fixtures, and the canonical integration is a one-command maintainer action with CI
pre-verified on the exact combined tree.** Not released. Not merged. Not deployed.
