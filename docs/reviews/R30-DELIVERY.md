# R30 — Delivery record

Branch: `arena/da6fda89-sornio`, cut from `main` @ `6f65549`, tracking
`origin/arena/da6fda89-sornio`.
Round base on this branch: `47c8906` (R29 head, identical tree to
`arena/11e110cf-sornio` / draft PR #231).
Commits in this round: `c32faed`, `cd1dc36`, `8914b95`, `acc0851`, `f870891`,
plus the documentation commit that adds this record and `docs/security/`.

R30 is a **remediation and documentation round**. It closes defects the R29
record only partially named, and it is the first round that writes a security
dossier. No new product surface, no schema migration, no installer change.

## 1. Continuity with R29

R30 starts from the R29 record and does not re-litigate it:

- `docs/reviews/R29-SKILLS.md` — the five installed skills and what each
  changed. R30 adds no skill and changes no skill output; nothing under `src/`
  imports `.claude/skills/`.
- `docs/reviews/R29-DELIVERY.md` §8.4 — residual workflow-trigger gaps. R30
  does not change workflow **triggers**; it pins every action reference (F-07)
  and adds the mobile dependency audit (F-08). The §8.4 table still applies.
- `docs/reviews/R29-DELIVERY.md` §8.5 — the proposed integration sequence
  (#225 → #226 → #228 → #229 → #230 → #231, closing with #231). R30 continues
  that sequence: it is stacked on the R29 tip and stays off `main`.
- `docs/reviews/R29-DELIVERY.md` §11 — the eleven outstanding gates. R30
  keeps all eleven open and does not claim any of them (§5 below re-states
  the ones R30 touched or re-confirmed).

## 2. What changed, by finding

Every item maps to an entry in `docs/security/findings-register.md`.

| ID | Change | Commit |
| --- | --- | --- |
| F-01 | Schema verifier: comment-aware statement split, `include_str!` resolution; GST now replays in full (10 tables, 373 statements, 221 checks) | `c32faed` |
| F-02 | `recovery-v25-schema.json` fixture + `version == 25` branch + `legacy_v25` restore test; `gst-schema.sql` stamps `user_version = 27` | `c32faed` |
| F-03 | Canonical date validation in `gst_report`, `gst_export_rows`, `days_past_due`; redundant length check dropped; three new tests | `c32faed` |
| F-04 | Five stale `test-*.py` derive cutoffs from `MODULE_VERSION`; `verify-purchasing-protocol.py` reads the ceiling from `lib.rs` | `c32faed` |
| F-05 | `setJwtClaimsLocal` binds `$1`; `verify-replication` guards the parameterised form (165 checks) | `cd1dc36` |
| F-06 | Appearance cookie rewritten through `CookieTransport` from `transportForRequest` in `app/layout.tsx` | `cd1dc36` |
| F-07 | 38 `uses:` references across 7 workflows pinned to commit SHAs | `8914b95` |
| F-08 | Mobile lockfile refreshed; mobile audit added to `ci.yml`; dependabot covers desktop, mobile and both Cargo crates | `8914b95`, `f870891` |
| F-09 | Visible brand → Sornio (README, release-gate title, rollout doc, `.well-known/security.txt`); identifiers kept | `acc0851` |
| F-10 | Stale counts (38 gates, 53 invariants) and SameSite prose corrected | `acc0851` |
| F-11 | Rollback table lists checked (no duplicates, GST tables already present): no change | — |
| F-12 | `docs/security/` dossier written | documentation commit |

## 3. Verification run in this round

All commands run in the R30 sandbox (Linux, Node 22.22.3, Python 3.11.2, no
Rust toolchain — see §6), on the branch tip after the last code commit:

| Suite | Result |
| --- | --- |
| `npm run verify` (38-gate chain) | ✅ exit 0; ends `verify-replication: 165 checks passed` |
| `npm run verify:security` | ✅ `53 invariants hold.` |
| `npm run verify:local-schema` | ✅ `all 221 schema checks passed` (was 214; the 7 extra are the GST append-only guards) |
| `python3 scripts/verify-purchasing-protocol.py` | ✅ `64 checks, 0 failed` (was 1 failure on the frozen v24 string) |
| `node scripts/verify-replication.mjs` | ✅ 165 checks (was 164) |
| `node scripts/verify-windows-release.mjs` | ✅ 47 checks |
| `node scripts/verify-desktop-i18n.mjs` | ✅ 17 checks |
| `node scripts/verify-desktop-copy-contract.mjs` | ✅ 482 / 152 / 27,178 templates |
| `node scripts/verify-render.mjs` | ✅ 18 invariants (inside the chain) |
| `node scripts/verify-appearance.mjs` | ✅ 76 contrast checks |
| `node scripts/verify-auth.mjs`, `verify-pwa.mjs`, `verify-billing.mjs` | ✅ (inside the chain) |
| `python3 scripts/test-*.py` (all 16) | ✅ 16 PASS (was 11 PASS / 5 stale) |
| `npm run typecheck` | ✅ no type errors (tsc 6.0.3); `typecheck:native` ✅ (tsgo 7.0.2) |
| `npm run lint` | ✅ 0 errors, 9 pre-existing warnings |
| `npm run verify:cargo-lock`, `verify:simulator-choice` | ✅ |
| `npm run verify:ios-bundle`, `verify:uitest-target`, `verify:replication-native-https` | ⚠️ fail closed for environmental reasons (no `apps/mobile/node_modules`; no `DATABASE_URL`) — unchanged by R30 (F-15) |
| `npm audit --audit-level=high` (root, desktop) | ✅ clean |
| `npm audit --prefix apps/mobile --package-lock-only --audit-level=high` | ✅ exit 0 (0 high/critical); 22 moderate remain in the jest/minimatch dev chain |
| `rustfmt` round-trip (edition 2021) over the touched `.rs` files | ✅ byte-identical |

## 4. Workflow pin table (F-07)

Every entry was resolved through the GitHub API and confirmed to point at the
same commit the tag resolves to; annotated tags were dereferenced to the commit
SHA, not the tag object.

| Action | Tag | Pinned SHA |
| --- | --- | --- |
| `actions/checkout` | `v4` | `11d5960a326750d5838078e36cf38b85af677262` |
| `actions/setup-node` | `v4` | `49933ea5288caeca8642d1e84afbd3f7d6820020` |
| `actions/upload-artifact` | `v4` | `ea165f8d65b6e75b540449e92b4886f43607fa02` |
| `actions/upload-artifact` | `v7.0.2` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `actions/download-artifact` | `v8` | `9000827ccba6bdab643e8b6fd33ac0654aef8333` |
| `actions/cache` | `v4` | `0057852bfaa89a56745cba8c7296529d2fc39830` |
| `actions/setup-java` | `v6` | `d1374f8ac74474200d16ef8ecee22c7ae7a51880` |
| `android-actions/setup-android` | `v4` | `be39fa834029ff78f1a44aa3bb0819b8fc2bd8fd` |
| `actions/setup-python` | `v7` | `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` |
| `actions/setup-dotnet` | `v6` | `0f4a354dd5547a28c70b7853dbd95d5b67886e73` |
| `gradle/actions/setup-gradle` | `v6` | `e8fca55a592a1b6a1217db26eec54c8faaf5aceb` |

Left untouched on purpose: `ci.yml`'s pre-existing `checkout@3d3c42e5…# v7`
and `setup-node@949feb24…# v7` (already SHA-pinned), and the single local
reusable-workflow call `windows-local.yml:62` (`uses: ./.github/workflows/...`).
After this change no `uses:` line in `.github/workflows/` floats on a tag.

Files touched: `android-review.yml` (6), `mobile.yml` (23),
`r17-native-verify.yml` (1), `refresh-catalogues.yml` (3),
`repair-security-locales.yml` (2), `windows-desktop.yml` (6),
`windows-local.yml` (2) — 38 in total. `verify-windows-release` (47) and
`test-ci-logged-wrappers.py` (49 injection cases) still pass.

## 5. Gates R30 did **not** move

Straight from `R29-DELIVERY.md` §11; R30 neither closes nor re-scopes them:

1. Physical iPad / Safari — still unverified; the review environment is an
   emulation and no WebKit runtime exists here.
2. 125% / 150% Windows display scaling — still needs an interactive logon.
3. Printer / scanner / cash drawer — still no hardware.
4. Durable protected hosting — unchanged; no project or deployment created.
5. Commercial distribution / signing — not authorised.
6. Installer long-term preservation — 7-day artifact retention only.
7. Workflow trigger gaps — `R29-DELIVERY.md` §8.4 unchanged; R30 changed only
   action pins and the dependency job, not triggers.
8. No human usability study.
9. Full finance-report gallery on installed Windows.
10. Installed-Windows resolution/scaling sweep.
11. Installed-Windows expenses UI.

## 6. Honest limits of this round

- **No Rust compile in the R30 sandbox.** The environment has no `cargo` or
  `rustc`, so the edits to `gst.rs`, `purchasing.rs`, `recovery.rs` and the two
  test modules were **not** compiled or executed here. They were checked by a
  rustfmt parser round-trip (edition 2021, byte-identical) and by the Python
  schema replay that exercises the same SQL. The first real compile is the CI
  native jobs (`windows-local.yml`: `cargo test --all-targets --release
  --locked`; Linux CI runs the crate tests as well). If anything fails to
  compile it will fail there, and the `legacy_v25_*` test and the two new
  date tests are the ones to watch.
- **Moderate mobile advisories remain.** 22 moderate entries in the
  jest/minimatch dev-tool chain; `npm audit fix --force` would downgrade expo
  and was not used. No high or critical advisory remains.
- **Pin freshness is manual.** Nothing stops the next workflow edit from
  typing `@v4` again (F-13).
- **The dossier is an internal audit**, not a third-party assessment (§7).
- **The sandbox reset mid-round.** The R30 working tree was re-cloned mid-round
  and the unpushed commits were lost and re-applied (F-16). Since then the
  branch has been pushed to `origin/arena/da6fda89-sornio` commit by commit;
  the commit hashes quoted throughout this record are the hashes now on
  origin.

## 7. What `docs/security/` is and is not

New in R30:

- `docs/security/README.md` — index and how to re-run each gate.
- `docs/security/threat-model.md` — assets, adversaries, boundaries, and an
  explicit "not in the threat model" list.
- `docs/security/posture.md` — control → source → gate table, with the gaps in
  gate coverage stated.
- `docs/security/findings-register.md` — F-01 … F-16 with evidence.

It is **not** a certification, not a penetration test, not a compliance
statement. Every claim in it names a file or a command; where a claim cannot be
proved from the tree, the dossier says so.

## 8. Integration

- Branch: `origin/arena/da6fda89-sornio` → draft PR against `main`, or extend
  the existing stack (#231 is `arena/11e110cf-sornio` → `codex/r28-4-8-qualification`).
- No merge to `main` is proposed or performed from this round.
- Do not rewrite R24–R29 reports; this record is additive.
