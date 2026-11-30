# Sornio retail & financial glossary

Status: living terminology standard · Assamese column is a **draft awaiting linguistic
review** · Last updated: 2026-11-29

This glossary fixes the meaning of retail and financial terms across all 22 languages
so a shopkeeper sees the same concept everywhere. It is the terminology authority for
translation; the catalogue (`apps/desktop/src/locales/<code>.json`) is the shipped
copy. Where the two differ, the glossary wins and the catalogue is corrected.

## Principles

1. **Meaning before words.** Translate the shopkeeper's concept (udhaar, change due,
   drawer cash), not a literal English word. Prefer the term a counter clerk actually
   uses in that language.
2. **One concept, one term.** A term is used consistently across navigation, panels,
   receipts, errors and tooltips. Do not vary synonyms for the same concept.
3. **Codes and identifiers stay Latin.** Language codes, operation/invoice/customer
   IDs, SKUs, `UPI`, `GST`/`CGST`/`SGST`/`IGST`, `SHA-256`, `CSV`, `LAN`, `CA`, `IST`,
   `Windows`, `Sornio`, the `owner` account name, and keyboard keys (`F2`…`F8`,
   `Enter`, `Escape`) are never translated or transliterated. They are machine
   identifiers or pan-Indian acronyms.
4. **Money and quantity are values, not words.** The rupee sign `₹`, integer paise and
   integer milli quantities are never altered by translation. Only display glyphs and
   grouping change; editable inputs stay Latin ASCII (see the testing standard).
5. **No fabricated approval.** Every non-English term below is a draft until a native
   reviewer signs off. The Assamese catalogue and registry say "awaiting linguistic
   review".

## Core retail & financial terms (shipped Assamese draft)

These appear in the desktop catalogue today. Assamese (`as`) is Bengali script with
Assamese ৰ/ৱ. **All awaiting native review.**

| English (source) | Assamese draft | Domain / note |
| --- | --- | --- |
| Checkout | চেকআউট | Retail operation; counter sale entry |
| Items & stock | সামগ্ৰী আৰু মজুত | Inventory |
| Customers & credit | গ্ৰাহক আৰু ধাৰ | Customers + udhaar ledger |
| Payments & closing | পৰিশোধ আৰু সমাপ্তি | Payment register + cashier day close |
| Tax (%) | কৰ (%) | Single combined tax rate (see GST note) |
| Subtotal | উপ-মুঠ | Pre-tax line sum |
| Total | মুঠ | Grand total |
| Saved total | সংৰক্ষিত মুঠ | Receipt total snapshot |
| Cash | নগদ | Tender |
| Credit | ধাৰ | Udhaar / customer credit |
| Customer credit | গ্ৰাহকৰ ধাৰ | Credit allocated to a customer |
| Cash received | নগদ প্ৰাপ্ত হ'ল | Receipt cash line |
| Cash recorded | নগদ দৰ্জ কৰা হৈছে | Payment status: cash posted |
| Credit due | ধাৰ বাকী | Payment status: outstanding credit |
| Credit receivable | প্ৰাপ্য ধাৰ | Ledger balance owed to the shop |
| Outstanding | বাকী | Unpaid balance |
| Overdue | মেয়াদোত্তীৰ্ণ | Past the due date |
| Cash repayment | নগদ পৰিশোধ | Collection against udhaar |
| Write off due | বাকী মাফ কৰক | Authorized correction |
| Reverse a credit entry | এটা ধাৰ প্ৰবিষ্টি ওলোটা কৰক | Authorized reversal, history retained |
| Refund | ধন ঘূৰাই দিয়া | Money returned to customer |
| Digital refund pending | ডিজিটেল ধন ঘূৰাই দিয়া বাকী | UPI/card refund awaiting settlement |
| Pending — unverified | বাকী — অসত্যাপিত | Digital payment recorded, not verified |
| Manually matched — not externally verified | হাতেৰে মিলোৱা — বাহ্যিকভাৱে সত্যাপিত নহয় | Bank-statement match ≠ gateway verification |
| Cash out | নগদ খৰচ | Cash paid out on a return |
| Credit reduction | ধাৰ হ্ৰাস | Udhaar reduced by a return |
| Pending payment canceled | বাতিল কৰা বাকী পৰিশোধ | Unverified digital intent canceled |
| Opening float | আৰম্ভণি নগদ | Drawer starting cash |
| Net cash movements | নিকা নগদ চলাচল | Sum of cash in/out |
| Expected drawer cash | প্ৰত্যাশিত ট্ৰে নগদ | Float + net cash |
| Counted (cash) | গণনা কৰা | Physical count at closing |
| Variance | তাৰতম্য | Counted − expected |
| Closing | সমাপ্তি | Cashier day close |
| Credit limit | ধাৰ সীমা | Maximum udhaar allowed |
| Credit entry | ধাৰ প্ৰবিষ্টি | A ledger posting |
| UPI | UPI | Kept Latin (pan-Indian acronym) |
| Card (unverified) | কাৰ্ড (অসত্যাপিত) | Card intent, not verified |

