# F03 — counter integrity, replay, and payment boundaries

- **Date:** 2026-12-25 (UTC)
- **Branch:** `arena/e3fec14f-sornio`
- **Baseline:** `e7e4c6fc68718c440b206b3ddb4b3a6f81716842`
- **Evidence:** [`artifacts/f03-review/README.md`](../../artifacts/f03-review/README.md), [`browser-after.json`](../../artifacts/f03-review/browser-after.json), [`store-edge.json`](../../artifacts/f03-review/store-edge.json), [`sync-role.json`](../../artifacts/f03-review/sync-role.json), and [`verification-summary.json`](../../artifacts/f03-review/verification-summary.json)

## Bounded outcome

The synthetic review reproduced duplicate customer, sale, collection, invoice,
payment, and scan submissions, unsafe customer association, cross-business
payment contamination, and missing payment/retry boundaries. The working tree
addresses those leads while preserving the F02 stock/UX fixes and the existing
native contracts.

1. **Durable replay identity is optional, exact, and atomic.** Sale, customer,
   collection, invoice, and invoice-settlement commands accept caller-stable
   operation IDs. An identical retry returns the original result without adding
   stock movements, customers, invoices, payment records, or transactions; a
   conflicting payload is refused. Existing no-ID invoice creation still reserves
   distinct invoice numbers. Source-line snapshots distinguish custom lines and
   survive product-ID normalization; legacy product-backed replay retains a
   conservative fallback, while legacy custom lines cannot be matched by total
   alone.
2. **Draft edits start a new command.** The submission lock retains its
   synchronous gesture protection and now exposes operation-ID lifecycle helpers.
   Sales, `/scan`, invoice composition, customer creation, dues collection, the
   customer detail collection form, and invoice settlement reset the ID when the
   draft changes. A failed command releases the gesture lock without changing the
   ID, allowing an exact retry. Scan now selects a customer account explicitly;
   invoice composition supports the same association flow.
3. **Customer association is validated.** Unknown customer IDs are refused.
   Name/phone matches must be unique and cannot hide a conflicting phone account.
   A unique saved phone can identify an account for an invoice; an unknown
   phone-only invoice is refused rather than creating a `Walk-in customer`
   profile. A completely blank name/phone remains an anonymous walk-in and does
   not reuse an existing customer with that display label. Creating a named
   customer through a sale/invoice requires `customers.manage`; credit still
   requires an account. Blank, unnamed counter rows are refused atomically,
   while explicitly named custom invoice/counter lines remain supported.
4. **Money and tenant boundaries are enforced in the store.** Payment and
   collection input must be a positive exact-paise amount; sub-paise input and
   overpayment are refused without posting. Offline digital commands do not write
   on a first attempt, while an existing exact operation can replay offline.
   Invoice balances, allocations, status updates, and settlement select only
   successful records/invoices for the same business; foreign payment records and
   foreign invoices cannot settle a local bill. Legacy local invoices remain
   usable during cloud adoption.
5. **Cashier boundaries remain explicit.** The web role matrix no longer grants
   cashier `customers.manage`, and indirect customer creation through sale/invoice
   commands checks the same permission. The sync client excludes customer-profile
   records from cashier payloads and sends no changes for Auditor. This is payload
   filtering only: the inspected hosted route/bound SQL remains authoritative and
   currently admits Owner/Manager writes, not cashier writes.

## Synthetic reproduction and results

The final Chromium run used the same invented `local_f03` fixture and exited 0
with `pageErrors []` and `http []`:

| Scenario | Fixed synthetic result |
| --- | --- |
| Customer double-submit and refresh | one customer before and after refresh |
| Automatic first product | blank item selection; Record sale disabled |
| Invoice phone/name split | conflicting input refused; existing account selected explicitly |
| Customer history | credit and repayment operation IDs and transaction history visible |
| Scan double-submit | one sale entry and one stock movement |
| Partial/final/failed collection and refresh | ₹100 → ₹60 → ₹0; failed overpayment leaves ₹60; refresh preserves ₹0 |

The direct-store edge probe also exited 0: blank product input changed neither
stock nor transactions; unknown phone-only invoice input created no customer or
invoice; a blank walk-in remained anonymous; offline UPI settlement/collection
wrote no records or transactions; and ₹100.005 against ₹100 was refused with the
balance unchanged. The reliability suite additionally covers exact retries after
connectivity loss, altered retries, foreign-only payments, foreign invoices,
legacy replay, and exact-paise acceptance/refusal.

## Verification

All repository commands used Node `24.24.0`.

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0; no type errors |
| `npm run verify:accounting` | **64 passed, 0 failed** |
| `npm run verify:billing` | **25 passed, 0 failed** |
| `npm run verify:inventory` | **9 verification groups passed** |
| `npm run verify:reliability` | **33 scenarios passed** |
| `npm run verify` | exit 0; full suite passed, including **245 replication checks** and **31 Neon tests** |
| `npm run verify:i18n` | **22 catalogues cover 2,739 phrases** |
| `npm run lint` | exit 0; **0 errors**, one pre-existing unused-disable warning in `lib/store.tsx` |
| `npm run build` | exit 0; production build completed |
| Synthetic Chromium/store/sync probes | exit 0; fixed assertions passed; browser error arrays empty |

The Node module-type performance warning is non-fatal and was not used to change
package-wide module semantics.

## Scope and remaining gates

- No native files were changed. Rust tests were not executed because `cargo` and
  `rustc` are unavailable; native contract inspection/static checks are not native
  execution qualification.
- No real PostgreSQL, staging, production, deployment, infrastructure, physical
  device, installed-native, encrypted-vault, assistive-technology, human-visual,
  or linguistic qualification was performed.
- The mocked sync-role probe did not perform a real synchronization. Hosted
  cashier writes remain unsupported by the currently inspected route/bound SQL;
  no migration or hosted cashier qualification was performed.
- `docs/design/cash-plus-credit-split.md` remains an unimplemented plan.
- **Production remains NO-GO.** These are local synthetic fixes and regression
  evidence, not release approval.
