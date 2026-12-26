# Design: cash + customer-credit split payment

**Status: IMPLEMENTED natively and in the desktop checkout — verified at the F04 review
candidate (`31f7921c`, tree `8e1a385c`).**

> **Correction (2026-12-26).** This document previously opened with "**Status: NOT
> IMPLEMENTED**" and described the feature as "a reviewed implementation plan, deliberately not
> committed as code". That statement was true when the plan was written but has been false since
> commit `94c5cfc6` ("support split cash+credit sales natively", 2026-11-01), which is an
> ancestor of the current `main`. The design intent below is preserved unchanged as historical
> context; the status, implementation map and verification sections are new.

What the earlier status note described — a plan written because no Rust compiler was reachable
in that environment — remains an accurate account of *that* session. It is not a statement about
the current tree, and it must not be quoted as one.

## What is implemented

A single invoice may now be settled by several tenders at once — for example ₹600 cash now and
₹400 on the customer's khata — with exactly one sale, one stock movement, one receivable and one
balanced journal.

| Concern | Implemented in |
| --- | --- |
| Retail sale carries payment parts, including at most one `credit` part; the credit part alone becomes the receivable | `packages/local-store/src/billing.rs` — `post_into` (retail parts, `customers::post_split_credit`, then `payments::invoice_posted`), `invoice_id_check` |
| Part validation: 1–8 parts, amounts in `1..=MAX_VALUE` (so zero/negative parts are refused), methods limited to cash/upi/card/credit, at most one credit part, credit part **iff** `customer_id` is set, Σ parts must equal the invoice total | `packages/local-store/src/payments.rs` — `validate`, `invoice_posted` multi-tender journaling, refund paths per method |
| Credit part books the debt: one `sale` entry for that amount, `Sell` permission required, amount ≤ invoice total, credit-limit check, `credit_sale_once` uniqueness preserved | `packages/local-store/src/customers.rs` — `post_split_credit` |
| Split inputs, remainder helper, cash-tender preview and original-credit-due reconstruction | `apps/desktop/src/payment-allocation.ts` — `allocationPreview`, `remainingForMethod`, `cashTenderPreview`, `originalCreditDue` |
| Checkout UI: `retail` tender with cash/upi/card/credit fields, live remainder, credit-limit pre-check, customer required when a credit part exists | `apps/desktop/src/CheckoutPanel.tsx` |

These five files are **unchanged** by the F03 and R34.8 work and by the F04 integration — the
implementation predates both lineages and is not touched by this review.

### Boundaries that remain deliberate

- `post_retail` still requires `Permission::Sell`; the credit part is *recorded* inside the same
  operation, not *collected*, so `CollectCredit` is not needed and permissions are not widened.
- UPI and card parts post as `pending` and are **never** marked externally verified by a split
  sale. Verification stays a separate, human-driven match step.
- The renderer's allocation helpers are a **UI preview only**: posting always revalidates price,
  allocation, credit limit and permissions natively.
- **Scope: this is a native/desktop capability.** It lives in the Rust local store and the
  desktop `CheckoutPanel`. The web console's `recordSale` (`lib/store.tsx`) still takes a single
  `method` per sale, so a browser counter session does **not** have split tender. Do not read
  this document as web parity — that would be a separate, native-tested change.

### Status by surface (do not collapse these into one word)

Added by the F04.1 independent review on 2026-12-26. "Implemented" is true only of the
first row; the other rows are what a release decision still needs.

