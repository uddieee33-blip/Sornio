import { money } from './billing-types';
import type { Invoice } from './billing-types';

// The native document is an immutable invoice-time snapshot, not the current catalogue.
export type ReceiptGstLine = { productId: string; quantityMilli: number; hsnSac: string; discountPaise: number };
export type ReceiptGstDocument = {
  documentId: string; kind: string; componentsKnown: boolean; shopGstin?: string;
  taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; cessPaise: number;
  discountPaise: number; lines: ReceiptGstLine[];
};
export function matchingSaleSnapshot(invoice: Invoice, document: ReceiptGstDocument | null): document is ReceiptGstDocument {
  return document !== null && document.documentId === invoice.id && document.kind === 'sale'
    && document.lines.length === invoice.lines.length
    && document.lines.every((line, i) => line.productId === invoice.lines[i].productId && line.quantityMilli === invoice.lines[i].quantityMilli);
}
export function ReceiptGstSummary({ document, translate }: { document: ReceiptGstDocument | null; translate: (s: string) => string }) {
  if (!document) return <p>{translate('GST and discount details unavailable for this receipt.')}</p>;
  return <>
    <p>{translate('Discount:')} {money(document.discountPaise)}</p>
    {document.componentsKnown ? <>
      <p>{translate('Taxable value:')} {money(document.taxablePaise)}</p>
      <p>CGST: {money(document.cgstPaise)} · SGST: {money(document.sgstPaise)}</p>
      <p>IGST: {money(document.igstPaise)} · {translate('Cess:')} {money(document.cessPaise)}</p>
    </> : <p>{translate('Detailed GST components were not recorded for this receipt.')}</p>}
  </>;
}
