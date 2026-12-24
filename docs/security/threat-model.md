# Threat model

> Historical baseline from before R31.5. The old provider paths and commands below are no longer active; use [the Neon staging guide](../../neon/README.md) for current hosted setup. Native security requirements remain applicable.

## What is being protected

A shop's books: invoices, stock movements, the financial ledger, customer
credit, supplier payables, tax snapshots, and the audit history that explains
how each of those numbers came to be. On the native surface that data lives in a
SQLCipher-encrypted SQLite database on the shop's own device; on the web console
it lives in the browser vault plus, when configured, a Supabase project. There
is no payment card data, no UPI PIN, no OTP and no card number anywhere in the
product — there is no field for them.

## Assets, ranked

| Asset | Where it lives | Why it matters |
| --- | --- | --- |
| Ledger and invoice history | native SQLCipher DB; `local_*` tables | Money truth; append-only by schema trigger |
| Stock and cost subledger | `local_inventory_cost`, `local_cost_*` | Profit is derived from it; a wrong cost silently distorts reports |
| Customer credit | `local_credit_entries`, `local_customer_journal` | Receivables; balances are derived, never stored as a mutable flag |
| Supplier payables | `local_supplier_*` | Owed money; aging buckets drive what gets paid first |
| GST snapshots | `local_gst_*`, `local_supplier_tax` | Historical rates must not be rewritten by a later rate change |
| Recovery archives | `.sorniobackup` (SQLCipher, separate passphrase) | The only way back from device loss |
| Session / authority cookies | `dukaan.plan`, `dukaan.everything`, session cookie | Decide what renders; `dukaan.portal` and `dukaan.look` are unsigned by design and carry no authority |
| Staff credentials and audit | `local_principals`, `local_identity_audit` | Who did what; audit history is append-only |

## Adversaries and the boundary that answers each

| Adversary | Capability | Boundary | Where it is enforced |
| --- | --- | --- | --- |
| Another tenant on the cloud path | Calls the API with their own valid session | Business id comes from the verified session, never from request JSON; RLS with two genuine tenants | `lib/security/tenant.ts`, `supabase/` policies, `scripts/verify-replication.mjs` (RLS isolation), `scripts/verify-team-database.mjs` |
| A passer-by at the counter | Has the unlocked device for a minute | Counter PIN lock, auto-lock, privacy screen, passkey unlock | `lib/security/lock.ts`, `lib/theme/appearance-provider.tsx` (privacy screen), Trust Centre |
| A staff account trying to exceed its role | Logged in as Cashier/Preparer | Deny-by-default permission checks per command; the router authorises before the store resolves a row | `packages/local-store/src/access.rs` permission gates, `packages/local-store/src/identity.rs` |
| A malicious web page framing the preview | Loads the app in a cross-site iframe | `frame-ancestors` from `policy.json`; cookies shaped `SameSite=None; Secure; Partitioned` in embed posture | `lib/security/headers.ts`, `lib/security/cookies.ts`, `lib/security/transport.ts`, `scripts/verify-security.mjs` |
| Injected script in the page | Runs in the page origin | Strict CSP with per-request nonce and `'strict-dynamic'`, `require-trusted-types-for 'script'`, `script-src-attr 'none'` | `lib/security/policy.json`, `proxy.ts`, `next.config.js`, `scripts/verify-security.mjs` |
| Someone holding the device file | Has the `.db` or `.sorniobackup` bytes | SQLCipher key from the native vault; recovery archive needs its own passphrase; archive digest and schema fingerprint checked under the writer lock | `packages/local-store/src/recovery.rs` |
| A restored archive with a rewritten row | Can craft a backup | Restore verifies schema fingerprint, manifest digest, journal balance, referential integrity and stock arithmetic before replacing live data | `packages/local-store/src/recovery.rs` (`validate`, `verify_archive_journals`), `packages/local-store/src/recovery/tests.rs` |
| A future change that quietly weakens a control | Lands a normal-looking PR | A gate fails locally and in CI | `scripts/verify-*.mjs`, `scripts/verify-local-schema.py`, `scripts/test-*.py`, `ci.yml` |

## What is *not* in the threat model

- **Someone who already owns the device with developer tools.** They can read an
  unlocked database and the browser's storage. This is stated in the product, in
  `lib/security/lock.ts`, and in the Trust Centre; the counter PIN protects
  against a passer-by, not against the owner's own machine.
- **A compromised dependency at install time.** Mitigated by CI dependency
  audits and lockfiles, but not eliminated; supply-chain compromise is out of
  scope for this model.
- **The hosted review/preview environment.** It is a review surface, not a
  production boundary; it is authenticated by platform protection and is
  documented as such in `docs/reviews/R29-REVIEW-DEPLOY.md`.

## Trust boundaries in one sentence each

1. **Browser → edge proxy** — every request is rate-limited, CSRF-checked for
   mutations (one documented exemption, `/api/report`), assigned a transport
   cookie shape, and given security headers.
2. **Edge proxy → app** — the proxy only enforces module visibility and gates;
   the server-side session check is authoritative.
3. **UI → native command** — the renderer is untrusted input to the native
   layer; Rust re-validates every field, every date, every permission.
4. **Native layer → SQLite** — append-only history is a schema trigger, not a
   convention; money invariants are replayed over the real engine.
5. **Device → recovery archive** — the archive is encrypted with a separate
   passphrase and is verified before it is allowed to replace live data.
