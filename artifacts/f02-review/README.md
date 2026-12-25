# F02 synthetic counter-integrity and UX evidence

- **Round date:** 2026-12-25 (UTC)
- **Branch:** `arena/e3fec14f-sornio`
- **Baseline:** detached `1c4a6a1531b6203677bc3cdb1c98abcbdc6a7ccd` on local port 3001
- **Fixed tree:** the working branch on local port 3000
- **Evidence class:** synthetic Chromium fixtures and repository checks. This is not a production deployment, managed-Neon qualification, physical-device test, real assistive-technology run, or human visual/native linguistic approval.

## Files

- `before.json` and `after.json` — the same synthetic scenarios run against the detached baseline and fixed tree. They include UI observations and persisted vault snapshots after the store's write debounce.
- `collection-before.json` and `collection-after.json` — invoice-modal and partial customer-dues collection measurements, including the persisted customer balance and a subsequent deliberate payment control.
- `verification-summary.json` — commands, exit results, evidence hashes, and explicit limits.
- `skill-license-script-review.json` and `static-python-audit.json` — read-only skill/license provenance and the 65-file Python syntax/sensitive-call inventory. No helper or release script was executed.
- `before-sales-double-click.png`, `before-invoice-double-save.png` — baseline captures of the duplicate gestures.
- `after-sales-double-click.png`, `after-invoice-double-save.png` — fixed captures of one sale and one bill.
- `after-product-blank-stock.png`, `after-product-negative-error.png`, `after-product-valid-stock.png` — product-editor validation and the valid stock-correction control.
- `after-product-mobile-focus.png` — the 390px product drawer before Escape; the JSON records the 44px close target and focus returned to the item button.
- `after-inventory-unchained.png` — the legacy item is identified as lacking history rather than being labelled reconciled.
- `before-invoice-collection-double-confirm.png`, `after-invoice-collection-double-confirm.png` — the invoice modal records one payment in both runs.
- `before-customer-dues-partial-double-record.png`, `after-customer-dues-partial-double-record.png` — the partial dues gesture before and after the guard.

## How to read the counts

The fixture starts with three products and three opening stock movements. A product-backed sale or invoice posting creates three transaction entries (sale/revenue, settlement or receivables, and cost of goods sold) plus one stock movement. Therefore the fixed double-gesture scenarios have three transactions and four total stock movements, not one transaction and one total movement. The JSON separately reports `saleEntries` and `saleMovements`, which are both one after the fix and two before it.

The probe disables IndexedDB and WebCrypto only inside its synthetic browser context so the vault snapshot is inspectable as plaintext. No session secret, cookie value, real business data, or production database is included in these files.

## Result in brief

| Scenario | Baseline | Fixed |
| --- | --- | --- |
| Rapid double Record sale | 2 sale cards; 6 transactions; 5 movements; rice 38 | 1 sale card; 3 transactions; 4 movements; rice 39 |
| Rapid double Save bill | 2 invoices; 6 transactions; 5 movements; rice 38 | 1 invoice; 3 transactions; 4 movements; rice 39 |
| Blank stock save | persisted rice 0 with a correction movement | rice remains 40; no new movement; visible error alert |
| Negative price feedback | green text (`rgb(2, 82, 49)`) | red alert text (`rgb(125, 25, 23)`) |
| Mobile drawer close / Escape | 36×36px; focus on BODY | 44×44px; focus on the rice item button |
| Legacy inventory badge | “Ledger reconciled” despite no history | “No history on file for Legacy stock item” |
| Valid stock correction control | — | 40 → 41 kg; one `count` movement; no sale transactions |
| Rapid double invoice collection | 1 payment record; ₹120 paid; customer balance 0 | same: 1 payment record; ₹120 paid; customer balance 0 |
| Rapid double ₹40 partial dues payment | 4 transactions; customer balance ₹20 (₹80 collected) | 2 transactions; customer balance ₹60; button disabled; a later deliberate ₹20 payment leaves ₹40 |

All browser runs exited 0; the probes' captured page-error and HTTP-error arrays were empty. The fixed runs enabled assertions for the expected counts, validation, focus, badge behavior, and collection balances.

## Skill, license, and script boundary

The `.claude/skills` tree is unchanged since F01, whose pinned blob provenance is retained. The five skill guides and local license notices were inspected. Four skills have local license texts; `react-best-practices` has only an upstream declaration notice, and its uncleared guidance remains excluded. The static audit parsed 37 skill Python files and 28 project Python scripts with zero syntax failures, but executed none of them. Credential/network-capable release helpers and subprocess/socket helpers were not run. This is not a legal clearance or a dynamic audit of every standalone script.
