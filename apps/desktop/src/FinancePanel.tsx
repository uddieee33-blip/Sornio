import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { invoke } from './native';
import punjabi from './locales/pa.json';
import assamese from './locales/as.json';
import { getActiveLanguage } from './i18n/state';
import type { LocalSession } from './native';
import { errorCode, errorMessage } from './access';
import { formatPaiseInput, money, quantity } from './billing-types';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import { indianDay } from './retail-types';
import type {
  Cashbook,
  CashMovement,
  CostEvent,
  Expense,
  ExpenseBreakdown,
  ExpenseReversal,
  InventoryValuation,
  OpeningCost,
  Overview,
  PartyBalance,
  PeriodSummary,
  PostCashMovementRequest,
  PostExpenseRequest,
  PostOpeningCostRequest,
  ProfitReport,
  Reconciliation,
  ReverseExpenseRequest,
  SavedFinanceExport,
  GstReport,
} from './finance-types';
import {
  BOOK_LABELS,
  CASH_MOVEMENT_LABELS,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_METHOD_LABELS,
  EXPORT_REPORTS,
  OWNER_ONLY_MOVEMENTS,
  categoryLabel,
  costEventLabel,
  movementLabel,
  reportStatusLabel,
} from './finance-types';

type GstConfig = {
  enabled: boolean;
  pricingMode: 'inclusive' | 'exclusive';
  defaultRateBps: number;
  defaultCessBps: number;
  defaultCessFixedPaise: number;
  revision: number;
};

const gstDefaultFields = [
  ['defaultRateBps', 'Default GST (%)'],
  ['defaultCessBps', 'Default cess (%)'],
  ['defaultCessFixedPaise', 'Default fixed cess per unit (₹)'],
] as const;

type GstDraft = Omit<GstConfig, (typeof gstDefaultFields)[number][0]> & {
  defaultRateBps: string;
  defaultCessBps: string;
  defaultCessFixedPaise: string;
};

function gstDraft(config: GstConfig): GstDraft {
  return {
    ...config,
    defaultRateBps: formatPaiseInput(config.defaultRateBps, '0'),
    defaultCessBps: formatPaiseInput(config.defaultCessBps, '0'),
    defaultCessFixedPaise: formatPaiseInput(config.defaultCessFixedPaise, '0'),
  };
}

export type FinanceTab = 'overview' | 'profit' | 'expenses' | 'cashbook' | 'inventory' | 'parties' | 'reconciliation' | 'gst' | 'export';
type Tab = FinanceTab;
type Grain = 'day' | 'week' | 'month';
type Pending =
  | { command: 'post_finance_expense'; request: PostExpenseRequest; label: string }
  | { command: 'reverse_finance_expense'; request: ReverseExpenseRequest; label: string }
  | { command: 'post_finance_cash_movement'; request: PostCashMovementRequest; label: string }
  | { command: 'post_finance_opening_cost'; request: PostOpeningCostRequest; label: string };

const TAB_LABELS: Record<Tab, string> = {
  overview: 'Overview',
  profit: 'Profit & loss',
  expenses: 'Expenses',
  cashbook: 'Cashbook',
  inventory: 'Inventory value',
  parties: 'Payables & credit',
  reconciliation: 'Reconciliation',
  gst: 'GST',
  export: 'Export',
};
const TABS = Object.keys(TAB_LABELS) as Tab[];
const refusedCodes = new Set([
  'invalid_expense', 'expense_missing', 'expense_reversed', 'duplicate_expense', 'invalid_cash_movement',
  'opening_balance_exists', 'invalid_costing', 'no_unknown_stock', 'forbidden', 'operation_conflict', 'invalid_report',
  'invalid_gst', 'invalid_gstin', 'invalid_discount', 'supplier_tax_mismatch', 'revision_conflict',
]);
const CASHBOOK_ROWS_SHOWN = 200;

/**
 * Financial management. Every figure is read from the native journals at read
 * time and every posting is an append-only native operation with its own
 * operation id, so a retry can never create a second entry.
 */
