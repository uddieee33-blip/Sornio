import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { invoke } from './native';
import type { Role } from './native';
import { errorCode, errorMessage } from './access';
import { formatPaiseInput, money } from './billing-types';
import { clearPrintReceipt, printCustomerStatement } from './receipt-print';
import { useI18n } from './i18n';
import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal';
import type { Customer, CreditKind, CreditReceipt, CreditRequest, PendingCredit, Statement } from './customer-types';
import './commercial-workspaces.css';
const emptyProfile = { id: '', name: '', phone: '', limit: '', days: '30' };
const refusedCodes = new Set(['day_closed', 'invalid_credit', 'credit_conflict', 'overpayment', 'customer_missing', 'operation_conflict', 'credit_limit', 'forbidden']);
export function CustomerPanel({ role, disabled, refreshToken, onChanged, onBusyChange, onDirtyChange }: { role: Role; disabled: boolean; refreshToken: number; onChanged: () => void; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void }) {
  const { translate } = useI18n();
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
  const profileDisclosure = useRef<HTMLDetailsElement>(null);
  const printSnapshot = useRef<{ customerId: string; through: number; revision: number } | null>(null);
  const paper = useRef<HTMLElement>(null);
  const clearStatement = useCallback(() => { if (paper.current) clearPrintReceipt(paper.current); printSnapshot.current = null; setHtml(''); }, []);
  const deferredRead = useRef(false), [reloadTick, setReloadTick] = useState(0);
  const profileOperation = useRef<{ fingerprint: string; request: Record<string, unknown> } | null>(null);
  const linkOperation = useRef<{ fingerprint: string; request: Record<string, unknown> } | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [message, setMessage] = useState('Opening customer accounts…');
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
    setReady(true); setFailed(false); setMessage(active?.receipt ? 'Recovered the saved credit receipt.' : active ? 'This entry is awaiting confirmation. Retry the same entry to resolve it.' : 'Customer accounts are up to date.');
  }, [search, overdue, applyPending, clearStatement]);
  useEffect(() => { const timer = setTimeout(() => { if (submitting.current) { deferredRead.current = true; return; } void load().catch(error => { if (mounted.current) { setReady(false); setFailed(true); setMessage(errorMessage(error, 'Customer accounts could not be opened.')); } }); }, 150); return () => { clearTimeout(timer); readVersion.current += 1; }; }, [load, refreshToken, reloadTick]);
  async function run(operation: () => Promise<void>) {
    if (submitting.current || disabled) return;
    readVersion.current += 1; submitting.current = true; setBusy(true); onBusyChange(true); setFailed(false);
    try { await operation(); }
    catch (error: unknown) { if (mounted.current) { setReady(false); setFailed(true); setMessage(errorMessage(error, 'The result is uncertain. Refresh before starting another entry.')); } }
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
    if (limit === null && form.limit !== '' || !/^\d+$/.test(form.days)) { setFailed(true); setMessage('Enter a valid credit limit and number of days.'); return; }
    void run(async () => {
      const input = { id: form.id, name: form.name, phone: form.phone || null, creditLimitPaise: !policy && editing === null ? 0 : limit, creditDays: Number(form.days), expectedRevision: editing };
      const fingerprint = JSON.stringify(input);
      if (profileOperation.current?.fingerprint !== fingerprint) profileOperation.current = { fingerprint, request: { ...input, operationId: crypto.randomUUID() } };
      const saved = await invoke<Customer>('save_local_customer', { r: profileOperation.current.request });
      profileOperation.current = null;
      if (!mounted.current) return;
      clearStatement(); selection.current = saved.id; setSelected(saved); setForm(emptyProfile); setEditing(null); if (profileDisclosure.current) profileDisclosure.current.open = false; onChanged(); await load(); setMessage('Customer saved.');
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
        clearStatement(); setReceipt(saved); pendingRef.current = { request, receipt: saved }; setPending({ request, receipt: saved }); setMessage('Credit entry saved.'); onChanged();
        try { await load(); } catch { setReady(false); setMessage('Credit entry was saved. Refresh customer accounts before the next entry.'); }
      } catch (error: unknown) {
        if (!prepared && refusedCodes.has(errorCode(error) ?? '')) { try { applyPending(await invoke<PendingCredit | null>('pending_local_credit')); } catch { /* Retain the exact uncertain request. */ } }
        if (mounted.current) { setRefused(refusedCodes.has(errorCode(error) ?? '')); setReady(false); setFailed(true); setMessage(errorMessage(error, 'The result is uncertain. Retry this same entry; do not enter it again.')); }
      }
    });
  }
  function buildRequest(): CreditRequest | null {
    if (!selected) return null;
    const value = kind === 'reversal' ? 0 : parseFixedDecimal(amount, 2);
    if (value === null || value < 0 || kind !== 'reversal' && value === 0) { setFailed(true); setMessage('Enter a positive amount with up to 2 decimals.'); return null; }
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
    await run(async () => { const rendered = await invoke<string>('render_customer_statement', { customerId: selected.id, through: statement.through }); if (mounted.current) { printSnapshot.current = { customerId: selected.id, through: statement.through, revision: selected.revision }; setHtml(rendered); setMessage('Full statement is ready to print, including all history in this snapshot.'); } });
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
        throw new Error('Statement printing could not open. Check access and your printer, then retry.');
      }
      if (mounted.current) setMessage('Check the printer or PDF output. Printing does not change this customer account. If cancelled or unsuccessful, print the same statement again.');
    });
  }
  async function link() {
    if (!selected) return;
    await run(async () => {
      const fingerprint = JSON.stringify({ source, invoice, target: selected.id, reason: linkReason });
      if (linkOperation.current?.fingerprint !== fingerprint) {
        const matches = await invoke<Customer[]>('find_local_customers', { search: source, overdueOnly: false }); const from = matches.find(c => c.id === source);
        if (!from) throw new Error('Choose the existing source customer ID.');
        linkOperation.current = { fingerprint, request: { operationId: crypto.randomUUID(), invoiceId: invoice, customerId: selected.id, sourceRevision: from.revision, targetRevision: selected.revision, reason: linkReason } };
      }
      await invoke('link_local_credit', { r: linkOperation.current.request });
      linkOperation.current = null;
      if (!mounted.current) return;
      clearStatement(); setInvoice(''); setSource(''); setLinkReason(''); onChanged(); await load(); setMessage('Existing credit sale linked. Original invoice and transfer history were retained.');
    });
  }
  const blocked = disabled || busy || !ready || pending !== null;
  return <section className="panel customer-panel" aria-labelledby="customers-heading" aria-busy={busy}>
    <header className="commercial-heading"><div><p className="eyebrow">{translate('Customer accounts')}</p><h2 id="customers-heading">{translate('Customers & credit')}</h2><p>{translate('Find a customer, understand their account, and record a collection when needed.')}</p></div><button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => void run(load)}>{translate('Refresh accounts')}</button></header>
    <p className="commercial-status" role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p>
    {pending ? <div><p>{translate('This collection is awaiting confirmation. Retry the same entry to resolve it.')}</p>{receipt ? <><h3 tabIndex={-1}>{translate('Customer collection saved')}</h3><p>Amount: {money(receipt.amountPaise)} · Outstanding after entry: {money(receipt.balancePaise)}</p><button type="button" disabled={busy || disabled} onClick={() => void clear(true)}>{translate('Start next credit entry')}</button></> : <><button type="button" disabled={busy || disabled} onClick={() => void confirm(pending.request)}>{translate('Retry same credit entry')}</button>{refused ? <button type="button" disabled={busy || disabled} onClick={() => void clear(false)}>{translate('Edit refused credit entry')}</button> : null}</>}</div> : null}
    <div className="commercial-layout customer-layout">
      <aside className="commercial-directory" aria-label={translate('Customer directory')}>
        <fieldset className="directory-search" disabled={blocked}><label htmlFor="customer-search">{translate('Search customer accounts')}</label><input id="customer-search" type="search" placeholder={translate('Name or phone number')} value={search} onChange={e => setSearch(e.target.value)}/>{policy ? <label className="inline-check"><input type="checkbox" checked={overdue} onChange={e => setOverdue(e.target.checked)}/>Show overdue accounts</label> : null}
          {customers.length ? <ul aria-label="Customer accounts" className="record-list">{customers.slice(0, 100).map(c => <li key={c.id} className={selected?.id === c.id ? 'is-selected' : ''}><button type="button" className="record-open" aria-label={`${translate('Open customer')} ${c.name}`} aria-current={selected?.id === c.id ? 'true' : undefined} onClick={() => void choose(c.id)}><span className="record-title">{c.name}</span><span className="record-meta">{manage ? (c.phone ?? translate('No phone listed')) : translate('Contact details are restricted')}</span>{manage ? <span className="record-balance">{translate('Outstanding')} <strong>{money(c.balancePaise)}</strong></span> : null}</button></li>)}</ul> : <div className="commercial-empty"><strong>{translate(search ? 'No customers found' : 'No customer accounts yet')}</strong><p>{translate(search ? 'Try a shorter name or phone number.' : 'Create a customer profile to keep credit sales and collections together.')}</p></div>}
          {customers.length > 100 ? <p>More than 100 matches. Refine your search.</p> : null}
        </fieldset>
        {manage ? <details ref={profileDisclosure} className="directory-create"><summary>{translate(editing === null ? 'Add customer' : 'Edit customer')}</summary><form onSubmit={save}><fieldset disabled={blocked}><legend>{translate('Customer profile details')}</legend>
      <label htmlFor="customer-id">Customer ID</label><input id="customer-id" required maxLength={80} pattern={'[A-Za-z0-9_\\-]+'} readOnly={editing !== null} value={form.id} onChange={e => setForm({ ...form, id: e.target.value })}/>
      <label htmlFor="customer-name">Customer name</label><input id="customer-name" required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/>
      <label htmlFor="customer-phone">{translate('Customer phone (optional)')}</label><input id="customer-phone" type="tel" maxLength={40} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}/>
      <label htmlFor="customer-limit">{translate('Credit limit (₹, blank for no limit)')}</label><input id="customer-limit" inputMode="decimal" disabled={!policy} maxLength={24} value={!policy && editing === null ? '0' : form.limit} onChange={e => setForm({ ...form, limit: e.target.value })}/>
      <label htmlFor="customer-days">{translate('Credit days')}</label><input id="customer-days" inputMode="numeric" disabled={!policy} maxLength={4} value={form.days} onChange={e => setForm({ ...form, days: e.target.value })}/>
      <button type="submit">{translate('Save customer')}</button>{editing !== null ? <button type="button" onClick={() => { setForm(emptyProfile); setEditing(null); if (profileDisclosure.current) profileDisclosure.current.open = false; }}>Cancel customer edit</button> : null}
        </fieldset></form></details> : null}
      </aside>
      <div className="commercial-detail">
    {selected ? <section className="record-detail" aria-labelledby="selected-customer-heading"><header className="record-detail-heading"><div><p className="eyebrow">{translate('Customer profile')}</p><h3 id="selected-customer-heading">{selected.name}</h3><p>{manage ? (selected.phone ?? translate('No phone number added')) : translate('Contact details are restricted')} {manage ? ` · Account reference ${selected.id}` : ''}</p></div>{manage ? <button type="button" className="quiet-button" disabled={blocked} onClick={() => { setForm({ id: selected.id, name: selected.name, phone: selected.phone ?? '', limit: selected.creditLimitPaise === null ? '' : formatPaiseInput(selected.creditLimitPaise, '0'), days: String(selected.creditDays) }); setEditing(selected.revision); if (profileDisclosure.current) { profileDisclosure.current.open = true; queueMicrotask(() => profileDisclosure.current?.querySelector<HTMLInputElement>('input:not([readonly])')?.focus()); } }}>{translate('Edit profile')}</button> : null}</header>
      {manage ? <div className="financial-summary" aria-label={translate('Customer account summary')}><div><span>{translate('Outstanding balance')}</span><strong>{money(selected.balancePaise)}</strong><small>{translate('Amount still owed')}</small></div><div><span>{translate('Available credit')}</span><strong>{selected.availableCreditPaise === null ? translate('No limit') : money(selected.availableCreditPaise)}</strong><small>{selected.creditLimitPaise === null ? translate('No credit limit set') : `${translate('Credit limit')} ${money(selected.creditLimitPaise)}`}</small></div><div><span>{translate('Overdue')}</span><strong>{money(selected.overduePaise)}</strong><small>{translate('Past the agreed due date')}</small></div></div> : <p className="collection-balance">{translate('Outstanding balance')}: <strong>{money(selected.balancePaise)}</strong></p>}
      <fieldset disabled={blocked || review}><legend>{translate('Record customer credit entry')}</legend><label htmlFor="credit-kind">Credit entry type</label><select id="credit-kind" value={kind} onChange={e => setKind(e.target.value as CreditKind)}><option value="repayment">Cash repayment</option>{correct ? <><option value="opening_due">Opening due correction</option><option value="write_off">Write off due</option><option value="reversal">Reverse a credit entry</option></> : null}</select>
        {kind !== 'reversal' ? <><label htmlFor="credit-amount">{translate('Credit entry amount (₹)')}</label><input id="credit-amount" inputMode="decimal" maxLength={24} value={amount} onChange={e => setAmount(e.target.value)}/></> : <><label htmlFor="credit-reverse">Credit entry ID to reverse</label><input id="credit-reverse" maxLength={80} value={reverse} onChange={e => setReverse(e.target.value)}/></>}
        {kind === 'opening_due' ? <><label htmlFor="credit-due">Opening due date</label><input id="credit-due" type="date" value={due} onChange={e => setDue(e.target.value)}/></> : null}
        <label htmlFor="credit-reason">{translate('Credit entry reason')}</label><input id="credit-reason" maxLength={200} value={reason} onChange={e => setReason(e.target.value)}/>
      </fieldset>
      {!pending ? review ? <div role="group" aria-label="Review credit entry" onKeyDown={event => { if (event.key === 'Escape' && !busy && !disabled) { event.preventDefault(); setReview(false); } }}><p>{kind === 'repayment' ? `Receive ₹${amount} in cash from ${selected.name}, then confirm.` : 'This correction changes the credit ledger and retains its history. Confirm only after checking the account and reason.'}</p><button ref={confirmButton} type="button" disabled={busy || disabled} onClick={() => { const r = buildRequest(); if (r) void confirm(r); }}>Confirm credit entry</button><button type="button" disabled={busy || disabled} onClick={() => setReview(false)}>{translate('Cancel credit review')}</button></div> : <button type="button" disabled={blocked} onClick={() => { if (buildRequest()) setReview(true); }}>{translate('Review credit entry')}</button> : null}
      {statement && manage ? <><h4>{translate('Customer transaction history')}</h4><p>Statement snapshot {statement.through} · Closing balance {money(statement.closingBalancePaise)}</p><table><thead><tr><th>Date</th><th>Type / reference</th><th>Change</th><th>Balance</th></tr></thead><tbody>{statement.entries.map(e => <tr key={e.sequence}><td>{new Date(e.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td><td>{e.kind}{e.invoiceId ? <><br/>Invoice {e.invoiceId}</> : null}{e.reverseOf ? <><br/>Reversal reference {e.reverseOf}</> : null}{e.reason ? <><br/>{e.reason}</> : null}</td><td>{money(e.amountPaise)}</td><td>{money(e.runningBalancePaise)}</td></tr>)}</tbody></table>{statement.hasMore ? <button type="button" disabled={busy || disabled} onClick={() => void more()}>Load more customer history</button> : null}<button type="button" disabled={busy || disabled} onClick={() => void preview()}>{translate('Prepare full customer statement')}</button></> : null}
      {correct ? <details className="advanced-workflow"><summary>Advanced account correction</summary><fieldset disabled={blocked}><legend>Link an existing unpaid credit sale</legend><label htmlFor="credit-link-invoice">Existing credit invoice ID</label><input id="credit-link-invoice" maxLength={80} value={invoice} onChange={e => setInvoice(e.target.value)}/><label htmlFor="credit-link-source">Existing source customer ID</label><input id="credit-link-source" maxLength={80} value={source} onChange={e => setSource(e.target.value)}/><label htmlFor="credit-link-reason">Credit link reason</label><input id="credit-link-reason" maxLength={200} value={linkReason} onChange={e => setLinkReason(e.target.value)}/><p>Moves an unrepaid sale to this account and retains the original invoice. Accounts with collections or adjustments need an explicit correction.</p><button type="button" onClick={() => void link()}>Link existing credit sale</button></fieldset></details> : null}
    </section> : <div className="commercial-empty detail-empty"><strong>{translate('Select a customer')}</strong><p>{translate('Choose a name from the directory to review balances, collections and statement history.')}</p></div>}
      </div>
    </div>
    {html ? <><button type="button" disabled={busy || disabled} onClick={() => void print()}>Print customer statement</button><section ref={paper} lang="en-IN" className="customer-statement-print" aria-label="Printable customer statement" dangerouslySetInnerHTML={{ __html: html }}/></> : null}
  </section>;
}
