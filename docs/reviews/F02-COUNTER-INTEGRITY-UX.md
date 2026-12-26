# F02 — counter integrity and focused UX corrections

- **Date:** 2026-12-25 (UTC)
- **Branch:** `arena/e3fec14f-sornio`
- **Baseline:** `1c4a6a1531b6203677bc3cdb1c98abcbdc6a7ccd`
- **Evidence:** [`artifacts/f02-review/README.md`](../../artifacts/f02-review/README.md), [`before.json`](../../artifacts/f02-review/before.json), [`after.json`](../../artifacts/f02-review/after.json), [`collection-before.json`](../../artifacts/f02-review/collection-before.json), [`collection-after.json`](../../artifacts/f02-review/collection-after.json), and [`verification-summary.json`](../../artifacts/f02-review/verification-summary.json)

## Bounded outcome

The synthetic Chromium reproduction found duplicate counter-sale, bill-creation, and partial-dues gestures, an unsafe blank-stock edit, misleading error feedback, a small mobile close target with lost focus return, and a misleading reconciled badge for an item without history. The working tree now addresses those UI leads without changing the store's posting arithmetic, schema, payment semantics, or operation-replay design.

1. **One deliberate submission gesture is guarded.** `lib/use-submission-lock.ts` uses a synchronous ref as well as React state, so a second click or Enter before repaint cannot call the same composer twice. Sales, `InvoiceComposer`, and the partial customer-dues form expose the locked state with `disabled` and `aria-busy`. Editing the basket/form or a failed command releases the guard so a correction or a genuinely new transaction can proceed. The store remains responsible for stock validation, balance validation, and operation-level replay.
2. **Product numeric drafts are validated before posting.** Blank and non-finite values no longer become zero through `Number(value || 0)`; negative price, cost, stock, reorder, and tax values are refused with visible feedback. Successful edits still use the existing ledgered `updateProduct` path. The valid 40 → 41 kg control created one `count` movement and no sale transaction.
3. **Feedback and focus are honest and operable.** Product errors use the shared `Message` alert semantics instead of green success text. The product drawer close target is 44×44px, and Escape restores focus to the originating item control, including the mobile row-trigger path.
4. **Inventory status distinguishes missing history.** The badge is amber and names items with no movement history when `unchained` is non-empty; a true mismatch remains separately visible. It no longer calls a shop with legacy rows “Ledger reconciled” without qualification.

## Reproduction and persisted results

The baseline was run from a detached worktree at `1c4a6a1` on local port 3001; the fixed tree ran on port 3000. Both used the same synthetic `F02 Synthetic Kirana` fixture and the same probe timing. The fixture contains no real customer or business data.

| Scenario | Baseline persisted/UI result | Fixed persisted/UI result |
| --- | --- | --- |
| Rapid double Record sale | 2 sale cards; 6 transactions; 5 stock movements; rice 38 kg | 1 sale card; 3 transactions; 4 stock movements; rice 39 kg |
| Rapid double Save bill | 2 invoices; 6 transactions; 5 stock movements; rice 38 kg | 1 invoice; 3 transactions; 4 stock movements; rice 39 kg |
| Blank stock save | rice 0 kg and a fourth, correction movement | rice remains 40 kg; three opening movements; visible error alert |
| Negative selling price | visible green text (`rgb(2, 82, 49)`) | visible red alert (`rgb(125, 25, 23)`); no state change |
| Mobile drawer | 36×36px close button; Escape left focus on `BODY` | 44×44px close button; focus returned to `synthetic Basmati rice` button |
| Legacy inventory | “Ledger reconciled” alongside “Legacy stock item” / “No movement history yet” | “No history on file for Legacy stock item” |
| Valid stock correction | not needed for the defect comparison | 40 → 41 kg; one audited `count` movement; no transactions |

