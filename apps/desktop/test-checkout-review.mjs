import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCheckoutRequestFromReview,
  buildTransactionKey,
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
