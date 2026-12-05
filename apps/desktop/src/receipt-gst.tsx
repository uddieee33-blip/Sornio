import type { Invoice } from './billing-types';

// The native document is an immutable invoice-time snapshot, not the current catalogue.
export type ReceiptGstLine = {
  productId: string; quantityMilli: number; hsnSac: string; discountPaise: number;
  classification?: string; rateBps?: number;
};
export type ReceiptGstDocument = {
  documentId: string; kind: string; componentsKnown: boolean; shopGstin?: string;
  taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; cessPaise: number;
  exemptPaise?: number; nilPaise?: number; zeroRatedPaise?: number; nonGstPaise?: number;
  discountPaise: number; grossPaise?: number; lines: ReceiptGstLine[];
};

// A read that failed is not the same fact as a receipt that never carried GST
// details. Each outcome is kept distinct so the UI never reports storage
// failure, permission refusal or a mismatched snapshot as historical absence.
export type ReceiptGstState =
  | { status: 'loading' }
  | { status: 'absent' }
  | { status: 'unreadable' }
  | { status: 'inconsistent' }
  | { status: 'valid'; document: ReceiptGstDocument };

/** Printing must be refused unless the snapshot is confirmed, matching or absent. */
export function receiptGstBlocked(state: ReceiptGstState): boolean {
  return state.status === 'unreadable' || state.status === 'inconsistent';
}

export class PrintBlocked extends Error {}

export function matchingSaleSnapshot(invoice: Invoice, document: ReceiptGstDocument | null): document is ReceiptGstDocument {
  return document !== null && document.documentId === invoice.id && document.kind === 'sale'
    && document.lines.length === invoice.lines.length
    && document.lines.every((line, i) => line.productId === invoice.lines[i].productId && line.quantityMilli === invoice.lines[i].quantityMilli);
}

function componentTotal(document: ReceiptGstDocument): number {
  return document.taxablePaise + document.cgstPaise + document.sgstPaise + document.igstPaise + document.cessPaise
    + (document.exemptPaise ?? 0) + (document.nilPaise ?? 0) + (document.zeroRatedPaise ?? 0) + (document.nonGstPaise ?? 0);
}

/**
 * Classify what we actually read for this invoice. The native GST tables are
 * append-only, so a saved sale's stored gross must still equal the invoice total
 * and its own components must still add up to that gross.
 */
export function classifyReceiptGst(invoice: Invoice, document: ReceiptGstDocument | null): ReceiptGstState {
  if (document === null) return { status: 'absent' };
  if (!matchingSaleSnapshot(invoice, document)) return { status: 'inconsistent' };
  // Older GST-disabled discounted sales store the post-discount subtotal in
  // the snapshot while the invoice retains a separate legacy scalar tax.
  // Do not infer components: accept this only when the stored amounts and
  // the immutable invoice's own subtotal and tax reconcile exactly.
  const legacyScalar = !document.componentsKnown
    && document.grossPaise === invoice.subtotalPaise
    && Number.isSafeInteger(invoice.subtotalPaise + invoice.taxPaise)
    && invoice.subtotalPaise + invoice.taxPaise === invoice.totalPaise;
  if (typeof document.grossPaise !== 'number' || (document.grossPaise !== invoice.totalPaise && !legacyScalar)) return { status: 'inconsistent' };
  if (componentTotal(document) !== document.grossPaise) return { status: 'inconsistent' };
  return { status: 'valid', document };
}

// `money` is supplied by the receipt so the GST amounts use the receipt's own
// selected language locale (Bengali digits for an Assamese receipt), matching the
// rest of the receipt instead of the global active locale.
export function ReceiptGstSummary({ document, translate, money }: { document: ReceiptGstDocument | null; translate: (s: string) => string; money: (paise: number | string) => string }) {
  if (!document) return <p>{translate('No GST details were saved with this sale (historical receipt).')}</p>;
  return <>
    <p>{translate('Discount:')} {money(document.discountPaise)}</p>
    {document.componentsKnown ? <>
      <p>{translate('Taxable value:')} {money(document.taxablePaise)}</p>
      <p>CGST: {money(document.cgstPaise)} · SGST: {money(document.sgstPaise)}</p>
      <p>IGST: {money(document.igstPaise)} · {translate('Cess:')} {money(document.cessPaise)}</p>
    </> : <p>{translate('Detailed GST components were not recorded for this receipt.')}</p>}
  </>;
}
