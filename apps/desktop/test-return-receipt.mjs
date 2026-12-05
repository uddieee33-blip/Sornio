import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyReturnGst,
  extractSavedReturnData,
  returnDispositionLabel,
} from './src/return-receipt-helpers.ts';

const sampleReturn = {
  invoiceId: 'inv-100',
  subtotalPaise: 10000,
  taxPaise: 500,
  totalPaise: 10500,
  cashOutPaise: 6000,
  pendingRefundIds: ['refund:ret-1:0'],
  stockRestored: true,
  returnLines: [
    { lineIndex: 0, quantityMilli: 1000, disposition: 'sellable' },
    { lineIndex: 1, quantityMilli: 500, disposition: 'damaged' },
  ],
};

test('extractSavedReturnData validates persisted return receipt fields strictly', () => {
  assert.deepEqual(extractSavedReturnData(sampleReturn), sampleReturn);
  assert.equal(extractSavedReturnData(undefined), null);
  assert.equal(extractSavedReturnData({ invoiceId: 'inv-100' }), null);
  assert.equal(extractSavedReturnData({ ...sampleReturn, totalPaise: 10.5 }), null);
});

test('classifyReturnGst accepts only matching persisted sales_return GST snapshots', () => {
  const validDoc = {
    documentId: 'ret-1',
    kind: 'sales_return',
    componentsKnown: true,
    shopGstin: '03AABCU9603R1ZX',
    taxablePaise: 10000,
    cgstPaise: 250,
    sgstPaise: 250,
    igstPaise: 0,
    cessPaise: 0,
    discountPaise: 0,
    grossPaise: 10500,
    lines: [],
  };
  assert.deepEqual(classifyReturnGst('ret-1', sampleReturn, null), { status: 'absent' });
  assert.deepEqual(classifyReturnGst('ret-1', sampleReturn, validDoc), { status: 'valid', document: validDoc });
  // Wrong document kind, wrong documentId, or inconsistent component total must block printing.
  assert.deepEqual(classifyReturnGst('ret-1', sampleReturn, { ...validDoc, kind: 'sale' }), { status: 'inconsistent' });
  assert.deepEqual(classifyReturnGst('ret-2', sampleReturn, validDoc), { status: 'inconsistent' });
  assert.deepEqual(classifyReturnGst('ret-1', sampleReturn, { ...validDoc, cgstPaise: 300 }), { status: 'inconsistent' });
  assert.deepEqual(classifyReturnGst('ret-1', sampleReturn, { ...validDoc, grossPaise: 10600 }), { status: 'inconsistent' });
});

test('returnDispositionLabel maps sellable, damaged and no_restock explicitly', () => {
  assert.equal(returnDispositionLabel(undefined), 'Restocked');
  assert.equal(returnDispositionLabel('sellable'), 'Restocked');
  assert.equal(returnDispositionLabel('damaged'), 'Damaged — not restocked');
  assert.equal(returnDispositionLabel('no_restock'), 'Not restocked');
});
