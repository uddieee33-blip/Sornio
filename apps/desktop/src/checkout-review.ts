import type { NativeDiscount } from '../../../packages/business-domain/src/native-invoice';
import type { Product } from './billing-types';
import type { CheckoutRequest } from './retail-types';

export type NativeQuotePreview = {
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  lineTotalsPaise: number[];
  reviewDigest?: string;
};

export type NativeQuoteState =
  | { key: string; epoch: number; status: 'ready'; preview: NativeQuotePreview }
  | { key: string; epoch: number; status: 'error'; code: string | null; message: string; recoverable: boolean };

export type PendingReviewRequest = {
  quoteKey: string;
  quoteEpoch: number;
  transactionKey: string;
};

export type ReviewedSaleLine = {
  productId: string;
  name: string;
  unit: string;
  unitPricePaise: number;
  expectedRevision: number;
  quantityMilli: number;
  lineTotalPaise: number;
};

export type ReviewedRetailPayment = {
  method: 'cash' | 'upi' | 'card' | 'credit';
  label: string;
  amountPaise: number;
  reference: string;
};

export type PricingMode = 'inclusive' | 'exclusive';

export type ReviewedSaleSnapshot = {
  quoteKey: string;
  quoteEpoch: number;
  transactionKey: string;
  taxBasisPoints: number;
  gstEnabled: boolean;
  pricingMode?: PricingMode;
  preview: NativeQuotePreview;
  lines: ReviewedSaleLine[];
  discounts: NativeDiscount[];
  discountTotalPaise: number;
  authorizedBy: string | null;
  canApproveDiscounts: boolean;
  tender: 'cash' | 'credit' | 'retail';
  customerId: string | null;
  customerName: string | null;
  creditSplitPaise: number;
  retailPayments: ReviewedRetailPayment[];
  cashTender: { allocatedPaise: number; receivedPaise: number; changePaise: number; assumedExact: boolean } | null;
};

export type TransactionKeyInput = {
  quoteKey: string | null;
  quoteEpoch: number;
  tender: 'cash' | 'credit' | 'retail';
  customer: string;
  paymentAmounts: { cash: string; upi: string; card: string; credit: string };
  paymentReferences: { upi: string; card: string };
  cashReceived?: string;
};

export function buildTransactionKey(input: TransactionKeyInput): string {
  return JSON.stringify([
    input.quoteKey,
    input.quoteEpoch,
    input.tender,
    input.customer,
    input.paymentAmounts.cash,
    input.paymentAmounts.upi,
    input.paymentAmounts.card,
    input.paymentAmounts.credit,
    input.paymentReferences.upi,
    input.paymentReferences.card,
    input.cashReceived ?? '',
  ]);
}

export type QuoteErrorCopy = {
  stockConflict: string;
  staleReview: string;
  itemChanged: string;
  fallback: string;
};

export function classifyQuoteError(
  code: string | null,
  rawMessage: string,
  copy: QuoteErrorCopy,
): { message: string; recoverable: boolean } {
  if (code === 'stock_conflict') {
    return { message: copy.stockConflict, recoverable: true };
  }
  if (code === 'stale_review') {
    return { message: copy.staleReview, recoverable: true };
  }
  if (code === 'product_missing' || code === 'invalid_product') {
    return { message: copy.itemChanged, recoverable: true };
  }
  return { message: rawMessage || copy.fallback, recoverable: true };
}

export function buildCheckoutRequestFromReview(
  reviewed: ReviewedSaleSnapshot,
  operationId: string,
): CheckoutRequest {
  return {
    operationId,
    taxBasisPoints: reviewed.taxBasisPoints,
    expectedTotalPaise: reviewed.preview.totalPaise,
    reviewDigest: reviewed.preview.reviewDigest ?? null,
    tender: reviewed.tender,
    customerId:
      reviewed.tender === 'credit'
        ? reviewed.customerId
        : reviewed.tender === 'retail' && reviewed.creditSplitPaise > 0
          ? reviewed.customerId
          : null,
    lines: reviewed.lines.map(line => ({
      productId: line.productId,
      expectedRevision: line.expectedRevision,
      quantityMilli: line.quantityMilli,
    })),
    discounts: reviewed.discounts.map(discount => ({ ...discount })),
    authorizedBy: reviewed.authorizedBy,
  };
}

