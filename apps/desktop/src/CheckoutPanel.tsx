import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from './native';
import { translateStatic as translate } from './i18n/state';
import { allocateNativeDiscounts, calculateNativeInvoice, validateNativeInvoiceRequest } from '../../../packages/business-domain/src/native-invoice';
import type { NativeDiscount } from '../../../packages/business-domain/src/native-invoice';
import { indianDay } from './retail-types';
import type { CheckoutRequest, RetailRequest, RetailReceipt, RetailView } from './retail-types';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import { errorCode, errorMessage } from './access';
import { formatPaiseInput, money, quantity, quantityInput } from './billing-types';
import type { CashierState, Invoice, Product } from './billing-types';
import { CustomerLookup } from './CustomerLookup';
import type { ResolvedCreditCustomer } from './CustomerLookup';
import { allocationPreview, cashTenderPreview, paymentMethods, remainingForMethod } from './payment-allocation';
import { SavedInvoice } from './SavedInvoice';
import type { ReceiptPayment } from './SavedInvoice';
import { buildSkuIndex, detectBarcodeInQuantityField, findCodeIndexed, matchesBarcodeSuffix, normalizeScannedBarcode, scanNeedsQuantity } from './scan';
import type { LocalPrinterInfo, WorkstationSettings } from './workstation-types';
import { cashierNavigationKey, deliberateCheckoutConfirm } from './desktop-shortcuts';
import { heldDraftInput } from './held-bills';
import type { HeldBill, HeldMutation, HeldPrepare, ResumedBill } from './held-bills';
import type { ShopProfile } from './shop-types';
import {
  buildCheckoutRequestFromReview,
  buildTransactionKey,
  checkoutTotalsBreakdown,
  classifyQuoteError,
  isReviewedSaleInvalidatedByQuote,
  isReviewedSaleInvalidatedByState,
} from './checkout-review';
import type {
  NativeQuotePreview,
  NativeQuoteState,
  PendingReviewRequest,
  ReviewedRetailPayment,
  ReviewedSaleSnapshot,
  PricingMode,
} from './checkout-review';

type InvoicePreview = NativeQuotePreview;

type CartLine = { productId: string; typedQuantity: string };
type FocusTarget =
  | { kind: 'search'; select: boolean }
  | { kind: 'quantity'; index: number }
  | { kind: 'receipt-lookup' };

const emptyBalances = { cashPaise: '0', creditPaise: '0' };
const refusedCodes = new Set(['invalid_payment', 'payment_conflict', 'day_closed', 'invalid_invoice', 'invalid_product', 'stock_conflict', 'stale_review', 'customer_missing', 'credit_limit', 'credit_conflict']);
const readyMessage = 'Checkout is ready. Totals are previews until the sale is saved.';

function formatBasisPointsInput(bps: number): string {
  const whole = Math.trunc(bps / 100), remainder = bps % 100;
  if (remainder === 0) return String(whole);
  return `${whole}.${String(remainder).padStart(2, '0').replace(/0$/, '')}`;
}
function describeDiscount(discount: NativeDiscount, lineName: (index: number) => string): string {
  const isPercent = discount.kind.endsWith('_percent');
  const amount = isPercent
    ? `${discount.basisPoints === null ? '' : formatBasisPointsInput(discount.basisPoints)}% off`
    : `${money(discount.amountPaise ?? 0)} off`;
  return discount.kind.startsWith('item')
    ? `${amount} ${lineName(discount.lineIndex ?? 0)}`
    : `${amount} the bill`;
}

