# F05 — recovery of the unpublished F04 work and regression consolidation

**Date:** 2026-12-26 (UTC) · **Branch:** `arena/b53ab7c0-sornio` · **Baseline:** `main` @
`e9d409e565317d43a3b168ef030223fafa14c930` (merge commit of PR #266, merged 2026-12-26T17:22:02Z,
post-merge CI green) · **Production:** **NO-GO** (unchanged)

This document records how four commits that were never published were recovered, what was kept,
what was deliberately dropped, and what has and has not been verified. It exists so that
reconstructed content is never mistaken for the original commits, and so that the two regression
tests reach `main` with an honest verification statement attached.

## 1. What was lost, and what was not

The four unpublished commits were `5bbf3a20` (F04.1 review), `abe2ed6a` (Rust split-payment test),
`b30657c5` (F04.2 gate) and `570a2431` (tenant isolation review and harness). They were local-only:
the remote branch always sat at the merged head `c3f558be`, so the merge of PR #266 could not have
carried them.

The workspace used for this session is a **fresh clone**. Its reflog holds only a clone at
`e9d409e` and a checkout to the pre-merge base `31e7103e`, and every one of the four commit ids is
unknown to the object store (`git cat-file -t` reports "Not a valid object name"; `git fsck
--lost-found` finds no dangling commits). **The commits no longer exist as objects.**

Their content survived in the persisted working tree, and was snapshotted before any git state
changed:

- `artifacts/f05-recovery/MANIFEST.json` — per-file sha256, byte and line counts, and the commit
  each file came from.
- `artifacts/f05-recovery/f05-payload.patch` — a single portable patch that applies to merged
  `main` with `git apply -p1`.
- `artifacts/f05-recovery/payload/` — verbatim copies at their repository paths.
- `artifacts/f05-recovery/pre-change-evidence.txt` — the pre-change reflog, the object-store probe
  of the four ids, and the full `git status --porcelain`.
- `artifacts/f05-recovery/f05-recovery.tar.gz` + `sha256sums.txt`.

Recovery was then **verified, not assumed**: the patch was applied to a clean extraction of
`main` (`git archive main`) in a throwaway directory and all six files were compared back to the
manifest — six of six matched byte-for-byte. The tree was then realigned onto `main` and the same
six files re-verified on the merged base.

Identified payload, and why the list is exactly these six:

| File | Unpublished scope | In `main` before this work |
| --- | --- | --- |
| `packages/local-store/src/payments_tests.rs` | delta of +24 lines | path present, delta absent |
| `docs/design/cash-plus-credit-split.md` | delta of +13 lines | path present, delta absent |
| `scripts/verify-tenant-isolation.mjs` | whole file | absent |
| `docs/reviews/F04.2-FINAL-GATE-2026-12-26.md` | whole file | absent |
| `docs/reviews/F04.3-TENANT-ISOLATION-2026-12-26.md` | whole file | absent |
| `docs/reviews/F04.1-FINANCIAL-REVIEW-2026-12-26.md` | whole file | absent |

That list is exhaustive. `git diff main --numstat` against the recovered tree showed exactly two
tracked files with additions and nothing else; every other path in the working tree was
byte-identical (blob hash) to `main`, which is how the 85 stale duplicate files left by the clone
were proven safe to clear before the fast-forward.

**Nothing here is the original commit.** The ids above are cited for traceability only. The content
is a faithful copy, verified by checksum; the history around it is new.

## 2. What this candidate contains, and what it leaves out

| Change | Why it is here |
| --- | --- |
| `scripts/verify-tenant-isolation.mjs` | New regression harness — the substantive recovered asset. 35 checks over the real `recordSale`/`addCustomer` bodies. |
| `package.json` | Adds `verify:tenant-isolation` and runs it inside `npm run verify`, so CI executes it instead of it being a file nobody runs. Two lines changed. |
| `packages/local-store/src/payments_tests.rs` (+21) | Closes a real gap: no native test covered zero or negative split-payment parts. **Unverified locally — see §3.** |
| `docs/design/cash-plus-credit-split.md` (+13) | Status-by-surface table for split payments (native implemented / CI-tested / physical hardware not accepted / hosted unsupported / sign-off outstanding). |
| `docs/reviews/F04.2-…`, `F04.3-…` | The dated gate evidence matrix and the tenant-isolation determination, each with a post-merge status banner. Retained rather than paraphrased so no historical evidence is rewritten. |
| `docs/reviews/F05-…` (this file) | Provenance and verification record. |