| Surface | Status | Basis |
| --- | --- | --- |
| Native Windows/desktop implementation | **Implemented** since `94c5cfc6`; unchanged by F03, R34.8 and F04 | source read: `billing.rs`, `payments.rs`, `customers.rs`, `CheckoutPanel.tsx`, `payment-allocation.ts` |
| Native behaviour under test | **CI-tested** on every push, release and debug profiles; desktop allocation contracts also pass locally | GitHub Actions Windows job; local `npm run test:split-payments` |
| Physical Windows hardware | **Not accepted** — no printer, scanner, drawer or live mixed-tender shift has been exercised on real hardware | nothing in CI substitutes for this |
| Hosted / web console | **Unsupported** — the web console posts a single tender; no hosted cashier write, no live provider | `lib/store.tsx` `recordSale` takes one `method`; hosted cashier writes remain unqualified |
| Human financial sign-off | **Outstanding** | see the review report's human-review list |

## Verification

Native (Rust) tests, all compiled into the library test target via `#[path = …]` in
`payments.rs` / `access.rs`:

| Behaviour | Test |
| --- | --- |
| ₹600 cash + ₹400 credit on a ₹1000 invoice: one invoice, one stock movement, one audit row, one outbox row, `cash=60000`, `credit=40000`, customer balance `40000`, one credit entry, balanced journals, restart-stable | `split_cash_and_customer_credit_sale_posts_one_atomic_sale` |
| Credit part without a customer, two credit parts, and a customer without a credit part are refused; unbalanced split rolls back; ₹400 credit against a ₹300 limit fails closed atomically | `split_sale_validation_credit_limit_and_atomicity_are_enforced_natively` |
| Repayment reduces only the credit remainder and replays exactly; full return refunds the ₹600 cash part plus the ₹100 repayment and clears the debt | `split_sale_repayment_and_credit_return_reconcile_without_duplicates` |
| Multi-tender totals: ₹4000 cash + ₹3000 UPI + ₹3000 credit books each tender once | `split_payment_with_credit_part_books_each_tender_once` |
| Cash + UPI + card uses the original invoice and never verifies digital parts; forged `externallyVerified` is rejected at parse time | `split_sale_uses_original_invoice_and_never_verifies_digital_payments`, `changed_or_unbalanced_splits_and_forged_verification_are_refused_atomically` |
| Under/over/unknown-customer/limit/stock/duplicate-part refusals leave no partial write | refusal matrix in `payments_tests.rs` |
| Exact replay after a lost response (cash + UPI + credit) recovers the original durable operation | `committed_split_sale_with_lost_response_recovers_original_durable_operation` |
| Mid-write failure injected into each of the 8 financial tables leaves no partial rows | `split_sale_mid_write_failures_leave_no_partial_financial_rows` |
| Process death before and after commit; reuse of canceled/customer ids conflicts; SQLCipher wrong-key reopen and WAL-copy recovery preserve a committed split; a second staff member cannot steal a prepared split | `split_sale_process_death_before_and_after_commit`, `split_credit_reused_canceled_and_customer_ids_conflict`, `sqlcipher_wrong_key_and_reopen_preserve_split_sale`, `wal_copy_of_live_database_preserves_committed_split_sale`, `second_staff_cannot_steal_a_prepared_split_sale` |
| Property tests over split returns and over invalid splits with mid-transaction failure | `generated_split_returns_conserve_money_stock_and_closing`, `generated_invalid_split_and_mid_transaction_failure_never_partially_commit` |
| Interruption across split/retail/backup/RBAC preserves invariants; split discounts refuse forgery and replay only an exact request | `controlled_interruption_across_split_retail_backup_and_rbac_preserves_invariants`, `split_discount_refuses_forgery_and_replays_only_exact_request` |
| Returns mixing cash and credit keep existing ledger totals consistent | `cash_and_credit_customer_returns_keep_existing_ledger_totals_consistent` |

Desktop (Node) contracts: `apps/desktop/test-payment-allocation.mjs` and the
`npm run test:split-payments` bundle (68 assertions locally on the F04 candidate, all passing),
plus `test-review-credit.mjs`.

Execution provenance, stated precisely:

- **The native Rust tests above were executed by GitHub Actions, not in the review sandbox**
  (no Rust toolchain there). The Windows job at the reviewed commit ran
  `cargo test --all-targets --release --locked` and `cargo test --all-targets --locked`
  (debug, overflow checks on) against `packages/local-store`, plus
  `npm run test:split-payments`; all steps succeeded.
