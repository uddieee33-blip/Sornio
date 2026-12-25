import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCheckoutRequestFromReview,
  buildTransactionKey,
  checkoutTotalsBreakdown,
  classifyQuoteError,
  isReviewedSaleInvalidatedByQuote,
  isReviewedSaleInvalidatedByState,
  resolvePendingReview,
} from './src/checkout-review.ts';

const baseProduct = {
  id: 'cloth',
  name: 'Review cloth',
  sku: 'CLOTH',
  unit: 'metre',
  unitPricePaise: 1999,
  stockMilli: 3000,
  revision: 1,
};

const baseSnapshot = {
  quoteKey: '{"lines":[{"productId":"cloth","expectedRevision":1,"quantityMilli":500}]}',
  quoteEpoch: 1,
  transactionKey: buildTransactionKey({
    quoteKey: '{"lines":[{"productId":"cloth","expectedRevision":1,"quantityMilli":500}]}',
    quoteEpoch: 1,
    tender: 'cash',
    customer: '',
    paymentAmounts: { cash: '', upi: '', card: '', credit: '' },
    paymentReferences: { upi: '', card: '' },
  }),
  taxBasisPoints: 500,
  gstEnabled: true,
  preview: {
    subtotalPaise: 1000,
    taxPaise: 50,
    totalPaise: 1050,
    lineTotalsPaise: [1000],
    reviewDigest: 'a'.repeat(64),
  },
  lines: [
    {
      productId: 'cloth',
      name: 'Review cloth',
      unit: 'metre',
      unitPricePaise: 1999,
      expectedRevision: 1,
      quantityMilli: 500,
      lineTotalPaise: 1000,
    },
  ],
  discounts: [],
  discountTotalPaise: 0,
  authorizedBy: null,
  canApproveDiscounts: true,
  tender: 'cash',
  customerId: null,
  customerName: null,
  creditSplitPaise: 0,
  retailPayments: [],
};

test('frozen review snapshot builds the exact reviewed CheckoutRequest independent of later mutations', () => {
  const req = buildCheckoutRequestFromReview(baseSnapshot, 'op-1234');
  assert.deepEqual(req, {
    operationId: 'op-1234',
    taxBasisPoints: 500,
    expectedTotalPaise: 1050,
    reviewDigest: 'a'.repeat(64),
    tender: 'cash',
    customerId: null,
    lines: [{ productId: 'cloth', expectedRevision: 1, quantityMilli: 500 }],
    discounts: [],
    authorizedBy: null,
  });
});

test('late quote with same gross total but different reviewDigest invalidates frozen review', () => {
  const sameGrossDifferentDigest = {
    key: baseSnapshot.quoteKey,
    epoch: 2,
    status: 'ready',
    preview: {
      subtotalPaise: 1000,
      taxPaise: 50,
      totalPaise: 1050,
      lineTotalsPaise: [1000],
      reviewDigest: 'b'.repeat(64),
    },
  };
  assert.equal(isReviewedSaleInvalidatedByQuote(baseSnapshot, sameGrossDifferentDigest), true);

  const identicalDigest = {
    key: baseSnapshot.quoteKey,
    epoch: 2,
    status: 'ready',
    preview: {
      ...baseSnapshot.preview,
    },
  };
  assert.equal(isReviewedSaleInvalidatedByQuote(baseSnapshot, identicalDigest), false);
});

test('background state refresh invalidates review on revision, price, stock shortfall or GST toggle', () => {
  assert.equal(isReviewedSaleInvalidatedByState(baseSnapshot, [baseProduct], true), false);
  assert.equal(isReviewedSaleInvalidatedByState(baseSnapshot, [{ ...baseProduct, revision: 2 }], true), true);
  assert.equal(isReviewedSaleInvalidatedByState(baseSnapshot, [{ ...baseProduct, unitPricePaise: 2100 }], true), true);
  assert.equal(isReviewedSaleInvalidatedByState(baseSnapshot, [{ ...baseProduct, stockMilli: 400 }], true), true);
  assert.equal(isReviewedSaleInvalidatedByState(baseSnapshot, [baseProduct], false), true);
  assert.equal(isReviewedSaleInvalidatedByState(baseSnapshot, [], true), true);
});

test('pending F4 review fulfills only when exact cart and transaction identity remain unchanged', () => {
  const pending = {
    quoteKey: baseSnapshot.quoteKey,
    quoteEpoch: 1,
    transactionKey: baseSnapshot.transactionKey,
  };
  // Still waiting when quote has not arrived yet.
  assert.equal(resolvePendingReview(pending, baseSnapshot.transactionKey, baseSnapshot.quoteKey, 1, null), 'waiting');
  // Ready when matching quote arrives.
  assert.equal(
    resolvePendingReview(pending, baseSnapshot.transactionKey, baseSnapshot.quoteKey, 1, {
      key: baseSnapshot.quoteKey,
      epoch: 1,
      status: 'ready',
      preview: baseSnapshot.preview,
    }),
    'ready',
  );
  // Error when matching quote fails.
  assert.equal(
    resolvePendingReview(pending, baseSnapshot.transactionKey, baseSnapshot.quoteKey, 1, {
      key: baseSnapshot.quoteKey,
      epoch: 1,
      status: 'error',
      code: 'stock_conflict',
      message: 'Stock changed',
      recoverable: true,
    }),
    'error',
  );
  // Cancelled immediately if user changes cart, tax, tender, or payment while pending.
  const editedTxKey = buildTransactionKey({
    quoteKey: baseSnapshot.quoteKey,
    quoteEpoch: 1,
    tender: 'credit',
    customer: 'customer-1',
    paymentAmounts: { cash: '', upi: '', card: '', credit: '' },
    paymentReferences: { upi: '', card: '' },
  });
  assert.equal(
    resolvePendingReview(pending, editedTxKey, baseSnapshot.quoteKey, 1, {
      key: baseSnapshot.quoteKey,
      epoch: 1,
      status: 'ready',
      preview: baseSnapshot.preview,
    }),
    'cancel',
  );
});