The three initial opening movements are part of the fixture. Each product-backed posting has three ledger entries (sale/revenue, settlement or receivables, and COGS), so the fixed single-posting counts are three transactions and four total movements. `after.json` separately records one `saleEntry` and one `saleMovement` for each rapid-gesture scenario.

Both synthetic browser runs exited 0; the probe's captured page-error and HTTP-error arrays were empty. The fixed run enabled assertions for the expected counts, invalid-edit refusal, valid correction, error tone, focus return, and legacy badge.

### Collection-path measurement

A second synthetic probe exercised the actual payment surfaces against the original detached baseline and the fixed tree:

| Collection gesture | Baseline result | Fixed result |
| --- | --- | --- |
| Rapid double Confirm on an unpaid ₹120 invoice | one payment record, ₹120 paid, customer balance 0, five transactions | unchanged: one payment record, ₹120 paid, customer balance 0, five transactions |
| Rapid double Record payment on a ₹40 partial dues payment | two ₹40 collections posted; four transactions; customer balance ₹20 | one ₹40 collection; two transactions; customer balance ₹60; button disabled |
| Subsequent deliberate ₹20 dues payment after editing the form | not applicable to the defect comparison | guard releases; four transactions; customer balance ₹40 |

The invoice modal needed no new guard because the existing synchronous paid/remaining-balance check prevented a second posting. The dues form did need the UI guard: its partial amount could be submitted again before React cleared the fields. The fix changes only that form's gesture handling; it does not change collection arithmetic or payment semantics.

All collection browser runs exited 0; their captured page-error and HTTP-error arrays were empty. The fixed collection probe asserted both the single invoice payment and the partial-dues balance/retry behavior.

## Verification

All commands used the temporary direct Node `24.24.0` runtime.

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0; JavaScript-API compiler reported no type errors |
| `npm run lint` | exit 0; no ESLint errors |
| `npm run verify:accounting` | exit 0; **64 passed, 0 failed** |
| `npm run verify:inventory` | exit 0; **9 verification groups passed** |
| `npm run verify:billing` | exit 0; **25 passed, 0 failed** |
| `npm run verify` | exit 0; full suite passed, including **31 Neon tests** and **245 replication checks** |
| `npm run build` | exit 0; production build completed |
| Synthetic Chromium before/after probe | both exit 0; fixed assertions passed; captured error arrays empty |
| Synthetic Chromium collection probe | before/after exit 0; invoice payment and partial-dues assertions passed; captured error arrays empty |

The Node 24 module-type performance warning already documented in F01 remains non-fatal; it was not suppressed or used as a reason to change package-wide module semantics.

## Skill, license, and script review

- The `.claude/skills` tree is unchanged since F01; the prior pinned blob provenance remains in `artifacts/f01-review/skill-provenance.json`.
- The five skill guides and local license notices were inspected. Four skills have local license texts. `react-best-practices` retains only an upstream MIT declaration notice; the pinned 479-entry upstream tree has no standalone license/notice or copyright attribution, so that guidance remains excluded and clearance remains open.
- A read-only AST inventory parsed **65 Python files** (37 skill files and 28 project scripts) with **zero syntax failures**. No skill helper, credential/network-capable release script, or subprocess/socket helper was executed. Details are in `artifacts/f02-review/skill-license-script-review.json` and `static-python-audit.json`.
- This is a static inventory, not legal clearance or a dynamic audit of every standalone release helper. Existing `npm run verify` covers the project checks listed above.

## Scope and remaining gates

- No schema, migration, payment/collection arithmetic, authentication, or hosted-service changes were made.
- No real PostgreSQL, staging, production database, deployment, infrastructure, physical-device, installed-native, or release-signing acceptance was performed.
- No real screen reader, human visual design approval, or native linguistic review was performed. Chromium measurements are supporting evidence, not WCAG certification.
- Unresolved React material remains excluded. Existing skill/license and external release gates remain open.
- **Production remains NO-GO.** These are local, bounded fixes with synthetic evidence, not a release approval.
