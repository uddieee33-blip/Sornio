import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './native';
import type { LocalSession } from './native';
import { errorCode, errorMessage } from './access';
import { useI18n } from './i18n';
import './commercial-workspaces.css';
import { money, quantity } from './billing-types';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import { indianDay, statusLabel } from './retail-types';
import { SavedReturnReceipt } from './SavedReturnReceipt';
import { extractSavedReturnData } from './return-receipt-helpers';
import type { WorkstationSettings } from './workstation-types';
import type { ShopProfile } from './shop-types';
import type {
  CashAdjustmentCategory,
  CashAdjustmentDirection,
  DaySummary,
  RetailAction,
  RetailPending,
  RetailRequest,
  RetailReceipt,
  RetailView,
  ReturnQuote,
  ReturnDisposition,
  ReturnLine,
} from './retail-types';
const refusedCodes = new Set(['invalid_payment', 'payment_conflict', 'duplicate_settlement', 'day_closed', 'complex_credit_return', 'forbidden', 'invalid_product', 'stock_conflict', 'stale_review', 'operation_conflict']);
const labelKind = (kind: string) => ({
  manual_match: 'Manual payment match',
  match_reversed: 'Manual match correction',
  return: 'Invoice return',
  refund_manual_match: 'Manual refund match',
  opening_float: 'Opening float',
  opening_float_corrected: 'Opening float correction',
  drawer_closed: 'Cashier closing',
  closing_corrected: 'Closing correction',
  drawer_reopened: 'Cashier day reopened',
  cash_adjustment: 'Cash drawer adjustment',
} as Record<string, string>)[kind] ?? 'Retail operation';
const ADJUSTMENT_CATEGORY_LABELS: Record<CashAdjustmentCategory, string> = {
  petty_expense: 'Petty shop expense (tea, cleaning, stationery)',
  supplier_cash: 'Small cash paid to local supplier / vendor',
  transport: 'Rickshaw / courier / local delivery cash',
  change_added: 'Loose change / coins added to drawer',
  other: 'Other counter cash movement',
};
function describeVariance(variancePaise: string | null | undefined): string {
  if (variancePaise === null || variancePaise === undefined) return '';
  if (variancePaise === '0') return 'Exact match (₹0.00 variance)';
  if (variancePaise.startsWith('-')) return `Short by ${money(variancePaise.slice(1))} (${money(variancePaise)})`;
  return `Over by ${money(variancePaise)}`;
}
export function RetailPanel({ session, disabled, refreshToken, workstationSettings, shopProfile, onChanged, onBusyChange, onDirtyChange }: { session: LocalSession; disabled: boolean; refreshToken: number; workstationSettings?: WorkstationSettings; shopProfile?: ShopProfile | null; onChanged: () => void; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void }) {
  const { translate } = useI18n();
  const manager = session.principal.role === 'owner' || session.principal.role === 'manager', owner = session.principal.role === 'owner';
  const [day, setDay] = useState(indianDay), [username, setUsername] = useState(session.principal.username), [invoiceId, setInvoiceId] = useState('');
  const [view, setView] = useState<RetailView | null>(null), [pending, setPending] = useState<RetailPending | null>(null), [review, setReview] = useState<RetailRequest | null>(null);
  const current = useRef<RetailPending | null>(null), confirmButton = useRef<HTMLButtonElement>(null), working = useRef(false), mounted = useRef(false), version = useRef(0), deferred = useRef(false);
  const [tick, setTick] = useState(0), [busy, setBusy] = useState(false), [ready, setReady] = useState(false), [failed, setFailed] = useState(false), [refused, setRefused] = useState(false), [message, setMessage] = useState('Opening payment records…');
  const [reference, setReference] = useState(''), [statementAmount, setStatementAmount] = useState(''), [evidence, setEvidence] = useState(''), [why, setWhy] = useState(''), [counted, setCounted] = useState(''), [float, setFloat] = useState('');
  const [adjDirection, setAdjDirection] = useState<CashAdjustmentDirection>('expense_out');
  const [adjCategory, setAdjCategory] = useState<CashAdjustmentCategory>('petty_expense');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [quantities, setQuantities] = useState<Record<number, string>>({}), [dispositions, setDispositions] = useState<Record<number, ReturnDisposition>>({}), [quote, setQuote] = useState<ReturnQuote | null>(null);
  const [adoptId, setAdoptId] = useState(''), [adoptReason, setAdoptReason] = useState(''), [exported, setExported] = useState<{ path: string; csv: string } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (review) confirmButton.current?.focus(); }, [review]);
  useEffect(() => { onDirtyChange(!pending && (review !== null || reference !== '' || statementAmount !== '' || evidence !== '' || why !== '' || counted !== '' || float !== '' || adjAmount !== '' || adjReason !== '' || adoptId !== '' || adoptReason !== '' || Object.values(quantities).some(v => v !== '' && v !== '0') || Object.values(dispositions).some(v => v !== 'sellable'))); }, [pending, review, reference, statementAmount, evidence, why, counted, float, adjAmount, adjReason, adoptId, adoptReason, quantities, dispositions, onDirtyChange]);
  const resetInputs = useCallback(() => { setReference(''); setStatementAmount(''); setEvidence(''); setWhy(''); setCounted(''); setFloat(''); setAdjAmount(''); setAdjReason(''); setQuantities({}); setDispositions({}); setQuote(null); setReview(null); setRefused(false); }, []);
  const load = useCallback(async () => {
    const generation = ++version.current;
    const result = await invoke<RetailView>('read_local_retail', { day, username, invoiceId: invoiceId || null });
    if (!mounted.current || generation !== version.current) return;
    setView(result); setReady(true); setFailed(false);
    if (JSON.stringify(result.pending) !== JSON.stringify(current.current)) { if (!result.pending && current.current) resetInputs(); current.current = result.pending; setPending(result.pending); setReview(null); setRefused(false); }
    setMessage(result.pending?.receipt ? 'Recovered the saved retail receipt.' : result.pending ? 'An exact retail request is waiting on this PC.' : 'Payment records are up to date.');
  }, [day, username, invoiceId, resetInputs]);
  useEffect(() => { const timer = setTimeout(() => { if (working.current) { deferred.current = true; return; } void load().catch(error => { if (mounted.current) { setReady(false); setFailed(true); setMessage(errorMessage(error, 'Payment records could not be opened.')); } }); }, 180); return () => { clearTimeout(timer); version.current += 1; }; }, [load, refreshToken, tick]);
  async function run(task: () => Promise<void>) {
    if (working.current || disabled) return; version.current += 1; working.current = true; setBusy(true); onBusyChange(true); setFailed(false);
    try { await task(); } catch (error: unknown) { if (mounted.current) { setReady(false); setFailed(true); setMessage(errorMessage(error, 'The result is uncertain. Refresh or retry the same operation.')); } }
    finally { working.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); if (deferred.current) { deferred.current = false; setTick(n => n + 1); } } }
  }
  function amount(value: string): number | null { const n = parseFixedDecimal(value, 2); if (n === null || n < 0) { setFailed(true); setMessage('Enter a non-negative amount with up to 2 decimals.'); return null; } return n; }
  function requireReason(): boolean { if (why.trim()) return true; setFailed(true); setMessage('Enter a return or correction reason before reviewing this action.'); document.getElementById('retail-reason')?.focus(); return false; }
  function propose(action: RetailAction) { if (pending || !ready || disabled || busy) return; setReview({ operationId: crypto.randomUUID(), action }); setFailed(false); }
  async function confirm(r: RetailRequest) {
    if (working.current || disabled) return; current.current = { request: r, receipt: null }; setPending(current.current); setReview(null); setRefused(false);
    await run(async () => { try {
      // A pre-review pending sale/return already owns its durable checkpoint.
      // Retry that exact legacy request without re-staging it through the
      // reviewed production boundary; new actions carry a quote digest.
      const legacyReview = (r.action.kind === 'sale' && !r.action.invoice.reviewDigest)
        || (r.action.kind === 'return' && !r.action.reviewDigest);
      if (!legacyReview) await invoke('prepare_local_retail', { r });
      const saved = await invoke<RetailReceipt>('post_local_retail', { r });
      if (!mounted.current) return; current.current = { request: r, receipt: saved }; setPending(current.current); setQuote(null); setMessage(`${labelKind(saved.kind)} saved on this PC.`); onChanged();
      try { await load(); } catch { setReady(false); setMessage('Operation saved. Refresh payment records before the next operation.'); }
    } catch (error: unknown) { if (mounted.current) { setRefused(refusedCodes.has(errorCode(error) ?? '')); setReady(false); setFailed(true); setMessage(errorMessage(error, 'The result is uncertain. Retry this exact operation.')); } } });
  }
  async function acknowledge(saved: boolean) {
    if (!current.current) return; const id = current.current.request.operationId;
    await run(async () => {
      const result = await invoke<RetailView>('read_local_retail', { day, username, invoiceId: invoiceId || null });
      if (result.pending?.request.operationId === id) await invoke('clear_local_retail', { operationId: id, saved });
      else if (saved || result.pending) throw new Error('The active request changed. Refresh payment records.');
      if (!mounted.current) return; current.current = null; setPending(null); resetInputs(); await load();
    });
  }
  function returnLines(): ReturnLine[] {
    return Object.entries(quantities).flatMap(([index, value]) => {
      const n = parseFixedDecimal(value || '0', 3), disposition = dispositions[Number(index)] ?? 'sellable';
      return n && n > 0 ? [{ lineIndex: Number(index), quantityMilli: n, ...(disposition === 'sellable' ? {} : { disposition }) }] : [];
    });
  }
  async function returnQuote() {
    if (!view?.invoice) return;
    const lines = returnLines();
    if (Object.values(quantities).some(value => value !== '' && parseFixedDecimal(value, 3) === null)) { setFailed(true); setMessage('Use up to 3 decimals for returned quantities.'); return; }
    await run(async () => { const q = await invoke<ReturnQuote>('quote_local_return', { invoiceId: view.invoice!.id, lines }); if (mounted.current) { setQuote(q); setMessage('Native return quote ready. Check stock, cash out, credit reduction and pending refunds.'); } });
  }
  const blocked = disabled || busy || !ready || pending !== null || review !== null;
  const x = view?.summary;
  const salePending = pending?.request.action.kind === 'sale';
  const savedClosing = pending?.receipt?.data.closing as DaySummary | undefined;
  const savedReturnData = pending?.receipt?.kind === 'return' ? extractSavedReturnData(pending.receipt.data) : null;
  const savedReturnReason = pending?.request.action.kind === 'return' ? pending.request.action.reason : '';
  return <section className="panel retail-panel" aria-labelledby="retail-heading" aria-busy={busy}>
    <header className="commercial-heading"><div><p className="eyebrow">{translate('Payment register')}</p><h2 id="retail-heading">{translate('Payments & closing')}</h2><p>{translate('Review recorded tenders, refunds and cashier totals. Digital entries remain unverified until independently matched.')}</p></div><button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void run(load)}>{translate('Refresh records')}</button></header>
    <p className="payment-integrity-note"><strong>{translate('Offline payment status')}</strong><span>{translate('UPI and card records are not verified by a payment gateway. A manual bank-statement match is separate from external verification.')}</span></p>
    <p className="commercial-status" role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
    {pending ? <div><p>Retail confirmation ID: {pending.request.operationId}</p>{salePending ? <p>Resolve this saved or pending sale using Checkout above.</p> : pending.receipt ? <><h3>Retail operation saved</h3><label htmlFor="retail-receipt">Saved retail operation ID</label><input id="retail-receipt" readOnly value={pending.receipt.operationId}/>{savedClosing ? <><p>Closing expected cash {money(savedClosing.expectedCashPaise)} · Counted {money(savedClosing.countedCashPaise ?? 0)} · Variance {money(savedClosing.variancePaise ?? '0')}</p><p className="field-hint">{describeVariance(savedClosing.variancePaise)}</p></> : null}{savedReturnData ? <SavedReturnReceipt operationId={pending.receipt.operationId} returnData={savedReturnData} invoice={view?.invoice ?? null} reason={savedReturnReason} workstationSettings={workstationSettings} shopProfile={shopProfile}/> : null}<button type="button" disabled={busy || disabled} onClick={() => void acknowledge(true)}>Start next retail operation</button></> : <><button type="button" disabled={busy || disabled} onClick={() => void confirm(pending.request)}>Retry same retail operation</button>{refused ? <button type="button" disabled={busy || disabled} onClick={() => void acknowledge(false)}>Edit refused retail operation</button> : null}</>}</div> : null}
    {review ? <div role="group" aria-label="Review retail operation" onKeyDown={event => { if (event.key === 'Escape' && !busy && !disabled) { event.preventDefault(); setReview(null); } }}><h3>Review {labelKind(review.action.kind)}</h3>{review.action.kind === 'return' ? <ul>{review.action.lines.map(line => <li key={line.lineIndex}>Line {line.lineIndex + 1}: {quantity(line.quantityMilli)} · {line.disposition === 'damaged' ? 'Damaged; no stock restored' : line.disposition === 'no_restock' ? 'Do not restock' : 'Sellable; restore stock'}</li>)}</ul> : null}<p>{review.action.kind === 'close' ? `Counted cash: ${money(review.action.countedPaise)}. The native store will calculate and retain the variance.` : review.action.kind === 'cash_adjustment' ? `${review.action.direction === 'expense_out' ? 'Petty cash out' : 'Cash added in'}: ${money(review.action.amountPaise)} (${ADJUSTMENT_CATEGORY_LABELS[review.action.category]}) — ${review.action.reason}` : review.action.kind === 'return' && quote ? `Restock only lines marked sellable; keep damaged and other returns out of available stock. Cash out ${money(quote.cashOutPaise)}, credit reduction ${money(quote.creditReductionPaise)}, digital refund pending ${money(quote.pendingDigitalRefundPaise)}, pending payment canceled ${money(quote.canceledDigitalPaise)}.` : 'Record this action with its reason and reference. Manual matches do not verify a payment externally.'}</p><button ref={confirmButton} type="button" disabled={busy || disabled} onClick={() => void confirm(review)}>Confirm retail operation</button><button type="button" disabled={busy || disabled} onClick={() => setReview(null)}>Cancel retail review</button></div> : null}
    <fieldset className="payment-filters" disabled={disabled || busy || pending !== null || review !== null}><legend>{translate('Find payment records')}</legend>
      <label htmlFor="retail-day">Cashier business date (IST)</label><input id="retail-day" type="date" value={day} onChange={e => { version.current += 1; setReady(false); setView(null); setDay(e.target.value); setQuote(null); setExported(null); }}/>
      <label htmlFor="retail-user">Cashier account for closing</label><input id="retail-user" readOnly={!manager} maxLength={80} value={username} onChange={e => { version.current += 1; setReady(false); setView(null); setUsername(e.target.value); }}/>
      <label htmlFor="retail-invoice">Invoice ID for payment records</label><input id="retail-invoice" maxLength={80} value={invoiceId} onChange={e => { version.current += 1; setReady(false); setView(null); setInvoiceId(e.target.value); setQuantities({}); setDispositions({}); setQuote(null); }}/>
    </fieldset>
    <fieldset className="payment-register" disabled={blocked}><legend>{translate('Cashier day & reconciliation')}</legend>
      {x ? <>
        <p>Opening float: {money(x.openingFloatPaise)} · Net cash movements: {money(x.netCashPaise)}</p>
        <p>Expected drawer cash: {money(x.expectedCashPaise)}</p>
        <p>Digital recorded (gross): {money(x.digitalRecordedPaise)} · Pending unverified: {money(x.digitalPendingPaise)} · Manually matched net: {money(x.manuallyMatchedPaise)} · Externally verified: {money(x.externallyVerifiedPaise)}</p>
        <p>Digital refunds pending: {money(x.refundPendingPaise)} · Day state: {x.state}</p>
        <div className="z-report-grid" aria-label="Daily Z-report tender and cash drawer breakdown">
          <div className="z-report-card">
            <strong>Counter sales by tender</strong>
            <p className="field-hint">
              Cash sales: {money(x.cashRecordedPaise)} · UPI recorded: {money(x.upiRecordedPaise ?? '0')} · Card recorded: {money(x.cardRecordedPaise ?? '0')} · Customer credit (udhar): {money(x.creditSalesPaise ?? '0')}
              {x.splitInvoiceCount ? ` · Split-tender bills: ${x.splitInvoiceCount}` : ''}
            </p>
          </div>
          <div className="z-report-card">
            <strong>Cash drawer movement breakdown</strong>
            <p className="field-hint">
              + Opening float {money(x.openingFloatPaise)} + Cash sales {money(x.cashRecordedPaise)} + Credit collections {money(x.creditCollectionsPaise ?? '0')} + Cash in {money(x.cashInflowsPaise ?? '0')} − Cash refunds {money(x.cashRefundsPaise ?? '0')} − Petty expenses {money(x.cashExpensesPaise ?? '0')} = Expected {money(x.expectedCashPaise)}
            </p>
          </div>
        </div>
        {manager && x.unattributedCashPaise !== '0' ? <p>Legacy cash without a cashier: {money(x.unattributedCashPaise)}. Included separately in CA exports.</p> : null}
        {x.variancePaise !== null ? <p>Saved closing count: {money(x.countedCashPaise ?? 0)} · Saved variance: {money(x.variancePaise)} ({describeVariance(x.variancePaise)})</p> : null}
      </> : null}
      {manager ? <><label htmlFor="retail-float">Declared opening float (₹)</label><input id="retail-float" inputMode="decimal" maxLength={24} value={float} onChange={e => setFloat(e.target.value)}/><button type="button" onClick={() => { const n = amount(float); if (n !== null) propose({ kind: 'float', day, username, amountPaise: n }); }}>Review opening float</button>{x?.openingFloatId ? <button type="button" onClick={() => { const n = amount(float); if (n !== null && requireReason()) propose({ kind: 'correct_float', openingId: x.openingFloatId!, amountPaise: n, reason: why }); }}>Review opening float correction</button> : null}</> : null}
      <label htmlFor="retail-count">Counted drawer cash (₹)</label><input id="retail-count" inputMode="decimal" maxLength={24} value={counted} onChange={e => setCounted(e.target.value)}/><button type="button" disabled={!x} onClick={() => { const n = amount(counted); if (n !== null && x) propose({ kind: 'close', day, username, through: x.through, countedPaise: n }); }}>Review cashier closing</button>
      {manager && x?.closingId && x.state !== 'reopened' ? <><button type="button" onClick={() => { const n = amount(counted); if (n !== null && requireReason()) propose({ kind: 'correct_close', closingId: x.closingId!, countedPaise: n, reason: why }); }}>Review closing count correction</button><button type="button" onClick={() => { if (requireReason()) propose({ kind: 'reopen', closingId: x.closingId!, reason: why }); }}>Review cashier day reopening</button></> : null}
    </fieldset>
    {manager ? (
      <details className="closing-history-details">
        <summary>Petty cash expense &amp; drawer adjustment</summary>
        <fieldset disabled={blocked}>
          <p className="field-hint">Record counter cash taken out for petty shop expenses, local vendor cash, or loose change added so expected EOD drawer cash stays exact.</p>
          <label htmlFor="retail-adj-direction">Drawer cash direction</label>
          <select
            id="retail-adj-direction"
            value={adjDirection}
            onChange={e => setAdjDirection(e.target.value as CashAdjustmentDirection)}
          >
            <option value="expense_out">Cash paid out from drawer (−)</option>
            <option value="cash_in">Loose change / cash added to drawer (+)</option>
          </select>
          <label htmlFor="retail-adj-category">Adjustment category</label>
          <select
            id="retail-adj-category"
            value={adjCategory}
            onChange={e => setAdjCategory(e.target.value as CashAdjustmentCategory)}
          >
            {(Object.keys(ADJUSTMENT_CATEGORY_LABELS) as CashAdjustmentCategory[]).map(cat => (
              <option key={cat} value={cat}>{ADJUSTMENT_CATEGORY_LABELS[cat]}</option>
            ))}
          </select>
          <label htmlFor="retail-adj-amount">Adjustment amount (₹)</label>
          <input
            id="retail-adj-amount"
            inputMode="decimal"
            maxLength={24}
            placeholder="50.00"
            value={adjAmount}
            onChange={e => setAdjAmount(e.target.value)}
          />
          <label htmlFor="retail-adj-reason">Adjustment voucher / reason</label>
          <input
            id="retail-adj-reason"
            maxLength={200}
            placeholder="Tea & courier receipt #12"
            value={adjReason}
            onChange={e => setAdjReason(e.target.value)}
          />
          <button
            type="button"
            onClick={() => {
              const n = parseFixedDecimal(adjAmount, 2);
              if (n === null || n <= 0) {
                setFailed(true);
                setMessage('Enter a positive adjustment amount with up to 2 decimals.');
                return;
              }
              if (!adjReason.trim()) {
                setFailed(true);
                setMessage('Enter a voucher note or reason for this drawer cash adjustment.');
                return;
              }
              propose({
                kind: 'cash_adjustment',
                day,
                username,
                direction: adjDirection,
                category: adjCategory,
                amountPaise: n,
                reason: adjReason.trim(),
              });
            }}
          >
            Review cash drawer adjustment
          </button>
          {view?.cashAdjustments && view.cashAdjustments.length > 0 ? (
            <ul className="compact-audit-list" aria-label="Recorded drawer cash adjustments">
              {view.cashAdjustments.map(item => (
                <li key={item.id}>
                  <span>{item.direction === 'expense_out' ? '− Cash out' : '+ Cash in'} · {money(item.amountPaise)} · {item.category.replace('_', ' ')}</span>
                  <span>{item.reason}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </fieldset>
      </details>
    ) : null}
    {view?.closingHistory && view.closingHistory.length > 0 ? (
      <details className="closing-history-details">
        <summary>EOD closing &amp; audit trail ({view.closingHistory.length})</summary>
        <ul className="compact-audit-list" aria-label="Cashier closing history">
          {view.closingHistory.map(entry => (
            <li key={`${entry.sequence}-${entry.id}`}>
              <span>
                <strong>{entry.day}</strong> · {entry.username} · {entry.state.toUpperCase()} · Expected {money(entry.expectedCashPaise)}
                {entry.countedCashPaise !== null ? ` · Counted ${money(entry.countedCashPaise)} (${describeVariance(entry.variancePaise)})` : ''}
              </span>
              <span>{entry.reason ? `Reason: ${entry.reason}` : entry.createdAt}</span>
            </li>
          ))}
        </ul>
      </details>
    ) : null}
    <fieldset className="payment-register" disabled={blocked}><legend>Invoice payment register</legend>{view?.invoice ? <p>Invoice {view.invoice.id} · Saved total {money(view.invoice.totalPaise)}</p> : null}
      {/* Each record names itself by the tender and amount a cashier reads off a
          bank statement. The action inside it ("Review manual match") repeats
          once per pending payment, so the record's own accessible name is what
          tells two of them apart — for a screen-reader user and for installed
          acceptance alike. */}
      {view?.payments.map(p => <article className="payment-record" key={p.id} role="group" aria-label={`${p.method.toUpperCase()} payment ${money(p.amountPaise)}`}><div className="payment-record-heading"><strong>{p.method.toUpperCase()} · {money(p.amountPaise)}</strong><span className={`settlement-status settlement-${p.status}`}>{statusLabel(p.status)}</span></div><p>Refundable allocation {money(p.refundablePaise)} · {p.reference ? `Reference ${p.reference}` : 'No reference recorded'}</p>{manager && p.status === 'pending' ? <button type="button" onClick={() => { const n = amount(statementAmount); if (n !== null) propose({ kind: 'match', paymentId: p.id, expectedRevision: p.revision, reference, statementAmountPaise: n, evidence }); }}>Review manual match</button> : null}{manager && p.status === 'manually_reconciled' && p.refundablePaise === p.amountPaise ? <button type="button" onClick={() => { if (requireReason()) propose({ kind: 'reverse_match', paymentId: p.id, expectedRevision: p.revision, reason: why }); }}>Review match correction</button> : null}</article>)}
      {view?.refunds.map(f => <article className="payment-record" key={f.id} role="group" aria-label={`Refund ${money(f.amountPaise)}`}><div className="payment-record-heading"><strong>Refund · {money(f.amountPaise)}</strong><span className={`settlement-status settlement-${f.status}`}>{statusLabel(f.status)}</span></div>{manager && f.status === 'pending' ? <button type="button" onClick={() => { const n = amount(statementAmount); if (n !== null) propose({ kind: 'match_refund', refundId: f.id, expectedRevision: f.revision, reference, statementAmountPaise: n, evidence }); }}>Review refund statement match</button> : null}</article>)}
      {!view?.payments.length && !view?.refunds.length ? <p className="commercial-empty">No payment details match this invoice yet. Check the invoice reference and refresh.</p> : null}
      {manager ? <><label htmlFor="retail-ref">Bank or terminal reference (never card number)</label><input id="retail-ref" maxLength={80} value={reference} onChange={e => setReference(e.target.value)}/><label htmlFor="retail-statement-amount">Bank statement amount (₹)</label><input id="retail-statement-amount" inputMode="decimal" maxLength={24} value={statementAmount} onChange={e => setStatementAmount(e.target.value)}/><label htmlFor="retail-evidence">Manual statement check note</label><input id="retail-evidence" maxLength={200} value={evidence} onChange={e => setEvidence(e.target.value)}/></> : null}
    </fieldset>
    {manager ? <fieldset disabled={blocked}><legend>Authorized return and stock restoration</legend><label htmlFor="retail-reason">Return or correction reason</label><input id="retail-reason" maxLength={200} value={why} onChange={e => setWhy(e.target.value)}/>{view?.invoice?.lines.map((line, i) => <div key={i}><label htmlFor={`return-qty-${i}`}>Return quantity for line {i + 1}: {line.name} ({line.unit})</label><input id={`return-qty-${i}`} inputMode="decimal" maxLength={24} value={quantities[i] ?? ''} onChange={e => { setQuantities({ ...quantities, [i]: e.target.value }); setQuote(null); }}/><label htmlFor={`return-disposition-${i}`}>Condition for returned line {i + 1}</label><select id={`return-disposition-${i}`} value={dispositions[i] ?? 'sellable'} onChange={e => { setDispositions({ ...dispositions, [i]: e.target.value as ReturnDisposition }); setQuote(null); }}><option value="sellable">Sellable — restore stock</option><option value="damaged">Damaged — keep out of stock</option><option value="no_restock">Other return — do not restock</option></select><small>Originally sold {quantity(line.quantityMilli)} {line.unit} · {money(line.totalPaise)}</small></div>)}<button type="button" disabled={!view?.invoice} onClick={() => void returnQuote()}>Calculate native return</button>{quote ? <><p>Return subtotal {money(quote.subtotalPaise)} · Tax {money(quote.taxPaise)} · Total {money(quote.totalPaise)}</p><p>Cash out {money(quote.cashOutPaise)} · Credit reduction {money(quote.creditReductionPaise)} · Digital refund pending {money(quote.pendingDigitalRefundPaise)} · Pending payment canceled {money(quote.canceledDigitalPaise)}</p><button type="button" onClick={() => { if (requireReason()) propose({ kind: 'return', invoiceId: quote.invoice.id, expectedRevision: quote.revision, lines: returnLines(), refunds: quote.suggestedRefunds, reason: why, reviewDigest: quote.reviewDigest }); }}>Review invoice return</button></> : null}</fieldset> : null}
    {manager ? <button type="button" disabled={busy || disabled} onClick={() => void run(async () => { const file = await invoke<{ path: string; csv: string }>('export_local_settlements', { day }); if (mounted.current) { setExported(file); setMessage('CA settlement CSV saved on this PC.'); } })}>Save CA settlement CSV</button> : null}
    {exported ? <div><label htmlFor="settlement-export-path">Saved settlement CSV path</label><input id="settlement-export-path" readOnly value={exported.path}/><label htmlFor="settlement-export-preview">Settlement CSV preview</label><textarea id="settlement-export-preview" readOnly rows={6} value={exported.csv}/></div> : null}
    {owner ? <fieldset disabled={blocked}><legend>Recover another cashier checkpoint</legend><label htmlFor="retail-adopt-id">Interrupted payment operation ID</label><input id="retail-adopt-id" maxLength={80} value={adoptId} onChange={e => setAdoptId(e.target.value)}/><label htmlFor="retail-adopt-reason">Checkpoint recovery reason</label><input id="retail-adopt-reason" maxLength={200} value={adoptReason} onChange={e => setAdoptReason(e.target.value)}/><button type="button" onClick={() => void run(async () => { await invoke('take_over_local_payment', { operationId: adoptId, reason: adoptReason }); setAdoptId(''); setAdoptReason(''); onChanged(); await load(); })}>Recover payment checkpoint</button></fieldset> : null}
  </section>;
}
