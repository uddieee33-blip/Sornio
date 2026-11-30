import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { invoke } from './native';
import type { Role } from './native';
import { errorCode, errorMessage } from './access';
import { formatPaiseInput, money } from './billing-types';
import { clearPrintReceipt, printCustomerStatement } from './receipt-print';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import type { Customer, CreditKind, CreditReceipt, CreditRequest, PendingCredit, Statement } from './customer-types';
import { useI18n } from './i18n';
import { formatDateTimeDisplay } from './i18n/format';
const emptyProfile = { id: '', name: '', phone: '', limit: '', days: '30' };
const refusedCodes = new Set(['day_closed', 'invalid_credit', 'credit_conflict', 'overpayment', 'customer_missing', 'operation_conflict', 'credit_limit', 'forbidden']);
export function CustomerPanel({ role, disabled, refreshToken, onChanged, onBusyChange, onDirtyChange }: { role: Role; disabled: boolean; refreshToken: number; onChanged: () => void; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void }) {
  const { t } = useI18n();
  const manage = role !== 'cashier', policy = role === 'owner' || role === 'manager', correct = role === 'owner';
  const [customers, setCustomers] = useState<Customer[]>([]), [search, setSearch] = useState(''), [overdue, setOverdue] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null), [statement, setStatement] = useState<Statement | null>(null), [html, setHtml] = useState('');
  const [form, setForm] = useState(emptyProfile), [editing, setEditing] = useState<number | null>(null);
  const [kind, setKind] = useState<CreditKind>('repayment'), [amount, setAmount] = useState(''), [reason, setReason] = useState(''), [due, setDue] = useState(''), [reverse, setReverse] = useState('');
  const [invoice, setInvoice] = useState(''), [source, setSource] = useState(''), [linkReason, setLinkReason] = useState('');
  const [pending, setPending] = useState<PendingCredit | null>(null), [receipt, setReceipt] = useState<CreditReceipt | null>(null), [review, setReview] = useState(false), [refused, setRefused] = useState(false);
  const [ready, setReady] = useState(false);
  const pendingRef = useRef<PendingCredit | null>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const printSnapshot = useRef<{ customerId: string; through: number; revision: number } | null>(null);
  const paper = useRef<HTMLElement>(null);
  const clearStatement = useCallback(() => { if (paper.current) clearPrintReceipt(paper.current); printSnapshot.current = null; setHtml(''); }, []);
  const deferredRead = useRef(false), [reloadTick, setReloadTick] = useState(0);
  const profileOperation = useRef<{ fingerprint: string; request: Record<string, unknown> } | null>(null);
  const linkOperation = useRef<{ fingerprint: string; request: Record<string, unknown> } | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [message, setMessage] = useState(t('Opening customer accounts…'));
  const mounted = useRef(false), submitting = useRef(false), readVersion = useRef(0), selection = useRef<string | null>(null);
  useEffect(() => { if (review) confirmButton.current?.focus(); }, [review]);
  useEffect(() => { onDirtyChange(JSON.stringify(form) !== JSON.stringify(emptyProfile) || editing !== null || invoice !== '' || source !== '' || linkReason !== '' || pending === null && (review || amount !== '' || reason !== '' || due !== '' || reverse !== '')); }, [form, editing, invoice, source, linkReason, pending, review, amount, reason, due, reverse, onDirtyChange]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { const source = paper.current; return () => { if (source) clearPrintReceipt(source); }; }, [html]);
  const applyPending = useCallback((value: PendingCredit | null) => {
    if (!value && pendingRef.current) { setAmount(''); setReason(''); setDue(''); setReverse(''); setKind('repayment'); }
    pendingRef.current = value; setPending(value); setReceipt(value?.receipt ?? null); setReview(false); setRefused(false);
    if (value) { selection.current = value.request.customerId; setKind(value.request.kind); setAmount(formatPaiseInput(value.request.amountPaise)); setReason(value.request.reason); setDue(value.request.dueOn ?? ''); setReverse(value.request.reverseOf ?? ''); }
  }, []);
  const load = useCallback(async () => {
    const generation = ++readVersion.current;
    const rows = await invoke<Customer[]>('find_local_customers', { search, overdueOnly: overdue });
    if (!mounted.current || generation !== readVersion.current) return;
    setCustomers(rows);
    const active = await invoke<PendingCredit | null>('pending_local_credit');
    if (!mounted.current || generation !== readVersion.current) return;
    if (JSON.stringify(active) !== JSON.stringify(pendingRef.current)) applyPending(active);
    const id = active?.request.customerId ?? selection.current;
    if (id) {
      const result = await invoke<Statement>('read_customer_statement', { customerId: id, after: 0, through: null });
      if (!mounted.current || generation !== readVersion.current) return;
      if (printSnapshot.current && (printSnapshot.current.customerId !== id || printSnapshot.current.through !== result.through || printSnapshot.current.revision !== result.customer.revision)) clearStatement();
      selection.current = id; setSelected(result.customer); setStatement(result);
    }
    setReady(true); setFailed(false); setMessage(active?.receipt ? t('Recovered the saved credit receipt.') : active ? t('This entry is awaiting confirmation. Retry the same entry to resolve it.') : t('Customer accounts are up to date.'));
  }, [search, overdue, applyPending, clearStatement, t]);
  useEffect(() => { const timer = setTimeout(() => { if (submitting.current) { deferredRead.current = true; return; } void load().catch(error => { if (mounted.current) { setReady(false); setFailed(true); setMessage(errorMessage(error, t('Customer accounts could not be opened.'))); } }); }, 150); return () => { clearTimeout(timer); readVersion.current += 1; }; }, [load, refreshToken, reloadTick, t]);
  async function run(operation: () => Promise<void>) {
    if (submitting.current || disabled) return;
    readVersion.current += 1; submitting.current = true; setBusy(true); onBusyChange(true); setFailed(false);
    try { await operation(); }
    catch (error: unknown) { if (mounted.current) { setReady(false); setFailed(true); setMessage(errorMessage(error, t('The result is uncertain. Refresh before starting another entry.'))); } }
    finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange(false); if (deferredRead.current) { deferredRead.current = false; setReloadTick(value => value + 1); } } }
  }
  async function choose(id: string) {
    if (pending || busy || disabled) return;
    selection.current = id;
    await run(async () => { const result = await invoke<Statement>('read_customer_statement', { customerId: id, after: 0, through: null }); if (mounted.current) { setSelected(result.customer); setStatement(result); clearStatement(); setReview(false); setAmount(''); } });
  }
  function save(event: FormEvent) {
    event.preventDefault();
    const limit = form.limit === '' ? null : parseFixedDecimal(form.limit, 2);
    if (limit === null && form.limit !== '' || !/^\d+$/.test(form.days)) { setFailed(true); setMessage(t('Enter a valid credit limit and number of days.')); return; }
    void run(async () => {
      const input = { id: form.id, name: form.name, phone: form.phone || null, creditLimitPaise: !policy && editing === null ? 0 : limit, creditDays: Number(form.days), expectedRevision: editing };
      const fingerprint = JSON.stringify(input);
      if (profileOperation.current?.fingerprint !== fingerprint) profileOperation.current = { fingerprint, request: { ...input, operationId: crypto.randomUUID() } };
      const saved = await invoke<Customer>('save_local_customer', { r: profileOperation.current.request });
      profileOperation.current = null;
      if (!mounted.current) return;
      clearStatement(); selection.current = saved.id; setSelected(saved); setForm(emptyProfile); setEditing(null); onChanged(); await load(); setMessage(t('Customer saved.'));
    });
  }
  async function confirm(request: CreditRequest) {
    if (submitting.current || disabled) return;
    pendingRef.current = { request, receipt: null }; setPending({ request, receipt: null }); setReceipt(null); setReview(false); setRefused(false);
    await run(async () => {
      let prepared = false;
      try {
        await invoke('prepare_local_credit', { r: request }); prepared = true;
        const saved = await invoke<CreditReceipt>('post_local_credit', { r: request });
        if (!mounted.current) return;
        clearStatement(); setReceipt(saved); pendingRef.current = { request, receipt: saved }; setPending({ request, receipt: saved }); setMessage(t('Credit entry saved.')); onChanged();
        try { await load(); } catch { setReady(false); setMessage(t('Credit entry was saved. Refresh customer accounts before the next entry.')); }
      } catch (error: unknown) {
        if (!prepared && refusedCodes.has(errorCode(error) ?? '')) { try { applyPending(await invoke<PendingCredit | null>('pending_local_credit')); } catch { /* Retain the exact uncertain request. */ } }
        if (mounted.current) { setRefused(refusedCodes.has(errorCode(error) ?? '')); setReady(false); setFailed(true); setMessage(errorMessage(error, t('The result is uncertain. Retry this same entry; do not enter it again.'))); }
      }
    });
  }
  function buildRequest(): CreditRequest | null {
    if (!selected) return null;
    const value = kind === 'reversal' ? 0 : parseFixedDecimal(amount, 2);
    if (value === null || value < 0 || kind !== 'reversal' && value === 0) { setFailed(true); setMessage(t('Enter a positive amount with up to 2 decimals.')); return null; }
    return { operationId: crypto.randomUUID(), customerId: selected.id, expectedRevision: selected.revision, kind, amountPaise: value, reason, dueOn: kind === 'opening_due' ? due : null, reverseOf: kind === 'reversal' ? reverse : null };
  }
  async function clear(saved: boolean) {
    if (!pending) return;
    await run(async () => { await invoke('clear_local_credit', { operationId: pending.request.operationId, saved }); if (!mounted.current) return; applyPending(null); setAmount(''); await load(); });
  }
  async function more() {
    if (!statement || !selected) return;
    await run(async () => { const page = await invoke<Statement>('read_customer_statement', { customerId: selected.id, after: statement.nextAfter, through: statement.through }); if (mounted.current) setStatement({ ...page, openingBalancePaise: statement.openingBalancePaise, entries: [...statement.entries, ...page.entries] }); });
  }
  async function preview() {
    if (!selected || !statement) return;
    await run(async () => { const rendered = await invoke<string>('render_customer_statement', { customerId: selected.id, through: statement.through }); if (mounted.current) { printSnapshot.current = { customerId: selected.id, through: statement.through, revision: selected.revision }; setHtml(rendered); setMessage(t('Full statement is ready to print, including all history in this snapshot.')); } });
  }
  async function print() {
    const source = paper.current, prepared = printSnapshot.current;
    if (!source || !prepared || !html) return;
    await run(async () => {
      try {
        await printCustomerStatement(source, async () => {
          const rendered = await invoke<string>('render_customer_statement', { customerId: prepared.customerId, through: prepared.through });
          if (printSnapshot.current !== prepared || rendered !== html) {
            clearStatement();
            throw { code: 'statement_changed', message: 'The customer statement changed. Prepare it again before printing.' };
          }
        });
      } catch (error) {
        if (errorCode(error)) throw error;
        throw new Error(t('Statement printing could not open. Check access and your printer, then retry.'));
      }
      if (mounted.current) setMessage(t('Check the printer or PDF output. Printing does not change this customer account. If cancelled or unsuccessful, print the same statement again.'));
    });
  }
  async function link() {
    if (!selected) return;
    await run(async () => {
      const fingerprint = JSON.stringify({ source, invoice, target: selected.id, reason: linkReason });
      if (linkOperation.current?.fingerprint !== fingerprint) {
        const matches = await invoke<Customer[]>('find_local_customers', { search: source, overdueOnly: false }); const from = matches.find(c => c.id === source);
        if (!from) throw new Error(t('Choose the existing source customer ID.'));
        linkOperation.current = { fingerprint, request: { operationId: crypto.randomUUID(), invoiceId: invoice, customerId: selected.id, sourceRevision: from.revision, targetRevision: selected.revision, reason: linkReason } };
      }
      await invoke('link_local_credit', { r: linkOperation.current.request });
      linkOperation.current = null;
      if (!mounted.current) return;
      clearStatement(); setInvoice(''); setSource(''); setLinkReason(''); onChanged(); await load(); setMessage(t('Existing credit sale linked. Original invoice and transfer history were retained.'));
    });
  }
  const blocked = disabled || busy || !ready || pending !== null;
  return <section className="panel customer-panel" aria-labelledby="customers-heading" aria-busy={busy}>
    <h2 id="customers-heading">{t('Customers & credit')}</h2><p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
    <button type="button" disabled={busy || disabled} onClick={() => void run(load)}>{t('Refresh customer accounts')}</button>
    {pending ? <div><p>{t('Confirmation ID:')} {pending.request.operationId}</p>{receipt ? <><h3 tabIndex={-1}>{t('Credit entry saved')}</h3><label htmlFor="credit-receipt-id">{t('Saved credit entry ID')}</label><input id="credit-receipt-id" readOnly value={receipt.operationId}/><p>{t('Amount: {{0}} · Outstanding after entry: {{1}}', [money(receipt.amountPaise), money(receipt.balancePaise)])}</p><button type="button" disabled={busy || disabled} onClick={() => void clear(true)}>{t('Start next credit entry')}</button></> : <><button type="button" disabled={busy || disabled} onClick={() => void confirm(pending.request)}>{t('Retry same credit entry')}</button>{refused ? <button type="button" disabled={busy || disabled} onClick={() => void clear(false)}>{t('Edit refused credit entry')}</button> : null}</>}</div> : null}
    <fieldset disabled={blocked}><label htmlFor="customer-search">{t('Search customer accounts')}</label><input id="customer-search" type="search" value={search} onChange={e => setSearch(e.target.value)}/>{policy ? <label><input type="checkbox" checked={overdue} onChange={e => setOverdue(e.target.checked)}/>{t('Show overdue accounts')}</label> : null}
      <ul aria-label={t('Customer accounts')}>{customers.slice(0, 100).map(c => <li key={c.id}><span>{c.name} · {c.id} · {c.phone ?? t('No phone')} · {t('Outstanding {{0}}', [money(c.balancePaise)])} · {t('Overdue {{0}}', [money(c.overduePaise)])}</span><button type="button" aria-label={t('Open customer {{0}}', [c.id])} onClick={() => void choose(c.id)}>{t('Open')}</button></li>)}</ul>{customers.length > 100 ? <p>{t('More than 100 matches. Refine your search.')}</p> : null}
    </fieldset>
    {manage ? <form onSubmit={save}><fieldset disabled={blocked}><legend>{editing === null ? t('Create customer') : t('Edit customer')}</legend>
      <label htmlFor="customer-id">{t('Customer ID')}</label><input id="customer-id" required maxLength={80} pattern="[A-Za-z0-9_\-]+" readOnly={editing !== null} value={form.id} onChange={e => setForm({ ...form, id: e.target.value })}/>
      <label htmlFor="customer-name">{t('Customer name')}</label><input id="customer-name" required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/>
      <label htmlFor="customer-phone">{t('Customer phone (optional)')}</label><input id="customer-phone" type="tel" maxLength={40} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}/>
      <label htmlFor="customer-limit">{t('Credit limit (₹, blank for no limit)')}</label><input id="customer-limit" inputMode="decimal" disabled={!policy} maxLength={24} value={!policy && editing === null ? '0' : form.limit} onChange={e => setForm({ ...form, limit: e.target.value })}/>
      <label htmlFor="customer-days">{t('Credit days')}</label><input id="customer-days" inputMode="numeric" disabled={!policy} maxLength={4} value={form.days} onChange={e => setForm({ ...form, days: e.target.value })}/>
      <button type="submit">{t('Save customer')}</button>{editing !== null ? <button type="button" onClick={() => { setForm(emptyProfile); setEditing(null); }}>{t('Cancel customer edit')}</button> : null}
    </fieldset></form> : null}
    {selected ? <section aria-labelledby="selected-customer-heading"><h3 id="selected-customer-heading">{selected.name} · {selected.id}</h3><p>{t('Outstanding: {{0}} · Overdue: {{1}}', [money(selected.balancePaise), money(selected.overduePaise)])} · {selected.creditLimitPaise === null ? t('No credit limit') : t('Limit: {{0}}', [money(selected.creditLimitPaise)])}</p>
      {manage ? <button type="button" disabled={blocked} onClick={() => { setForm({ id: selected.id, name: selected.name, phone: selected.phone ?? '', limit: selected.creditLimitPaise === null ? '' : formatPaiseInput(selected.creditLimitPaise, '0'), days: String(selected.creditDays) }); setEditing(selected.revision); }}>{t('Edit customer profile')}</button> : null}
      <fieldset disabled={blocked || review}><legend>{t('Record customer credit entry')}</legend><label htmlFor="credit-kind">{t('Credit entry type')}</label><select id="credit-kind" value={kind} onChange={e => setKind(e.target.value as CreditKind)}><option value="repayment">{t('Cash repayment')}</option>{correct ? <><option value="opening_due">{t('Opening due correction')}</option><option value="write_off">{t('Write off due')}</option><option value="reversal">{t('Reverse a credit entry')}</option></> : null}</select>
        {kind !== 'reversal' ? <><label htmlFor="credit-amount">{t('Credit entry amount (₹)')}</label><input id="credit-amount" inputMode="decimal" maxLength={24} value={amount} onChange={e => setAmount(e.target.value)}/></> : <><label htmlFor="credit-reverse">{t('Credit entry ID to reverse')}</label><input id="credit-reverse" maxLength={80} value={reverse} onChange={e => setReverse(e.target.value)}/></>}
        {kind === 'opening_due' ? <><label htmlFor="credit-due">{t('Opening due date')}</label><input id="credit-due" type="date" value={due} onChange={e => setDue(e.target.value)}/></> : null}
        <label htmlFor="credit-reason">{t('Credit entry reason')}</label><input id="credit-reason" maxLength={200} value={reason} onChange={e => setReason(e.target.value)}/>
      </fieldset>
      {!pending ? review ? <div role="group" aria-label={t('Review credit entry')} onKeyDown={event => { if (event.key === 'Escape' && !busy && !disabled) { event.preventDefault(); setReview(false); } }}><p>{kind === 'repayment' ? t('Receive ₹{{0}} in cash from {{1}}, then confirm.', [amount, selected.name]) : t('This correction changes the credit ledger and retains its history. Confirm only after checking the account and reason.')}</p><button ref={confirmButton} type="button" disabled={busy || disabled} onClick={() => { const r = buildRequest(); if (r) void confirm(r); }}>{t('Confirm credit entry')}</button><button type="button" disabled={busy || disabled} onClick={() => setReview(false)}>{t('Cancel credit review')}</button></div> : <button type="button" disabled={blocked} onClick={() => { if (buildRequest()) setReview(true); }}>{t('Review credit entry')}</button> : null}
      {statement ? <><h4>{t('Customer transaction history')}</h4><p>{t('Statement snapshot {{0}} · Closing balance {{1}}', [statement.through, money(statement.closingBalancePaise)])}</p><table><thead><tr><th>{t('Date')}</th><th>{t('Type / reference')}</th><th>{t('Change')}</th><th>{t('Balance')}</th></tr></thead><tbody>{statement.entries.map(e => <tr key={e.sequence}><td>{formatDateTimeDisplay(e.createdAt)}</td><td>{e.kind} · {e.operationId}<br/>{e.invoiceId ? t('Invoice {{0}}', [e.invoiceId]) : null}{e.reverseOf ? t('Reverses {{0}}', [e.reverseOf]) : null}<br/>{e.reason}</td><td>{money(e.amountPaise)}</td><td>{money(e.runningBalancePaise)}</td></tr>)}</tbody></table>{statement.hasMore ? <button type="button" disabled={busy || disabled} onClick={() => void more()}>{t('Load more customer history')}</button> : null}<button type="button" disabled={busy || disabled} onClick={() => void preview()}>{t('Prepare full customer statement')}</button></> : null}
      {correct ? <fieldset disabled={blocked}><legend>{t('Link an existing unpaid credit sale')}</legend><label htmlFor="credit-link-invoice">{t('Existing credit invoice ID')}</label><input id="credit-link-invoice" maxLength={80} value={invoice} onChange={e => setInvoice(e.target.value)}/><label htmlFor="credit-link-source">{t('Existing source customer ID')}</label><input id="credit-link-source" maxLength={80} value={source} onChange={e => setSource(e.target.value)}/><label htmlFor="credit-link-reason">{t('Credit link reason')}</label><input id="credit-link-reason" maxLength={200} value={linkReason} onChange={e => setLinkReason(e.target.value)}/><p>{t('Moves an unrepaid sale to this account and retains the original invoice. Accounts with collections or adjustments need an explicit correction.')}</p><button type="button" onClick={() => void link()}>{t('Link existing credit sale')}</button></fieldset> : null}
    </section> : null}
    {html ? <><button type="button" disabled={busy || disabled} onClick={() => void print()}>{t('Print customer statement')}</button><section ref={paper} lang="en-IN" className="customer-statement-print" aria-label={t('Printable customer statement')} dangerouslySetInnerHTML={{ __html: html }}/></> : null}
  </section>;
}
