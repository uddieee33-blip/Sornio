import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './native';
import { calculateNativeInvoice, validateNativeInvoiceRequest } from '../../../packages/business-domain/src/native-invoice';
import { indianDay } from './retail-types';
import type { CheckoutRequest, RetailRequest, RetailReceipt, RetailView } from './retail-types';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import { errorCode, errorMessage } from './access';
import { formatPaiseInput, money, quantity, quantityInput } from './billing-types';
import type { CashierState, Invoice, Product } from './billing-types';
import { CustomerLookup } from './CustomerLookup';
import { SavedInvoice } from './SavedInvoice';
import type { ReceiptPayment } from './SavedInvoice';
import { useI18n } from './i18n';

type CartLine = { productId: string; typedQuantity: string };
type FocusTarget =
  | { kind: 'search'; select: boolean }
  | { kind: 'quantity'; index: number }
  | { kind: 'receipt-lookup' };

const emptyBalances = { cashPaise: '0', creditPaise: '0' };
const refusedCodes = new Set(['invalid_payment', 'payment_conflict', 'day_closed', 'invalid_invoice', 'invalid_product', 'stock_conflict', 'customer_missing', 'credit_limit', 'credit_conflict']);

function formatBasisPointsInput(bps: number): string {
  const whole = Math.trunc(bps / 100), remainder = bps % 100;
  if (remainder === 0) return String(whole);
  return `${whole}.${String(remainder).padStart(2, '0').replace(/0$/, '')}`;
}