export function FinancePanel({ activeTab, onTabChange, session, disabled, onLocked, onBusyChange, onDirtyChange, onGstChanged }: {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
  session: LocalSession; disabled: boolean; onLocked: () => void; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void; onGstChanged: () => void;
}) {
  const owner = session.principal.role === 'owner';
  const manager = owner || session.principal.role === 'manager';
  const today = indianDay();
  const tab = activeTab;
  const [language, setLanguage] = useState<'en' | 'pa' | 'as'>(() => getActiveLanguage() === 'as' ? 'as' : 'en');
  const translate = (text: string) => language === 'pa' ? (punjabi as Record<string, string>)[text] ?? text : language === 'as' ? (assamese as Record<string, string>)[text] ?? text : text;
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [grain, setGrain] = useState<Grain>('day');
  const [report, setReport] = useState('profit');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('Choose a report to load.');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const [series, setSeries] = useState<PeriodSummary[]>([]);
  const [breakdown, setBreakdown] = useState<ExpenseBreakdown | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [approvers, setApprovers] = useState<{ id: string; username: string; displayName: string; role: string }[]>([]);
  const [cashbook, setCashbook] = useState<Cashbook | null>(null);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [valuation, setValuation] = useState<InventoryValuation | null>(null);
  const [history, setHistory] = useState<CostEvent[]>([]);
  const [historyProduct, setHistoryProduct] = useState('');
  const [payables, setPayables] = useState<PartyBalance[]>([]);
  const [credit, setCredit] = useState<PartyBalance[]>([]);
  const [reconciliation, setReconciliation] = useState<Reconciliation | null>(null);
  const [gst, setGst] = useState<GstReport | null>(null);
  const [gstConfig, setGstConfig] = useState<GstConfig | null>(null);
  const [editingGstConfig, setEditingGstConfig] = useState<GstDraft | null>(null);
  const [gstReloadRequired, setGstReloadRequired] = useState(false);
  const [exported, setExported] = useState<SavedFinanceExport | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [expenseDate, setExpenseDate] = useState(today);
  const [expenseCategory, setExpenseCategory] = useState('electricity');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseMethod, setExpenseMethod] = useState('cash');
  const [expenseReference, setExpenseReference] = useState('');
  const [expenseAttachment, setExpenseAttachment] = useState('');
  const [expenseAttachmentNote, setExpenseAttachmentNote] = useState('');
  const [expenseAuthorizer, setExpenseAuthorizer] = useState('');
  const [reversalExpenseId, setReversalExpenseId] = useState('');
  const [reversalReason, setReversalReason] = useState('');
  const [movementDate, setMovementDate] = useState(today);
  const [movementKind, setMovementKind] = useState('bank_deposit');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [movementReference, setMovementReference] = useState('');
  const [costProduct, setCostProduct] = useState('');
  const [costQuantity, setCostQuantity] = useState('');
  const [costUnit, setCostUnit] = useState('');
  const [costReason, setCostReason] = useState('');
  const mounted = useRef(false);
  const version = useRef(0);
  const working = useRef(false);
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    onDirtyChange(editingGstConfig !== null || pending !== null || expenseAmount !== '' || expenseDescription !== '' || expenseReference !== ''
      || expenseAttachment !== '' || expenseAttachmentNote !== '' || reversalReason !== '' || movementAmount !== ''
      || movementReason !== '' || movementReference !== '' || costQuantity !== '' || costUnit !== '' || costReason !== '');
  }, [editingGstConfig, pending, expenseAmount, expenseDescription, expenseReference, expenseAttachment, expenseAttachmentNote, reversalReason, movementAmount, movementReason, movementReference, costQuantity, costUnit, costReason, onDirtyChange]);

  const fail = useCallback((error: unknown, fallback: string) => {
    if (!mounted.current) return;
    if (errorCode(error) === 'locked') { onLocked(); return; }
    setFailed(true);
    setMessage(errorMessage(error, fallback));
  }, [onLocked]);

  const load = useCallback(async () => {
    const generation = ++version.current;
    const keep = () => mounted.current && generation === version.current;
    if (tab === 'overview') { const data = await invoke<Overview>('read_finance_overview', { from, to }); if (keep()) setOverview(data); }
    if (tab === 'profit') {
      const [p, rows] = await Promise.all([
        invoke<ProfitReport>('read_finance_profit', { from, to }),
        invoke<PeriodSummary[]>('read_finance_series', { from, to, grain }),
      ]);
      if (keep()) { setProfit(p); setSeries(rows); }
    }
    if (tab === 'expenses') {
      const [rows, list] = await Promise.all([
        invoke<ExpenseBreakdown>('read_finance_expense_breakdown', { from, to }),
        invoke<Expense[]>('list_finance_expenses', { from, to }),
      ]);
      if (keep()) { setBreakdown(rows); setExpenses(list); }
    }
    if (tab === 'cashbook') {
      const [book, list] = await Promise.all([
        invoke<Cashbook>('read_finance_cashbook', { from, to }),
        invoke<CashMovement[]>('list_finance_cash_movements', { from, to }),
      ]);
      if (keep()) { setCashbook(book); setMovements(list); }
    }
    if (tab === 'inventory') { const data = await invoke<InventoryValuation>('read_finance_inventory_valuation', { through: to }); if (keep()) setValuation(data); }
    if (tab === 'parties') {
      const [suppliers, customers] = await Promise.all([
        invoke<PartyBalance[]>('read_finance_supplier_payables', { through: to }),
        invoke<PartyBalance[]>('read_finance_customer_credit', { through: to }),
      ]);
      if (keep()) { setPayables(suppliers); setCredit(customers); }
    }
    if (tab === 'reconciliation') { const data = await invoke<Reconciliation>('read_finance_reconciliation', { from, to }); if (keep()) setReconciliation(data); }
    if (tab === 'gst') {
      const [data, config] = await Promise.all([
        invoke<GstReport>('read_gst_report', { from, to }),
        invoke<GstConfig>('read_gst_config'),
      ]);
      if (keep()) { setGst(data); setGstConfig(previous => previous && previous.revision > config.revision ? previous : config); }
    }
    if (keep()) { setFailed(false); setRefused(false); setMessage(`${TAB_LABELS[tab]} loaded for ${from} to ${to}.`); }
  }, [tab, from, to, grain]);

  useEffect(() => {
    if (!manager) return;
    const timer = setTimeout(() => { void load().catch(error => fail(error, 'The report could not be loaded. Check the dates and retry.')); }, 120);
    return () => { clearTimeout(timer); version.current += 1; };
  }, [load, manager, fail]);

  useEffect(() => {
    if (tab !== 'expenses' || !manager) return;
    void invoke<{ id: string; username: string; displayName: string; role: string }[]>('read_finance_expense_approvers')
      .then(rows => { if (mounted.current) setApprovers(rows); })
      .catch(() => { if (mounted.current) setApprovers([]); });
  }, [tab, manager]);

  async function run(task: () => Promise<void>) {
    if (working.current || disabled) return;
    version.current += 1; working.current = true; setBusy(true); onBusyChange(true);
    try { await task(); } catch (error: unknown) { fail(error, 'The result is uncertain. Retry the same operation.'); }
    finally { working.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); } }
  }

  async function reloadGstSettings() {
    try {
      const current = await invoke<GstConfig>('read_gst_config');
      if (!mounted.current) return;
      setGstConfig(current);
      setEditingGstConfig(gstDraft(current));
      setGstReloadRequired(false);
      setFailed(false);
      setMessage(translate('Latest GST settings loaded. Review them before saving.'));
      onGstChanged();
    } catch (error) {
      fail(error, translate('GST settings could not be reloaded. Retry reload before saving.'));
    }
  }

  async function saveGstSettings() {
    if (!editingGstConfig || !owner || gstReloadRequired) return;
    const { enabled, pricingMode, revision } = editingGstConfig;
    const [defaultRateBps, defaultCessBps, defaultCessFixedPaise] = gstDefaultFields.map(([key]) =>
      parseFixedDecimal(editingGstConfig[key], 2));
    if (defaultRateBps === null || defaultCessBps === null || defaultCessFixedPaise === null
      || defaultRateBps > 10_000 || defaultCessBps > 10_000) {
      setFailed(true);
      setMessage(translate('Enter rates from 0 to 100 and a fixed cess of zero or more, with up to two decimal places.'));
      return;
    }
    await run(async () => {
      try {
        const saved = await invoke<GstConfig>('save_gst_config', { r: {
          enabled, pricingMode, expectedRevision: revision, defaultRateBps, defaultCessBps, defaultCessFixedPaise,
        } });
        if (!mounted.current) return;
        setGstConfig(saved);
        setEditingGstConfig(null);
        setFailed(false);
        setMessage(translate('GST settings saved.'));
        onGstChanged();
      } catch (error) {
        if (errorCode(error) !== 'revision_conflict' || !mounted.current) throw error;
        setGstReloadRequired(true);
        await reloadGstSettings();
      }
    });
  }

  async function confirm(item: Pending) {
    await run(async () => {
      try {
        if (item.command === 'post_finance_expense') await invoke<Expense>(item.command, { r: item.request });
        if (item.command === 'reverse_finance_expense') await invoke<ExpenseReversal>(item.command, { r: item.request });
        if (item.command === 'post_finance_cash_movement') await invoke<CashMovement>(item.command, { r: item.request });
        if (item.command === 'post_finance_opening_cost') await invoke<OpeningCost>(item.command, { r: item.request });
        if (!mounted.current) return;
        setPending(null); setRefused(false); setUncertain(false);
        setMessage(`${item.label} saved on this PC.`);
        await load();
      } catch (error: unknown) {
        if (!mounted.current) return;
        const deterministicallyRefused = refusedCodes.has(errorCode(error) ?? '');
        setRefused(deterministicallyRefused);
        setUncertain(!deterministicallyRefused);
        setFailed(true);
        setMessage(errorMessage(error, 'The result is uncertain. Retry this exact operation; never create a new one.'));
      }
    });
  }

  function reviewExpense() {
    const amount = parseFixedDecimal(expenseAmount, 2);
    if (amount === null || amount <= 0) { setFailed(true); setMessage('Enter a positive expense amount with up to 2 decimals.'); return; }
    if (!expenseDescription.trim()) { setFailed(true); setMessage('Describe what this expense paid for.'); return; }
    if (!owner && !expenseAuthorizer) { setFailed(true); setMessage('A manager expense must be authorised by another account that can manage expenses.'); return; }
    setFailed(false); setRefused(false); setUncertain(false);
    setPending({
      command: 'post_finance_expense',
      label: 'Expense',
      request: {
        operationId: crypto.randomUUID(), expenseDate, category: expenseCategory, amountPaise: amount,
        description: expenseDescription.trim(), paymentMethod: expenseMethod,
        reference: expenseReference.trim() || null, attachmentReference: expenseAttachment.trim() || null,
        attachmentNote: expenseAttachmentNote.trim() || null, authorizedBy: owner ? null : expenseAuthorizer,
      },
    });
  }

  function reviewReversal() {
    if (!reversalExpenseId) { setFailed(true); setMessage('Choose the expense to reverse.'); return; }
    if (!reversalReason.trim()) { setFailed(true); setMessage('Enter why this expense is being reversed.'); return; }
    setFailed(false); setRefused(false); setUncertain(false);
    setPending({ command: 'reverse_finance_expense', label: 'Expense reversal', request: { operationId: crypto.randomUUID(), expenseId: reversalExpenseId, reason: reversalReason.trim() } });
  }

  function reviewMovement() {
    const amount = parseFixedDecimal(movementAmount, 2);
    if (amount === null || amount <= 0) { setFailed(true); setMessage('Enter a positive cash amount with up to 2 decimals.'); return; }
    if (!movementReason.trim()) { setFailed(true); setMessage('Enter the reason for this cash movement.'); return; }
    setFailed(false); setRefused(false); setUncertain(false);
    setPending({
      command: 'post_finance_cash_movement',
      label: 'Cash movement',
      request: {
        operationId: crypto.randomUUID(), movementDate, kind: movementKind, amountPaise: amount,
        reason: movementReason.trim(), reference: movementReference.trim() || null,
      },
    });
  }

  function reviewOpeningCost() {
    const quantityMilli = parseFixedDecimal(costQuantity, 3);
    const unitCostPaise = parseFixedDecimal(costUnit, 2);
    if (!costProduct) { setFailed(true); setMessage('Choose the product whose unknown-cost stock is being valued.'); return; }
    if (quantityMilli === null || quantityMilli <= 0 || unitCostPaise === null || unitCostPaise <= 0) {
      setFailed(true); setMessage('Enter a positive quantity (up to 3 decimals) and a positive unit cost (up to 2 decimals).'); return;
    }
    if (!costReason.trim()) { setFailed(true); setMessage('Enter where this cost came from.'); return; }
    setFailed(false); setRefused(false); setUncertain(false);
    setPending({
      command: 'post_finance_opening_cost',
      label: 'Opening cost',
      request: { operationId: crypto.randomUUID(), productId: costProduct, quantityMilli, unitCostPaise, effectiveDate: to, reason: costReason.trim() },
    });
  }

  async function openHistory() {
    if (!historyProduct) { setFailed(true); setMessage('Choose a product to see its cost history.'); return; }
    await run(async () => {
      const rows = await invoke<CostEvent[]>('read_finance_inventory_history', { productId: historyProduct, from, to });
      if (mounted.current) { setHistory(rows); setFailed(false); setMessage(`Cost history loaded for ${historyProduct}.`); }
    });
  }

  if (!manager) {
    return <section className="panel finance-panel" aria-labelledby="finance-heading">
      <h2 id="finance-heading">Financial management</h2>
      <p role="alert">Financial management needs an owner or manager account on this PC.</p>
    </section>;
  }
  const blocked = disabled || busy || pending !== null;
  const unknownRows = valuation?.rows.filter(row => row.unknownCostMilli > 0) ?? [];
  const movementKinds = Object.keys(CASH_MOVEMENT_LABELS).filter(kind => owner || !OWNER_ONLY_MOVEMENTS.includes(kind));
  const reportRows = (rows: PeriodSummary[]) => rows.slice(0, 60);
  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLElement>, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length
      : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length
        : event.key === 'Home' ? 0
          : event.key === 'End' ? TABS.length - 1
            : -1;
    if (next < 0) return;
    event.preventDefault();
    const nextTab = TABS[next];
    version.current += 1;
    onTabChange(nextTab);
    setHistory([]);
    tabButtons.current[next]?.focus();
  }

  return <section className="panel finance-panel" aria-labelledby="finance-heading" aria-busy={busy}>
    <h2 id="finance-heading">Financial management</h2>
    <p>Every figure is derived from the journals already posted on this PC. Nothing here is an estimate from outside the workspace, and no figure leaves this device.</p>
    <p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
    <label htmlFor="finance-language">Language</label>
    <select id="finance-language" value={language} onChange={event => setLanguage(event.target.value as 'en' | 'pa' | 'as')}>
      <option value="en">English</option>
      <option value="pa">ਪੰਜਾਬੀ</option>
      <option value="as">অসমীয়া</option>
    </select>
    {/* R28.5: nine reports are destinations, not nine equal primary buttons. An
        underline tab strip reads as one list, keeps every label on one row at
        desktop widths and gives the report itself the room to breathe. */}
    <div className="workspace-tabs-bar">
      <div className="finance-tabs" role="tablist" aria-label="Financial reports" onKeyDown={event => {
        const index = TABS.indexOf(tab);
        if (index >= 0) handleTabKeyDown(event, index);
      }}>
        {TABS.map((id, index) => <button key={id} id={`finance-tab-${id}`} ref={element => { tabButtons.current[index] = element; }} type="button" role="tab"
          aria-selected={tab === id} aria-controls="finance-tabpanel" tabIndex={tab === id ? 0 : -1} className={tab === id ? 'selected' : undefined}
          disabled={disabled || busy} onClick={() => { version.current += 1; onTabChange(id); setHistory([]); }}>{translate(TAB_LABELS[id])}</button>)}
      </div>
    </div>
    <div id="finance-tabpanel" role="tabpanel" aria-labelledby={`finance-tab-${tab}`} tabIndex={0}>
    <fieldset disabled={disabled || busy}>
      <legend>Report period (Asia/Kolkata business dates)</legend>
      <label htmlFor="finance-from">From</label>
      <input id="finance-from" type="date" value={from} onChange={event => { version.current += 1; setFrom(event.target.value); }}/>
      <label htmlFor="finance-to">To</label>
      <input id="finance-to" type="date" value={to} onChange={event => { version.current += 1; setTo(event.target.value); }}/>
      <button type="button" onClick={() => void run(load)}>Refresh report</button>
    </fieldset>

    {pending ? <div role="group" aria-label="Review financial posting" onKeyDown={event => { if (event.key === 'Escape' && !busy && !disabled && !uncertain) { event.preventDefault(); setPending(null); setRefused(false); } }}>
      <h3>Review {pending.label.toLowerCase()}</h3>
      <p>Operation ID: {pending.request.operationId}</p>
      <p>{pending.command === 'post_finance_expense' ? `${categoryLabel(pending.request.category)} · ${money(pending.request.amountPaise)} · ${EXPENSE_METHOD_LABELS[pending.request.paymentMethod] ?? pending.request.paymentMethod} · ${pending.request.expenseDate}` : null}</p>
      <p>{pending.command === 'reverse_finance_expense' ? `Reverse expense ${pending.request.expenseId} · ${pending.request.reason}` : null}</p>
      <p>{pending.command === 'post_finance_cash_movement' ? `${movementLabel(pending.request.kind)} · ${money(pending.request.amountPaise)} · ${pending.request.movementDate}` : null}</p>
      <p>{pending.command === 'post_finance_opening_cost' ? `Value ${quantity(pending.request.quantityMilli)} of ${pending.request.productId} at ${money(pending.request.unitCostPaise)} each` : null}</p>
      <button type="button" disabled={busy || disabled} onClick={() => void confirm(pending)}>{refused || uncertain ? 'Retry same operation' : `Confirm ${pending.label.toLowerCase()}`}</button>
      {!uncertain ? <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => { setPending(null); setRefused(false); }}>Cancel review</button> : null}
    </div> : null}

    {tab === 'overview' && overview ? <div>
      <h3>Profit &amp; loss at a glance</h3>
      <p>Status: {reportStatusLabel(overview.profit.status)}</p>
      <ul>
        <li>Net sales {money(overview.profit.netSalesPaise)}</li>
        <li>Cost of goods sold {money(overview.profit.cogsPaise)}</li>
        <li>Gross profit {money(overview.profit.grossProfitPaise)}</li>
        <li>Operating expenses {money(overview.profit.operatingExpensesPaise)}</li>
        <li>Net profit {money(overview.profit.netProfitPaise)}</li>
        <li>GST payable (shown separately) {money(overview.profit.gstNetPayablePaise)}</li>
      </ul>
      <h3>Position as of {overview.position.asOf}</h3>
      <ul>
        <li>Cash {money(overview.position.cashPaise)}</li>
        <li>Bank {money(overview.position.bankPaise)}</li>
        <li>UPI clearing {money(overview.position.upiClearingPaise)}</li>
        <li>Card clearing {money(overview.position.cardClearingPaise)}</li>
        <li>Receivables {money(overview.position.receivablesPaise)}</li>
        <li>Payables {money(overview.position.payablesPaise)}</li>
        <li>Inventory {money(overview.position.inventoryPaise)}</li>
      </ul>
      <p>Reconciliation: {reportStatusLabel(overview.reconciliationStatus)}</p>
      {overview.alerts.length > 0 ? <ul aria-label="Financial alerts">{overview.alerts.map((alert, index) => <li key={index}>{alert}</li>)}</ul> : <p>No alerts for this period.</p>}
      <ul aria-label="Report notes">{overview.profit.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
    </div> : null}

    {tab === 'profit' && profit ? <div>
      <h3>Profit &amp; loss {profit.from} to {profit.to}</h3>
      <p>Status: {reportStatusLabel(profit.status)}</p>
      <table><caption>Profit and loss account</caption><thead><tr><th scope="col">Line</th><th scope="col">Amount</th></tr></thead><tbody>
        <tr><th scope="row">Gross sales</th><td>{money(profit.grossSalesPaise)}</td></tr>
        <tr><th scope="row">Discounts</th><td>{profit.discountsRecorded ? money(profit.discountsPaise) : 'Not recorded by the sale path'}</td></tr>
        <tr><th scope="row">Sales returns</th><td>{money(profit.salesReturnsPaise)}</td></tr>
        <tr><th scope="row">Net sales</th><td>{money(profit.netSalesPaise)}</td></tr>
        <tr><th scope="row">Cost of goods sold</th><td>{money(profit.cogsPaise)}</td></tr>
        <tr><th scope="row">Gross profit</th><td>{money(profit.grossProfitPaise)}</td></tr>
        <tr><th scope="row">Operating expenses</th><td>{money(profit.operatingExpensesPaise)}</td></tr>
        <tr><th scope="row">Operating profit</th><td>{money(profit.operatingProfitPaise)}</td></tr>
        <tr><th scope="row">Other income</th><td>{money(profit.otherIncomePaise)}</td></tr>
        <tr><th scope="row">Other expenses</th><td>{money(profit.otherExpensesPaise)}</td></tr>
        <tr><th scope="row">Net profit</th><td>{money(profit.netProfitPaise)}</td></tr>
        <tr><th scope="row">GST on sales</th><td>{money(profit.gstOnSalesPaise)}</td></tr>
        <tr><th scope="row">GST on returns</th><td>{money(profit.gstOnReturnsPaise)}</td></tr>
        <tr><th scope="row">GST net payable</th><td>{money(profit.gstNetPayablePaise)}</td></tr>
        <tr><th scope="row">Capital purchases (not an expense)</th><td>{money(profit.capitalExpensesPaise)}</td></tr>
        <tr><th scope="row">Units sold without a known cost</th><td>{quantity(Number(profit.unknownCostMilli))}</td></tr>
      </tbody></table>
      <ul aria-label="Report notes">{profit.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
      <fieldset disabled={disabled || busy}>
        <legend>Summary series</legend>
        <label htmlFor="finance-grain">Group by</label>
        <select id="finance-grain" value={grain} onChange={event => { version.current += 1; setGrain(event.target.value as Grain); }}>
          <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option>
        </select>
      </fieldset>
      <table><caption>Period summary</caption><thead><tr><th scope="col">Period</th><th scope="col">Net sales</th><th scope="col">Cost of goods sold</th><th scope="col">Operating expenses</th><th scope="col">Net profit</th><th scope="col">Cash in</th><th scope="col">Cash out</th><th scope="col">Status</th></tr></thead>
        <tbody>{reportRows(series).map(row => <tr key={row.period}><th scope="row">{row.period}</th><td>{money(row.netSalesPaise)}</td><td>{money(row.cogsPaise)}</td><td>{money(row.operatingExpensesPaise)}</td><td>{money(row.netProfitPaise)}</td><td>{money(row.cashInPaise)}</td><td>{money(row.cashOutPaise)}</td><td>{row.status}</td></tr>)}</tbody></table>
    </div> : null}

    {tab === 'expenses' ? <div>
      {breakdown ? <>
        <h3>Expense breakdown {breakdown.from} to {breakdown.to}</h3>
        <p>Operating {money(breakdown.operatingTotalPaise)} · Capital {money(breakdown.capitalTotalPaise)} · Supplier cash reclassified {money(breakdown.supplierCashReclassifiedPaise)}</p>
        <table><caption>Expenses by category</caption><thead><tr><th scope="col">Category</th><th scope="col">Classification</th><th scope="col">Source</th><th scope="col">Entries</th><th scope="col">Amount</th></tr></thead>
          <tbody>{breakdown.rows.map(row => <tr key={`${row.source}-${row.category}`}><th scope="row">{categoryLabel(row.category)}</th><td>{row.classification}</td><td>{row.source}</td><td>{row.entries}</td><td>{money(row.amountPaise)}</td></tr>)}</tbody></table>
        <ul aria-label="Report notes">{breakdown.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
      </> : null}
      <h3>Recorded expenses</h3>
      <table><caption>Expenses in this period</caption><thead><tr><th scope="col">Date</th><th scope="col">Category</th><th scope="col">Description</th><th scope="col">Method</th><th scope="col">Amount</th><th scope="col">Reversed</th></tr></thead>
        <tbody>{expenses.slice(0, 100).map(item => <tr key={item.id}><th scope="row">{item.expenseDate}</th><td>{categoryLabel(item.category)}</td><td>{item.description}{item.reference ? ` · Ref ${item.reference}` : ''}</td><td>{EXPENSE_METHOD_LABELS[item.paymentMethod] ?? item.paymentMethod}</td><td>{money(item.amountPaise)}</td><td>{item.reversedBy ? `Yes · ${item.reversalReason ?? ''}` : 'No'}</td></tr>)}</tbody></table>
      {manager ? <fieldset disabled={blocked}>
        <legend>Record an expense</legend>
        <label htmlFor="finance-expense-date">Expense date</label>
        <input id="finance-expense-date" type="date" value={expenseDate} onChange={event => setExpenseDate(event.target.value)}/>
        <label htmlFor="finance-expense-category">Category</label>
        <select id="finance-expense-category" value={expenseCategory} onChange={event => setExpenseCategory(event.target.value)}>
          {Object.keys(EXPENSE_CATEGORY_LABELS).map(category => <option key={category} value={category}>{EXPENSE_CATEGORY_LABELS[category]}</option>)}
        </select>
        <label htmlFor="finance-expense-amount">Amount (₹)</label>
        <input id="finance-expense-amount" inputMode="decimal" maxLength={24} value={expenseAmount} onChange={event => setExpenseAmount(event.target.value)}/>
        <label htmlFor="finance-expense-description">Description</label>
        <input id="finance-expense-description" maxLength={500} value={expenseDescription} onChange={event => setExpenseDescription(event.target.value)}/>
        <label htmlFor="finance-expense-method">Paid by</label>
        <select id="finance-expense-method" value={expenseMethod} onChange={event => setExpenseMethod(event.target.value)}>
          {Object.keys(EXPENSE_METHOD_LABELS).map(method => <option key={method} value={method}>{EXPENSE_METHOD_LABELS[method]}</option>)}
        </select>
        <label htmlFor="finance-expense-reference">Bill or voucher reference</label>
        <input id="finance-expense-reference" maxLength={120} value={expenseReference} onChange={event => setExpenseReference(event.target.value)}/>
        <label htmlFor="finance-expense-attachment">Scanned bill reference on this PC</label>
        <input id="finance-expense-attachment" maxLength={200} value={expenseAttachment} onChange={event => setExpenseAttachment(event.target.value)}/>
        <label htmlFor="finance-expense-attachment-note">Attachment note</label>
        <input id="finance-expense-attachment-note" maxLength={500} value={expenseAttachmentNote} onChange={event => setExpenseAttachmentNote(event.target.value)}/>
        {owner ? <p className="field-hint">The owner may authorise their own expense.</p> : <>
          <label htmlFor="finance-expense-authorizer">Authorised by (another account that can manage expenses)</label>
          <select id="finance-expense-authorizer" value={expenseAuthorizer} onChange={event => setExpenseAuthorizer(event.target.value)}>
            <option value="">Choose an authoriser</option>
            {approvers.filter(person => person.id !== session.principal.id).map(person => <option key={person.id} value={person.id}>{person.displayName} ({person.role.replaceAll('_', ' ')})</option>)}
          </select>
        </>}
        <button type="button" onClick={reviewExpense}>Review expense</button>
      </fieldset> : null}
      {owner ? <fieldset disabled={blocked}>
        <legend>Reverse an expense</legend>
        <p className="field-hint">History is never rewritten. A reversal posts the opposite entry and keeps both records.</p>
        <label htmlFor="finance-reversal-expense">Expense to reverse</label>
        <select id="finance-reversal-expense" value={reversalExpenseId} onChange={event => setReversalExpenseId(event.target.value)}>
          <option value="">Choose an expense</option>
          {expenses.filter(item => !item.reversedBy).map(item => <option key={item.id} value={item.id}>{item.expenseDate} · {categoryLabel(item.category)} · {money(item.amountPaise)}</option>)}
        </select>
        <label htmlFor="finance-reversal-reason">Reason for the reversal</label>
        <input id="finance-reversal-reason" maxLength={500} value={reversalReason} onChange={event => setReversalReason(event.target.value)}/>
        <button type="button" onClick={reviewReversal}>Review expense reversal</button>
      </fieldset> : null}
    </div> : null}

    {tab === 'cashbook' ? <div>
      {cashbook ? <>
        <h3>Cashbook {cashbook.from} to {cashbook.to}</h3>
        <p>Opening: {Object.entries(cashbook.opening).map(([book, value]) => `${BOOK_LABELS[book] ?? book} ${money(value)}`).join(' · ') || 'No opening balances'}</p>
        <p>Closing: {Object.entries(cashbook.closing).map(([book, value]) => `${BOOK_LABELS[book] ?? book} ${money(value)}`).join(' · ') || 'No closing balances'}</p>
        {cashbook.truncated ? <p role="alert">This cashbook was truncated at 20,000 rows. Narrow the dates to see every row.</p> : null}
        <table><caption>Cash, bank and clearing movements</caption><thead><tr><th scope="col">Date</th><th scope="col">Book</th><th scope="col">Source</th><th scope="col">Kind</th><th scope="col">Reference</th><th scope="col">Amount</th><th scope="col">Balance</th></tr></thead>
          <tbody>{cashbook.rows.slice(0, CASHBOOK_ROWS_SHOWN).map((row, index) => <tr key={`${row.operationId}-${row.book}-${index}`}><th scope="row">{row.businessDate}</th><td>{BOOK_LABELS[row.book] ?? row.book}</td><td>{row.source}</td><td>{row.kind}</td><td>{row.reference}</td><td>{row.direction === 'in' ? '+' : '−'}{money(Math.abs(row.amountPaise))}</td><td>{money(row.balancePaise)}</td></tr>)}</tbody></table>
      </> : null}
      <h3>Authorised cash movements</h3>
      <table><caption>Owner and cashbook movements</caption><thead><tr><th scope="col">Date</th><th scope="col">Kind</th><th scope="col">Direction</th><th scope="col">Reason</th><th scope="col">Amount</th></tr></thead>
        <tbody>{movements.slice(0, 100).map(item => <tr key={item.id}><th scope="row">{item.movementDate}</th><td>{movementLabel(item.kind)}</td><td>{item.direction}</td><td>{item.reason}{item.reference ? ` · Ref ${item.reference}` : ''}</td><td>{money(item.amountPaise)}</td></tr>)}</tbody></table>
      {manager ? <fieldset disabled={blocked}>
        <legend>Record a cash movement</legend>
        <p className="field-hint">Owner contributions, withdrawals and the opening balance create or take owner money and are owner-only.</p>
        <label htmlFor="finance-movement-date">Movement date</label>
        <input id="finance-movement-date" type="date" value={movementDate} onChange={event => setMovementDate(event.target.value)}/>
        <label htmlFor="finance-movement-kind">Kind</label>
        <select id="finance-movement-kind" value={movementKind} onChange={event => setMovementKind(event.target.value)}>
          {movementKinds.map(kind => <option key={kind} value={kind}>{CASH_MOVEMENT_LABELS[kind]}</option>)}
        </select>
        <label htmlFor="finance-movement-amount">Amount (₹)</label>
        <input id="finance-movement-amount" inputMode="decimal" maxLength={24} value={movementAmount} onChange={event => setMovementAmount(event.target.value)}/>
        <label htmlFor="finance-movement-reason">Reason</label>
        <input id="finance-movement-reason" maxLength={300} value={movementReason} onChange={event => setMovementReason(event.target.value)}/>
        <label htmlFor="finance-movement-reference">Reference</label>
        <input id="finance-movement-reference" maxLength={120} value={movementReference} onChange={event => setMovementReference(event.target.value)}/>
        <button type="button" onClick={reviewMovement}>Review cash movement</button>
      </fieldset> : null}
    </div> : null}

    {tab === 'inventory' ? <div>
      {valuation ? <>
        <h3>Inventory valuation as of {valuation.through}</h3>
        <p>Status: {reportStatusLabel(valuation.status)}</p>
        <p>Total value {money(valuation.totalValuePaise)} · Units without a known cost {quantity(Number(valuation.unknownCostMilli))} · Products with unknown cost {valuation.unknownProducts} · Products with a quantity difference {valuation.driftProducts}</p>
        <table><caption>Inventory carrying value</caption><thead><tr><th scope="col">Item</th><th scope="col">On hand</th><th scope="col">Known cost</th><th scope="col">Unknown cost</th><th scope="col">Value</th><th scope="col">Average unit cost</th><th scope="col">Completeness</th></tr></thead>
          <tbody>{valuation.rows.slice(0, 200).map(row => <tr key={row.productId}><th scope="row">{row.name} · {row.sku}</th><td>{quantity(row.onHandMilli)} {row.unit}</td><td>{quantity(row.knownCostMilli)}</td><td>{quantity(row.unknownCostMilli)}</td><td>{money(row.valuePaise)}</td><td>{row.averageUnitCostPaise === null ? 'Unknown' : money(row.averageUnitCostPaise)}</td><td>{row.completeness}</td></tr>)}</tbody></table>
        <ul aria-label="Report notes">{valuation.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
      </> : null}
      <fieldset disabled={disabled || busy}>
        <legend>Cost history</legend>
        <label htmlFor="finance-history-product">Item</label>
        <select id="finance-history-product" value={historyProduct} onChange={event => setHistoryProduct(event.target.value)}>
          <option value="">Choose an item</option>
          {valuation?.rows.map(row => <option key={row.productId} value={row.productId}>{row.name} · {row.sku}</option>)}
        </select>
        <button type="button" onClick={() => void openHistory()}>Show cost history</button>
        {history.length > 0 ? <table><caption>Cost events</caption><thead><tr><th scope="col">Date</th><th scope="col">Event</th><th scope="col">Quantity</th><th scope="col">Known</th><th scope="col">Unknown</th><th scope="col">Value</th><th scope="col">Cost of goods sold</th></tr></thead>
          <tbody>{history.map(event => <tr key={event.sequence}><th scope="row">{event.businessDate}</th><td>{costEventLabel(event.kind)}</td><td>{quantity(event.quantityMilli)}</td><td>{quantity(event.knownMilli)}</td><td>{quantity(event.unknownMilli)}</td><td>{money(event.valuePaise)}</td><td>{money(event.cogsPaise)}</td></tr>)}</tbody></table> : null}
      </fieldset>
      {owner ? <fieldset disabled={blocked}>
        <legend>Value stock that has no known cost</legend>
        <p className="field-hint">This is the only way a cost is assigned to stock that already exists. It can never revalue a unit whose cost is already known.</p>
        <label htmlFor="finance-cost-product">Item with unknown-cost stock</label>
        <select id="finance-cost-product" value={costProduct} onChange={event => setCostProduct(event.target.value)}>
          <option value="">Choose an item</option>
          {unknownRows.map(row => <option key={row.productId} value={row.productId}>{row.name} · {quantity(row.unknownCostMilli)} {row.unit} unvalued</option>)}
        </select>
        <label htmlFor="finance-cost-quantity">Quantity to value</label>
        <input id="finance-cost-quantity" inputMode="decimal" maxLength={24} value={costQuantity} onChange={event => setCostQuantity(event.target.value)}/>
        <label htmlFor="finance-cost-unit">Unit cost (₹)</label>
        <input id="finance-cost-unit" inputMode="decimal" maxLength={24} value={costUnit} onChange={event => setCostUnit(event.target.value)}/>
        <label htmlFor="finance-cost-reason">Where this cost came from</label>
        <input id="finance-cost-reason" maxLength={300} value={costReason} onChange={event => setCostReason(event.target.value)}/>
        <button type="button" onClick={reviewOpeningCost}>Review opening cost</button>
      </fieldset> : null}
    </div> : null}

    {tab === 'parties' ? <div>
      <h3>Supplier payables as of {to}</h3>
      <table><caption>Supplier balances</caption><thead><tr><th scope="col">Supplier</th><th scope="col">Entries</th><th scope="col">Earliest due</th><th scope="col">Balance</th></tr></thead>
        <tbody>{payables.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.entries}</td><td>{row.earliestDueOn ?? 'Not recorded'}</td><td>{money(row.balancePaise)}</td></tr>)}</tbody></table>
      <h3>Customer credit as of {to}</h3>
      <table><caption>Customer balances</caption><thead><tr><th scope="col">Customer</th><th scope="col">Entries</th><th scope="col">Earliest due</th><th scope="col">Balance</th></tr></thead>
        <tbody>{credit.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.entries}</td><td>{row.earliestDueOn ?? 'Not recorded'}</td><td>{money(row.balancePaise)}</td></tr>)}</tbody></table>
    </div> : null}

    {tab === 'reconciliation' && reconciliation ? <div>
      <h3>Reconciliation {reconciliation.from} to {reconciliation.to}</h3>
      <p>Status: {reportStatusLabel(reconciliation.status)}</p>
      <table><caption>Reconciliation checks</caption><thead><tr><th scope="col">Check</th><th scope="col">Amount</th><th scope="col">Result</th></tr></thead><tbody>
        <tr><th scope="row">Cash journal legs</th><td>{money(reconciliation.cashLegsNetPaise)}</td><td>{reconciliation.cashStatus}</td></tr>
        <tr><th scope="row">Cashier day activity</th><td>{money(reconciliation.drawerActivityNetPaise)}</td><td>{reconciliation.cashStatus}</td></tr>
        <tr><th scope="row">Opening float</th><td>{money(reconciliation.drawerOpeningFloatPaise)}</td><td>{reconciliation.cashStatus}</td></tr>
        <tr><th scope="row">Supplier cash outside the drawer</th><td>{money(reconciliation.supplierCashOutsideDrawerPaise)}</td><td>{reconciliation.cashStatus}</td></tr>
        <tr><th scope="row">Cash difference</th><td>{money(reconciliation.cashDifferencePaise)}</td><td>{reconciliation.cashStatus}</td></tr>
        <tr><th scope="row">Inventory costing subledger</th><td>{money(reconciliation.inventorySubledgerPaise)}</td><td>{reconciliation.inventoryStatus}</td></tr>
        <tr><th scope="row">Inventory account</th><td>{money(reconciliation.inventoryConsolidatedPaise)}</td><td>{reconciliation.inventoryStatus}</td></tr>
        <tr><th scope="row">Inventory difference</th><td>{money(reconciliation.inventoryDifferencePaise)}</td><td>{reconciliation.inventoryStatus}</td></tr>
        <tr><th scope="row">Customer balances</th><td>{money(reconciliation.customerBalancesPaise)}</td><td>{reconciliation.receivablesStatus}</td></tr>
        <tr><th scope="row">Receivables account</th><td>{money(reconciliation.receivablesConsolidatedPaise)}</td><td>{reconciliation.receivablesStatus}</td></tr>
        <tr><th scope="row">Receivables difference</th><td>{money(reconciliation.receivablesDifferencePaise)}</td><td>{reconciliation.receivablesStatus}</td></tr>
        <tr><th scope="row">Digital payments pending</th><td>{money(reconciliation.digitalPendingPaise)}</td><td>{reconciliation.receivablesStatus}</td></tr>
        <tr><th scope="row">Refunds pending</th><td>{money(reconciliation.refundsPendingPaise)}</td><td>{reconciliation.receivablesStatus}</td></tr>
        <tr><th scope="row">Supplier balances</th><td>{money(reconciliation.supplierBalancesPaise)}</td><td>{reconciliation.payablesStatus}</td></tr>
        <tr><th scope="row">Payables account</th><td>{money(reconciliation.payablesConsolidatedPaise)}</td><td>{reconciliation.payablesStatus}</td></tr>
        <tr><th scope="row">Payables difference</th><td>{money(reconciliation.payablesDifferencePaise)}</td><td>{reconciliation.payablesStatus}</td></tr>
        <tr><th scope="row">Purchases without a goods receipt</th><td>{money(reconciliation.purchasesWithoutReceiptPaise)}</td><td>Shown separately</td></tr>
        <tr><th scope="row">GST output</th><td>{money(reconciliation.gstOutputPaise)}</td><td>Actual</td></tr>
        <tr><th scope="row">GST on returns</th><td>{money(reconciliation.gstReturnsPaise)}</td><td>Actual</td></tr>
        <tr><th scope="row">GST net payable</th><td>{money(reconciliation.gstNetPayablePaise)}</td><td>{reconciliation.gstInputRecorded ? 'Unverified input recorded' : 'Input GST not recorded'}</td></tr>
        <tr><th scope="row">Operations that do not balance</th><td>{reconciliation.unbalancedOperations}</td><td>{reconciliation.unbalancedOperations === 0 ? 'reconciled' : 'difference'}</td></tr>
        <tr><th scope="row">Units on hand without a known cost</th><td>{quantity(Number(reconciliation.unknownCostOnHandMilli))}</td><td>{reconciliation.status}</td></tr>
      </tbody></table>
      <ul aria-label="Report notes">{reconciliation.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
    </div> : null}

    {tab === 'gst' && owner && gstConfig ? <fieldset disabled={disabled || busy || pending !== null}>
      <legend>{translate('GST checkout settings')}</legend>
      {editingGstConfig ? <>
        <p>{translate('Complete the shop GSTIN in onboarding before enabling GST.')}</p>
        <label><input type="checkbox" checked={editingGstConfig.enabled}
          onChange={event => setEditingGstConfig({ ...editingGstConfig, enabled: event.target.checked })}/>
          {translate('Record GST components at checkout')}</label>
        <label htmlFor="gst-price-mode">{translate('Catalogue prices')}</label>
        <select id="gst-price-mode" value={editingGstConfig.pricingMode}
          onChange={event => setEditingGstConfig({ ...editingGstConfig, pricingMode: event.target.value === 'inclusive' ? 'inclusive' : 'exclusive' })}>
          <option value="exclusive">{translate('Exclude GST')}</option>
          <option value="inclusive">{translate('Include GST')}</option>
        </select>
        {gstDefaultFields.map(([key, label]) => <label key={key}>{translate(label)}
          <input inputMode="decimal" maxLength={20} value={editingGstConfig[key]}
            onChange={event => setEditingGstConfig({ ...editingGstConfig, [key]: event.target.value })}/>
        </label>)}
        <p>{translate('Products without a GST override use these shop defaults.')}</p>
        {gstReloadRequired ? <button type="button" onClick={() => void run(reloadGstSettings)}>{translate('Reload GST settings')}</button> : null}
        <button type="button" disabled={gstReloadRequired} onClick={() => void saveGstSettings()}>{translate('Save GST settings')}</button>
        <button type="button" className="quiet-button" disabled={gstReloadRequired} onClick={() => setEditingGstConfig(null)}>{translate('Cancel')}</button>
      </> : <>
        <p>{translate(gstConfig.enabled ? 'GST components enabled' : 'GST components disabled')}</p>
        <button type="button" onClick={() => setEditingGstConfig(gstDraft(gstConfig))}>{translate('Edit GST settings')}</button>
      </>}
    </fieldset> : null}

    {tab === 'gst' && gst ? <div>
      <h3>{gst.from} {translate("to")} {gst.to}</h3>
      <p>Status: {gst.status === 'incomplete' ? translate('Incomplete — some invoices have no GST snapshot') : translate('Recorded from saved documents')}</p>
      <ul aria-label="GST totals">
        <li>{translate("Output CGST")} {money(gst.outputCgstPaise)}</li>
        <li>{translate("Output SGST")} {money(gst.outputSgstPaise)}</li>
        <li>{translate("Output IGST")} {money(gst.outputIgstPaise)}</li>
        <li>{translate("Output cess")} {money(gst.outputCessPaise)}</li>
        <li>{translate("Discounts recorded")} {money(gst.discountPaise)}</li>
        <li>{translate("Input GST, not confirmed")} {money(gst.inputUnverifiedPaise)}</li>
        <li>{translate("Input GST marked ineligible")} {money(gst.inputIneligiblePaise)}</li>
        <li>{translate("Invoices without a GST snapshot")} {gst.unknownDocuments}</li>
      </ul>
      <p>{translate("Input GST is not confirmed recoverable credit. This screen is not a GSTR filing.")}</p>
      <table><caption>GST documents</caption><thead><tr>
        <th scope="col">Date</th><th scope="col">Document</th><th scope="col">Kind</th><th scope="col">HSN/SAC</th>
        <th scope="col">CGST</th><th scope="col">SGST</th><th scope="col">IGST</th><th scope="col">Cess</th>
      </tr></thead><tbody>
        {gst.lines.map((line, index) => <tr key={`${line.documentId}-${index}`}>
          <td>{line.businessDate}</td><th scope="row">{line.documentId}</th><td>{line.kind}</td><td>{line.hsnSac || translate('Not recorded')}</td>
          <td>{line.componentsKnown ? money(line.cgstPaise) : translate('Unknown')}</td>
          <td>{line.componentsKnown ? money(line.sgstPaise) : translate('Unknown')}</td>
          <td>{line.componentsKnown ? money(line.igstPaise) : translate('Unknown')}</td>
          <td>{line.componentsKnown ? money(line.cessPaise) : translate('Unknown')}</td>
        </tr>)}
      </tbody></table>
      <ul aria-label="GST limitations">{gst.limitations.map((note, index) => <li key={index}>{note}</li>)}</ul>
    </div> : null}

    {tab === 'export' ? <div>
      <fieldset disabled={disabled || busy}>
        <legend>Save a report as CSV on this PC</legend>
        <label htmlFor="finance-export-report">Report</label>
        <select id="finance-export-report" value={report} onChange={event => { setReport(event.target.value); setExported(null); }}>
          {Object.keys(EXPORT_REPORTS).map(name => <option key={name} value={name}>{EXPORT_REPORTS[name]}</option>)}
        </select>
        <button type="button" onClick={() => void run(async () => {
          const file = await invoke<SavedFinanceExport>('export_finance_report', { report, from, to });
          if (mounted.current) { setExported(file); setFailed(false); setMessage(`${EXPORT_REPORTS[report] ?? report} saved on this PC (${file.rowCount} rows).`); }
        })}>Save report CSV</button>
      </fieldset>
      {exported ? <div>
        <label htmlFor="finance-export-path">Saved report path</label><input id="finance-export-path" readOnly value={exported.path}/>
        <label htmlFor="finance-export-preview">CSV preview</label><textarea id="finance-export-preview" readOnly rows={8} value={exported.csv}/>
      </div> : null}
    </div> : null}
    </div>
  </section>;
}