test('quote error classification produces clear recovery explanations for stock and tax conflicts', () => {
  const copy = {
    stockConflict: 'Stock changed copy',
    staleReview: 'Stale review copy',
    itemChanged: 'Item changed copy',
    fallback: 'Fallback copy',
  };
  assert.deepEqual(classifyQuoteError('stock_conflict', 'raw', copy), { message: 'Stock changed copy', recoverable: true });
  assert.deepEqual(classifyQuoteError('stale_review', 'raw', copy), { message: 'Stale review copy', recoverable: true });
  assert.deepEqual(classifyQuoteError('product_missing', 'raw', copy), { message: 'Item changed copy', recoverable: true });
  assert.deepEqual(classifyQuoteError('unavailable', 'Transport failed', copy), { message: 'Transport failed', recoverable: true });
  assert.deepEqual(classifyQuoteError(null, '', copy), { message: 'Fallback copy', recoverable: true });
});

test('checkout totals breakdown reconciles exclusive GST with discounts without double-counting', () => {
  // 2 × ₹100.00, 10% discount (₹20.00) → taxable ₹180.00 + 18% GST ₹32.40 = ₹212.40.
  const preview = { subtotalPaise: 18000, taxPaise: 3240, totalPaise: 21240, lineTotalsPaise: [18000], reviewDigest: 'x' };
  assert.deepEqual(checkoutTotalsBreakdown(preview, 2000, true, 'exclusive'), {
    taxIncluded: false,
    itemsTotalPaise: 20000,
    discountPaise: 2000,
    taxablePaise: 18000,
    taxPaise: 3240,
    totalPaise: 21240,
    reconciles: true,
  });
});

test('checkout totals breakdown reconciles inclusive GST with discounts without re-adding tax', () => {
  // gst.rs inclusive: shelf 2 × ₹118.00 = ₹236.00 − 10% discount ₹23.60 = net ₹212.40;
  // included tax = 21240 × 1800 / 11800 = ₹32.40; taxable = ₹180.00.
  const preview = { subtotalPaise: 18000, taxPaise: 3240, totalPaise: 21240, lineTotalsPaise: [18000], reviewDigest: 'x' };
  const breakdown = checkoutTotalsBreakdown(preview, 2360, true, 'inclusive');
  assert.deepEqual(breakdown, {
    taxIncluded: true,
    itemsTotalPaise: 23600,
    discountPaise: 2360,
    taxablePaise: 18000,
    taxPaise: 3240,
    totalPaise: 21240,
    reconciles: true,
  });
  assert.equal(breakdown.itemsTotalPaise - breakdown.discountPaise, breakdown.totalPaise);
  assert.equal(breakdown.taxablePaise + breakdown.taxPaise, breakdown.totalPaise);
});

test('checkout totals breakdown treats scalar tax as added even if pricingMode is stale, and flags non-reconciling quotes', () => {
  const scalar = { subtotalPaise: 9000, taxPaise: 1620, totalPaise: 10620, lineTotalsPaise: [9000], reviewDigest: 'x' };
  const breakdown = checkoutTotalsBreakdown(scalar, 1000, false, 'inclusive');
  assert.equal(breakdown.taxIncluded, false);
  assert.equal(breakdown.itemsTotalPaise, 10000);
  assert.equal(breakdown.reconciles, true);

  const inconsistent = { subtotalPaise: 9000, taxPaise: 1620, totalPaise: 99999, lineTotalsPaise: [9000], reviewDigest: 'x' };
  assert.equal(checkoutTotalsBreakdown(inconsistent, 1000, false, 'exclusive').reconciles, false);
  const overflow = { subtotalPaise: Number.MAX_SAFE_INTEGER, taxPaise: 100, totalPaise: 100, lineTotalsPaise: [], reviewDigest: 'x' };
  assert.equal(checkoutTotalsBreakdown(overflow, 100, false, 'exclusive').reconciles, false);
});


test('received cash changes deferred review identity but never enters native checkout request', () => {
  const fields = { quoteKey: 'q', quoteEpoch: 1, tender: 'cash', customer: '', paymentAmounts: {cash:'',upi:'',card:'',credit:''}, paymentReferences:{upi:'',card:''} };
  const first = buildTransactionKey({...fields, cashReceived:'20'});
  const changed = buildTransactionKey({...fields, cashReceived:'25'});
  assert.notEqual(first, changed);
  assert.equal(resolvePendingReview({quoteKey:'q', quoteEpoch:1, transactionKey:first}, changed, 'q', 1, null), 'cancel');
  const req = buildCheckoutRequestFromReview({...baseSnapshot, cashTender:{allocatedPaise:1050,receivedPaise:2000,changePaise:950,assumedExact:false}}, 'op-1234');
  assert.equal('cashTender' in req, false);
  assert.equal(req.expectedTotalPaise, 1050);
});