export function isReviewedSaleInvalidatedByState(
  reviewed: ReviewedSaleSnapshot,
  nextProducts: readonly Product[],
  nextGstEnabled: boolean,
): boolean {
  if (Boolean(nextGstEnabled) !== reviewed.gstEnabled) return true;
  const byId = new Map(nextProducts.map(product => [product.id, product]));
  for (const line of reviewed.lines) {
    const current = byId.get(line.productId);
    if (!current) return true;
    if (current.revision !== line.expectedRevision) return true;
    if (current.unitPricePaise !== line.unitPricePaise) return true;
    if (current.stockMilli < line.quantityMilli) return true;
  }
  return false;
}

export function isReviewedSaleInvalidatedByQuote(
  reviewed: ReviewedSaleSnapshot,
  quote: NativeQuoteState | null,
): boolean {
  if (!quote) return false;
  if (quote.key !== reviewed.quoteKey && quote.epoch <= reviewed.quoteEpoch) return false;
  if (quote.status === 'error') return true;
  if (reviewed.preview.reviewDigest || quote.preview.reviewDigest) {
    if (quote.preview.reviewDigest !== reviewed.preview.reviewDigest) return true;
  }
  return (
    quote.preview.totalPaise !== reviewed.preview.totalPaise ||
    quote.preview.subtotalPaise !== reviewed.preview.subtotalPaise ||
    quote.preview.taxPaise !== reviewed.preview.taxPaise ||
    quote.preview.lineTotalsPaise.length !== reviewed.preview.lineTotalsPaise.length ||
    quote.preview.lineTotalsPaise.some((value, index) => value !== reviewed.preview.lineTotalsPaise[index])
  );
}

export type PendingReviewResolution = 'waiting' | 'cancel' | 'ready' | 'error';

export function resolvePendingReview(
  pendingReview: PendingReviewRequest,
  currentTransactionKey: string,
  currentQuoteKey: string | null,
  currentQuoteEpoch: number,
  quote: NativeQuoteState | null,
): PendingReviewResolution {
  if (
    currentQuoteKey !== pendingReview.quoteKey ||
    currentQuoteEpoch !== pendingReview.quoteEpoch ||
    currentTransactionKey !== pendingReview.transactionKey
  ) {
    return 'cancel';
  }
  if (!quote || quote.key !== pendingReview.quoteKey || quote.epoch !== pendingReview.quoteEpoch) {
    return 'waiting';
  }
  return quote.status === 'error' ? 'error' : 'ready';
}

export type CheckoutTotalsBreakdown = {
  taxIncluded: boolean;
  itemsTotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
  /** True only when every displayed row adds up to the native total exactly. */
  reconciles: boolean;
};

/**
 * Build an additive counter breakdown from authoritative native quote paise.
 *
 * Native `subtotalPaise` is ALWAYS the post-discount taxable value (net of
 * included tax when GST pricing is inclusive), and native posting guarantees
 * `subtotalPaise + taxPaise === totalPaise`. Subtracting the discount from
 * `subtotalPaise` again — as the initial R25 layout did — double-counts it.
 *
 * - Exclusive GST / scalar tax: itemsTotal − discount = taxable; taxable + tax = total.
 * - Inclusive GST:              itemsTotal (tax incl.) − discount = total;
 *                               taxable + included tax = total (tax shown, not re-added).
 */
export function checkoutTotalsBreakdown(
  preview: NativeQuotePreview,
  discountTotalPaise: number,
  gstEnabled: boolean,
  pricingMode: PricingMode = 'exclusive',
): CheckoutTotalsBreakdown {
  const taxIncluded = gstEnabled && pricingMode === 'inclusive';
  const discountPaise = Number.isSafeInteger(discountTotalPaise) && discountTotalPaise > 0 ? discountTotalPaise : 0;
  const itemsTotalPaise = (taxIncluded ? preview.totalPaise : preview.subtotalPaise) + discountPaise;
  const safe = [preview.subtotalPaise, preview.taxPaise, preview.totalPaise, discountPaise, itemsTotalPaise]
    .every(value => Number.isSafeInteger(value) && value >= 0);
  const reconciles = safe
    && preview.subtotalPaise + preview.taxPaise === preview.totalPaise
    && (taxIncluded
      ? itemsTotalPaise - discountPaise === preview.totalPaise
      : itemsTotalPaise - discountPaise === preview.subtotalPaise);
  return {
    taxIncluded,
    itemsTotalPaise,
    discountPaise,
    taxablePaise: preview.subtotalPaise,
    taxPaise: preview.taxPaise,
    totalPaise: preview.totalPaise,
    reconciles,
  };
}
