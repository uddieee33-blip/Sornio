'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FilePlus2, Plus, Trash2 } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field, FieldLabel } from '@/components/ui/Field';
import { Message } from '@/components/ui/Message';
import { Select } from '@/components/ui/Select';
import { TextInput } from '@/components/ui/TextInput';
import { calculateInvoice, formatInvoiceAmount, type InvoiceLine } from '@/lib/invoices';
import { useDukaanStore } from '@/lib/store';
import { useSubmissionLock } from '@/lib/use-submission-lock';
import type { PaymentMethod } from '@/lib/models/billing';
import styles from './invoice-composer.module.css';

const METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Card', 'Bank Transfer'];
const emptyLine: InvoiceLine = { name: '', category: 'General', quantity: 1, unitPrice: 0 };
type DraftLine = InvoiceLine & { key: number };

export function InvoiceComposer({ onCreated }: { onCreated: (invoiceId: string, customerName: string) => void }) {
  const { state, actions, hydrated } = useDukaanStore();
  const products = state.products.filter(product => product.status === 'Active');
  const id = useId();
  const nextKey = useRef(2);
  const invoiceOperation = useRef<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // Once a cashier adds a line, start at its product picker, not back at the
  // Add line button. It saves traversing every existing bill item with Tab.
  const pendingLineFocus = useRef<number | null>(null);
  const [form, setForm] = useState({ customerId: '', customerName: '', customerPhone: '', method: 'Cash' as PaymentMethod, taxRate: '0' });
  const [lines, setLines] = useState<DraftLine[]>([{ ...emptyLine, key: 1 }]);
  const [error, setError] = useState<string | null>(null);
  const { acquire, release, locked: submissionLocked } = useSubmissionLock();
  const totals = calculateInvoice(lines, Number(form.taxRate));

  useEffect(() => {
    const key = pendingLineFocus.current;
    if (key === null) return;
    const picker = document.getElementById(`${id}-product-${key}`);
    if (picker instanceof HTMLSelectElement) {
      pendingLineFocus.current = null;
      picker.focus();
    }
  }, [id, lines]);

  // A changed bill is a new command. A failed submission keeps its ID only
  // while the draft is unchanged, so an exact retry can replay it.
  useEffect(() => {
    invoiceOperation.current = null;
    release();
  }, [form, lines, release]);

  const updateLine = (key: number, patch: Partial<InvoiceLine>) => {
    release();
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
    setError(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hydrated || !acquire()) return;
    if (!invoiceOperation.current) invoiceOperation.current = `invoice-${crypto.randomUUID()}`;
    const result = actions.createInvoice({ ...form, lines, taxRate: Number(form.taxRate), operationId: invoiceOperation.current });
    if (!result.ok || !result.invoiceId) {
      release();
      setError(result.error ?? 'Could not create invoice.');
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    const customer = form.customerName.trim() || 'Walk-in customer';
    invoiceOperation.current = null;
    setForm({ customerId: '', customerName: '', customerPhone: '', method: 'Cash', taxRate: '0' });
    setLines([{ ...emptyLine, key: nextKey.current++ }]);
    setError(null);
    onCreated(result.invoiceId, customer);
  };

  return (
    <section id="new-invoice" className={`${styles.editor} scroll-mt-24`} aria-labelledby={`${id}-title`}>
      <form onSubmit={submit} className={styles.layout}>
        <Card className={styles.items}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div id={`${id}-title`}><CardTitle icon={<FilePlus2 size={17} />}>Bill details</CardTitle></div>
            <Button type="button" variant="secondary" onClick={() => {
              release();
              const key = nextKey.current++;
              pendingLineFocus.current = key;
              setLines((current) => [...current, { ...emptyLine, key }]);
              setError(null);
            }}><Plus size={15} /> Add line</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={`${id}-customer-account`}>Customer account</FieldLabel>
              <Select id={`${id}-customer-account`} value={form.customerId} onChange={(e) => {
                release();
                const customer = state.customers.find((item) => item.id === e.target.value);
                setForm({ ...form, customerId: e.target.value, customerName: customer?.name ?? '', customerPhone: customer?.phone ?? '' });
                setError(null);
              }}>
                <option value="">Walk-in customer</option>
                {state.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` — ${customer.phone}` : ''}</option>)}
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-customer-name`}>Customer (optional)</FieldLabel>
              <TextInput id={`${id}-customer-name`} value={form.customerName} onChange={(e) => { release(); setForm({ ...form, customerId: '', customerName: e.target.value }); }} placeholder="Walk-in customer" autoComplete="off" />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-customer-phone`}>Phone (optional)</FieldLabel>
              <TextInput id={`${id}-customer-phone`} type="tel" inputMode="tel" value={form.customerPhone} onChange={(e) => { release(); setForm({ ...form, customerId: '', customerPhone: e.target.value }); }} placeholder="Customer phone" autoComplete="off" />
            </Field>
          </div>

          <div className="mt-5 space-y-3">
            {lines.map((line, index) => (
              <fieldset key={line.key} className={`${styles.line} min-w-0 rounded-xl border border-stone-200 p-3.5`}>
                <legend className="px-1 text-xs font-medium text-stone-600">Item {index + 1}</legend>
                <Field className="mb-3">
                  <FieldLabel htmlFor={`${id}-product-${line.key}`}>Choose an item</FieldLabel>
                  <Select id={`${id}-product-${line.key}`} value={line.productId ?? ''} onChange={event => {
                    const product = products.find(item => item.id === event.target.value);
                    updateLine(line.key, product ? { productId: product.id, name: product.name, category: product.category, unitPrice: product.sellingPrice } : { ...emptyLine, productId: undefined, quantity: line.quantity });
                  }}>
                    <option value="">Custom item or service</option>
                    {products.map(product => <option key={product.id} value={product.id}>{product.name}{product.itemType === 'product' ? ` — ${product.stock} in stock` : ' — service'}</option>)}
                  </Select>
                </Field>
                {line.productId && !products.some(product => product.id === line.productId) ? <p className="mb-3 text-xs text-red-700">This item is no longer available. Choose another item.</p> : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor={`${id}-item-name-${line.key}`}>Item name</FieldLabel>
                    <TextInput id={`${id}-item-name-${line.key}`} required readOnly={Boolean(line.productId)} value={line.name} onChange={(e) => updateLine(line.key, { name: e.target.value })} placeholder="Item or service" />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-quantity-${line.key}`}>Quantity</FieldLabel>
                    <TextInput id={`${id}-quantity-${line.key}`} required type="number" inputMode="decimal" min="0.001" step="any" value={line.quantity} onChange={(e) => updateLine(line.key, { quantity: Number(e.target.value) })} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-price-${line.key}`}>Price per item (₹)</FieldLabel>
                    <TextInput id={`${id}-price-${line.key}`} required type="number" inputMode="decimal" min="0" step="0.01" value={line.unitPrice} onChange={(e) => updateLine(line.key, { unitPrice: Number(e.target.value) })} />
                  </Field>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <details className="min-w-0 flex-1">
                    <summary className="w-fit cursor-pointer rounded-md py-2 text-xs font-medium text-stone-600">Category (optional)</summary>
                    <Field>
                      <FieldLabel htmlFor={`${id}-category-${line.key}`}>Category</FieldLabel>
                      <TextInput id={`${id}-category-${line.key}`} value={line.category} onChange={(e) => updateLine(line.key, { category: e.target.value })} />
                    </Field>
                  </details>
                  <Button type="button" variant="ghost" disabled={lines.length === 1} aria-label={`Remove item ${index + 1}`} onClick={() => {
                    release();
                    setLines((current) => current.filter((item) => item.key !== line.key));
                    setError(null);
                  }}><Trash2 size={15} /><span>Remove</span></Button>
                </div>
              </fieldset>
            ))}
          </div>
        </Card>
        <Card className={styles.summary}>
          <div className={styles.summaryHeading}><CardTitle>Total</CardTitle></div>
          <div className={`${styles.paymentFields} grid gap-3 sm:grid-cols-2`}>
            <Field>
              <FieldLabel htmlFor={`${id}-method`}>Expected payment method</FieldLabel>
              <Select id={`${id}-method`} value={form.method} onChange={(e) => { release(); setForm({ ...form, method: e.target.value as PaymentMethod }); }}>
                {METHODS.map((method) => <option key={method}>{method}</option>)}
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-tax-rate`}>Tax rate (%)</FieldLabel>
              <TextInput id={`${id}-tax-rate`} required type="number" inputMode="decimal" min="0" max="100" step="0.01" value={form.taxRate} onChange={(e) => { release(); setForm({ ...form, taxRate: e.target.value }); setError(null); }} />
            </Field>
          </div>

          <div className={`${styles.totals} mt-5 rounded-xl bg-stone-50 p-4 ring-1 ring-inset ring-stone-200`} aria-live="polite" aria-atomic="true">
            {totals.ok ? (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-3 text-stone-600"><dt>Subtotal</dt><dd className="tabular-nums">{formatInvoiceAmount(totals.subtotal)}</dd></div>
                <div className="flex justify-between gap-3 text-stone-600"><dt>Tax</dt><dd className="tabular-nums">{formatInvoiceAmount(totals.tax)}</dd></div>
                <div className="flex justify-between gap-3 border-t border-stone-200 pt-2 font-bold text-stone-900"><dt>Total</dt><dd className="tabular-nums">{formatInvoiceAmount(totals.total)}</dd></div>
              </dl>
            ) : <p className="text-sm text-stone-600">Add the item details to see the bill total.</p>}
          </div>
          {error ? (
            <div ref={errorRef} tabIndex={-1} className="mt-4">
              <Message tone="error">{error}</Message>
            </div>
          ) : null}
          <p className="mt-4 text-xs leading-relaxed text-stone-600">This saves an unpaid bill. Catalogue items update stock when you save; custom items do not change stock. Confirm payment after the money arrives.</p>
          <Button type="submit" disabled={!hydrated || submissionLocked} aria-busy={submissionLocked} className="mt-4 w-full"><FilePlus2 size={16} /> Save bill</Button>
        </Card>
      </form>
    </section>
  );
}
