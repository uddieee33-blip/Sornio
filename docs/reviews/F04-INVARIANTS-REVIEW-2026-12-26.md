# F04 — independent review of financial and security invariants

- **Date:** 2026-12-26 (UTC)
- **Branch:** `arena/b53ab7c0-sornio`
- **Reviewed HEAD:** `31f7921c076237c216d471c344fa0f71816983b8` (tree `8e1a385c`), draft PR
  [#266](https://github.com/uddieee33-blip/Sornio/pull/266)
- **Integration candidate under review:** `ce676ee8` — F03 + R34.8, tree `0c58a3fc`
- **Scope:** split-payment reality check, F03 + R34.8 regression review, and the corrections that
  followed. **No product logic was changed.**

## Outcome in one line

No defect was reproduced in the split-payment implementation or in the F03 + R34.8 integration.
The one real defect found was **documentation**: `docs/design/cash-plus-credit-split.md` claimed
the feature was "NOT IMPLEMENTED" when it has been implemented since `94c5cfc6`. That is
corrected. **Production remains NO-GO.**

## 1. Split payment is implemented — verified, not assumed

`git log` places the implementation in `94c5cfc6` (2026-11-01, "support split cash+credit sales
natively"), an ancestor of `main`. All five files named in the brief are **byte-identical between
`main` (`31e7103`) and the reviewed HEAD** — the F03/R34.8 work neither introduced nor broke
them:

| File | Role | Changed by F03/R34.8/F04? |
| --- | --- | --- |
| `packages/local-store/src/billing.rs` | retail parts, `post_split_credit` call, multi-tender journaling | no |
| `packages/local-store/src/payments.rs` | `PaymentPart`, part validation, tender journaling, refunds | no |
| `packages/local-store/src/customers.rs` | `post_split_credit` — permission, limit, one credit entry | no |
| `apps/desktop/src/CheckoutPanel.tsx` | retail tender UI, remainder, credit pre-check | no |
| `apps/desktop/src/payment-allocation.ts` | allocation/remainder/cash-tender previews | no |

Verified in code:

- Part rules: 1–8 parts, `(1..=MAX_VALUE)` per amount (zero and negative refused), methods
  restricted to cash/upi/card/credit, **at most one** credit part, a credit part **iff** a
  customer is set, and Σ parts must equal the invoice total.
- `post_split_credit` requires `Permission::Sell`, rejects `amount > invoice.total_paise`,
  enforces the credit limit and writes exactly one credit entry; it deliberately tolerates the
  in-flight retail row for the same invoice id while still rejecting completed/cancelled rows.
- UPI/card parts post as `pending` and are never marked externally verified by a sale; a forged
  `externallyVerified` field fails deserialization.
- **Scope correction:** split tender is native/desktop only. The web console's `recordSale`
  still takes one `method`; this review makes no claim of web parity.

## 2. Native tests at the exact HEAD

The split suite is compiled into the library test target (`#[cfg(test)] #[path = …] mod tests;`
in `payments.rs` and `access.rs`), so `cargo test --all-targets` executes it.

Coverage read and confirmed: ₹600 cash + ₹400 credit on a ₹1000 invoice (one invoice, one stock
movement, one audit row, `cash=60000`/`credit=40000`, customer balance `40000`, balanced
journals, restart-stable, exact replay, changed payload → `OperationConflict`); credit part
without a customer; two credit parts; customer without a credit part; unbalanced split; ₹400
credit against a ₹300 limit (atomic `CreditLimit`); multi-tender cash+UPI+credit; cash+UPI+card
with `pending` status; repayment and full-return refund (₹600 + ₹100 repayment refunded, debt
cleared); mid-write failure injected across **8** financial tables; process death before and
after commit; lost-response replay; SQLCipher wrong-key reopen and WAL-copy recovery; a second
staff member unable to steal a prepared split; two property tests.

**Execution provenance — stated carefully.** The native Rust tests were executed by **GitHub
Actions**, not in this sandbox (no `cargo`/`rustc`, and crates.io is unreachable). The Windows
job at HEAD (`51947780921`, success) runs `npm run test:split-payments`, then
`cargo test --all-targets --release --locked` and `cargo test --all-targets --locked` (debug,
overflow checks active) against `packages/local-store`. Raw job logs are **not retrievable**
through the API for this repository, so I cannot quote per-test lines; the evidence is that the
suite containing these tests compiled and passed in a green job, combined with reading the test
bodies here. A release record should ideally capture per-test output.

Desktop contracts were run locally at this HEAD: `npm run test:split-payments` **68/68 pass** and
`test:review-credit` **5/5 pass**.

Methodology note, for honesty: my first local run of the desktop bundle failed 60/61 because I
had not installed `apps/desktop` dependencies (`Cannot find module '@tauri-apps/api/core'`). After
`npm ci` in that directory it passed fully. That was an environment error on my side, **not** a
product defect, and it is not counted as evidence either way.

## 3. Defects found

| # | Severity | Finding | Action |
| --- | --- | --- | --- |
| 1 | Documentation, high impact | `docs/design/cash-plus-credit-split.md` asserted the feature was "NOT IMPLEMENTED" and asked someone to build it — false since `94c5cfc6`. A reader could have re-implemented a shipped feature or told a shopkeeper it is unavailable. | **Fixed** — status, implementation map, verification and remaining gates rewritten; historical design reasoning preserved verbatim in substance. |
| 2 | Documentation, medium | The doc had no statement of scope, inviting the assumption that the web console also supports split tender. | **Fixed** — explicit native/desktop-only note added. |

**No functional defect reproduced**, therefore **no product logic was changed**. In particular I
did not "fix" anything in the posting transaction on suspicion.

### Stale claims deliberately left in place

Several **dated** documents still describe the gap as open. They are historical records and were
not rewritten, because editing a past review to agree with the present destroys its evidentiary
value:

- `docs/reviews/independent-audit-2026-10-31.md`, `docs/reviews/single-pc-pilot-2026-10-31.md`,
  `docs/reviews/windows-master-execution-2026-10-31.md` — all written **before** `94c5cfc6`
  (2026-11-01), so "unsupported" was true when they were written.
- `docs/reviews/F03-COUNTER-INTEGRITY.md` says the plan "remains an unimplemented plan". That
  line is **stale** — it was written after the implementation landed. It belongs to the published
  F03 commit and is corrected by reference here rather than by editing another lineage's evidence
  inside this review branch. The F03 record should be corrected at its own source.
- The two live-claim corrections were made where they matter: the design document and this
  candidate's own qualification report.

Two lessons for the repository: a status line in a design document needs an owner and a date, and
a shipped feature needs a single "state of the feature" index so reviews stop citing each other's
stale sentences.

## 4. F03 + R34.8 integration: regression review

Re-run at this HEAD, all passing: `verify:accounting` **64**, `verify:security` **65
invariants**, `verify:recovery` **22**, `verify:reliability` (exit 0). CI at HEAD is green for
CI, Replication PostgreSQL, Workspace browser and Windows.

Spot checks and their outcome:

| Area | What I checked | Result |
| --- | --- | --- |
| Exact paise | `exactAmountPaise` refuses sub-paise; extent covered by accounting/reliability suites | holds |
| Replay safety | `operationKey` rejects empty/oversized/whitespace ids; `operationExists` spans customers, invoices, payments, transactions; conflicting payload → conflict | holds |
| RBAC | cashier no longer holds `customers.manage`; indirect creation gated by `customerWriteAllowed`; the `undefined` role branch is local-owner mode (`identity == null`), and signed-in sessions carry a role | holds — see human-review item 3 |
| Tenant isolation | invoices/payments restricted to the current business in store selectors | holds |
| Offline | digital collection refused on a first attempt, permitted only for an existing exact operation | holds |
| Recovery | `verify:recovery` 22 passed; split-process-death and SQLCipher suites above | holds |
| Split vs web | F03 touches only `lib/store.tsx` (web, single tender); native split is a separate code path in Rust, so F03 cannot alter native split semantics | holds — no overlap |

## 5. Coverage gap worth closing (not a defect)

The original acceptance plan asked for a dedicated zero/negative credit-part test. Native
validation does refuse such a part via `(1..=MAX_VALUE)`, but **no test names that case**; it is
covered only by the validator plus the under/over refusal matrix. Recommend a named regression
the next time that file is touched.

## 6. Human-review requirements

1. **Money semantics**: confirm "credit part" is wording a shopkeeper expects on a receipt, and
   that the receivable direction is what an accountant would sign.
2. **Refund policy after a split**: full-return behaviour refunds the cash part plus any
   repayment; a human should confirm that matches shop policy for partial and mixed returns.
3. **RBAC boundary**: confirm that a device with no signed-in identity *should* be treated as
   owner mode for customer creation, and that hosted deployments always carry a role.
4. **Per-test CI evidence**: request a release record that keeps per-test output, since raw logs
   for this repository are not retrievable.

## 7. Outstanding gates — not covered by this review or by CI

- **Physical Windows device acceptance**: installed app on real hardware with receipt printer,
  barcode scanner, cash drawer, and a live mixed-tender shift. CI cannot substitute.
- **Live Neon / hosted authentication** and **hosted cashier writes**: untouched; no provider,
  grant, migration or activation flag was exercised. No claim is made.
- **Physical refund/reversal rehearsal** on hardware after a split sale.
- **Assistive-technology, human-visual and linguistic** review of the split checkout screen.

**Production remains NO-GO.**

## 8. Boundaries observed

Work stayed on `arena/b53ab7c0-sornio`. No merge of PR #266 or #265, no deploy, no live Neon
change, no activation flag, no credential, no billing, ₹0 additional cost.
