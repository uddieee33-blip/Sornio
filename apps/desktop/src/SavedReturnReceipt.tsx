import { useEffect, useRef, useState } from 'react';
import { formatPaiseDisplay, formatQuantityDisplay } from './i18n/format';
import { languageEntry } from './i18n/registry';
import type { Invoice } from './billing-types';
import { invoke } from './native';
import { clearPrintReceipt, printReceipt } from './receipt-print';
import type { ReceiptLayout } from './receipt-print';
import { PrintBlocked, ReceiptGstSummary, receiptGstBlocked } from './receipt-gst';
import type { ReceiptGstDocument, ReceiptGstState } from './receipt-gst';
import { classifyReturnGst, returnDispositionLabel } from './return-receipt-helpers';
import type { SavedReturnData } from './return-receipt-helpers';
import punjabi from './locales/pa.json';
import assamese from './locales/as.json';
import { getActiveLanguage } from './i18n/state';
import type { WorkstationSettings } from './workstation-types';
import type { ShopProfile } from './shop-types';

export function SavedReturnReceipt({
  operationId,
  returnData,
  invoice: initialInvoice,
  reason,
  workstationSettings,
  shopProfile,
}: {
  operationId: string;
  returnData: SavedReturnData;
  invoice: Invoice | null;
  reason: string;
  workstationSettings?: WorkstationSettings;
  shopProfile?: ShopProfile | null;
}) {
  const paper = useRef<HTMLElement>(null);
  const printing = useRef(false);
  const [layout, setLayout] = useState<ReceiptLayout>(workstationSettings?.receiptLayout ?? '80mm');
  const [language, setLanguage] = useState<'en' | 'pa' | 'as'>(() => getActiveLanguage() === 'as' ? 'as' : (workstationSettings?.receiptLanguage ?? 'en'));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('Printing does not change the saved return.');
  const [loadedInvoice, setLoadedInvoice] = useState<{ invoiceId: string; invoice: Invoice | null }>({
    invoiceId: initialInvoice?.id ?? '',
    invoice: initialInvoice,
  });
  const [gst, setGst] = useState<{ opId: string; state: ReceiptGstState }>({
    opId: operationId,
    state: { status: 'loading' },
  });

  const invoice = initialInvoice?.id === returnData.invoiceId
    ? initialInvoice
    : (loadedInvoice.invoiceId === returnData.invoiceId ? loadedInvoice.invoice : null);
  const gstState: ReceiptGstState = gst.opId === operationId ? gst.state : { status: 'loading' };
  const gstLoading = gstState.status === 'loading';
  const gstBlocked = receiptGstBlocked(gstState);
  const gstDocument = gstState.status === 'valid' ? gstState.document : null;
  const translate = (text: string) => language === 'pa' ? (punjabi as Record<string, string>)[text] ?? text : language === 'as' ? (assamese as Record<string, string>)[text] ?? text : text;
  // Like the sale receipt, a return receipt renders in its OWN selected language;
  // bind display formatting to that language's locale so amounts match the labels
  // (Bengali digits for Assamese) regardless of the global active locale. Stored
  // paise/milli values are never changed.
  const receiptLocale = languageEntry(language).locale;
  const money = (paise: number | string) => formatPaiseDisplay(paise, receiptLocale);
  const quantity = (milli: number) => formatQuantityDisplay(milli, receiptLocale);

  useEffect(() => {
    const source = paper.current;
    return () => clearPrintReceipt(source);
  }, [operationId]);

  useEffect(() => {
    let active = true;
    if (!initialInvoice || initialInvoice.id !== returnData.invoiceId) {
      void invoke<Invoice>('read_local_invoice', { invoiceId: returnData.invoiceId })
        .then(inv => { if (active) setLoadedInvoice({ invoiceId: returnData.invoiceId, invoice: inv }); })
        .catch(() => { if (active) setLoadedInvoice({ invoiceId: returnData.invoiceId, invoice: null }); });
    }
    void invoke<ReceiptGstDocument | null>('read_gst_document', { documentId: operationId })
      .then(doc => {
        if (active) setGst({ opId: operationId, state: classifyReturnGst(operationId, returnData, doc) });
      })
      .catch(() => {
        if (active) setGst({ opId: operationId, state: { status: 'unreadable' } });
      });
    return () => { active = false; };
  }, [operationId, returnData, initialInvoice]);

  async function print() {
    const source = paper.current;
    if (!source || printing.current || gstLoading || gstBlocked) return;
    printing.current = true;
    setBusy(true);
    try {
      await printReceipt(source, layout, async () => {
        await invoke<Invoice>('read_local_invoice', { invoiceId: returnData.invoiceId });
        let rechecked: ReceiptGstState;
        try {
          rechecked = classifyReturnGst(
            operationId,
            returnData,
            await invoke<ReceiptGstDocument | null>('read_gst_document', { documentId: operationId }),
          );
        } catch {
          throw new PrintBlocked('Saved GST details could not be read. Check access, then reopen this receipt before printing.');
        }
        if (receiptGstBlocked(rechecked)) {
          throw new PrintBlocked('Saved GST return details do not match this reversal. Do not print this copy.');
        }
        if (rechecked.status !== gstState.status
          || (rechecked.status === 'valid' && JSON.stringify(rechecked.document) !== JSON.stringify(gstDocument))) {
          throw new PrintBlocked('The saved GST details changed. Reopen the saved receipt before printing.');
        }
      });
      if (source.isConnected) {
        setNotice('Check the printer or PDF output. If printing failed or was cancelled, print this same return receipt again.');
      }
    } catch (error: unknown) {
      if (source.isConnected) {
        setNotice(error instanceof PrintBlocked
          ? error.message
          : 'Printing could not open. Refresh payment records, check access and your printer, then retry.');
      }
    } finally {
      printing.current = false;
      if (source.isConnected) setBusy(false);
    }
  }

  const businessTitle = invoice?.businessName || shopProfile?.businessName || null;
  const nonCashSettlementPaise = Math.max(0, returnData.totalPaise - returnData.cashOutPaise);
  const documentHeading = gstDocument?.componentsKnown
    ? translate('Sales return / Credit note')
    : translate('Sales return receipt');

  return (
    <div className="saved-invoice saved-return-receipt">
      <div className="receipt-controls" role="group" aria-label="Return receipt print options">
        <label htmlFor="return-receipt-layout">{translate('Paper size')}</label>
        <select
          id="return-receipt-layout"
          disabled={busy}
          value={layout}
          onChange={e => setLayout(e.target.value as ReceiptLayout)}
        >
          <option value="58mm">{translate('58 mm thermal roll')}</option>
          <option value="80mm">{translate('80 mm thermal roll')}</option>
          <option value="a4">{translate('A4 sheet')}</option>
        </select>
        <label htmlFor="return-receipt-language">Receipt language / ਰਸੀਦ ਦੀ ਭਾਸ਼ਾ</label>
        <select
          id="return-receipt-language"
          disabled={busy}
          value={language}
          onChange={e => setLanguage(e.target.value as 'en' | 'pa' | 'as')}
        >
          <option value="en">English</option>
          <option value="pa">ਪੰਜਾਬੀ (Punjabi)</option>
          <option value="as">অসমীয়া (Assamese)</option>
        </select>
        <button
          type="button"
          className="quiet-button"
          disabled={busy || gstLoading || gstBlocked}
          onClick={() => setPreviewOpen(open => !open)}
        >
          {previewOpen ? translate('Hide print preview') : translate('Show print preview')}
        </button>
        <button
          type="button"
          disabled={busy || gstLoading || gstBlocked}
          onClick={() => void print()}
        >
          {translate('Print return receipt')}
        </button>
        <p role="status" aria-live="polite">{notice}</p>
      </div>

      {gstBlocked ? (
        <p role="alert">
          {gstState.status === 'unreadable'
            ? translate('Saved GST return details could not be read. Refresh payment records before printing.')
            : translate('Saved GST return details do not match this reversal. Printing is blocked.')}
        </p>
      ) : null}

      <article
        className={`receipt-paper${previewOpen ? ` receipt-preview receipt-preview-${layout}` : ''}`}
        lang={language === 'pa' ? 'pa-IN' : language === 'as' ? 'as-IN' : 'en-IN'}
        ref={paper}
      >
        <h4>{documentHeading}</h4>
        {businessTitle ? <p><strong>{businessTitle}</strong></p> : null}
        {gstDocument?.shopGstin ? <p>GSTIN: {gstDocument.shopGstin}</p> : null}
        <p>{translate('Return ID:')} {operationId}</p>
        <p>{translate('Original invoice:')} {invoice?.invoiceNumber ?? returnData.invoiceId}</p>
        {reason.trim() ? <p>{translate('Return reason:')} {reason.trim()}</p> : null}

        <ul aria-label={translate('Returned items')}>
          {returnData.returnLines.map(line => {
            const orig = invoice?.lines[line.lineIndex];
            const itemName = orig?.name ?? `${translate('Line')} ${line.lineIndex + 1}`;
            const unit = orig?.unit ?? 'units';
            return (
              <li key={`${line.lineIndex}-${line.disposition ?? 'sellable'}`}>
                <span>
                  {itemName} · {quantity(line.quantityMilli)} {unit} · {translate(returnDispositionLabel(line.disposition))}
                </span>
                {orig ? <strong>{money(orig.unitPricePaise)} / {unit}</strong> : null}
              </li>
            );
          })}
        </ul>

        <p>{translate('Return subtotal:')} {money(returnData.subtotalPaise)} · {translate('Tax reversed:')} {money(returnData.taxPaise)}</p>
        {gstState.status === 'loading' ? (
          <p>{translate('Loading saved GST return details…')}</p>
        ) : gstDocument ? (
          <ReceiptGstSummary document={gstDocument} translate={translate} money={money} />
        ) : (
          <p>{translate('No GST reversal snapshot was saved with this return.')}</p>
        )}
        <p><strong>{translate('Total return value:')} {money(returnData.totalPaise)}</strong></p>
        <p>{translate('Cash refunded:')} {money(returnData.cashOutPaise)}</p>
        {nonCashSettlementPaise > 0 ? (
          <p>{translate('Credit / digital refund adjustment:')} {money(nonCashSettlementPaise)}</p>
        ) : null}
        {returnData.pendingRefundIds.length > 0 ? (
          <p>{translate('Pending digital refund IDs:')} {returnData.pendingRefundIds.join(', ')}</p>
        ) : null}
      </article>
    </div>
  );
}