Deliberately **not** included:

- `docs/reviews/F04.1-FINANCIAL-REVIEW-2026-12-26.md` — its split-payment status conclusions are
  carried by the merged design-document table included above, and its financial-invariant analysis
  overlaps `docs/reviews/F04-INVARIANTS-REVIEW-2026-12-26.md`, which is already in `main`. The
  verbatim original stays in the recovery bundle. Re-adding it would be duplicate documentation.
- `artifacts/*` review bundles from earlier phases — already merged, and the `f05-recovery` bundle
  contains a binary archive, so it stays out of git per the repository's artifact convention.
- Any change to production behaviour. This candidate adds tests, a status table and documentation;
  it does not alter `lib/`, `app/`, `components/` or the native crate's non-test code.

## 3. The native split-payment test — semantics checked, compilation BLOCKED

The test `split_sale_refuses_zero_and_negative_credit_parts` asserts that a ₹1,000 invoice paid as
`1000.00 cash + 0.00 credit` and as `1400.00 cash + (−400.00) credit` is refused at **both**
`prepare_retail` and `post_retail` with `StoreError::InvalidPayment`, that `snapshots` is unchanged
afterwards, that no invoice exists, and that the customer balance stays `"0"`. Both splits sum to
the invoice total, so the split-sum rule cannot be what refuses them — only the per-part bound can.

Static review against the merged source, since no Rust toolchain exists here:

- `payments::validate` (payments.rs:1362) is reached by `prepare_retail` → `prepare_into`
  (payments.rs:1530) and enforces `(1..=MAX_VALUE).contains(&p.amount_paise)` for every part, so
  `0` and `−40000` are refused before any write — the "refused before any write" half of the test
  rests on a real check, not on hope.
- `payments::validate_allocation` (payments.rs:661) enforces the same bound plus the sum, and is
  the second, independent enforcement point.
- Helper signatures match the call sites: `split_sale_req(&Store, &str, Option<&str>, &[(&str,i64)])`,
  `snapshots(&Store)`, `customer_profile(&str, Option<i64>)`, `seed(&Path)`; `list_invoices(0)` and
  `find_customers("c1", false)[0].balance_paise` are used exactly as neighbouring tests use them.
- `Request` is `Clone` and the snapshot type is comparable — both already relied on by the adjacent
  `split_sale_validation_credit_limit_and_atomicity_are_enforced_natively` test.

**Verification status: BLOCKED.** `cargo` and `rustc` are absent from this environment and
crates.io is unreachable, so the test has never been compiled or executed. It is **not** reported as
passing.

**Two CI failures were already absorbed here, and they are recorded rather than hidden.** Both
were caught by the first push of the draft pull request, which is what a draft is for.

1. *Formatting.* The first version used two multi-line `assert!(matches!(…), "…")` calls. The native
   workflow's `cargo fmt --check` rejected them: rustfmt breaks a nested macro once its arguments
   pass 60 characters, and this file's neighbours all sit under that bound.
2. *Types.* The reformatted version then failed to compile with `error[E0308]: mismatched types`,
   because `prepare_retail` returns `Result<(), StoreError>` while `post_retail` returns
   `Result<Receipt, StoreError>`, so the two results cannot share one array. One compile error
   failed three workflows at once — `Native local-store verification`, `Replication PostgreSQL` and
   `Workspace browser review` — because each of them compiles the same test harness.

The final form takes `.err()` from both calls, unifying them to `Option<StoreError>`, and asserts
each separately on one short line. **No assertion was weakened or removed**: refusal at prepare,
refusal at post with the same `InvalidPayment` variant, unchanged snapshots after each refusal, no
invoice and a zero customer balance. Whether it now compiles is confirmed only by CI — there is no
Rust toolchain here. The compile path is exercised by the `Native local-store verification` job and
by the `Windows local workspace` native suites.

## 4. The tenant-collision harness

`node scripts/verify-tenant-isolation.mjs` — **35 passed, 0 failed** on merged `main`, and it now
runs inside `npm run verify` (the CI *Lint, types, build* job). It loads the real `recordSale` and
`addCustomer` bodies out of `lib/store.tsx` with the real helpers plus the real `postSale`,
`offlineCollectionError` and `can`, then seeds hostile rows from a second, synthetic business.

