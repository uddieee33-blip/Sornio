import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPaiseInput } from './src/billing-types.ts';
import { parseFixedDecimal } from '../../packages/business-domain/src/fixed-decimal.ts';

// Regression for the installed-GST rate-change refusal (R23 round 10): the item
// GST editor pre-populated "Fixed cess per unit (₹)" with formatPaiseInput's
// blank-for-zero default, but saveTax requires an explicit parseable zero
// (parseFixedDecimal('') === null). Loading a saved row whose fixed cess is 0 and
// pressing Save failed its own validation: "Enter percentages to 2 decimals and
// the fixed cess in rupees. Use 0 for an explicit zero." The editor must derive
// the same draft fields InventoryPanel.draftFromRow derives, and every numeric
// field must round-trip through saveTax's parse without the operator re-typing 0.

// Mirror of InventoryPanel.draftFromRow's numeric field derivation.
function draftFields(row) {
  return {
    ratePercent: row ? String(row.rateBps / 100) : '',
    cessPercent: row ? String(row.cessBps / 100) : '',
    cessFixedRupees: row ? formatPaiseInput(row.cessFixedPaise, '0') : '',
  };
}

// saveTax's guard: each field must parse (signed, scale 2) to a non-negative number.
function saveTaxParses(fields) {
  const rate = parseFixedDecimal(fields.ratePercent, 2, true);
  const cess = parseFixedDecimal(fields.cessPercent, 2, true);
  const fixed = parseFixedDecimal(fields.cessFixedRupees, 2, true);
  return rate !== null && cess !== null && fixed !== null && rate >= 0 && cess >= 0 && fixed >= 0;
}

test('a saved zero-fixed-cess row round-trips through the editor validation', () => {
  const row = { rateBps: 1200, cessBps: 0, cessFixedPaise: 0, revision: 1 };
  const fields = draftFields(row);
  assert.equal(fields.cessFixedRupees, '0', 'zero fixed cess must render as an explicit 0, not blank');
  assert.ok(saveTaxParses(fields), 'a saved row must save unchanged without re-typing 0');
  assert.equal(parseFixedDecimal(fields.cessFixedRupees, 2, true), 0);
});

test('the blank-for-zero default is the defect that failed validation', () => {
  // Documents why draftFromRow must pass '0': the default renders zero as blank.
  assert.equal(formatPaiseInput(0), '');
  assert.equal(parseFixedDecimal(formatPaiseInput(0), 2, true), null);
  assert.equal(parseFixedDecimal(formatPaiseInput(0, '0'), 2, true), 0);
});

test('a non-zero fixed cess round-trips to the same paise', () => {
  const row = { rateBps: 1800, cessBps: 100, cessFixedPaise: 150, revision: 2 };
  const fields = draftFields(row);
  assert.equal(fields.cessFixedRupees, '1.50');
  assert.ok(saveTaxParses(fields));
  assert.equal(parseFixedDecimal(fields.cessFixedRupees, 2, true), 150);
  assert.equal(parseFixedDecimal(fields.ratePercent, 2, true), 1800);
  assert.equal(parseFixedDecimal(fields.cessPercent, 2, true), 100);
});

test('a whole-rupee fixed cess renders without a fractional part and parses', () => {
  const fields = draftFields({ rateBps: 500, cessBps: 0, cessFixedPaise: 200, revision: 1 });
  assert.equal(fields.cessFixedRupees, '2');
  assert.equal(parseFixedDecimal(fields.cessFixedRupees, 2, true), 200);
  assert.ok(saveTaxParses(fields));
});

test('a new item (no saved row) leaves the fields blank for the operator', () => {
  const fields = draftFields(undefined);
  assert.deepEqual(fields, { ratePercent: '', cessPercent: '', cessFixedRupees: '' });
});