export function CheckoutPanel({ username, disabled, refreshToken, customerRefreshToken, onLocked, onDirtyChange, onBusyChange, onPosted }: {
  username: string; disabled: boolean; refreshToken: number; customerRefreshToken: number; onLocked: () => void;
  onDirtyChange: (dirty: boolean) => void; onBusyChange: (busy: boolean) => void; onPosted: () => void;
}) {
  const { t } = useI18n();
  const searchInput = useRef<HTMLInputElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const receiptLookupInput = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const [history, setHistory] = useState<{ sequence: number; invoice: Invoice }[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historicInvoice, setHistoricInvoice] = useState<Invoice | null>(null);
  const [historicPayments, setHistoricPayments] = useState<ReceiptPayment[]>([]);
  const [receiptId, setReceiptId] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [reportsAllowed, setReportsAllowed] = useState(false);
  const [balances, setBalances] = useState(emptyBalances);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [search, setSearch] = useState('');
  const [tax, setTax] = useState('0');
  const [tender, setTender] = useState<'cash' | 'credit' | 'retail'>('cash');
  const [customer, setCustomer] = useState('');
  const [paymentAmounts, setPaymentAmounts] = useState({ cash: '', upi: '', card: '', credit: '' });
  const [paymentReferences, setPaymentReferences] = useState({ upi: '', card: '' });
  const retailRef = useRef<RetailRequest | null>(null);
  const [pending, setPending] = useState<CheckoutRequest | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [invoicePayments, setInvoicePayments] = useState<ReceiptPayment[]>([]);
  const [review, setReview] = useState(false);
  const [refused, setRefused] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState(t('Opening checkout…'));

  useEffect(() => { if (review) confirmButton.current?.focus(); }, [review]);
  useEffect(() => {
    if (pending && !invoice && !busy) {
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) retryButton.current?.focus();
    }
  }, [pending, invoice, busy]);
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target || busy) return;
    if (target.kind === 'search' && !review && !historyOpen && !pending && !invoice && searchInput.current && !searchInput.current.disabled) {
      pendingFocus.current = null;
      searchInput.current.focus();
      if (target.select) searchInput.current.select();
    } else if (target.kind === 'quantity' && !review && !historyOpen && !pending && !invoice) {
      const input = document.getElementById(`sale-quantity-${target.index}`) as HTMLInputElement | null;
      if (input && !input.disabled) {
        pendingFocus.current = null;
        input.focus();
        input.select();
      }
    } else if (target.kind === 'receipt-lookup' && historyOpen && receiptLookupInput.current && !receiptLookupInput.current.disabled) {
      pendingFocus.current = null;
      receiptLookupInput.current.focus();
    }
  });
  useEffect(() => {
    if (!ready || busy || invoice || pending || historyOpen) return;
    const searchEl = searchInput.current, active = document.activeElement;
    if (!searchEl) return;
    // A delayed read must not redirect typing from another form or an active
    // checkout editor. Initial entry and explicit cashier actions can focus search.
    if (active && active !== document.body && active !== document.documentElement) {
      if (!searchEl.closest('#checkout')?.contains(active)) return;
      if (active !== searchEl && (active.matches('input, textarea, select') || active instanceof HTMLElement && active.isContentEditable)) return;
    }
    searchEl.focus();
  }, [ready, busy, invoice, pending, historyOpen]);

  const submitting = useRef(false);
  const readGeneration = useRef(0);
  const pendingRef = useRef<CheckoutRequest | null>(null);
  const remember = useCallback((request: CheckoutRequest | null) => {
    pendingRef.current = request; setPending(request); if (!request) retailRef.current = null;
  }, []);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onDirtyChange(cart.length > 0 && pending === null); }, [cart.length, pending, onDirtyChange]);

  const apply = useCallback((state: CashierState) => {
    setReportsAllowed(state.reportsAllowed); setProducts(state.products); setBalances(state.balances); setReady(true); setReview(false);
    if (state.checkout) {
      const { request, invoice: saved, retailRequest } = state.checkout;
      retailRef.current = retailRequest ?? null;
      if (retailRequest?.action.kind === 'sale') {
        const parts = retailRequest.action.payments;
        setPaymentAmounts({
          cash: formatPaiseInput(parts.filter(p => p.method === 'cash').reduce((a, p) => a + p.amountPaise, 0)),
          upi: formatPaiseInput(parts.filter(p => p.method === 'upi').reduce((a, p) => a + p.amountPaise, 0)),
          card: formatPaiseInput(parts.filter(p => p.method === 'card').reduce((a, p) => a + p.amountPaise, 0)),
          credit: formatPaiseInput(parts.filter(p => p.method === 'credit').reduce((a, p) => a + p.amountPaise, 0)),
        });
        setInvoicePayments(saved ? parts : []);
      } else {
        setInvoicePayments([]);
      }
      remember(request); setInvoice(saved); setRefused(false); setReview(false);
      // Editable quantity seeds stay Latin ASCII in every language so the
      // native fixed-decimal parser keeps accepting them.
      setCart(request.lines.map(line => ({ productId: line.productId, typedQuantity: quantityInput(line.quantityMilli) })));
      setTax(formatBasisPointsInput(request.taxBasisPoints)); setTender(request.tender); setCustomer(request.customerId ?? '');
      setMessage(saved ? t('Recovered the saved invoice from this PC.') : t('This checkout is waiting for confirmation. Retry the same sale to resolve it.'));
    } else {
      // Another window may have completed/canceled this checkpoint. Never turn
      // its old uncertain cart into a fresh sale with a new operation ID.
      if (pendingRef.current) { setCart([]); setTax('0'); setTender('cash'); setCustomer(''); }
      remember(null); setInvoice(null); setInvoicePayments([]);
      setMessage(t('Checkout is ready. Totals are previews until the sale is saved.'));
    }
  }, [remember, t]);

  useEffect(() => {
    let current = true;
    const generation = ++readGeneration.current;
    invoke<CashierState>('read_cashier_state').then(state => { if (current && generation === readGeneration.current) { apply(state); setFailed(false); } }).catch((error: unknown) => {
      if (!current || generation !== readGeneration.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setReady(false); setFailed(true); setMessage(errorMessage(error, t('Checkout could not be opened. Refresh checkout to retry.')));
    });
    return () => { current = false; };
  }, [refreshToken, onLocked, apply, t]);

  async function receipts(after = 0) {
    if (submitting.current || disabled || !reportsAllowed) return;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      const records = await invoke<{ sequence: number; invoice: Invoice }[]>('list_local_invoices', { after });
      if (!mounted.current) return;
      setHistory(records); setHistoryOpen(true); setHistoricInvoice(null); setHistoricPayments([]); setFailed(false);
    } catch (error) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setFailed(true); setMessage(errorMessage(error, t('Saved receipts could not be opened.')));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }
  async function openReceipt(id: string) {
    if (submitting.current || disabled || !id.trim()) return;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      const saved = await invoke<Invoice>('read_local_invoice', { invoiceId: id.trim() });
      let parts: ReceiptPayment[] = [];
      if (saved.tender === 'retail') {
        const retail = await invoke<RetailView>('read_local_retail', { day: indianDay(), username, invoiceId: saved.id });
        parts = retail.payments;
      }
      if (!mounted.current) return;
      setHistoricInvoice(saved); setHistoricPayments(parts); setHistoryOpen(true); setFailed(false);
    } catch (error) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setHistoricInvoice(null); setHistoricPayments([]); setFailed(true); setMessage(errorMessage(error, t('Check the saved receipt ID and your access.')));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }
  async function refresh() {
    if (submitting.current) return;
    // A delayed background read must not replace newer explicit recovery state.
    readGeneration.current += 1;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      const state = await invoke<CashierState>('read_cashier_state');
      if (!mounted.current) return;
      apply(state); setFailed(false); setRefused(false);
      if (state.checkout?.invoice) onPosted();
    } catch (error: unknown) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setReady(false); setFailed(true); setMessage(errorMessage(error, t('Checkout could not be refreshed.')));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  async function confirm(request: CheckoutRequest) {
    if (submitting.current || disabled) return;
    readGeneration.current += 1;
    submitting.current = true; setBusy(true); onBusyChange(true); remember(request); setReview(false); setRefused(false); setFailed(false);
    setMessage(t('Confirming sale on this PC…'));
    try {
      // Persist the exact request before invoking posting. Never create a new ID
      // for a timeout/reply loss, including after a window/app restart.
      let saved: Invoice;
      let savedPayments: ReceiptPayment[] = [];
      if (request.tender === 'retail') {
        if (!retailRef.current) {
          retailRef.current = {
            operationId: request.operationId,
            action: {
              kind: 'sale',
              invoice: request,
              payments: (['cash', 'upi', 'card', 'credit'] as const).flatMap(method => {
                const amount = parseFixedDecimal(paymentAmounts[method] || '0', 2);
                return amount && amount > 0
                  ? [{ id: crypto.randomUUID(), method, amountPaise: amount, reference: method === 'cash' || method === 'credit' ? '' : paymentReferences[method].trim() }]
                  : [];
              }),
            },
          };
        }
        await invoke('prepare_local_retail', { r: retailRef.current });
        const receipt = await invoke<RetailReceipt>('post_local_retail', { r: retailRef.current });
        if (!receipt.data.invoice) throw new Error(t('The saved invoice could not be read. Retry the same sale.'));
        saved = receipt.data.invoice;
        savedPayments = receipt.data.payments ?? (retailRef.current.action.kind === 'sale' ? retailRef.current.action.payments : []);
      } else {
        await invoke('prepare_local_checkout', { request });
        saved = await invoke<Invoice>('post_local_invoice', { request });
      }
      if (!mounted.current) return;
      setInvoice(saved); setInvoicePayments(savedPayments); setMessage(t('Sale saved on this PC. Refreshing stock and balances…')); onPosted();
      try {
        const state = await invoke<CashierState>('read_cashier_state');
        if (!mounted.current) return;
        setReportsAllowed(state.reportsAllowed); setProducts(state.products); setBalances(state.balances); setReady(true);
        setMessage(t('Sale saved on this PC. Stock and balances are up to date.'));
      } catch (error: unknown) {
        if (!mounted.current) return;
        if (errorCode(error) === 'locked') { onLocked(); return; }
        setReady(false); setFailed(true);
        setMessage(t('Sale was saved. Stock or balances could not be refreshed. Refresh checkout before the next sale.'));
      }
    } catch (error: unknown) {
      if (!mounted.current) return;
      const code = errorCode(error);
      if (code === 'locked') { onLocked(); return; }
      setRefused(refusedCodes.has(code ?? '')); setFailed(true);
      setMessage(errorMessage(error, t('The sale result is uncertain. Retry the same sale; do not enter it again.')));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  async function release(saved: boolean) {
    if (!pending || submitting.current || disabled || (saved && !ready)) return;
    readGeneration.current += 1;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      // Native code compares this expected result under its writer lock. A late
      // confirmation cannot race cancellation and post an abandoned request.
      await invoke(pending.tender === 'retail' ? 'clear_local_retail' : 'clear_local_checkout', { operationId: pending.operationId, saved });
      if (!mounted.current) return;
      remember(null); setInvoice(null); setInvoicePayments([]); setReview(false); setRefused(false);
      pendingFocus.current = { kind: 'search', select: false };
      if (saved) { setPaymentAmounts({ cash: '', upi: '', card: '', credit: '' }); setPaymentReferences({ upi: '', card: '' }); setCart([]); setTax('0'); setTender('cash'); setCustomer(''); setSearch(''); }
      const state = await invoke<CashierState>('read_cashier_state');
      if (mounted.current) { apply(state); setFailed(false); if (pending.tender === 'retail') onPosted(); }
    } catch (error: unknown) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setReady(false); setFailed(true); setMessage(errorMessage(error, t('Reload checkout before continuing.')));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  const productMap = useMemo(() => new Map(products.map(product => [product.id, product])), [products]);
  const taxBasisPoints = parseFixedDecimal(tax, 2);
  const { preview, problem, problemFieldId } = useMemo(() => {
    if (!cart.length) return { preview: null as ReturnType<typeof calculateNativeInvoice> | null, problem: '', problemFieldId: '' };
    let fieldId = '';
    try {
      const lines: { quantityMilli: number; unitPricePaise: number }[] = [];
      for (let index = 0; index < cart.length; index++) {
        const line = cart[index];
        const product = productMap.get(line.productId), amount = parseFixedDecimal(line.typedQuantity, 3);
        if (!product || amount === null || amount <= 0 || amount > product.stockMilli) {
          fieldId = `sale-quantity-${index}`;
          throw new Error(t('Check quantities against available stock. Use up to 3 decimals in the displayed unit.'));
        }
        lines.push({ quantityMilli: amount, unitPricePaise: product.unitPricePaise });
      }
      if (taxBasisPoints === null) {
        fieldId = 'sale-tax';
        throw new Error(t('Enter a tax percentage with up to 2 decimals.'));
      }
      const computed = calculateNativeInvoice(lines, taxBasisPoints);
      let nextProblem = '';
      if (tender === 'retail') {
        const methods = ['cash', 'upi', 'card', 'credit'] as const;
        const values = methods.map(method => parseFixedDecimal(paymentAmounts[method] || '0', 2));
        const invalidIndex = values.findIndex(v => v === null || v < 0);
        if (invalidIndex >= 0 || values.reduce<number>((n, v) => n + (v ?? 0), 0) !== computed.totalPaise) {
          nextProblem = t('Split payment amounts must equal the invoice total exactly.');
          fieldId = `split-${methods[invalidIndex >= 0 ? invalidIndex : 0]}`;
        }
        const credit = parseFixedDecimal(paymentAmounts.credit || '0', 2);
        if (!nextProblem && credit && credit > 0 && (customer.length < 1 || customer.length > 80 || /[^A-Za-z0-9_-]/.test(customer))) {
          nextProblem = t('Enter a customer reference when part of the split is customer credit.');
          fieldId = 'sale-customer';
        }
      }
      if (tender === 'credit' && (customer.length < 1 || customer.length > 80 || /[^A-Za-z0-9_-]/.test(customer))) {
        nextProblem = t('Enter a customer reference for credit (letters, numbers, dash or underscore).');
        fieldId = 'sale-customer';
      }
      return { preview: computed, problem: nextProblem, problemFieldId: fieldId };
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : '';
      if (detail === 'Invoice overflow') {
        return { preview: null, problem: t('This sale total is too large. Check quantities and prices.'), problemFieldId: fieldId };
      }
      if (detail === 'Invalid native invoice') {
        return { preview: null, problem: t('Use a tax percentage between 0 and 100.'), problemFieldId: 'sale-tax' };
      }
      return { preview: null, problem: detail || t('Check the sale quantities and tax.'), problemFieldId: fieldId };
    }
  }, [cart, productMap, taxBasisPoints, tender, paymentAmounts, customer, t]);
  const blocked = disabled || busy || !ready || pending !== null || historyOpen;
  const normalizedSearch = search.trim().toLowerCase();
  const matching = useMemo(
    () => products.filter(product => !normalizedSearch || [product.name, product.sku, product.id].some(field => field.toLowerCase().includes(normalizedSearch))),
    [products, normalizedSearch],
  );

  function add(product: Product, scan = false) {
    if (blocked || review) return;
    if (product.stockMilli <= 0) { setFailed(true); setMessage(t('This item is out of stock.')); return; }
    const existing = cart.findIndex(line => line.productId === product.id);
    if (existing >= 0) {
      if (scan) {
        const current = parseFixedDecimal(cart[existing].typedQuantity, 3);
        if (current === null || current + 1000 > product.stockMilli) { setFailed(true); setMessage(t('Check quantity against available stock.')); return; }
        setCart(lines => lines.map((line, index) => index === existing ? { ...line, typedQuantity: quantityInput(current + 1000) } : line));
      } else { document.getElementById(`sale-quantity-${existing}`)?.focus(); }
      setSearch('');
      if (failed) { setFailed(false); setMessage(t('Checkout is ready. Totals are previews until the sale is saved.')); }
      return;
    }
    if (cart.length >= 100) { setFailed(true); setMessage(t('A sale supports up to 100 items.')); return; }
    setCart(lines => [...lines, { productId: product.id, typedQuantity: quantityInput(Math.min(1000, product.stockMilli)) }]);
    setSearch('');
    if (failed) { setFailed(false); setMessage(t('Checkout is ready. Totals are previews until the sale is saved.')); }
  }

  const startConfirmation = useCallback((fromKeyboard = false) => {
    if (blocked) return;
    if (!cart.length) {
      if (fromKeyboard) {
        setFailed(true); setMessage(t('Add at least one item before reviewing the sale.'));
        searchInput.current?.focus();
      }
      return;
    }
    if (!preview || problem || taxBasisPoints === null) {
      if (fromKeyboard) {
        setFailed(true); setMessage(problem || t('Check the sale quantities and tax.'));
        const target = problemFieldId ? document.getElementById(problemFieldId) as HTMLInputElement | null : null;
        target?.focus(); target?.select?.();
      }
      return;
    }
    setReview(true); setFailed(false); setMessage(t('Review the items and transaction type, then confirm this sale.'));
  }, [blocked, cart.length, preview, problem, problemFieldId, taxBasisPoints, t]);

  const cancelReview = useCallback(() => {
    setReview(false); setFailed(false); setMessage(t('Checkout is ready. Totals are previews until the sale is saved.'));
    pendingFocus.current = { kind: 'search', select: false };
  }, [t]);

  const closeHistory = useCallback(() => {
    setHistoryOpen(false); setHistoricInvoice(null); setHistoricPayments([]); setReceiptId('');
    pendingFocus.current = { kind: 'search', select: false };
  }, []);

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || disabled || busy) return;
      if (document.querySelector('.lock-prompt, .reopen-prompt')) return;
      if (event.key === 'F8') {
        if (pending && !invoice) { event.preventDefault(); void confirm(pending); }
        return;
      }
      if (event.key === 'F2') {
        if (pending || invoice || !ready) return;
        event.preventDefault();
        if (review || historyOpen) {
          setReview(false); setHistoryOpen(false); setHistoricInvoice(null); setHistoricPayments([]); setReceiptId('');
          if (review) { setFailed(false); setMessage(t('Checkout is ready. Totals are previews until the sale is saved.')); }
          pendingFocus.current = { kind: 'search', select: true };
        } else {
          searchInput.current?.focus(); searchInput.current?.select();
        }
        return;
      }
      if (event.key === 'F3') {
        if (pending || invoice || historyOpen || !ready) return;
        event.preventDefault();
        if (!cart.length) {
          if (review) setReview(false);
          setFailed(true); setMessage(t('Add at least one item before changing quantity.'));
          pendingFocus.current = { kind: 'search', select: false };
          searchInput.current?.focus();
          return;
        }
        const activeId = document.activeElement?.id ?? '';
        const currentIndex = activeId.startsWith('sale-quantity-') ? Number(activeId.slice('sale-quantity-'.length)) : -1;
        const targetIndex = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < cart.length
          ? (currentIndex + cart.length - 1) % cart.length
          : cart.length - 1;
        if (review) {
          setReview(false); setFailed(false); setMessage(t('Checkout is ready. Totals are previews until the sale is saved.'));
          pendingFocus.current = { kind: 'quantity', index: targetIndex };
        } else {
          const input = document.getElementById(`sale-quantity-${targetIndex}`) as HTMLInputElement | null;
          input?.focus(); input?.select();
        }
        return;
      }
      if (event.key === 'F4') {
        if (!pending && !invoice && !historyOpen && !review) {
          event.preventDefault();
          startConfirmation(true);
        }
        return;
      }
      if (event.key === 'Escape') {
        if (review) { event.preventDefault(); cancelReview(); }
        else if (historyOpen && !invoice && !pending) { event.preventDefault(); closeHistory(); }
      }
    }
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  });

  function postNew() {
    if (blocked || !preview || problem || taxBasisPoints === null) return;
    const creditSplitPaise = parseFixedDecimal(paymentAmounts.credit || '0', 2) ?? 0;
    const request: CheckoutRequest = {
      operationId: crypto.randomUUID(), taxBasisPoints, tender, customerId: tender === 'credit' ? customer : tender === 'retail' && creditSplitPaise > 0 ? customer : null,
      lines: cart.map(line => ({ productId: line.productId, expectedRevision: productMap.get(line.productId)!.revision, quantityMilli: parseFixedDecimal(line.typedQuantity, 3)! })),
    };
    try { validateNativeInvoiceRequest(request.tender === 'retail' ? { ...request, tender: 'cash' } : request); } catch { setFailed(true); setMessage(t('Check the sale items and customer reference.')); return; }
    void confirm(request);
  }

  const splitBreakdown = useMemo(() => {
    if (tender !== 'retail') return [];
    return (['cash', 'upi', 'card', 'credit'] as const).flatMap(method => {
      const amountPaise = parseFixedDecimal(paymentAmounts[method] || '0', 2);
      if (!amountPaise || amountPaise <= 0) return [];
      const label = method === 'cash' ? t('Cash')
        : method === 'credit' ? t('Customer credit')
        : method === 'upi' ? (paymentReferences.upi.trim() ? t('UPI (unverified · Ref: {{0}})', [paymentReferences.upi.trim()]) : t('UPI (unverified)'))
        : (paymentReferences.card.trim() ? t('Card (unverified · Ref: {{0}})', [paymentReferences.card.trim()]) : t('Card (unverified)'));
      return [{ method, label, amountPaise }];
    });
  }, [tender, paymentAmounts, paymentReferences, t]);

  return <section className="panel checkout-panel" id="checkout" aria-labelledby="checkout-heading">
    <div className="panel-heading"><div><p className="eyebrow">{t('LOCAL CASHIER')}</p><h2 id="checkout-heading">{t('Checkout')}</h2></div>
      <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void refresh()}>{t('Refresh checkout')}</button></div>
    <p className="muted">{t('F2: find item · F3: edit quantity · Enter: add exact code or single match · F4: review · Enter: confirm · F8: recover pending sale')}</p>
    {reportsAllowed ? <div className="checkout-balances" aria-label={t('Local ledger balances')} aria-busy={!ready}><p>{t('Cash recorded: {{0}}', [money(balances.cashPaise)])}</p><p>{t('Credit receivable: {{0}}', [money(balances.creditPaise)])}</p>{!ready ? <p>{t('Balances need refresh.')}</p> : null}</div> : null}
    <p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
    {!invoice && !pending ? <button type="button" disabled={busy || disabled} onClick={() => { setHistoryOpen(true); setHistoricInvoice(null); setHistoricPayments([]); setHistory([]); pendingFocus.current = { kind: 'receipt-lookup' }; }}>{t('Find saved receipt')}</button> : null}
    {historyOpen && !invoice && !pending ? <section aria-label={t('Saved receipts')}>
      <button type="button" disabled={busy || disabled} onClick={closeHistory}>{t('Back to checkout')}</button>
      <label htmlFor="receipt-lookup">{t('Receipt ID to reopen')}</label><input ref={receiptLookupInput} id="receipt-lookup" maxLength={80} value={receiptId} disabled={busy || disabled} onChange={e => setReceiptId(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing && receiptId.trim()) { e.preventDefault(); void openReceipt(receiptId); } }}/>
      <button type="button" disabled={busy || disabled || !receiptId.trim()} onClick={() => void openReceipt(receiptId)}>{t('Open saved receipt')}</button>
      {reportsAllowed ? <button type="button" disabled={busy || disabled} onClick={() => void receipts()}>{t('Browse saved receipts')}</button> : <p>{t('Enter the exact ID of a receipt you saved. Other staff receipts require report permission.')}</p>}
      {historicInvoice ? <SavedInvoice key={historicInvoice.id} invoice={historicInvoice} payments={historicPayments} username={username}/> : null}
      {reportsAllowed && history.length ? <><p>{t('Saved receipts, oldest first. Opening or printing does not create a sale.')}</p><ul>{history.map(record => <li key={record.invoice.id}><button type="button" disabled={busy || disabled} onClick={() => void openReceipt(record.invoice.id)}>{record.invoice.id} · {money(record.invoice.totalPaise)}</button></li>)}</ul>{history.length === 100 ? <button type="button" disabled={busy || disabled} onClick={() => void receipts(history[history.length - 1].sequence)}>{t('Next receipts')}</button> : null}</> : null}
    </section> : null}
    {invoice ? <><SavedInvoice key={invoice.id} invoice={invoice} payments={invoicePayments} username={username}/><button type="button" disabled={busy || disabled || !ready} onClick={() => void release(true)}>{t('Start next sale')}</button></> : <>
      {pending ? <div className="pending-stock"><p>{t('Confirmation ID:')} <span className="operation-id">{pending.operationId}</span></p><p>{t('The exact request is kept on this PC. Locking or reopening the app preserves it (press F8 to retry).')}</p>
        <button ref={retryButton} type="button" disabled={busy || disabled} onClick={() => void confirm(pending)}>{t('Retry same sale')}</button>
        {refused ? <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void release(false)}>{t('Edit refused sale')}</button> : null}
      </div> : null}
      <fieldset disabled={blocked || review}>
        <label htmlFor="checkout-search">{t('Search items for sale')}</label><input ref={searchInput} id="checkout-search" onKeyDown={event => {
          if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing || blocked || review) return;
          event.preventDefault();
          if (!normalizedSearch) { setFailed(true); setMessage(t('Enter an item name or exact code.')); return; }
          const exactSku = products.filter(product => product.sku && product.sku.toLowerCase() === normalizedSearch);
          const exact = exactSku.length ? exactSku : products.filter(product => product.id.toLowerCase() === normalizedSearch);
          const choices = exact.length ? exact : matching;
          if (choices.length === 1) add(choices[0], exact.length === 1);
          else { setFailed(true); setMessage(t('Choose one item. This search or code does not identify one item.')); }
        }} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Item name or code')}/>
        <ul className="checkout-results" aria-label={t('Items available for sale')}>{matching.slice(0, 50).map(product => <li key={product.id}>
          <div><strong>{product.name}</strong><span>{product.sku} · {t('{{0}} {{1}} available · {{2}} / {{3}}', [quantity(product.stockMilli), product.unit, money(product.unitPricePaise), product.unit])}</span></div>
          <button type="button" disabled={product.stockMilli === 0} aria-label={t('Add {{0}} to sale', [product.name])} onClick={() => add(product)}>{cart.some(line => line.productId === product.id) ? t('In sale') : t('Add')}</button>
        </li>)}</ul>
        {matching.length > 50 ? <p className="muted">{t('Showing the first 50 matches. Refine the search.')}</p> : null}
        {matching.length === 0 ? <p className="muted">{t('No matching sale items.')}</p> : null}
        <ul className="checkout-cart" aria-label={t('Current sale items')}>{cart.map((line, index) => {
          const product = productMap.get(line.productId);
          return <li key={line.productId}><strong>{product?.name ?? line.productId}</strong><div className="checkout-quantity">
            <div><label htmlFor={`sale-quantity-${index}`}>{t('Quantity for {{0}} ({{1}})', [product?.name ?? line.productId, product?.unit ?? t('units')])}</label>
              <input onFocus={event => event.currentTarget.select()} onKeyDown={event => { if (event.key === 'Enter' && !event.repeat && !event.nativeEvent.isComposing) { event.preventDefault(); searchInput.current?.focus(); } }} id={`sale-quantity-${index}`} inputMode="decimal" maxLength={24} value={line.typedQuantity} onChange={event => setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: event.target.value } : entry))}/>
              <small>{t('Up to 3 decimals · {{0}}', [product ? t('{{0}} {{1}} available · {{2}} / {{3}}', [quantity(product.stockMilli), product.unit, money(product.unitPricePaise), product.unit]) : t('Reload items')])}</small></div>
            <button type="button" className="quiet-button" aria-label={t('Remove {{0}} from sale', [product?.name ?? line.productId])} onClick={() => { pendingFocus.current = { kind: 'search', select: false }; setCart(lines => lines.filter(entry => entry.productId !== line.productId)); }}>{t('Remove')}</button>
          </div></li>;
        })}</ul>
        <div className="checkout-options"><div><label htmlFor="sale-tax">{t('Tax (%)')}</label><input id="sale-tax" inputMode="decimal" maxLength={8} value={tax} onChange={event => setTax(event.target.value)}/></div>
          <div><label htmlFor="sale-tender">{t('Transaction type')}</label><select id="sale-tender" value={tender} onChange={event => setTender(event.target.value as 'cash' | 'credit' | 'retail')}><option value="cash">{t('Cash')}</option><option value="retail">{t('UPI / card / split')}</option><option value="credit">{t('Credit')}</option></select></div>
          {tender === 'credit' || tender === 'retail' ? <div><CustomerLookup disabled={blocked || review} refreshToken={customerRefreshToken + refreshToken} onSelect={setCustomer}/><label htmlFor="sale-customer">{tender === 'credit' ? t('Credit customer reference') : t('Customer reference for a credit split (optional)')}</label><input id="sale-customer" maxLength={80} value={customer} onChange={event => setCustomer(event.target.value)}/><small>{t('Use the customer’s stable reference. Required only when part of a split is customer credit.')}</small></div> : null}
        </div>
        {tender === 'retail' ? <fieldset><legend>{t('Record retail payment amounts')}</legend><p>{t('Cash is recorded as received. UPI and card stay pending and unverified. A reference or screenshot does not verify a transfer. Customer credit stays outstanding on the customer’s account until repaid.')}</p>{(['cash', 'upi', 'card', 'credit'] as const).map(method => <div key={method}><label htmlFor={`split-${method}`}>{t('Split {{0}} amount (₹)', [method === 'upi' ? t('UPI') : method === 'credit' ? t('customer credit') : method === 'cash' ? t('cash') : t('card')])}</label><input id={`split-${method}`} inputMode="decimal" maxLength={24} value={paymentAmounts[method]} onChange={e => setPaymentAmounts({ ...paymentAmounts, [method]: e.target.value })}/>{method === 'upi' || method === 'card' ? <><label htmlFor={`split-ref-${method}`}>{t('{{0}} reference (optional, unverified)', [method === 'upi' ? t('UPI') : t('Card terminal')])}</label><input id={`split-ref-${method}`} maxLength={80} value={paymentReferences[method]} onChange={e => setPaymentReferences({ ...paymentReferences, [method]: e.target.value })}/></> : null}</div>)}</fieldset> : null}
      </fieldset>
      {!pending && cart.length ? <><p className="muted">{problem || t('Preview only. The native store checks prices, stock and totals before saving.')}</p>
        {preview ? <p className="checkout-total">{t('Subtotal: {{0}} · Tax: {{1}}', [money(preview.subtotalPaise), money(preview.taxPaise)])}<br/><output aria-live="polite">{t('Total: {{0}}', [money(preview.totalPaise)])}</output></p> : null}
        {review && preview ? <div role="group" aria-label={t('Confirm sale')}>
          <div className="checkout-review-summary">
            <ul aria-label={t('Review sale items')}>{cart.map((line, index) => {
              const product = productMap.get(line.productId);
              const qtyMilli = parseFixedDecimal(line.typedQuantity, 3) ?? 0;
              return <li key={line.productId}>
                <span>{product?.name ?? line.productId} · {quantity(qtyMilli)} {product?.unit ?? t('units')} × {money(product?.unitPricePaise ?? 0)}</span>
                <strong>{money(preview.lineTotalsPaise[index] ?? 0)}</strong>
              </li>;
            })}</ul>
            {tender === 'cash' ? <p>{t('Payment allocation: Cash · {{0}}', [money(preview.totalPaise)])}</p>
              : tender === 'credit' ? <p>{t('Payment allocation: Customer credit · Customer: {{0}} · Credit amount: {{1}}', [customer, money(preview.totalPaise)])}</p>
              : <>
                <ul aria-label={t('Review payment allocation')}>{splitBreakdown.map(part => <li key={part.method}><span>{part.label}</span><strong>{money(part.amountPaise)}</strong></li>)}</ul>
                {customer ? <p>{t('Customer reference: {{0}}', [customer])}</p> : null}
              </>}
          </div>
          <p>{tender === 'cash' ? t('Receive cash for this sale.') : tender === 'credit' ? t('Record credit for {{0}}.', [customer]) : t('Record this payment split. Digital amounts remain pending and unverified; any customer-credit amount stays outstanding on the customer’s account.')} {t('Save this sale on this PC?')}</p>
          <button type="button" disabled={disabled || busy} ref={confirmButton} onKeyDown={event => { if (event.key === 'Enter' && (event.repeat || event.nativeEvent.isComposing)) event.preventDefault(); }} onClick={postNew}>{t('Confirm sale')}</button>
          <button type="button" className="quiet-button" disabled={disabled || busy} onClick={cancelReview}>{t('Edit sale')}</button>
        </div>
          : <button type="button" disabled={blocked || !preview || Boolean(problem)} onClick={() => startConfirmation(false)}>{t('Review sale')}</button>}
      </> : null}
    </>}
  </section>;
}