It cannot mistake an artificially mixed state for a supported configuration, and says so three
ways: section 0 asserts from source that storage is partitioned per `(user, business)`, that
`Transaction` and the store `Customer` carry no `businessId` (which is why those two predicate
checks cannot be filtered), and that `Invoice`/`PaymentRecord` do carry one; the module header
states the injected rows are a deliberate worst case; and the run prints a `note` to that effect
before the hostile cases. The F04.3 determination is unchanged by the merge — the gate review found
no cross-business write, duplicate posting, partial write or foreign echo.

The one behaviour that does cross a boundary is pinned rather than hidden: a **byte-identical**
foreign posting replays and returns that business's stock movements. It requires a shared state
that the storage key forbids, plus an identical bill and a known operation ID; it cannot be closed
client-side because there is no tenant column to attribute an existing posting to. The check is
named `KNOWN LIMITATION` and prints its measurement, so the suite does not silently award itself a
pass for it.

## 5. What was actually executed

Local, on `main` @ `e9d409e` + this candidate. Dependencies reinstalled from the lockfile
(`npm ci`, 447 packages; `npm ci --prefix apps/desktop`, 29 packages) — `node_modules` is not
carried in workspace snapshots. Local Node is 22.22.3 against `engines.node: 24.x`, which produces
`EBADENGINE` warnings only; CI runs Node 24.

| Check | Result |
| --- | --- |
| `npm run lint` | 0 errors, 1 warning (unused eslint-disable directive, pre-existing) |
| `npm run typecheck` | no type errors (typescript 6.0.3) |
| `npm run typecheck:native` | no type errors (tsgo 7.0.2) |
| `npm run verify` (full chain, now including the new step) | exit 0 — 34 suites |
| ↳ `verify:accounting` | 64 passed |
| ↳ `verify:security` | 65 invariants hold |
| ↳ `verify:money` | 12 money contract checks |
| ↳ `verify:recovery` | 22 passed |
| ↳ `verify:reliability` | 33 scenarios |
| ↳ `verify:auth` | 67 passed |
| ↳ `verify:tenant-isolation` | 35 passed, 0 failed |
| ↳ `verify:replication` | 245 checks passed |
| ↳ `verify:neon` | 40 tests, fail 0 |
| ↳ `verify:local-schema` | 226 schema checks |
| `apps/desktop` `test:split-payments` | 68 passed, 0 failed |
| `apps/desktop` `test:review-credit` | 5 passed, 0 failed |
| `npm run build` | production build succeeded |

The full chain log is at `artifacts/f05-recovery/verify-chain.log`.

## 6. Blocked or not attempted

- **Native Rust / SQLCipher tests and formatting** — BLOCKED, no toolchain (`cargo`, `rustc`
  absent; crates.io unreachable). Covers the new split-payment test, `cargo fmt --check`, and the
  installed-upgrade path.
- **Real PostgreSQL** — not run locally; covered by CI (`Replication PostgreSQL`).
- **Browser / physical-device checks** — not run locally; no Playwright, no hardware.
- **Live Neon, migration 0010, hosted cashier writes, activation flags** — out of scope by
  instruction and untouched.

No claim is made that CI has run on this candidate: nothing has been pushed.

## 7. Risks carried forward

1. **The native test is unbuilt** until CI compiles it. Treat it as a candidate, not evidence.
2. **The byte-identical foreign replay echo** (§4) — unreachable, unfixable client-side, needs
   tenant stamping on `Transaction` plus a migration.
3. Free-text custom sale lines still carry an arbitrary rate with no approval gate.
4. A cashier can extend credit to the manager-set limit without `CreditPolicy`.
5. Two outbox streams still differ in granularity.
6. `session.token` presence on the live provider remains unverified.
7. Per-test CI output is still not retrievable for release evidence.

## 8. Recommendation

**Next PR: one focused candidate** — the tenant regression harness wired into `verify`, the native
zero/negative split test, the split status table, and these three review documents — pushed as a
draft from `arena/b53ab7c0-sornio` for CI on Windows and the native local-store job. Merge only
after CI compiles and passes the native test, and only with explicit founder approval.

**Production remains NO-GO.** Merge of this candidate would not change that: physical Windows
acceptance, live Neon authentication, hosted cashier writes, migration 0010 and human financial
sign-off all remain open.