export function CheckoutPanel({ active = true, openReceipts = 0, username, disabled, refreshToken, customerRefreshToken, workstationSettings, printers, shopProfile, onLocked, onDirtyChange, onBusyChange, onPosted }: {
  active?: boolean;
  /** Increments when another surface asks for the saved-receipt panel. */
  openReceipts?: number;
  username: string; disabled: boolean; refreshToken: number; customerRefreshToken: number;
  workstationSettings?: WorkstationSettings; printers?: readonly LocalPrinterInfo[];
  shopProfile?: ShopProfile | null;
  onLocked: () => void; onDirtyChange: (dirty: boolean) => void; onBusyChange: (busy: boolean) => void; onPosted: () => void;
}) {
  const searchInput = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ code: string; atMs: number }>({ code: '', atMs: 0 });
  const quantityBeforeFocusRef = useRef<{ productId: string; value: string } | null>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const receiptLookupInput = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [heldActive, setHeldActive] = useState<HeldBill | null>(null);
  const heldActiveRef = useRef<HeldBill | null>(null);
  const heldPrepareRef = useRef<HeldPrepare | null>(null);
  const [heldPending, setHeldPending] = useState<HeldMutation | null>(null);
  const [heldNote, setHeldNote] = useState('');
  const [heldWarnings, setHeldWarnings] = useState<string[]>([]);
  const [heldCreditRefresh, setHeldCreditRefresh] = useState(0);
  const [history, setHistory] = useState<{ sequence: number; invoice: Invoice }[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historicInvoice, setHistoricInvoice] = useState<Invoice | null>(null);
  const [historicPayments, setHistoricPayments] = useState<ReceiptPayment[]>([]);
  const [receiptId, setReceiptId] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [reportsAllowed, setReportsAllowed] = useState(false);
  const [balances, setBalances] = useState(emptyBalances);
  const defaultTaxStr = formatBasisPointsInput(shopProfile?.defaultTaxBps ?? 0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [pricingMode, setPricingMode] = useState<PricingMode>('exclusive');
  const [canApproveDiscounts, setCanApproveDiscounts] = useState(false);
  const [discounts, setDiscounts] = useState<NativeDiscount[]>([]);
  const [discountKind, setDiscountKind] = useState<NativeDiscount['kind']>('item_percent');
  const [discountLine, setDiscountLine] = useState(0);
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [discountApprover, setDiscountApprover] = useState('');
  /**
   * R28.5 progressive disclosure: the optional discount form is collapsed until
   * the cashier asks for it. A 350px form on every sale made the till look
   * complicated; the common no-discount sale now shows one quiet action.
   */
  const [discountFormOpen, setDiscountFormOpen] = useState(false);
  const [clearCartPrompt, setClearCartPrompt] = useState(false);
  const [search, setSearch] = useState('');
  const [taxDraft, setTaxDraft] = useState<{ baseDefault: string; value: string } | null>(null);
  const tax =
    taxDraft && (taxDraft.baseDefault === defaultTaxStr || cart.length > 0 || heldActive !== null)
      ? taxDraft.value
      : defaultTaxStr;
  const setTax = useCallback(
    (value: string) => setTaxDraft({ baseDefault: defaultTaxStr, value }),
    [defaultTaxStr],
  );
  const [tender, setTender] = useState<'cash' | 'credit' | 'retail'>('cash');
  const [customer, setCustomer] = useState('');
  const [creditCustomerSnapshot, setCreditCustomer] = useState<ResolvedCreditCustomer | null>(null);
  const creditRefreshKey = `${customerRefreshToken}:${refreshToken}:${heldCreditRefresh}`;
  const creditCustomer = creditCustomerSnapshot?.refreshToken === creditRefreshKey && creditCustomerSnapshot.customer.id === customer
    ? creditCustomerSnapshot.customer : null;
  const [paymentAmounts, setPaymentAmounts] = useState({ cash: '', upi: '', card: '', credit: '' });
  // Tender handling is deliberately ephemeral: it is never sent to the native ledger.
  const [cashReceived, setCashReceived] = useState('');
  const [paymentReferences, setPaymentReferences] = useState({ upi: '', card: '' });
  const retailRef = useRef<RetailRequest | null>(null);
  const [pending, setPending] = useState<CheckoutRequest | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [invoicePayments, setInvoicePayments] = useState<ReceiptPayment[]>([]);
  const [reviewedSale, setReviewedSale] = useState<ReviewedSaleSnapshot | null>(null);
  const reviewedSaleRef = useRef<ReviewedSaleSnapshot | null>(null);
  const review = reviewedSale !== null;
  const setFrozenReview = useCallback((next: ReviewedSaleSnapshot | null) => {
    reviewedSaleRef.current = next;
    setReviewedSale(next);
  }, []);
  const [pendingReview, setPendingReview] = useState<PendingReviewRequest | null>(null);
  const pendingReviewRef = useRef<PendingReviewRequest | null>(null);
  const updatePendingReview = useCallback((next: PendingReviewRequest | null) => {
    pendingReviewRef.current = next;
    setPendingReview(next);
  }, []);
  const [quoteEpoch, setQuoteEpoch] = useState(0);
  const quoteEpochRef = useRef(0);
  const immediateQuoteEpochRef = useRef(0);
  const [refused, setRefused] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('Opening checkout…');

  useEffect(() => { if (active && review) confirmButton.current?.focus(); }, [active, review]);
  useEffect(() => {
    if (active && pending && !invoice && !busy) {
      const focused = document.activeElement;
      if (!focused || focused === document.body || focused === document.documentElement) retryButton.current?.focus();
    }
  }, [active, pending, invoice, busy]);
  useEffect(() => {
    const target = pendingFocus.current;
    if (!active || !target || busy) return;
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
    if (!active || !ready || busy || invoice || pending || historyOpen || review) return;
    const searchEl = searchInput.current, focusedElement = document.activeElement;
    if (!searchEl) return;
    // A delayed read must not redirect typing from another form or an active
    // checkout editor. Initial entry and explicit cashier actions can focus search.
    if (focusedElement && focusedElement !== document.body && focusedElement !== document.documentElement) {
      if (!searchEl.closest('#checkout')?.contains(focusedElement)) return;
      if (focusedElement !== searchEl && (focusedElement.matches('input, textarea, select') || focusedElement instanceof HTMLElement && focusedElement.isContentEditable)) return;
    }
    searchEl.focus();
  }, [active, ready, busy, invoice, pending, historyOpen, review]);

  const submitting = useRef(false);
  const readGeneration = useRef(0);
  const pendingRef = useRef<CheckoutRequest | null>(null);
  const remember = useCallback((request: CheckoutRequest | null) => {
    pendingRef.current = request; setPending(request); if (!request) retailRef.current = null;
  }, []);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    // Shell quick action: bring the counter search up from anywhere in the app.
    const focusSearch = () => {
      const element = searchInput.current;
      if (active && element && !element.disabled) { element.focus(); element.select(); }
    };
    window.addEventListener('sornio-focus-checkout-search', focusSearch);
    return () => window.removeEventListener('sornio-focus-checkout-search', focusSearch);
  }, [active]);
  useEffect(() => { onDirtyChange(cart.length > 0 && pending === null); }, [cart.length, pending, onDirtyChange]);

  const clearHeldContext = useCallback(() => {
    heldActiveRef.current = null; heldPrepareRef.current = null;
    setHeldActive(null); setHeldNote(''); setHeldWarnings([]);
  }, []);
  const emptyBill = useCallback(() => {
    setClearCartPrompt(false); setCart([]); setTax(defaultTaxStr); setTender('cash'); setCustomer(''); setSearch(''); setCashReceived('');
    setPaymentAmounts({ cash: '', upi: '', card: '', credit: '' }); setPaymentReferences({ upi: '', card: '' });
    setCreditCustomer(null); setDiscounts([]); setDiscountApprover(''); setDiscountValue(''); setDiscountReason('');
    setDiscountFormOpen(false);
    setFrozenReview(null); updatePendingReview(null); clearHeldContext();
  }, [clearHeldContext, defaultTaxStr, setTax, setFrozenReview, updatePendingReview]);
  const restoreHeld = useCallback((resumed: ResumedBill) => {
    const input = resumed.bill.draft.input;
    heldActiveRef.current = resumed.bill; heldPrepareRef.current = null; setHeldActive(resumed.bill);
    setHeldNote(input.note); setHeldWarnings(resumed.warnings); setHeldCreditRefresh(value => value + 1);
    setCart(input.lines.map(l => ({ productId: l.productId, typedQuantity: quantityInput(l.quantityMilli) })));
    setTax(formatBasisPointsInput(input.taxBasisPoints)); setTender(input.tender); setCustomer(input.customerId ?? ''); setDiscounts(input.discounts ?? []); setDiscountApprover(input.authorizedBy ?? '');
    setPaymentAmounts(Object.fromEntries(paymentMethods.map(method => [method, formatPaiseInput(input.payments.filter(p => p.method === method).reduce((sum,p) => sum + p.amountPaise, 0))])) as typeof paymentAmounts);
    setPaymentReferences({ upi: input.payments.find(p => p.method === 'upi')?.reference ?? '', card: input.payments.find(p => p.method === 'card')?.reference ?? '' });
    setSearch(''); setCashReceived(''); setFrozenReview(null); updatePendingReview(null); setHistoryOpen(false); setHeldOpen(false);
    pendingFocus.current = { kind: 'search', select: false };
  }, [setTax, setFrozenReview, updatePendingReview]);

  const apply = useCallback((state: CashierState, options?: { explicitRefresh?: boolean }) => {
    const nextEpoch = quoteEpochRef.current + 1;
    quoteEpochRef.current = nextEpoch;
    immediateQuoteEpochRef.current = nextEpoch;
    setQuoteEpoch(nextEpoch);
    updatePendingReview(null);
    setReportsAllowed(state.reportsAllowed); setGstEnabled(Boolean(state.gstEnabled)); setPricingMode(state.pricingMode === 'inclusive' ? 'inclusive' : 'exclusive'); setCanApproveDiscounts(Boolean(state.canApproveDiscounts)); setProducts(state.products); setBalances(state.balances); setReady(true);
    if (state.checkout) {
      setFrozenReview(null);
      clearHeldContext();
      const { request, invoice: saved, retailRequest } = state.checkout;
      if (pendingRef.current?.operationId !== request.operationId) setCashReceived('');
      retailRef.current = retailRequest ?? null;
      if (retailRequest?.action.kind === 'sale') {
        const parts = retailRequest.action.payments;
        setPaymentAmounts({
          cash: formatPaiseInput(parts.filter(p => p.method === 'cash').reduce((a, p) => a + p.amountPaise, 0)),
          upi: formatPaiseInput(parts.filter(p => p.method === 'upi').reduce((a, p) => a + p.amountPaise, 0)),
          card: formatPaiseInput(parts.filter(p => p.method === 'card').reduce((a, p) => a + p.amountPaise, 0)),
          credit: formatPaiseInput(parts.filter(p => p.method === 'credit').reduce((a, p) => a + p.amountPaise, 0)),
        });
        setPaymentReferences({ upi: parts.find(p => p.method === 'upi')?.reference ?? '', card: parts.find(p => p.method === 'card')?.reference ?? '' });
        setInvoicePayments(saved ? parts : []);
      } else {
        setInvoicePayments([]);
      }
      remember(request); setInvoice(saved); setRefused(false); setDiscounts(request.discounts ?? []); setDiscountApprover(request.authorizedBy ?? '');
      setCart(request.lines.map(line => ({ productId: line.productId, typedQuantity: quantityInput(line.quantityMilli) })));
      setTax(formatBasisPointsInput(request.taxBasisPoints)); setTender(request.tender); setCustomer(request.customerId ?? '');
      setFailed(false);
      setMessage(saved ? 'Recovered the saved invoice from this PC.' : 'This checkout is waiting for confirmation. Retry the same sale to resolve it.');
    } else if (state.activeHeldBill) {
      setFrozenReview(null);
      remember(null); setInvoice(null); setInvoicePayments([]); setRefused(false);
      const active = heldActiveRef.current;
      if (!active || active.id !== state.activeHeldBill.bill.id || active.revision !== state.activeHeldBill.bill.revision) restoreHeld(state.activeHeldBill);
      else setHeldWarnings(state.activeHeldBill.warnings);
      setFailed(false);
      setMessage('Held bill resumed. Review current prices, stock and payment amounts before confirming.');
    } else {
      if (heldActiveRef.current) emptyBill();
      // Another window may have completed/canceled this checkpoint. Never turn
      // its old uncertain cart into a fresh sale with a new operation ID.
      if (pendingRef.current) { setCashReceived(''); setCart([]); setTax(defaultTaxStr); setTender('cash'); setCustomer(''); setPaymentAmounts({ cash: '', upi: '', card: '', credit: '' }); setPaymentReferences({ upi: '', card: '' }); }
      remember(null); setInvoice(null); setInvoicePayments([]);
      const activeReview = reviewedSaleRef.current;
      if (activeReview) {
        if (options?.explicitRefresh) {
          setFrozenReview(null); setFailed(false); setMessage(readyMessage);
        } else if (isReviewedSaleInvalidatedByState(activeReview, state.products, Boolean(state.gstEnabled))) {
          setFrozenReview(null); setFailed(true);
          setMessage(translate('Sale values changed. Review the updated prices, tax and total before confirming again.'));
        }
      } else {
        setFailed(false);
        setMessage(readyMessage);
      }
    }
  }, [remember, restoreHeld, emptyBill, clearHeldContext, defaultTaxStr, setTax, setFrozenReview, updatePendingReview]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const generation = ++readGeneration.current;
    invoke<CashierState>('read_cashier_state').then(state => { if (current && generation === readGeneration.current) { apply(state); } }).catch((error: unknown) => {
      if (!current || generation !== readGeneration.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setReady(false); setFailed(true); setMessage(errorMessage(error, 'Checkout could not be opened. Refresh checkout to retry.'));
    });
    return () => { current = false; };
  }, [active, refreshToken, onLocked, apply]);

  async function listHeld() {
    if (submitting.current || disabled || pending || heldPending) return;
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      const rows = await invoke<HeldBill[]>('list_local_held_bills');
      if (!mounted.current) return;
      setHeldBills(rows); setHeldOpen(true); setFailed(false);
    } catch (error) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setFailed(true); setMessage(errorMessage(error, 'Held bills could not be loaded. Try again.'));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }
  async function changeHeld(request: HeldMutation) {
    if (submitting.current || disabled || pending) return;
    readGeneration.current += 1;
    submitting.current = true; setBusy(true); onBusyChange(true); setHeldPending(request);
    setFailed(false); setMessage('Saving held bill on this PC…');
    try {
      const result = await invoke<ResumedBill>('mutate_local_held_bill', { r: request });
      if (!mounted.current) return;
      setHeldPending(null);
      if (request.action.kind === 'save' || heldActiveRef.current?.id === result.bill.id && request.action.kind === 'discard') emptyBill();
      setHeldBills(rows => request.action.kind === 'discard' ? rows.filter(b => b.id !== result.bill.id)
        : [result.bill, ...rows.filter(b => b.id !== result.bill.id)]);
      if (request.action.kind === 'resume') {
        // Preserve the saved draft if refreshing current stock fails, but block checkout.
        restoreHeld(result); setReady(false);
        const state = await invoke<CashierState>('read_cashier_state');
        if (mounted.current) apply(state);
      } else {
        setFrozenReview(null); updatePendingReview(null);
        setMessage(request.action.kind === 'save' ? 'Bill held on this PC. You can serve the next customer.' : 'Held bill discarded. No sale or payment was recorded.');
        pendingFocus.current = { kind: 'search', select: false };
      }
    } catch (error) {
      if (!mounted.current) return;
      const code = errorCode(error);
      if (code === 'locked') { onLocked(); return; }
      // A typed rejection is definite. Unknown/transport errors keep the exact
      // mutation for retry; never create a second draft ID after a lost reply.
      if (['held_bill_conflict','invalid_held_bill','held_bill_limit','forbidden','checkout_active','customer_missing','invalid_product','invalid_invoice'].includes(code ?? '')) {
        setHeldPending(null); setReady(false);
      }
      setFailed(true); setMessage(errorMessage(error, 'The held-bill result is uncertain. Retry this same action, or refresh checkout if the save was confirmed.'));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }
  function holdBill() {
    if (blocked || review || !cart.length) return;
    try {
      const draft = heldDraftInput(cart, tax, tender, customer, paymentAmounts, paymentReferences, heldNote, discounts, canApproveDiscounts ? null : discountApprover || null);
      const active = heldActiveRef.current;
      void changeHeld({ id: active?.id ?? crypto.randomUUID(), expectedRevision: active?.revision ?? 0, action: { kind: 'save', draft } });
    } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : 'Check this bill before holding it.'); }
  }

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
      setFailed(true); setMessage(errorMessage(error, 'Saved receipts could not be opened.'));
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
      setHistoricInvoice(null); setHistoricPayments([]); setFailed(true); setMessage(errorMessage(error, 'Check the saved receipt ID and your access.'));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }
  async function refresh() {
    if (submitting.current) return;
    // A delayed background read must not replace newer explicit recovery state.
    readGeneration.current += 1;
    updatePendingReview(null);
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      const state = await invoke<CashierState>('read_cashier_state');
      if (!mounted.current) return;
      apply(state, { explicitRefresh: true }); setFailed(false); setRefused(false);
      if (state.checkout?.invoice) onPosted();
    } catch (error: unknown) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setReady(false); setFailed(true); setMessage(errorMessage(error, 'Checkout could not be refreshed.'));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  async function confirm(request: CheckoutRequest, frozenPayments?: readonly ReviewedRetailPayment[]) {
    if (submitting.current || disabled) return;
    readGeneration.current += 1;
    updatePendingReview(null);
    submitting.current = true; setBusy(true); onBusyChange(true); remember(request); setFrozenReview(null); setRefused(false); setFailed(false);
    setMessage('Confirming sale on this PC…');
    let heldPreparing = false;
    try {
      // Persist the exact request before invoking posting. Never create a new ID
      // for a timeout/reply loss, including after a window/app restart.
      let saved: Invoice;
      let savedPayments: ReceiptPayment[] = [];
      if (request.tender === 'retail') {
        if (!retailRef.current) {
          const payments = frozenPayments
            ? frozenPayments.map(part => ({
              id: crypto.randomUUID(),
              method: part.method,
              amountPaise: part.amountPaise,
              reference: part.reference,
            }))
            : (['cash', 'upi', 'card', 'credit'] as const).flatMap(method => {
              const amount = parseFixedDecimal(paymentAmounts[method] || '0', 2);
              return amount && amount > 0
                ? [{ id: crypto.randomUUID(), method, amountPaise: amount, reference: method === 'cash' || method === 'credit' ? '' : paymentReferences[method].trim() }]
                : [];
            });
          retailRef.current = {
            operationId: request.operationId,
            action: { kind: 'sale', invoice: request, payments },
          };
        }
        if (heldActiveRef.current && !heldPrepareRef.current) {
          heldPrepareRef.current = { id: heldActiveRef.current.id, expectedRevision: heldActiveRef.current.revision, invoice: request,
            payments: retailRef.current.action.kind === 'sale' ? retailRef.current.action.payments : null };
        }
        if (heldPrepareRef.current) { heldPreparing = true; await invoke('prepare_local_held_checkout', { r: heldPrepareRef.current }); heldPreparing = false; }
        // A pre-review pending checkout already has its durable checkpoint.
        // Retry that exact legacy request instead of re-staging it through the
        // reviewed production boundary, which would reject the missing digest.
        else if (request.reviewDigest) await invoke('prepare_local_retail', { r: retailRef.current });
        const receipt = await invoke<RetailReceipt>('post_local_retail', { r: retailRef.current });
        if (!receipt.data.invoice) throw new Error('The saved invoice could not be read. Retry the same sale.');
        saved = receipt.data.invoice;
        savedPayments = receipt.data.payments ?? (retailRef.current.action.kind === 'sale' ? retailRef.current.action.payments : []);
      } else {
        if (heldActiveRef.current && !heldPrepareRef.current) {
          heldPrepareRef.current = { id: heldActiveRef.current.id, expectedRevision: heldActiveRef.current.revision, invoice: request, payments: null };
        }
        if (heldPrepareRef.current) { heldPreparing = true; await invoke('prepare_local_held_checkout', { r: heldPrepareRef.current }); heldPreparing = false; }
        else if (request.reviewDigest) await invoke('prepare_local_checkout', { request });
        saved = await invoke<Invoice>('post_local_invoice', { request });
      }
      if (!mounted.current) return;
      setInvoice(saved); setInvoicePayments(savedPayments); setMessage('Sale saved on this PC. Refreshing stock and balances…'); onPosted();
      try {
        const state = await invoke<CashierState>('read_cashier_state');
        if (!mounted.current) return;
        setReportsAllowed(state.reportsAllowed); setGstEnabled(Boolean(state.gstEnabled)); setPricingMode(state.pricingMode === 'inclusive' ? 'inclusive' : 'exclusive'); setProducts(state.products); setBalances(state.balances); setReady(true);
        setMessage('Sale saved on this PC. Stock and balances are up to date.');
      } catch (error: unknown) {
        if (!mounted.current) return;
        if (errorCode(error) === 'locked') { onLocked(); return; }
        setReady(false); setFailed(true);
        setMessage('Sale was saved. Stock or balances could not be refreshed. Refresh checkout before the next sale.');
      }
    } catch (error: unknown) {
      if (!mounted.current) return;
      const code = errorCode(error);
      if (code === 'locked') { onLocked(); return; }
      if (heldPreparing && (refusedCodes.has(code ?? '') || ['held_bill_conflict','invalid_held_bill','forbidden','checkout_active'].includes(code ?? ''))) {
        // Preparation was refused before any post. Read native state instead of
        // attempting to cancel a checkpoint that may never have been created.
        try { const state = await invoke<CashierState>('read_cashier_state'); if (mounted.current) apply(state); }
        catch { setReady(false); }
      }
      setRefused(!heldPreparing && refusedCodes.has(code ?? '')); setFailed(true);
      setMessage(code === 'stale_review'
        ? translate('Sale values changed. Review the updated prices, tax and total before confirming again.')
        : errorMessage(error, 'The sale result is uncertain. Retry the same sale; do not enter it again.'));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  async function release(saved: boolean) {
    if (!pending || submitting.current || disabled || (saved && !ready)) return;
    readGeneration.current += 1;
    updatePendingReview(null);
    submitting.current = true; setBusy(true); onBusyChange(true);
    try {
      // Native code compares this expected result under its writer lock. A late
      // confirmation cannot race cancellation and post an abandoned request.
      await invoke(pending.tender === 'retail' ? 'clear_local_retail' : 'clear_local_checkout', { operationId: pending.operationId, saved });
      if (!mounted.current) return;
      remember(null); setInvoice(null); setInvoicePayments([]); setFrozenReview(null); setRefused(false);
      pendingFocus.current = { kind: 'search', select: false };
      if (saved) { clearHeldContext(); setCashReceived(''); setPaymentAmounts({ cash: '', upi: '', card: '', credit: '' }); setPaymentReferences({ upi: '', card: '' }); setCart([]); setTax(defaultTaxStr); setTender('cash'); setCustomer(''); setSearch(''); setDiscounts([]); setDiscountApprover(''); setDiscountFormOpen(false); }
      const state = await invoke<CashierState>('read_cashier_state');
      if (mounted.current) {
        apply(state, { explicitRefresh: true }); setFailed(false);
        // A lost post reply leaves no saved invoice in React even though the
        // native write committed. Clearing that pending request must refresh
        // stock/customer panels just like the original successful post.
        if (saved && (pending.tender === 'retail' || !invoice)) onPosted();
      }
    } catch (error: unknown) {
      if (!mounted.current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setReady(false); setFailed(true); setMessage(errorMessage(error, 'Reload checkout before continuing.'));
    } finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  const productMap = useMemo(() => new Map(products.map(product => [product.id, product])), [products]);
  const skuIndex = useMemo(() => buildSkuIndex(products), [products]);
  const taxBasisPoints = gstEnabled ? 0 : parseFixedDecimal(tax, 2);
  const nativeQuoteRequest = useMemo(() => {
    if (!cart.length || taxBasisPoints === null) return null;
    const lines = [];
    for (const line of cart) {
      const product = productMap.get(line.productId);
      const quantityMilli = parseFixedDecimal(line.typedQuantity, 3);
      if (!product || quantityMilli === null || quantityMilli <= 0 || quantityMilli > product.stockMilli) return null;
      lines.push({ productId: product.id, expectedRevision: product.revision, quantityMilli });
    }
    // The quote is tender-neutral. The durable request carries the final
    // operation identity, customer and tender; the review digest binds only
    // the authoritative financial inputs and computed results.
    return { operationId: 'counter-quote', tender: 'cash', taxBasisPoints, lines, discounts, authorizedBy: canApproveDiscounts ? null : discountApprover || null } satisfies CheckoutRequest;
  }, [cart, productMap, taxBasisPoints, discounts, canApproveDiscounts, discountApprover]);
  const nativeQuoteRequestKey = useMemo(
    () => (nativeQuoteRequest ? JSON.stringify(nativeQuoteRequest) : null),
    [nativeQuoteRequest],
  );
  const transactionKey = useMemo(
    () => buildTransactionKey({
      quoteKey: nativeQuoteRequestKey,
      quoteEpoch,
      tender,
      customer,
      paymentAmounts,
      paymentReferences,
      cashReceived,
    }),
    [nativeQuoteRequestKey, quoteEpoch, tender, customer, paymentAmounts, paymentReferences, cashReceived],
  );
  const [nativeQuote, setNativeQuote] = useState<NativeQuoteState | null>(null);
  const quoteTimerRef = useRef<number | null>(null);
  const quoteInFlightRef = useRef<string | null>(null);
  const currentQuoteTokenRef = useRef<string | null>(null);
  const currentTransactionKeyRef = useRef(transactionKey);
  const activePendingReview = pendingReview
    && pendingReview.quoteKey === nativeQuoteRequestKey
    && pendingReview.quoteEpoch === quoteEpoch
    && pendingReview.transactionKey === transactionKey
    ? pendingReview
    : null;
  const discountShelves = useMemo(() => {
    const lines: { quantityMilli: number; unitPricePaise: number }[] = [];
    for (const line of cart) {
      const product = productMap.get(line.productId);
      const amount = parseFixedDecimal(line.typedQuantity, 3);
      if (!product || amount === null || amount <= 0 || amount > product.stockMilli) return [];
      lines.push({ quantityMilli: amount, unitPricePaise: product.unitPricePaise });
    }
    return lines.length ? calculateNativeInvoice(lines, 0).lineTotalsPaise : [];
  }, [cart, productMap]);
  const discountAllocation = useMemo(() => {
    if (!discountShelves.length || !discounts.length) return [] as number[];
    try { return allocateNativeDiscounts(discounts, discountShelves); } catch { return [] as number[]; }
  }, [discounts, discountShelves]);
  const discountTotalPaise = useMemo(() => discountAllocation.reduce((sum, value) => sum + value, 0), [discountAllocation]);
  const addDiscount = useCallback(() => {
    const isPercent = discountKind.endsWith('_percent');
    const isItem = discountKind.startsWith('item');
    if (isItem && cart.length === 0) { setFailed(true); setMessage('Add an item before applying a line discount.'); return; }
    const lineIndex = isItem ? Math.min(Math.max(0, discountLine), cart.length - 1) : null;
    let basisPoints: number | null = null;
    let amountPaise: number | null = null;
    if (isPercent) {
      const bps = parseFixedDecimal(discountValue, 2);
      if (bps === null || bps < 0 || bps > 10000) { setFailed(true); setMessage('Enter a discount percentage between 0 and 100.'); return; }
      basisPoints = bps;
    } else {
      const paise = parseFixedDecimal(discountValue, 2);
      if (paise === null || paise <= 0) { setFailed(true); setMessage('Enter a discount amount in ₹.'); return; }
      amountPaise = paise;
    }
    const reason = discountReason.trim();
    if (!reason) { setFailed(true); setMessage('Give the discount a reason.'); return; }
    setDiscounts(list => [...list, { lineIndex, kind: discountKind, basisPoints, amountPaise, reason }]);
    setDiscountValue(''); setDiscountReason(''); setDiscountFormOpen(false);
  }, [discountKind, discountLine, discountValue, discountReason, cart.length]);
  const removeDiscount = useCallback((index: number) => setDiscounts(list => list.filter((_, i) => i !== index)), []);

  const currentQuoteMatch = nativeQuote
    && nativeQuoteRequestKey !== null
    && nativeQuote.key === nativeQuoteRequestKey
    && nativeQuote.epoch === quoteEpoch
    ? nativeQuote
    : null;
  const currentQuoteError = currentQuoteMatch?.status === 'error' ? currentQuoteMatch : null;

  const evaluateQuotePreconditions = useCallback((computed: InvoicePreview) => {
    let nextProblem = '';
    let fieldId = '';
    const nextAllocation = allocationPreview(computed.totalPaise, paymentAmounts);
    if (tender === 'retail' && (nextAllocation.invalidMethod || nextAllocation.remainingPaise !== 0)) {
      nextProblem = nextAllocation.invalidMethod ? 'Enter payment amounts with up to 2 decimals.'
        : nextAllocation.remainingPaise > 0 ? `Still to allocate: ${money(nextAllocation.remainingPaise)}`
        : `Allocated too much: ${money(-nextAllocation.remainingPaise)}. Reduce a payment amount.`;
      fieldId = `split-${nextAllocation.invalidMethod ?? 'cash'}`;
    }
    const cashPart = tender === 'cash' ? computed.totalPaise : tender === 'retail' ? nextAllocation.parts.find(part => part.method === 'cash')?.amountPaise ?? 0 : 0;
    const cashTender = cashTenderPreview(cashPart, cashReceived);
    if (!nextProblem && cashTender.status === 'invalid') {
      nextProblem = translate('Enter cash received with up to 2 decimal places.');
      fieldId = 'cash-received';
    } else if (!nextProblem && cashTender.status === 'insufficient') {
      nextProblem = translate('Cash received is less than the cash allocation.');
      fieldId = 'cash-received';
    }
    if (!nextProblem && discounts.length && !canApproveDiscounts) {
      nextProblem = 'Only a signed-in owner or manager can complete a discounted sale. Remove the discount or ask them to sign in.';
      fieldId = 'sale-discount-value';
    }
    const credit = tender === 'credit' ? computed.totalPaise : tender === 'retail' ? nextAllocation.creditPaise : 0;
    if (!nextProblem && credit > 0) {
      if (!customer || creditCustomer?.id !== customer) {
        nextProblem = 'Select an existing credit customer and wait for their credit details.';
        fieldId = 'sale-customer';
      } else if (creditCustomer.creditLimitPaise !== null
        && (creditCustomer.availableCreditPaise === null || BigInt(credit) > BigInt(creditCustomer.availableCreditPaise))) {
        nextProblem = 'This amount exceeds the customer’s available credit. Reduce credit or choose another payment method.';
        fieldId = tender === 'retail' ? 'split-credit' : 'sale-customer';
      }
    }
    return { problem: nextProblem, problemFieldId: fieldId };
  }, [paymentAmounts, tender, discounts.length, canApproveDiscounts, customer, creditCustomer, cashReceived]);

  const { preview, problem, problemFieldId } = useMemo(() => {
    if (!cart.length) return { preview: null as InvoicePreview | null, problem: '', problemFieldId: '' };
    let fieldId = '';
    try {
      const lines: { quantityMilli: number; unitPricePaise: number }[] = [];
      for (let index = 0; index < cart.length; index++) {
        const line = cart[index];
        const product = productMap.get(line.productId), amount = parseFixedDecimal(line.typedQuantity, 3);
        if (!product || amount === null || amount <= 0 || amount > product.stockMilli) {
          fieldId = `sale-quantity-${index}`;
          throw new Error('Check quantities against available stock. Use up to 3 decimals in the displayed unit.');
        }
        lines.push({ quantityMilli: amount, unitPricePaise: product.unitPricePaise });
      }
      if (taxBasisPoints === null) {
        fieldId = 'sale-tax';
        throw new Error('Enter a tax percentage with up to 2 decimals.');
      }
      if (!currentQuoteMatch) {
        return { preview: null, problem: translate('Calculating totals…'), problemFieldId: '' };
      }
      // The native quote is authoritative for both GST and scalar-tax sales.
      // A failed or missing quote must never fall back to a renderer-computed
      // financial review that native posting would not recognise.
      if (currentQuoteMatch.status === 'error') {
        return { preview: null, problem: currentQuoteMatch.message, problemFieldId: '' };
      }
      const computed = currentQuoteMatch.preview;
      const checked = evaluateQuotePreconditions(computed);
      return { preview: computed, problem: checked.problem, problemFieldId: checked.problemFieldId };
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : '';
      if (detail === 'Invoice overflow') {
        return { preview: null, problem: 'This sale total is too large. Check quantities and prices.', problemFieldId: fieldId };
      }
      if (detail === 'Invalid native invoice') {
        return { preview: null, problem: 'Use a tax percentage between 0 and 100.', problemFieldId: 'sale-tax' };
      }
      if (detail === 'Invalid discount') {
        return { preview: null, problem: 'A discount exceeds the sale value. Check the discount amount.', problemFieldId: 'sale-discount-value' };
      }
      return { preview: null, problem: detail || 'Check the sale quantities and tax.', problemFieldId: fieldId };
    }
  }, [cart, productMap, taxBasisPoints, currentQuoteMatch, evaluateQuotePreconditions]);
  const allocation = allocationPreview(preview?.totalPaise ?? 0, paymentAmounts);
  const cashPart = tender === 'cash' ? preview?.totalPaise ?? 0 : tender === 'retail' ? allocation.parts.find(part => part.method === 'cash')?.amountPaise ?? 0 : 0;
  const cashTender = cashTenderPreview(cashPart, cashReceived);
  const needsCreditCustomer = tender === 'credit' || (tender === 'retail' && allocation.creditPaise > 0);
  // Another surface asked for the saved-receipt panel (the counter's own
  // "Saved copies" job). The panel is told, never reach around: it still checks
  // its own permission and readiness before showing anything.
  const receiptRequest = useRef(openReceipts);
  useEffect(() => {
    if (openReceipts === receiptRequest.current) return;
    receiptRequest.current = openReceipts;
    if (!active || historyOpen) return;
    // `receipts` is a plain closure over the newest props; the request guard
    // above means this effect acts exactly once per request, so it must not be
    // re-run for a new identity of that closure.
    void receipts();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- guarded by receiptRequest.current
  }, [openReceipts, active, historyOpen]);

  const blocked = disabled || busy || !ready || pending !== null || historyOpen || heldPending !== null;

  const buildReviewedSnapshot = useCallback((computed: InvoicePreview, key: string, epoch: number): ReviewedSaleSnapshot | null => {
    if (taxBasisPoints === null || !cart.length) return null;
    const lines = [];
    for (let index = 0; index < cart.length; index++) {
      const line = cart[index];
      const product = productMap.get(line.productId);
      const quantityMilli = parseFixedDecimal(line.typedQuantity, 3);
      if (!product || quantityMilli === null || quantityMilli <= 0 || quantityMilli > product.stockMilli) return null;
      lines.push({
        productId: product.id,
        name: product.name,
        unit: product.unit,
        unitPricePaise: product.unitPricePaise,
        expectedRevision: product.revision,
        quantityMilli,
        lineTotalPaise: computed.lineTotalsPaise[index] ?? 0,
      });
    }
    const retailPayments: ReviewedRetailPayment[] = tender === 'retail'
      ? (['cash', 'upi', 'card', 'credit'] as const).flatMap(method => {
        const amountPaise = parseFixedDecimal(paymentAmounts[method] || '0', 2);
        if (!amountPaise || amountPaise <= 0) return [];
        const reference = method === 'cash' || method === 'credit' ? '' : paymentReferences[method].trim();
        const label = method === 'cash' ? 'Cash'
          : method === 'credit' ? 'Customer credit'
          : method === 'upi' ? `UPI (unverified${reference ? ` · Ref: ${reference}` : ''})`
          : `Card (unverified${reference ? ` · Ref: ${reference}` : ''})`;
        return [{ method, label, amountPaise, reference }];
      })
      : [];
    const creditSplitPaise = parseFixedDecimal(paymentAmounts.credit || '0', 2) ?? 0;
    const cashPart = tender === 'cash' ? computed.totalPaise : tender === 'retail' ? parseFixedDecimal(paymentAmounts.cash || '0', 2) ?? 0 : 0;
    const cashTender = cashTenderPreview(cashPart, cashReceived);
    if (cashTender.status === 'invalid' || cashTender.status === 'insufficient') return null;
    return {
      quoteKey: key,
      quoteEpoch: epoch,
      transactionKey,
      taxBasisPoints,
      gstEnabled,
      pricingMode,
      preview: { ...computed, lineTotalsPaise: [...computed.lineTotalsPaise] },
      lines,
      discounts: discounts.map(discount => ({ ...discount })),
      discountTotalPaise,
      authorizedBy: canApproveDiscounts ? null : discountApprover || null,
      canApproveDiscounts,
      tender,
      customerId: tender === 'credit' ? customer : tender === 'retail' && creditSplitPaise > 0 ? customer : null,
      customerName: creditCustomer?.name ?? null,
      creditSplitPaise,
      retailPayments,
      cashTender: cashTender.status === 'ready' ? cashTender : null,
    };
  }, [cart, productMap, taxBasisPoints, transactionKey, gstEnabled, pricingMode, discounts, discountTotalPaise, canApproveDiscounts, discountApprover, tender, paymentAmounts, paymentReferences, customer, creditCustomer, cashReceived]);

  const fulfillPendingReviewRef = useRef<((computed: InvoicePreview, key: string, epoch: number) => void) | null>(null);
  const blockedRef = useRef(blocked);
  useEffect(() => {
    blockedRef.current = blocked;
    currentQuoteTokenRef.current = nativeQuoteRequestKey ? `${quoteEpoch}:${nativeQuoteRequestKey}` : null;
    currentTransactionKeyRef.current = transactionKey;
    pendingReviewRef.current = activePendingReview;
    fulfillPendingReviewRef.current = (computed: InvoicePreview, key: string, epoch: number) => {
      if (blockedRef.current) {
        updatePendingReview(null);
        return;
      }
      const checked = evaluateQuotePreconditions(computed);
      if (checked.problem) {
        updatePendingReview(null);
        setFailed(true);
        setMessage(checked.problem);
        const target = checked.problemFieldId ? document.getElementById(checked.problemFieldId) as HTMLInputElement | null : null;
        target?.focus();
        target?.select?.();
        return;
      }
      const snapshot = buildReviewedSnapshot(computed, key, epoch);
      updatePendingReview(null);
      if (!snapshot) {
        setFailed(true);
        setMessage('Check the sale quantities and tax.');
        return;
      }
      setFrozenReview(snapshot);
      setFailed(false);
      setMessage('Review the items and transaction type, then confirm this sale.');
    };
  }, [blocked, nativeQuoteRequestKey, quoteEpoch, transactionKey, activePendingReview, evaluateQuotePreconditions, buildReviewedSnapshot, updatePendingReview, setFrozenReview]);

  const requestNativeQuote = useCallback((request: CheckoutRequest, key: string, epoch: number) => {
    const token = `${epoch}:${key}`;
    if (quoteTimerRef.current !== null) {
      window.clearTimeout(quoteTimerRef.current);
      quoteTimerRef.current = null;
    }
    if (quoteInFlightRef.current === token) return;
    quoteInFlightRef.current = token;
    void invoke<InvoicePreview>('quote_local_invoice', { request }).then(
      nextPreview => {
        if (quoteInFlightRef.current === token) quoteInFlightRef.current = null;
        if (!mounted.current) return;
        const readyState: NativeQuoteState = { key, epoch, status: 'ready', preview: nextPreview };
        const activeReview = reviewedSaleRef.current;
        if (activeReview && isReviewedSaleInvalidatedByQuote(activeReview, readyState)) {
          setNativeQuote(readyState);
          setFrozenReview(null);
          updatePendingReview(null);
          setFailed(true);
          setMessage(translate('Sale values changed. Review the updated prices, tax and total before confirming again.'));
          return;
        }
        if (currentQuoteTokenRef.current !== token) return;
        setNativeQuote(readyState);
        const pendingReq = pendingReviewRef.current;
        if (
          pendingReq
          && pendingReq.quoteKey === key
          && pendingReq.quoteEpoch === epoch
          && pendingReq.transactionKey === currentTransactionKeyRef.current
        ) {
          fulfillPendingReviewRef.current?.(nextPreview, key, epoch);
        }
      },
      (error: unknown) => {
        if (quoteInFlightRef.current === token) quoteInFlightRef.current = null;
        if (!mounted.current) return;
        const code = errorCode(error) ?? null;
        if (code === 'locked') {
          updatePendingReview(null);
          setFrozenReview(null);
          onLocked();
          return;
        }
        const classified = classifyQuoteError(
          code,
          errorMessage(error, translate('Refresh checkout and verify the tax setup and prices.')),
          {
            stockConflict: translate('Another window changed this stock or price. Refresh checkout to reload current stock, prices and tax before reviewing.'),
            staleReview: translate('Sale values changed. Review the updated prices, tax and total before confirming again.'),
            itemChanged: translate('An item in this sale changed or is no longer available. Refresh checkout to revalidate this sale.'),
            fallback: translate('Refresh checkout and verify the tax setup and prices.'),
          },
        );
        const errorState: NativeQuoteState = {
          key,
          epoch,
          status: 'error',
          code,
          message: classified.message,
          recoverable: classified.recoverable,
        };
        const activeReview = reviewedSaleRef.current;
        if (activeReview && isReviewedSaleInvalidatedByQuote(activeReview, errorState)) {
          setNativeQuote(errorState);
          setFrozenReview(null);
          updatePendingReview(null);
          setFailed(true);
          setMessage(classified.message);
          return;
        }
        if (currentQuoteTokenRef.current !== token) return;
        setNativeQuote(errorState);
        const pendingReq = pendingReviewRef.current;
        if (pendingReq && pendingReq.quoteKey === key && pendingReq.quoteEpoch === epoch) {
          updatePendingReview(null);
          setFailed(true);
          setMessage(classified.message);
        }
      },
    );
  }, [onLocked, setFrozenReview, updatePendingReview]);

  useEffect(() => {
    if (quoteTimerRef.current !== null) {
      window.clearTimeout(quoteTimerRef.current);
      quoteTimerRef.current = null;
    }
    if (!nativeQuoteRequest || !nativeQuoteRequestKey || !ready || pending || disabled) return;
    if (currentQuoteMatch) return;
    const delayMs = immediateQuoteEpochRef.current === quoteEpoch ? 0 : 120;
    const timer = window.setTimeout(() => {
      quoteTimerRef.current = null;
      requestNativeQuote(nativeQuoteRequest, nativeQuoteRequestKey, quoteEpoch);
    }, delayMs);
    quoteTimerRef.current = timer;
    return () => {
      if (quoteTimerRef.current === timer) quoteTimerRef.current = null;
      window.clearTimeout(timer);
    };
  }, [nativeQuoteRequest, nativeQuoteRequestKey, quoteEpoch, ready, pending, disabled, currentQuoteMatch, requestNativeQuote]);
  const normalizedSearch = search.trim().toLowerCase();
  const matching = useMemo(
    () => products.filter(product => !normalizedSearch || [product.name, product.sku, product.id].some(field => field.toLowerCase().includes(normalizedSearch))),
    [products, normalizedSearch],
  );

  function add(product: Product, scan = false) {
    if (blocked || review) return;
    if (product.stockMilli <= 0) { setFailed(true); setMessage('This item is out of stock.'); return; }
    const existing = cart.findIndex(line => line.productId === product.id);
    if (existing >= 0) {
      if (scan && scanNeedsQuantity(product)) {
        pendingFocus.current = { kind: 'quantity', index: existing };
        setMessage('Enter the quantity for this item.'); setFailed(false);
      } else if (scan) {
        const current = parseFixedDecimal(cart[existing].typedQuantity, 3);
        if (current === null || current + 1000 > product.stockMilli) { setFailed(true); setMessage('Check quantity against available stock.'); return; }
        setCart(lines => lines.map((line, index) => index === existing ? { ...line, typedQuantity: quantityInput(current + 1000) } : line));
      } else { document.getElementById(`sale-quantity-${existing}`)?.focus(); }
      setSearch('');
      if (failed && !(scan && scanNeedsQuantity(product))) { setFailed(false); setMessage(readyMessage); }
      return;
    }
    if (cart.length >= 100) { setFailed(true); setMessage('A sale supports up to 100 items.'); return; }
    if (scan && !scanNeedsQuantity(product) && product.stockMilli < 1000) { setFailed(true); setMessage('Not enough stock for one item.'); return; }
    const needsQuantity = scan && scanNeedsQuantity(product);
    if (needsQuantity) { pendingFocus.current = { kind: 'quantity', index: cart.length }; setFailed(false); setMessage('Enter the quantity for this item.'); }
    setCart(lines => [...lines, { productId: product.id, typedQuantity: needsQuantity ? '' : quantityInput(Math.min(1000, product.stockMilli)) }]);
    setSearch('');
    if (failed && !needsQuantity) { setFailed(false); setMessage(readyMessage); }
  }

  const startConfirmation = useCallback((fromKeyboard = false) => {
    if (blocked || review) return;
    if (!cart.length) {
      if (fromKeyboard) {
        setFailed(true); setMessage('Add at least one item before reviewing the sale.');
        searchInput.current?.focus();
      }
      return;
    }
    if (nativeQuoteRequest && nativeQuoteRequestKey && !currentQuoteMatch) {
      if (fromKeyboard) {
        if (
          activePendingReview
          && activePendingReview.quoteKey === nativeQuoteRequestKey
          && activePendingReview.quoteEpoch === quoteEpoch
          && activePendingReview.transactionKey === transactionKey
        ) {
          return;
        }
        updatePendingReview({
          quoteKey: nativeQuoteRequestKey,
          quoteEpoch,
          transactionKey,
        });
        setFailed(false);
        setMessage(translate('Calculating authoritative totals before review…'));
        requestNativeQuote(nativeQuoteRequest, nativeQuoteRequestKey, quoteEpoch);
      }
      return;
    }
    if (!preview || problem || taxBasisPoints === null || !nativeQuoteRequestKey) {
      updatePendingReview(null);
      if (fromKeyboard) {
        setFailed(true); setMessage(problem || 'Check the sale quantities and tax.');
        const target = problemFieldId ? document.getElementById(problemFieldId) as HTMLInputElement | null : null;
        target?.focus(); target?.select?.();
      }
      return;
    }
    const snapshot = buildReviewedSnapshot(preview, nativeQuoteRequestKey, quoteEpoch);
    if (!snapshot) {
      if (fromKeyboard) {
        setFailed(true); setMessage('Check the sale quantities and tax.');
      }
      return;
    }
    updatePendingReview(null);
    setFrozenReview(snapshot); setFailed(false); setMessage('Review the items and transaction type, then confirm this sale.');
  }, [blocked, review, cart.length, nativeQuoteRequest, nativeQuoteRequestKey, currentQuoteMatch, activePendingReview, quoteEpoch, transactionKey, updatePendingReview, requestNativeQuote, preview, problem, taxBasisPoints, problemFieldId, buildReviewedSnapshot, setFrozenReview]);

  const cancelReview = useCallback(() => {
    setFrozenReview(null); updatePendingReview(null); setFailed(false); setMessage(readyMessage);
    pendingFocus.current = { kind: 'search', select: false };
  }, [setFrozenReview, updatePendingReview]);

  const closeHistory = useCallback(() => {
    setHistoryOpen(false); setHistoricInvoice(null); setHistoricPayments([]); setReceiptId('');
    pendingFocus.current = { kind: 'search', select: false };
  }, []);

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (!active || event.defaultPrevented || disabled || busy || heldPending) return;
      // Do not intercept Command shortcuts while another workspace form has focus.
      if (event.metaKey && !searchInput.current?.closest('#checkout')?.contains(document.activeElement)) return;
      const key = cashierNavigationKey(event); if (!key) return;
      if (document.querySelector('.lock-prompt, .reopen-prompt')) return;
      if (key === 'F8') {
        if (pending && !invoice) { event.preventDefault(); void confirm(pending); }
        return;
      }
      if (key === 'F2') {
        if (pending || invoice || !ready) return;
        event.preventDefault();
        if (review || activePendingReview || historyOpen) {
          setFrozenReview(null); updatePendingReview(null); setHistoryOpen(false); setHistoricInvoice(null); setHistoricPayments([]); setReceiptId('');
          if (review || activePendingReview) { setFailed(false); setMessage(readyMessage); }
          pendingFocus.current = { kind: 'search', select: true };
        } else {
          searchInput.current?.focus(); searchInput.current?.select();
        }
        return;
      }
      if (key === 'F3') {
        if (pending || invoice || historyOpen || !ready) return;
        event.preventDefault();
        if (!cart.length) {
          if (review) setFrozenReview(null);
          if (activePendingReview) updatePendingReview(null);
          setFailed(true); setMessage('Add at least one item before changing quantity.');
          pendingFocus.current = { kind: 'search', select: false };
          searchInput.current?.focus();
          return;
        }
        const activeId = document.activeElement?.id ?? '';
        const currentIndex = activeId.startsWith('sale-quantity-') ? Number(activeId.slice('sale-quantity-'.length)) : -1;
        const targetIndex = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < cart.length
          ? (currentIndex + cart.length - 1) % cart.length
          : cart.length - 1;
        if (review || activePendingReview) {
          setFrozenReview(null); updatePendingReview(null); setFailed(false); setMessage(readyMessage);
          pendingFocus.current = { kind: 'quantity', index: targetIndex };
        } else {
          const input = document.getElementById(`sale-quantity-${targetIndex}`) as HTMLInputElement | null;
          input?.focus(); input?.select();
        }
        return;
      }
      if (key === 'F4') {
        if (!pending && !invoice && !historyOpen && !review) {
          event.preventDefault();
          startConfirmation(true);
        }
        return;
      }
      if (key === 'Escape') {
        if (review || activePendingReview) { event.preventDefault(); cancelReview(); }
        else if (historyOpen && !invoice && !pending) { event.preventDefault(); closeHistory(); }
      }
    }
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  });

  function postNew() {
    const activeReview = reviewedSaleRef.current;
    if (blocked || !activeReview) return;
    const request = buildCheckoutRequestFromReview(activeReview, crypto.randomUUID());
    try { validateNativeInvoiceRequest(request.tender === 'retail' ? { ...request, tender: 'cash' } : request); } catch { setFailed(true); setMessage('Check the sale items and customer reference.'); return; }
    void confirm(request, activeReview.tender === 'retail' ? activeReview.retailPayments : undefined);
  }

  const displayedPreview = reviewedSale ? reviewedSale.preview : preview;
  const displayedGstEnabled = reviewedSale ? reviewedSale.gstEnabled : gstEnabled;
  const displayedPricingMode = reviewedSale ? (reviewedSale.pricingMode ?? 'exclusive') : pricingMode;
  const displayedDiscountTotal = reviewedSale ? reviewedSale.discountTotalPaise : discountTotalPaise;
  const totalsBreakdown = displayedPreview
    ? checkoutTotalsBreakdown(displayedPreview, displayedDiscountTotal, displayedGstEnabled, displayedPricingMode)
    : null;

  return <section className="panel checkout-panel" id="checkout" aria-labelledby="checkout-heading">
    <div className="panel-heading"><div><p className="eyebrow">LOCAL CASHIER</p><h2 id="checkout-heading">Checkout</h2></div>
      <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void refresh()}>Refresh checkout</button></div>
    <div className="checkout-status-strip">
    <details className="checkout-shortcuts"><summary>Keyboard shortcuts</summary><p className="muted">F2 / Command+F: find item · F3: edit quantity · Enter: add exact code · F4 / Command+B: review · Alt+Enter / Command+Enter: confirm when focused · F8: recover pending sale</p></details>
    {reportsAllowed ? <div className="checkout-balances" aria-label="Local ledger balances" aria-busy={!ready}><p>{`Cash recorded: ${money(balances.cashPaise)}`}</p><p>{`Credit receivable: ${money(balances.creditPaise)}`}</p>{!ready ? <p>Balances need refresh.</p> : null}</div> : null}
    <p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
    </div>
    {!invoice && !pending ? <div className="held-bill-toolbar">
      <button type="button" className="quiet-button" disabled={busy || disabled || heldPending !== null} onClick={() => { if (heldOpen) setHeldOpen(false); else void listHeld(); }}>{heldOpen ? 'Close held bills' : 'Held bills'}</button>
      <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => { setHistoryOpen(true); setHistoricInvoice(null); setHistoricPayments([]); setHistory([]); pendingFocus.current = { kind: 'receipt-lookup' }; }}>Find saved receipt</button>
      {cart.length > 0 ? <><label htmlFor="held-bill-note">Bill note (optional)</label><input id="held-bill-note" maxLength={80} value={heldNote} disabled={blocked || review} placeholder="Customer name or short note" onChange={e => setHeldNote(e.target.value)}/>
        <button type="button" disabled={blocked || review} onClick={holdBill}>Hold bill</button></> : null}
    </div> : null}
    {heldPending ? <div className="pending-stock"><p>The held-bill result is uncertain. Retry the same action to check whether it was saved.</p><button type="button" disabled={busy || disabled} onClick={() => void changeHeld(heldPending)}>Retry held bill action</button></div> : null}
    {heldActive && !pending && !invoice ? <p className="held-bill-context">Resumed bill {heldActive.id.slice(0,8)}{heldNote ? ` · ${heldNote}` : ''}. Hold again to save any further edits.</p> : null}
    {heldWarnings.length && heldActive && !pending && !invoice ? <div className="held-bill-warnings" role="status"><strong>Review this resumed bill</strong><ul>{heldWarnings.map((warning,i) => <li key={i}>{warning}</li>)}</ul></div> : null}
    {heldOpen && !pending && !invoice ? <section className="held-bills" aria-label="Held bills">
      <p className="muted">Your bills saved on this PC. Draft amounts are estimates; no stock or payment is reserved.</p>
      <button type="button" className="quiet-button" disabled={busy || disabled || heldPending !== null} onClick={() => void listHeld()}>Refresh held bills</button>
      {!heldBills.length ? <p>No held bills.</p> : <ul>{heldBills.map(bill => <li key={bill.id}>
        <div><strong>Bill {bill.id.slice(0,8)}{bill.state === 'active' ? ' · Open at counter' : ''}</strong>
          <span><time dateTime={bill.updatedAt}>{new Date(bill.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</time></span>
          <span>{bill.draft.customer?.name ?? bill.draft.input.customerId ?? 'Walk-in customer'} · {bill.draft.input.lines.length} products · {money(bill.draft.totalPaise)}</span>
          {bill.draft.input.note ? <span>{bill.draft.input.note}</span> : null}</div>
        <div><button type="button" disabled={busy || disabled || heldPending !== null || cart.length > 0 || !ready} aria-label={`Resume bill ${bill.id}`} onClick={() => void changeHeld({ id:bill.id,expectedRevision:bill.revision,action:{ kind:'resume' } })}>Resume</button>
          <button type="button" className="quiet-button" disabled={busy || disabled || heldPending !== null || Boolean(heldActive && heldActive.id !== bill.id)} aria-label={`Discard bill ${bill.id}`} onClick={() => void changeHeld({ id:bill.id,expectedRevision:bill.revision,action:{ kind:'discard' } })}>Discard</button></div>
      </li>)}</ul>}
      {cart.length > 0 ? <p>Hold or finish the current bill before resuming another.</p> : null}
    </section> : null}
    {historyOpen && !invoice && !pending ? <section aria-label="Saved receipts">
      <button type="button" disabled={busy || disabled} onClick={closeHistory}>Back to checkout</button>
      <label htmlFor="receipt-lookup">Receipt ID to reopen</label><input ref={receiptLookupInput} id="receipt-lookup" maxLength={80} value={receiptId} disabled={busy || disabled} onChange={e => setReceiptId(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing && receiptId.trim()) { e.preventDefault(); void openReceipt(receiptId); } }}/>
      <button type="button" disabled={busy || disabled || !receiptId.trim()} onClick={() => void openReceipt(receiptId)}>Open saved receipt</button>
      {reportsAllowed ? <button type="button" disabled={busy || disabled} onClick={() => void receipts()}>Browse saved receipts</button> : <p>Enter the exact ID of a receipt you saved. Other staff receipts require report permission.</p>}
      {historicInvoice ? <SavedInvoice key={historicInvoice.id} invoice={historicInvoice} payments={historicPayments} username={username} workstationSettings={workstationSettings} printers={printers} shopProfile={shopProfile} isReprint/> : null}
      {reportsAllowed && history.length ? <><p>Saved receipts, oldest first. Opening or printing does not create a sale.</p><ul>{history.map(record => <li key={record.invoice.id}><button type="button" disabled={busy || disabled} onClick={() => void openReceipt(record.invoice.id)}>{record.invoice.id} · {money(record.invoice.totalPaise)}</button></li>)}</ul>{history.length === 100 ? <button type="button" disabled={busy || disabled} onClick={() => void receipts(history[history.length - 1].sequence)}>Next receipts</button> : null}</> : null}
    </section> : null}
    {invoice ? <><div className="checkout-complete" role="status">
      <div><strong>Sale saved on this PC</strong><p>Reference: {invoice.invoiceNumber ?? invoice.id}</p><p>Recorded total: {money(invoice.totalPaise)}</p><p>{invoice.tender === 'retail' ? 'UPI and card amounts, if used, remain unverified until reconciled.' : invoice.tender === 'credit' ? 'Customer credit is outstanding on the account.' : 'Cash sale recorded.'}</p></div>
      <button type="button" disabled={busy || disabled || !ready} onClick={() => void release(true)}>Start next sale</button>
    </div><SavedInvoice key={invoice.id} invoice={invoice} payments={invoicePayments} username={username} workstationSettings={workstationSettings} printers={printers} shopProfile={shopProfile}/></> : <>
      {pending ? <div className="pending-stock"><p>Confirmation ID: <span className="operation-id">{pending.operationId}</span></p><p>The exact request is kept on this PC. Locking or reopening the app preserves it (press F8 to retry).</p><p>{translate('Cash received and change are not saved. Check the cash given and returned before completing recovery.')}</p>
        <button ref={retryButton} aria-keyshortcuts="Alt+Enter Meta+Enter" type="button" disabled={busy || disabled} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (deliberateCheckoutConfirm({key:event.key,altKey:event.altKey,metaKey:event.metaKey,ctrlKey:event.ctrlKey,shiftKey:event.shiftKey,repeat:event.repeat,isComposing:event.nativeEvent.isComposing})) void confirm(pending); } }} onClick={() => void confirm(pending)}>Retry same sale</button>
        {refused ? <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void release(false)}>Edit refused sale</button> : null}
      </div> : null}
      <div className={`checkout-workbench${reviewedSale ? " is-reviewing" : ""}`}>
      <fieldset className="checkout-compose" disabled={blocked || review}>
        <div className="checkout-discovery"><div className="checkout-stage"><p className="checkout-stage-label">{translate('1 · Items')}</p>
        <label htmlFor="checkout-search">Search items for sale</label><input ref={searchInput} id="checkout-search" onKeyDown={event => {
          const suffixMode = workstationSettings?.barcodeSuffix ?? 'enter_or_tab';
          if (event.repeat || event.nativeEvent.isComposing || blocked || review) return;
          if (!matchesBarcodeSuffix(event.key, suffixMode)) return;
          // Preserve standard Tab navigation when the scan/search field is empty.
          if (event.key === 'Tab' && !normalizedSearch) return;
          event.preventDefault();
          const cleaned = normalizeScannedBarcode(search);
          const nowMs = Date.now();
          if (!cleaned) {
            // Silently ignore a trailing CR/LF/Tab suffix emitted immediately after a HID scan.
            if (lastScanRef.current.atMs > 0 && nowMs - lastScanRef.current.atMs < 80) return;
            setFailed(true); setMessage('Enter an item name or exact code.'); return;
          }
          const exact = findCodeIndexed(skuIndex, cleaned);
          if (exact.length === 1) {
            lastScanRef.current = { code: cleaned, atMs: nowMs };
            add(exact[0], true);
          }
          else if (exact.length > 1) { setFailed(true); setMessage('This code matches more than one item. Choose the item manually.'); }
          else { setFailed(true); setMessage('No exact item code found. Choose a matching item manually.'); }
        }} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Item name or code"/>
        <ul className="checkout-results" aria-label="Items available for sale">{matching.slice(0, 50).map(product => <li key={product.id}>
          <div><strong>{product.name}</strong><span>{product.sku} · {quantity(product.stockMilli)} {product.unit} available · {money(product.unitPricePaise)} / {product.unit}</span></div>
          <button type="button" disabled={product.stockMilli === 0} aria-label={`Add ${product.name} to sale`} onClick={() => add(product)}>{product.stockMilli === 0 ? 'Out of stock' : cart.some(line => line.productId === product.id) ? 'In sale' : 'Add'}</button>
        </li>)}</ul>
        {matching.length > 50 ? <p className="muted">Showing the first 50 matches. Refine the search.</p> : null}
        {matching.length === 0 ? <p className="muted">No matching sale items.</p> : null}
        </div>
        </div>
        <div className="checkout-composition"><div className="checkout-stage"><p className="checkout-stage-label">{translate('2 · Current sale')}</p>
        {cart.length > 0 && !heldActive ? (
          <div className="checkout-cart-actions">
            {clearCartPrompt ? <>
              <span role="status">{translate('Remove all items from this sale?')}</span>
              <button type="button" onClick={() => {
                emptyBill();
                pendingFocus.current = { kind: 'search', select: false };
              }}>{translate('Clear items')}</button>
              <button type="button" className="quiet-button" onClick={() => setClearCartPrompt(false)}>{translate('Keep items')}</button>
            </> : <button type="button" className="quiet-button" onClick={() => setClearCartPrompt(true)}>{translate('Clear cart')}</button>}
          </div>
        ) : null}
        {cart.length === 0 ? <p className="muted">No items yet. Search or scan an item to start.</p> : null}
        <ul className="checkout-cart" aria-label="Current sale items">{cart.map((line, index) => {
          const product = productMap.get(line.productId);
          const currentQuantity = parseFixedDecimal(line.typedQuantity, 3);
          const changeQuantity = (delta: number) => {
            if (!product || currentQuantity === null) return;
            const adjusted = currentQuantity + delta;
            if (adjusted < 1 || adjusted > product.stockMilli) return;
            setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: quantityInput(adjusted) } : entry));
          };
          return <li key={line.productId}><strong>{product?.name ?? line.productId}</strong><div className="checkout-quantity">
            <div><label htmlFor={`sale-quantity-${index}`}>Quantity for {product?.name ?? line.productId} ({product?.unit ?? 'units'})</label>
              <input onFocus={event => { quantityBeforeFocusRef.current = { productId: line.productId, value: line.typedQuantity }; event.currentTarget.select(); }} onKeyDown={event => {
                const suffixMode = workstationSettings?.barcodeSuffix ?? 'enter_or_tab';
                if (event.repeat || event.nativeEvent.isComposing) return;
                if (event.key !== 'Enter' && !(event.key === 'Tab' && matchesBarcodeSuffix(event.key, suffixMode) && detectBarcodeInQuantityField(line.typedQuantity, skuIndex).length > 0)) return;
                const accidentalScan = detectBarcodeInQuantityField(line.typedQuantity, skuIndex);
                if (accidentalScan.length > 0) {
                  event.preventDefault();
                  const restored = quantityBeforeFocusRef.current?.productId === line.productId
                    ? quantityBeforeFocusRef.current.value
                    : quantityInput(Math.min(1000, product?.stockMilli ?? 1000));
                  if (accidentalScan.length > 1) {
                    setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                    setFailed(true); setMessage('This code matches more than one item. Choose the item manually.');
                    searchInput.current?.focus();
                    return;
                  }
                  const scanned = accidentalScan[0];
                  lastScanRef.current = { code: normalizeScannedBarcode(line.typedQuantity), atMs: Date.now() };
                  if (scanned.stockMilli <= 0) {
                    setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                    setFailed(true); setMessage('This item is out of stock.');
                    searchInput.current?.focus();
                    return;
                  }
                  if (scanned.id === line.productId) {
                    if (scanNeedsQuantity(scanned)) {
                      setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                      setFailed(false); setMessage('Enter the quantity for this item.');
                    } else {
                      const prevMilli = parseFixedDecimal(restored, 3);
                      if (prevMilli === null || prevMilli + 1000 > scanned.stockMilli) {
                        setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                        setFailed(true); setMessage('Check quantity against available stock.');
                      } else {
                        setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: quantityInput(prevMilli + 1000) } : entry));
                        setFailed(false); setMessage('Scanned barcode moved from quantity field to sale.');
                      }
                      searchInput.current?.focus();
                    }
                    return;
                  }
                  const existingScanned = cart.findIndex(entry => entry.productId === scanned.id);
                  if (existingScanned >= 0) {
                    if (scanNeedsQuantity(scanned)) {
                      setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                      pendingFocus.current = { kind: 'quantity', index: existingScanned };
                      setFailed(false); setMessage('Enter the quantity for this item.');
                      return;
                    }
                    const currentScanned = parseFixedDecimal(cart[existingScanned].typedQuantity, 3);
                    if (currentScanned === null || currentScanned + 1000 > scanned.stockMilli) {
                      setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                      setFailed(true); setMessage('Check quantity against available stock.');
                      searchInput.current?.focus();
                      return;
                    }
                    setCart(lines => lines.map((entry, i) => i === index
                      ? { ...entry, typedQuantity: restored }
                      : i === existingScanned
                        ? { ...entry, typedQuantity: quantityInput(currentScanned + 1000) }
                        : entry));
                    setFailed(false); setMessage('Scanned barcode moved from quantity field to sale.');
                    searchInput.current?.focus();
                    return;
                  }
                  if (cart.length >= 100) {
                    setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                    setFailed(true); setMessage('A sale supports up to 100 items.');
                    searchInput.current?.focus();
                    return;
                  }
                  if (!scanNeedsQuantity(scanned) && scanned.stockMilli < 1000) {
                    setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry));
                    setFailed(true); setMessage('Not enough stock for one item.');
                    searchInput.current?.focus();
                    return;
                  }
                  const needsQuantity = scanNeedsQuantity(scanned);
                  setCart(lines => [
                    ...lines.map((entry, i) => i === index ? { ...entry, typedQuantity: restored } : entry),
                    { productId: scanned.id, typedQuantity: needsQuantity ? '' : quantityInput(Math.min(1000, scanned.stockMilli)) },
                  ]);
                  if (needsQuantity) {
                    pendingFocus.current = { kind: 'quantity', index: cart.length };
                    setFailed(false); setMessage('Enter the quantity for this item.');
                  } else {
                    setFailed(false); setMessage('Scanned barcode moved from quantity field to sale.');
                    searchInput.current?.focus();
                  }
                  return;
                }
                if (event.key === 'Enter') { event.preventDefault(); searchInput.current?.focus(); }
              }} id={`sale-quantity-${index}`} inputMode="decimal" maxLength={24} value={line.typedQuantity} onChange={event => setCart(lines => lines.map((entry, i) => i === index ? { ...entry, typedQuantity: event.target.value } : entry))}/>
              <small>Up to 3 decimals · {product ? `${quantity(product.stockMilli)} ${product.unit} available · ${money(product.unitPricePaise)} / ${product.unit}` : 'Reload items'}</small></div>
            {product?.unit === 'pcs' && currentQuantity !== null ? <div className="checkout-quantity-steps">
              <button type="button" className="quiet-button" disabled={currentQuantity <= 1000} aria-label={`${translate('Decrease quantity')} · ${product.name}`} onClick={() => changeQuantity(-1000)}>−</button>
              <button type="button" className="quiet-button" disabled={currentQuantity + 1000 > product.stockMilli} aria-label={`${translate('Increase quantity')} · ${product.name}`} onClick={() => changeQuantity(1000)}>+</button>
            </div> : null}
            {preview ? <span className="checkout-line-total">{translate('Line subtotal')} {money(preview.lineTotalsPaise[index])}</span> : null}
            <button type="button" className="quiet-button" aria-label={`Remove ${product?.name ?? line.productId} from sale`} onClick={() => { pendingFocus.current = { kind: 'search', select: false }; setCart(lines => lines.filter(entry => entry.productId !== line.productId)); setDiscounts(list => list.flatMap(entry => entry.lineIndex === null ? [entry] : entry.lineIndex === index ? [] : entry.lineIndex > index ? [{ ...entry, lineIndex: entry.lineIndex - 1 }] : [entry])); }}>Remove</button>
          </div></li>;
        })}</ul>
        </div>
        <div className="checkout-stage"><p className="checkout-stage-label">{translate('3 · Customer & totals')}</p>
        <div className="checkout-options">{gstEnabled ? <p>{translate('GST uses shop defaults and item overrides.')}</p> : <div><label htmlFor="sale-tax">Tax (%)</label><input id="sale-tax" inputMode="decimal" maxLength={8} value={tax} onChange={event => setTax(event.target.value)}/></div>}
          <div><label htmlFor="sale-tender">Transaction type</label><select id="sale-tender" value={tender} onChange={event => setTender(event.target.value as 'cash' | 'credit' | 'retail')}><option value="cash">Cash</option><option value="retail">UPI / card / split</option><option value="credit">Credit</option></select></div>
          {needsCreditCustomer ? <div><CustomerLookup disabled={blocked || review} refreshToken={creditRefreshKey} selectedId={customer} onSelect={setCustomer} onResolved={setCreditCustomer}/><label htmlFor="sale-customer">{tender === 'credit' ? 'Credit customer reference' : 'Customer reference for a credit split (optional)'}</label><input id="sale-customer" maxLength={80} value={customer} onChange={event => setCustomer(event.target.value)}/><small>Choose an existing customer above. Their reference is filled automatically.</small></div> : null}
        </div>
        </div>
        {tender === 'retail' ? <div className="checkout-stage"><p className="checkout-stage-label">{translate('4 · Payment')}</p><fieldset className="payment-allocation"><legend>Allocate payment</legend>
          <div className="allocation-totals" aria-live="polite">
            <p>Payable<strong>{preview ? money(preview.totalPaise) : '—'}</strong></p>
            <p>Allocated<strong>{allocation.invalidMethod ? '—' : money(allocation.allocatedPaise)}</strong></p>
            <p>{allocation.remainingPaise < 0 ? 'Overallocated' : 'Remaining'}<strong>{!preview || allocation.invalidMethod ? '—' : money(Math.abs(allocation.remainingPaise))}</strong></p>
          </div>
          <p className="muted">Enter what the customer pays with each method. UPI and card are recorded as unverified until manually reconciled.</p>
          <div className="allocation-methods">{paymentMethods.map(method => {
            const remaining = preview ? remainingForMethod(preview.totalPaise, paymentAmounts, method) : null;
            const label = method === 'upi' ? 'UPI' : method === 'credit' ? 'customer credit' : method;
            return <div key={method} className="allocation-method">
              <label htmlFor={`split-${method}`}>Split {label} amount (₹)</label>
              <div className="allocation-entry"><input id={`split-${method}`} inputMode="decimal" maxLength={24} placeholder="0.00" aria-invalid={allocation.invalidMethod === method} value={paymentAmounts[method]} onChange={e => setPaymentAmounts(previous => ({ ...previous, [method]: e.target.value }))}/>
                <button type="button" className="quiet-button" aria-label={`Use remaining for ${label}`} disabled={remaining === null || remaining === 0} onClick={() => { if (remaining !== null) setPaymentAmounts(previous => ({ ...previous, [method]: formatPaiseInput(remaining) })); }}>Use remaining</button></div>
              {method === 'upi' || method === 'card' ? <><label htmlFor={`split-ref-${method}`}>{method === 'upi' ? 'UPI' : 'Card terminal'} reference (optional, unverified)</label><input id={`split-ref-${method}`} maxLength={80} value={paymentReferences[method]} onChange={e => setPaymentReferences(previous => ({ ...previous, [method]: e.target.value }))}/></> : null}
            </div>;
          })}</div>
        </fieldset></div> : null}
        {cashPart > 0 ? <div className="checkout-stage cash-tender" aria-label={translate('Cash handling')}>
          <h3>{translate('Cash handling')}</h3>
          <p>{translate('Cash allocation')}: <strong>{money(cashPart)}</strong></p>
          <label htmlFor="cash-received">{translate('Cash received from customer (₹)')}</label>
          <input id="cash-received" inputMode="decimal" maxLength={24} value={cashReceived} aria-describedby="cash-tender-hint cash-tender-result" aria-invalid={cashTender.status === 'invalid' || cashTender.status === 'insufficient'} onChange={event => setCashReceived(event.target.value)} placeholder={formatPaiseInput(cashPart, '0')}/>
          <small id="cash-tender-hint">{translate('Leave blank for exact cash. Received and change are not saved; only the cash allocation is recorded.')}</small>
          <p id="cash-tender-result" aria-live="polite">{cashTender.status === 'ready' ? <>{translate('Cash received')}: {money(cashTender.receivedPaise)} · {translate('Change to return')}: <strong>{money(cashTender.changePaise)}</strong></> : cashTender.status === 'insufficient' ? <>{translate('Cash received is less than the cash allocation.')} {money(cashTender.shortPaise)}</> : cashTender.status === 'invalid' ? translate('Enter cash received with up to 2 decimal places.') : null}</p>
        </div> : null}
        <div className="checkout-stage"><p className="checkout-stage-label">{translate(tender === 'retail' ? '5 · Discounts' : '4 · Discounts')}</p>
        <fieldset className="discount-entry"><legend>Discount (optional)</legend>
          {discounts.length > 0 ? <ul aria-label="Discounts on this sale">{discounts.map((discount, index) => (
            <li key={index}>
              <div><strong>{describeDiscount(discount, line => productMap.get(cart[line]?.productId ?? '')?.name ?? `line ${line + 1}`)}</strong>
                <span>{discount.reason}</span></div>
              <button type="button" className="quiet-button" aria-label={`Remove discount ${index + 1}`} onClick={() => removeDiscount(index)}>Remove</button>
            </li>
          ))}</ul> : <p className="muted">No discounts on this sale.</p>}
          {discountFormOpen ? <div className="discount-form">
            <label htmlFor="discount-kind">Discount type</label>
            <select id="discount-kind" value={discountKind} onChange={event => setDiscountKind(event.target.value as NativeDiscount['kind'])}>
              <option value="item_percent">Item · % off</option>
              <option value="item_fixed">Item · ₹ off</option>
              <option value="invoice_percent">Bill · % off</option>
              <option value="invoice_fixed">Bill · ₹ off</option>
            </select>
            {discountKind.startsWith('item') ? <><label htmlFor="discount-line">For item</label>
              <select id="discount-line" value={discountLine} onChange={event => setDiscountLine(Number(event.target.value))}>{cart.map((line, index) => { const product = productMap.get(line.productId); return <option key={line.productId} value={index}>{product?.name ?? line.productId}</option>; })}</select></> : null}
            <label htmlFor="sale-discount-value">{discountKind.endsWith('_percent') ? 'Percent off (e.g. 10 or 12.5)' : 'Amount off (₹)'}</label>
            <input id="sale-discount-value" inputMode="decimal" maxLength={24} value={discountValue} onChange={event => setDiscountValue(event.target.value)} placeholder={discountKind.endsWith('_percent') ? '0' : '0.00'}/>
            <label htmlFor="sale-discount-reason">Reason (required)</label>
            <input id="sale-discount-reason" maxLength={500} value={discountReason} onChange={event => setDiscountReason(event.target.value)} placeholder="e.g. Damaged packaging"/>
            <div className="discount-form-actions">
              <button type="button" disabled={cart.length === 0} onClick={addDiscount}>Apply discount</button>
              <button type="button" className="quiet-button" onClick={() => setDiscountFormOpen(false)}>Cancel</button>
            </div>
          </div> : <button type="button" className="quiet-button" onClick={() => setDiscountFormOpen(true)}>Add discount</button>}
          {!canApproveDiscounts ? <p className="field-hint">Only a signed-in owner or manager can complete a discounted sale. Remove the discount or ask them to sign in.</p> : <p className="field-hint">You can authorise this discount. It is recorded with the sale.</p>}
        </fieldset>
        </div>
        </div>
      </fieldset>
      {!pending ? <aside className={`checkout-summary${reviewedSale ? " is-reviewing" : ""}`} aria-label="Sale summary">
      {!cart.length ? <><h3>Sale summary</h3><p className="muted">Add an item to see the total and review the sale.</p></> : <>
        {currentQuoteError && !review ? <div className="checkout-quote-error" role="alert">
          <p>{currentQuoteError.message}</p>
          <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void refresh()}>{translate('Refresh prices, stock and tax')}</button>
        </div> : <p className="muted">{activePendingReview ? translate('Calculating authoritative totals before review…') : problem || 'Preview only. The native store checks prices, stock and totals before saving.'}</p>}
        {displayedPreview ? <div className="checkout-totals">
          <p className="checkout-total-row"><span className="checkout-total-label">{totalsBreakdown?.taxIncluded ? translate('Items total (GST included)') : translate('Items total')}</span><strong>{money(totalsBreakdown?.itemsTotalPaise ?? 0)}</strong></p>
          {(totalsBreakdown?.discountPaise ?? 0) > 0 ? <p className="checkout-total-row"><span className="checkout-total-label">{translate('Discount total')}</span><strong>−{money(totalsBreakdown?.discountPaise ?? 0)}</strong></p> : null}
          <p className="checkout-total-row"><span className="checkout-total-label">{translate('Taxable value')}</span><strong>{money(displayedPreview.subtotalPaise)}</strong></p>
          <p className="checkout-total-row"><span className="checkout-total-label">{displayedGstEnabled ? translate('GST') : translate('Tax')}{totalsBreakdown?.taxIncluded ? ` (${translate('included in price')})` : ''}</span><strong>{money(displayedPreview.taxPaise)}</strong></p>
          {totalsBreakdown?.taxIncluded ? <p className="checkout-tax-note muted">{translate('GST is included in the item prices above.')}</p> : null}
          {totalsBreakdown && !totalsBreakdown.reconciles ? <p className="checkout-tax-note error-text" role="alert">{translate('Totals do not reconcile. Refresh checkout before saving.')}</p> : null}
          <p className="checkout-total"><span>{translate('Payable now')}</span><output aria-live="polite"><span className="checkout-total-prefix">Total: </span>{money(displayedPreview.totalPaise)}</output></p>
        </div> : null}
        {reviewedSale ? <div role="group" aria-label="Confirm sale">
          <h3>Review sale</h3><div className="checkout-review-summary">
            <ul aria-label="Review sale items">{reviewedSale.lines.map(line => (
              <li key={line.productId}>
                <span>{line.name} · {quantity(line.quantityMilli)} {line.unit} × {money(line.unitPricePaise)}</span>
                <strong>{money(line.lineTotalPaise)}</strong>
              </li>
            ))}</ul>
            {reviewedSale.discounts.length > 0 ? <p>Discount total: −{money(reviewedSale.discountTotalPaise)}{reviewedSale.canApproveDiscounts ? ' · Authorised by you (recorded with the sale)' : ' · Owner or manager sign-in required'}</p> : null}
            {reviewedSale.cashTender ? <p>{translate('Cash received')}: {money(reviewedSale.cashTender.receivedPaise)} · {translate('Change to return')}: {money(reviewedSale.cashTender.changePaise)}. {translate('Tender details are not saved.')}</p> : null}
            {reviewedSale.tender === 'cash' ? <p>Payment allocation: Cash · {money(reviewedSale.preview.totalPaise)}</p>
              : reviewedSale.tender === 'credit' ? <p>Payment allocation: Customer credit · Customer: {reviewedSale.customerName} ({reviewedSale.customerId}) · Credit amount: {money(reviewedSale.preview.totalPaise)}</p>
              : <>
                <ul aria-label="Review payment allocation">{reviewedSale.retailPayments.map(part => <li key={part.method}><span>{part.label}</span><strong>{money(part.amountPaise)}</strong></li>)}</ul>
                {reviewedSale.creditSplitPaise > 0 ? <p>Customer: {reviewedSale.customerName} · {reviewedSale.customerId} · Amount due: {money(reviewedSale.creditSplitPaise)}</p> : null}
              </>}
          </div>
          <p>{reviewedSale.tender === 'cash' ? 'Receive cash for this sale.' : reviewedSale.tender === 'credit' ? `Record credit for ${reviewedSale.customerId}.` : 'Record this payment split. Digital amounts remain pending and unverified; any customer-credit amount stays outstanding on the customer’s account.'} Save this sale on this PC?</p>
          <button type="button" disabled={disabled || busy} ref={confirmButton} aria-keyshortcuts="Alt+Enter Meta+Enter" onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (deliberateCheckoutConfirm({key:event.key,altKey:event.altKey,metaKey:event.metaKey,ctrlKey:event.ctrlKey,shiftKey:event.shiftKey,repeat:event.repeat,isComposing:event.nativeEvent.isComposing})) postNew(); } }} onClick={postNew}>Confirm sale</button>
          <button type="button" className="quiet-button" disabled={disabled || busy} onClick={cancelReview}>Edit sale</button>
        </div>
          : <button type="button" aria-busy={Boolean(activePendingReview)} disabled={blocked || !preview || Boolean(problem)} onClick={() => startConfirmation(false)}>Review sale</button>}
      </>}
      </aside> : null}
      </div>
    </>}
  </section>;
}
