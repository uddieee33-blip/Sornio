import type { ReturnLine } from './retail-types';
import type { ReceiptGstDocument, ReceiptGstState } from './receipt-gst';

export type SavedReturnData = {
  invoiceId: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  cashOutPaise: number;
  pendingRefundIds: string[];
  stockRestored: boolean;
  returnLines: ReturnLine[];
};

export function extractSavedReturnData(raw: Record<string, unknown> | undefined): SavedReturnData | null {
  if (!raw) return null;
  if (
    typeof raw.invoiceId !== 'string'
    || typeof raw.subtotalPaise !== 'number'
    || typeof raw.taxPaise !== 'number'
    || typeof raw.totalPaise !== 'number'
    || typeof raw.cashOutPaise !== 'number'
    || !Number.isSafeInteger(raw.subtotalPaise)
    || !Number.isSafeInteger(raw.taxPaise)
    || !Number.isSafeInteger(raw.totalPaise)
    || !Number.isSafeInteger(raw.cashOutPaise)
  ) {
    return null;
  }
  const pendingRefundIds = Array.isArray(raw.pendingRefundIds)
    ? raw.pendingRefundIds.filter((item): item is string => typeof item === 'string')
    : [];
  const returnLines = Array.isArray(raw.returnLines)
    ? raw.returnLines.filter((item): item is ReturnLine => (
      typeof item === 'object'
      && item !== null
      && typeof (item as ReturnLine).lineIndex === 'number'
      && typeof (item as ReturnLine).quantityMilli === 'number'
    ))
    : [];
  return {
    invoiceId: raw.invoiceId,
    subtotalPaise: raw.subtotalPaise,
    taxPaise: raw.taxPaise,
    totalPaise: raw.totalPaise,
    cashOutPaise: raw.cashOutPaise,
    pendingRefundIds,
    stockRestored: Boolean(raw.stockRestored),
    returnLines,
  };
}

function componentTotal(document: ReceiptGstDocument): number {
  return document.taxablePaise
    + document.cgstPaise
    + document.sgstPaise
    + document.igstPaise
    + document.cessPaise
    + (document.exemptPaise ?? 0)
    + (document.nilPaise ?? 0)
    + (document.zeroRatedPaise ?? 0)
    + (document.nonGstPaise ?? 0);
}

/**
 * Verify a persisted sales-return GST reversal snapshot against the saved
 * return totals without ever recalculating historical tax in the renderer.
 */
export function classifyReturnGst(
  operationId: string,
  returnData: SavedReturnData,
  document: ReceiptGstDocument | null,
): ReceiptGstState {
  if (document === null) return { status: 'absent' };
  if (document.documentId !== operationId || document.kind !== 'sales_return') {
    return { status: 'inconsistent' };
  }
  const legacyScalar = !document.componentsKnown
    && document.grossPaise === returnData.subtotalPaise
    && Number.isSafeInteger(returnData.subtotalPaise + returnData.taxPaise)
    && returnData.subtotalPaise + returnData.taxPaise === returnData.totalPaise;
  if (typeof document.grossPaise !== 'number' || (document.grossPaise !== returnData.totalPaise && !legacyScalar)) {
    return { status: 'inconsistent' };
  }
  if (componentTotal(document) !== document.grossPaise) {
    return { status: 'inconsistent' };
  }
  return { status: 'valid', document };
}

export function returnDispositionLabel(disposition: ReturnLine['disposition']): string {
  if (disposition === 'damaged') return 'Damaged — not restocked';
  if (disposition === 'no_restock') return 'Not restocked';
  return 'Restocked';
}