## GST and statutory terms (canonical; not yet itemized on desktop)

The desktop currently posts a **single combined tax** (`taxBasisPoints`) and prints
"Tax"; the receipt explicitly disclaims GST tax-invoice compliance
(`Local sales receipt. GST tax-invoice compliance is not claimed.`). There is no
itemized CGST/SGST/IGST split, no MRP field, and no round-off or change-due line in the
desktop store yet. The terms below are the **canonical terminology** to use when those
features arrive (and for the web product), so all languages stay consistent. The
acronyms stay Latin in every language; the expansions are translated.

| Term | Treatment | Meaning |
| --- | --- | --- |
| GST | Latin acronym `GST` | Goods and Services Tax |
| CGST | Latin acronym `CGST` | Central GST (intra-state central share) |
| SGST | Latin acronym `SGST` | State GST (intra-state state share) |
| IGST | Latin acronym `IGST` | Integrated GST (inter-state) |
| GSTIN | Latin acronym `GSTIN` | GST identification number |
| Tax invoice | translated | A GST-compliant invoice (distinct from a sales receipt) |
| Round-off | translated | Paise rounding adjustment to a whole rupee |
| Change due | translated | Cash returned to the customer above the total |
| Reconciliation | translated | Matching recorded payments to a bank/terminal statement |
| Outstanding / credit / debit | translated | See core table; debit = shop owes, credit = customer owes |

When GST itemization is implemented, the Assamese expansions and the round-off /
change-due / reconciliation terms must be added to the catalogue and reviewed; they
are intentionally **not** invented as approved copy now.

## Reconciliation & verification vocabulary (trust-critical)

Sornio is offline and has **no payment gateway**. The language must never imply that a
recorded UPI/card amount is verified money. Keep these distinctions sharp in every
language:

- **Recorded** ≠ **verified**. A digital payment is recorded as pending/unverified.
- **Manual match** (a clerk compared a bank statement) ≠ **external verification**
  (a gateway/settlement confirmation). The desktop only does manual matching.
- **Printing** a receipt does not change the saved sale and does not prove paper was
  produced. Receipt and statement copy must keep this disclaimer.

## Review checklist for each language's glossary

- [ ] Every core term rendered in the target script, consistent across surfaces.
- [ ] Codes/acronyms/IDs kept Latin; no transliteration of identifiers.
- [ ] Udhaar/credit, outstanding, overdue, refund, reconciliation distinctions preserved.
- [ ] Verification vocabulary never overclaims (recorded vs verified, manual vs external).
- [ ] Money/quantity values untouched; `₹` preserved; editable inputs Latin.
- [ ] Native reviewer recorded in `22-language-progress.md` (never fabricated).