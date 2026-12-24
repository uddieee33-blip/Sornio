# Security posture — controls and the gates that pin them

> Historical baseline from before R31.5. The old provider paths and commands below are no longer active; use [the Neon staging guide](../../neon/README.md) for current hosted setup. Native security requirements remain applicable.

One row per control. "Pinned by" names the check that fails if the control
regresses; "Source" is where the control lives. A row without a gate is marked
as a design judgement rather than a verified property.

## Web console and edge

| Control | Source | Pinned by |
| --- | --- | --- |
| Strict CSP: no `'unsafe-inline'`/`'unsafe-eval'` in `script-src`, per-request nonce + `'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `script-src-attr 'none'` | `lib/security/policy.json`, `lib/security/headers.ts`, `proxy.ts`, `next.config.js` | `verify:security` invariants 1–3, `inline event handlers are refused` |
| `require-trusted-types-for 'script'` paired with a build that can honour it (`npm run build --webpack`) and a host that runs that script | `policy.json`, `package.json scripts.build`, `vercel.json` | `verify:security` `Trusted Types are required`, `the build toolchain is one that honours Trusted Types`, `the deployment host builds with the same toolchain` |
| Host installs what CI installs (`npm ci`) on the Node version CI proves (`engines.node` ↔ `ci.yml node-version`) | `vercel.json`, `.github/workflows/ci.yml`, `package.json` | `verify:security` `the deployment host installs what CI installs`, `the deployment host runs the Node version CI proves` |
| No build-time nonce; `upgrade-insecure-requests` only in strict posture | `headers.ts` | `verify:security` |
| `SameSite`/`Secure`/`Partitioned` decided once per request; host checked before `x-forwarded-proto` | `lib/security/cookies.ts`, `lib/security/transport.ts`, `proxy.ts`, `lib/auth/cookie.ts`, `lib/security/session.ts`, `lib/plans/cookie.ts`, `lib/portals/master.ts`, `app/api/portal/route.ts` | `verify:security` §6b: `every cookie shape is decided from the request`, `the framed shape is Partitioned and Secure`, `the host decides HTTPS before the forwarded header does` |
| Appearance cookie (`dukaan.look`) rewritten client-side through the same transport | `lib/theme/appearance-provider.tsx`, `app/layout.tsx` | **R30** — code change, typecheck + lint; no dedicated invariant yet (design: unsigned, carries no authority) |
| Penalty box evaluated before the rate limiter; a bucket per mutating endpoint; reads budgeted above writes; prefetches budgeted apart from navigation; no strike earned by a read | `lib/security/rate-limit.ts`, `proxy.ts`, `policy.json` | `verify:security` §4–5 |
| Exactly one CSRF exemption (`/api/report`) | `proxy.ts` | `verify:security` §6 |
| Probe paths never shadow a real route | `policy.json` | `verify:security` §7 |
| Violation report endpoint stores nothing and bounds its body | `app/api/report/route.ts` | `verify:security` §report API |
| `security.txt` present at both paths, unexpired, with a `Contact:` field | `public/.well-known/security.txt`, `public/security.txt` | `verify:security` §8 (existence + expiry + contact; **not** brand — see findings) |
| No component answers a browser-only question during render; server HTML bytes preserved pre-hydration | `lib/security/posture.ts`, `components/security/security-score.tsx` | `verify:render` (18 invariants) |
| Auth gate kept ahead of portal and plan policies; public paths enumerated | `proxy.ts`, `lib/auth/routes.ts` | `verify:auth` |
| Plan/portal/Everything-On cookies: signed where they grant, unsigned only where they can merely hide | `lib/plans/cookie.ts`, `lib/portals/master.ts`, `lib/portals/*` | `verify:billing`, `verify:auth` |

## Hosted account, sensitive actions, and cloud audit

| Control | Source | Pinned by |
| --- | --- | --- |
| Recent account-password confirmation is a five-minute HMAC proof bound to the verified provider user and the current session `sid`; it lives in a separate HttpOnly, request-transport cookie and never re-mints the owner session | `app/api/auth/step-up/route.ts`, `lib/auth/step-up.ts`, `lib/auth/step-up-server.ts`, `lib/auth/cookie.ts` | `verify:security` §6c; `verify:recovery` proof runtime checks and session-door guard |
| Server gates sensitive profile values against the stored row, team seat mutations, hosted subscription activation, platform-key issuance, and cloud `DELETE` reset; first onboarding and local-first activation remain ungated | `app/api/profile/route.ts`, `app/api/team/route.ts`, `app/api/subscription/route.ts`, `app/api/platform/keys/route.ts`, `app/api/sync/route.ts` | `verify:security` §6c; `verify:profile` (first setup, routine writes, sensitive change); `verify:key-console` |
| Profile audit records identify the verified actor and changed field names (not bank/UPI values); hosted plan audit rows are transactional database events; platform-key audit is attributed and reports `auditRecorded`; team audit insert errors are checked and logged | `app/api/profile/route.ts`, `app/api/subscription/route.ts`, `app/api/platform/keys/route.ts`, `app/api/team/route.ts`, `lib/team/redeem-helpers.ts` | `verify:security` §6c; `verify:profile`; `verify:key-console`; `verify:audit-integrity` |
| Cloud `audit_logs` is append-only even for privileged roles; authenticated actors/provenance are bound by trigger; invite redemption has one application-owned actor note, not a duplicate or null-actor RPC side effect | `supabase/migrations/20261215000000_audit_integrity.sql`, `supabase/migrations/20261215000100_team_redeem_audit_path.sql`, `supabase/schema.sql` | `verify:audit-integrity` applies both forward migrations and installs the full schema mirror |
| The shared password prompt is translated and retries the refused operation once only for `step-up-required`; CSRF retry paths do not treat the 428 step-up response as a token refresh | `components/security/step-up-provider.tsx`, profile/team/plan/sync clients, onboarding and settings UI | `verify:security` §6c; `verify:i18n` (22 catalogues) |

## Native store (Rust + SQLite/SQLCipher)

| Control | Source | Pinned by |
| --- | --- | --- |
| Every money ledger is append-only at the **schema** level (BEFORE UPDATE/DELETE triggers) | each `*-schema.sql` | `verify-local-schema.py` `APPEND_ONLY` coverage (45 → 52 tables in R30) |
| `local_product_tax` is DELETE-only (rows are replaced by revision); `local_gst_sale_stage` is a clearable staging table | `gst-schema.sql` | `verify-local-schema.py` (both deliberately excluded from `APPEND_ONLY`) |
| Dates are validated as real calendar days everywhere a date is written or read for a report | `finance.rs::valid_date` / `valid_range`, `purchasing.rs::valid_date`, `gst.rs`, `finance_reports.rs` | `verify-local-schema.py` + Rust tests; **R30** closed four non-canonical sites |
| Handlers authorise before resolving a row; business scope comes from the verified session | `access.rs`, `identity.rs` | Rust tests in CI (`cargo test --all-targets`) |
| A v5…v27 archive is verified (schema fingerprint, manifest digest, journal balance, referential integrity, stock arithmetic, invoice totals) before it replaces live data | `recovery.rs` | Rust tests (`recovery/tests.rs`, incl. new `legacy_v25`); `verify:local-schema` replays the schema snapshots |
| Historical archive schemas are pinned as JSON fixtures (v6, v11–v26) | `packages/local-store/fixtures/recovery-v*-schema.json` | Rust `validate()` + `test-*.py` parity checks; **R30** added the missing v25 fixture |
| The replayed schema is byte-identical to a fresh install after upgrade | `scripts/verify-local-schema.py` (`upgrade_from_legacy`, fingerprint) | `verify:local-schema` (214 → 221 checks in R30) |
| Schema version ceiling is the crate constant; partial-phase test scripts derive their cutoff from `MODULE_VERSION` | `lib.rs`, `verify-local-schema.py` | `verify:local-schema`, `test-*.py` (**R30** removed five hand-written exclusion sets) |

## Cloud replication path

| Control | Source | Pinned by |
| --- | --- | --- |
| JWT claims set transaction-locally through `set_config('request.jwt.claims', $1, true)` — bound parameter, never interpolated | `packages/replication-cloud/src/postgres.ts` | `verify:replication` (165 checks; **R30** added the parameterised-form guard) |
| RLS reader policies isolate one business's rows from another's; forward hardening is idempotent and never edits the base migration in place | `packages/replication-cloud/sql/*.sql` | `verify:replication` (PGlite: fresh, upgrade and idempotency paths, two tenants) |
| Staged owner/session-bound issuance, credential rotation and terminal revocation; no runtime grant | `neon/migrations/0009_locked_native_device_credentials.sql`, `postgres.ts` (`ingestCredentialBound`) | `verify:replication` |

## Supply chain and delivery

| Control | Source | Pinned by |
| --- | --- | --- |
| Every workflow action is pinned to a commit SHA (no floating tags) | `.github/workflows/*.yml` | **R30** — 38 references pinned; no automated invariant yet (see findings register) |
| Root, desktop **and mobile** npm trees are audited at `--audit-level=high`; both Cargo lockfiles are audited with a pinned `cargo-audit` | `.github/workflows/ci.yml` | CI `security` job (**R30** added the mobile audit) |
| Dependabot covers every lockfile that ships (root npm, `apps/desktop`, `apps/mobile`, both Cargo crates, github-actions) | `.github/dependabot.yml` | **R30** — configuration only; no gate |
| Native lockfiles describe their manifests | `packages/local-store/Cargo.lock`, `apps/desktop/src-tauri/Cargo.lock` | `verify:cargo-lock` |
| The product installer is built in one workflow; the historical baseline installer is never uploaded as a product installer | `.github/workflows/windows-local.yml` | `verify:windows-release` (47 checks) |
| Desktop copy-contract and i18n parity (English ↔ Assamese, 881 keys) | `apps/desktop/src/locales/*.json` | `verify:desktop-copy` (482/152/27178), `verify:desktop-i18n` (17) |

## Known gaps in this gate coverage (stated, not hidden)

- **`verify:security` counts** — the script now reports 68 invariants after
  R30.2 (15 added to the 53-check R30 baseline); the full `verify` chain remains
  39 gates because this round extended existing gates. README and dossier counts
  are updated manually; no invariant yet compares their prose with the script.
- **`security.txt` brand** — `verify:security` checks existence, expiry and a
  `Contact:` field, but not the visible brand line. R30 fixed
  `public/.well-known/security.txt` to match `public/security.txt`; a future
  divergence would not be caught by a gate.
- **Workflow SHA pins** — added by hand in R30 from GitHub API lookups; no gate
  enforces that a future `uses:` is pinned.
- **Appearance cookie transport** — R30 routed the client-side write through
  `CookieTransport`; `verify:security` covers the server cookie factories and
  the proxy, not the appearance provider.
- **Physical-device acceptance** (iPad/Safari, Windows 125–150% scaling,
  printer/scanner/cash drawer) — see `docs/reviews/R30-DELIVERY.md` §5.
- **No external penetration test** — the register is an internal audit.

## Status of R30 and R30.2 changes in one line each

- **R30.2 hosted step-up and audit controls:** local full `npm run verify` (39 gates), `npm run build`, `npm run typecheck`, `npm run lint`, `verify:i18n` (22 catalogues), and the targeted profile/recovery/team/key/audit/database checks passed. No hosted migration was applied, no deployment or merge was performed, and `releaseReady=false`; see `docs/reviews/R30.2-DELIVERY.md` and open qualification F-21.
- **Compiled, executed, green (Node/Python):** schema verifier, all 16
  `test-*.py`, `verify:security`, `verify:replication`, `verify-appearance`,
  `verify-windows-release`, `verify-desktop-*`, `verify-purchasing-protocol`,
  typecheck, lint.
- **Compiled and executed by CI on `3b17151` (R30.1):** the Rust edits
  (`gst.rs`, `gst_tests.rs`, `purchasing.rs`, `purchasing_tests.rs`,
  `recovery.rs`, `recovery/tests.rs`, `gst-schema.sql`) passed debug + release
  on Linux, macOS and Windows, `cargo fmt --check` included. The first compile
  found one test-only regression, fixed in `3b17151` — `findings-register.md`
  F-17; evidence in `R30-DELIVERY.md` §9.
- **Configuration only (no gate added yet):** workflow SHA pins, dependabot
  entries, the mobile audit step in `ci.yml`.