- Raw job logs for this repository are not retrievable through the API, so **per-test log lines
  cannot be quoted**. The claim is: the suite that contains these tests compiled and passed in
  that job, and the test bodies were read and reviewed here. A recorded test-line-by-line log is
  a reasonable next ask for a release record.

**One coverage observation, not a defect:** the earlier acceptance plan asked for a dedicated
zero/negative credit-part test. The native validator does enforce
`(1..=MAX_VALUE).contains(&p.amount_paise)` for every part, so such a part is refused, but no
test names that case explicitly — the boundary is currently covered by the validator plus the
under/over refusal matrix. Adding a named regression for it is a small, worthwhile follow-up.

## Original plan (preserved as historical context)

The plan below is kept verbatim in substance so the reasoning is not lost. It described the gap
as it existed *before* `94c5cfc6`, and the shape of the change that was subsequently made.

### The gap, as it was

A customer paying ₹300 cash and ₹200 on khata could not be recorded. Three independent
refusals stood in the way:

| Location | Code | Effect |
| --- | --- | --- |
| `billing.rs` | `enum Tender { Cash, Credit, Retail }` | a sale was exactly one tender |
| `billing.rs` | `if invoice.tender != Tender::Retail { customers::post_sale(...) }` | a retail sale never touched the credit ledger |
| `payments.rs` | `tender == Retail` forbade `method == "credit"` and `customer_id.is_some()` | a retail split could not carry a credit part |
| `payments.rs` | `journal(… &[("cash", cash), ("receivables", -cash)])` | the ledger recorded only the cash portion |

The consequence was a *data accuracy* problem, not a UI problem: the cashier had to pick one
tender and misstate the other side of the transaction.

### The change, minimal and additive (as designed, and as landed)

- Keep `Tender` untouched: a mixed payment **is** a retail sale with a `credit` part.
- Allow a credit part on a retail tender; compute the credit amount from the parts; require
  `customer_id` when it is present; book only that amount to the customer's ledger so
  `customers` stays the single writer of the credit ledger.
- Accept the credit part in payment validation and journal
  `[("cash", cash), ("receivables", -(cash + credit))]`, keeping the `local_retail_payments` row
  for the credit part with an empty reference.
- No change to `access.rs`; do not widen permissions. Reuse the existing pending-operation
  fencing in the renderer; add `credit` to the split inputs, enabled only with a customer.

### Backward compatibility (still holds)

- No schema change: `local_retail_payments.method` already allows `credit`.
- A cash-only retail sale produces the same request bytes as before, so stored operations still
  replay to the same receipt.
- Older binaries reading a new mixed-sale receipt show the credit payment as `credit_due`; they
  do not corrupt it. Do not downgrade mid-shift.

### Risk (unchanged)

This touches the one transaction that must never be wrong, so it is gated on a green native test
suite rather than on review alone.

## Remaining acceptance gates

Implementation and native regression coverage do not equal acceptance. Still outstanding:

1. **Physical Windows device acceptance** — a real shop counter: installed app, real staff
   sign-in, cash drawer and receipt **printer**, barcode **scanner**, a shift that mixes cash,
   UPI, card and khata. No CI run can stand in for this.
2. **Live Neon / hosted authentication** — the hosted cashier path is not qualified; the split
   sale here is the native local-store path. No live provider, grant or activation flag was
   exercised.
3. **Hosted cashier writes** — remain unsupported by the inspected route and bound SQL; this
   document does not claim otherwise.
4. **Human review of the money semantics** by someone accountable for the ledger — including
   whether "credit part" is the wording shopkeepers expect on the receipt.
5. **Physical refund/reversal rehearsal** on hardware, including a partial return after a split
   sale.

**Production remains NO-GO** until those gates close.
