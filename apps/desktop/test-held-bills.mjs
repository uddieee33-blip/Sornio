import test from 'node:test';
import assert from 'node:assert/strict';
import { heldDraftInput } from './src/held-bills.ts';
const amounts = { cash: '600', upi: '', card: '', credit: '400' };
const draft = (quantity = '1.25', overrides = {}) => heldDraftInput([{ productId: 'rice', typedQuantity: quantity }], '0', 'retail', 'customer', { ...amounts, ...overrides }, { upi: '', card: '' }, 'Waiting');
test('held measured quantity and partial tender remain exact', () => {
  const result = draft(); assert.equal(result.lines[0].quantityMilli, 1250);
  assert.deepEqual(result.payments.map(p => p.amountPaise), [60000, 40000]);
});
test('underallocated unfinished bills may be held', () => assert.equal(draft('1', { credit: '' }).payments.length, 1));
test('malformed amounts and quantities are refused before persistence', () => {
  for (const input of ['-1', '1e3', '0', '1.0001', 'NaN']) assert.throws(() => draft(input));
  assert.throws(() => draft('1', { cash: '600.001' }));
});
test('discounts are validated and carried into the held draft', () => {
  const discounted = heldDraftInput([{ productId: 'rice', typedQuantity: '2' }], '0', 'cash', '', { cash: '', upi: '', card: '', credit: '' }, { upi: '', card: '' }, '', [{ lineIndex: 0, kind: 'item_percent', basisPoints: 1000, amountPaise: null, reason: 'Counter offer' }]);
  assert.equal(discounted.discounts.length, 1);
  assert.equal(discounted.discounts[0].basisPoints, 1000);
  assert.equal(discounted.authorizedBy, null);
  const authorised = heldDraftInput([{ productId: 'rice', typedQuantity: '1' }], '0', 'cash', '', { cash: '', upi: '', card: '', credit: '' }, { upi: '', card: '' }, '', [{ lineIndex: null, kind: 'invoice_fixed', basisPoints: null, amountPaise: 500, reason: 'Damaged box' }], 'manager-1');
  assert.equal(authorised.authorizedBy, 'manager-1');
});
test('invalid discounts are refused before persistence', () => {
  const base = [{ productId: 'rice', typedQuantity: '1' }];
  const amounts = { cash: '', upi: '', card: '', credit: '' };
  const refs = { upi: '', card: '' };
  assert.throws(() => heldDraftInput(base, '0', 'cash', '', amounts, refs, '', [{ lineIndex: 1, kind: 'item_fixed', basisPoints: null, amountPaise: 100, reason: 'x' }]));
  assert.throws(() => heldDraftInput(base, '0', 'cash', '', amounts, refs, '', [{ lineIndex: 0, kind: 'item_percent', basisPoints: 10001, amountPaise: null, reason: 'x' }]));
  assert.throws(() => heldDraftInput(base, '0', 'cash', '', amounts, refs, '', [{ lineIndex: null, kind: 'invoice_fixed', basisPoints: null, amountPaise: 0, reason: 'x' }]));
  assert.throws(() => heldDraftInput(base, '0', 'cash', '', amounts, refs, '', [{ lineIndex: 0, kind: 'invoice_percent', basisPoints: 500, amountPaise: null, reason: 'x' }]));
  assert.throws(() => heldDraftInput(base, '0', 'cash', '', amounts, refs, '', [{ lineIndex: 0, kind: 'item_percent', basisPoints: 500, amountPaise: null, reason: '' }]));
});
