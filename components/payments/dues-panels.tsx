'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Card, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field, FieldLabel } from '@/components/ui/Field';
import { Message } from '@/components/ui/Message';
import { Select } from '@/components/ui/Select';
import { TextInput } from '@/components/ui/TextInput';
import { formatCurrency, summarizeFinancials } from '@/lib/business-data';
import type { PaymentMethod } from '@/lib/models/billing';
import { useDukaanStore } from '@/lib/store';
import { useSubmissionLock } from '@/lib/use-submission-lock';

/** Money that customers still owe the business, and the form that records a payment against it. */
export function CollectDuesPanel() {
  const fieldId = useId();
  const { state, actions } = useDukaanStore();
  const outstanding = useMemo(
    () => summarizeFinancials(state.transactions, state.products, state.customers).customerReceivables,
    [state.transactions, state.products, state.customers],
  );
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Exclude<PaymentMethod, 'Credit' | 'Other'>>('Cash');
  const [customer, setCustomer] = useState('');
  const [reference, setReference] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string;
  } | null>(null);
  const { acquire, release, locked: submissionLocked, getOperationId, resetOperationId } = useSubmissionLock();
  useEffect(() => {
    resetOperationId();
    release();
  }, [amount, method, customer, reference, release, resetOperationId]);

  const submit = () => {
    if (!acquire()) return;
    const value = Number(amount);
    const result = actions.collectDue({ amount: value, method,
      customerId: customer || undefined,
      reference,
      operationId: getOperationId(),
    });
    if (result.ok) {
      setMessage({ tone: 'ok', text: `${formatCurrency(value)} collected via ${method}. Dues are now ${formatCurrency(outstanding - value)}.`,
      });
      setAmount('');
      setCustomer('');
    } else {
      release();
      setMessage({
        tone: 'error',
        text: result.error ?? 'Could not record the payment.',
      });
    }
  };

  return (
    <Card className="animate-fade-up mb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <CardTitle>Customer dues</CardTitle>
        <Badge tone={outstanding > 0 ? 'amber' : 'emerald'} dot>
          {outstanding > 0 ? `${formatCurrency(outstanding)} outstanding` : 'Nothing owed'}
        </Badge>
      </div>
      {outstanding > 0 ? (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <Field>
            <FieldLabel htmlFor={`${fieldId}-amount`}>Amount received</FieldLabel>
            <TextInput
              id={`${fieldId}-amount`}
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); release(); }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-method`}>Received via</FieldLabel>
            <Select
              id={`${fieldId}-method`}
              value={method}
              onChange={(e) => { setMethod(e.target.value as typeof method); release(); }}
            >
              <option>Cash</option>
              <option>UPI</option>
              <option>Card</option>
              <option>Bank Transfer</option>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-customer`}>Customer account</FieldLabel>
            <Select id={`${fieldId}-customer`} value={customer} onChange={(e) => { setCustomer(e.target.value); release(); }}>
              <option value="">Unallocated older dues</option>
              {state.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <TextInput
              id={`${fieldId}-reference`}
              aria-label="Payment reference"
              value={reference}
              onChange={(e) => { setReference(e.target.value); release(); }}
              placeholder="Payment reference"
              className="mt-1.5"
            />
          </Field>
          <Button type="button" onClick={submit} disabled={submissionLocked} aria-busy={submissionLocked} className="whitespace-nowrap">
            Record payment
          </Button>
        </div>
      ) : (
        <p className="text-sm text-stone-600">Credit sales and opening balances appear here until they are paid.</p>
      )}
      {message ? <Message tone={message.tone} className="mt-3">{message.text}</Message> : null}
    </Card>
  );
}

/** What the business owes its suppliers (goods received on credit), and the form that pays it down. */
export function PaySupplierPanel() {
  const fieldId = useId();
  const { state, actions } = useDukaanStore();
  const payable = useMemo(
    () => summarizeFinancials(state.transactions, state.products, state.customers).payables,
    [state.transactions, state.products, state.customers],
  );
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Exclude<PaymentMethod, 'Credit' | 'Other'>>('Bank Transfer');
  const [supplier, setSupplier] = useState('');
  const [message, setMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);

  const submit = () => {
    const value = Number(amount);
    const result = actions.paySupplier({ amount: value, method, supplier });
    if (result.ok) {
      setMessage({
        tone: 'ok',
        text: `${formatCurrency(value)} paid via ${method}. Still owed: ${formatCurrency(payable - value)}.`,
      });
      setAmount('');
      setSupplier('');
    } else {
      setMessage({
        tone: 'error',
        text: result.error ?? 'Could not record the payment.',
      });
    }
  };

  return (
    <Card className="animate-fade-up mb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <CardTitle>Owed to suppliers</CardTitle>
        <Badge tone={payable > 0 ? 'amber' : 'emerald'} dot>
          {payable > 0 ? `${formatCurrency(payable)} payable` : 'Nothing owed'}
        </Badge>
      </div>
      {payable > 0 ? (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <Field>
            <FieldLabel htmlFor={`${fieldId}-amount`}>Amount paid</FieldLabel>
            <TextInput
              id={`${fieldId}-amount`}
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-method`}>Paid via</FieldLabel>
            <Select
              id={`${fieldId}-method`}
              value={method}
              onChange={(e) => setMethod(e.target.value as typeof method)}
            >
              <option>Bank Transfer</option>
              <option>Cash</option>
              <option>UPI</option>
              <option>Card</option>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-supplier`}>Supplier (optional)</FieldLabel>
            <TextInput
              id={`${fieldId}-supplier`}
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="Supplier name"
            />
          </Field>
          <Button type="button" onClick={submit} className="whitespace-nowrap">
            Record payment
          </Button>
        </div>
      ) : (
        <p className="text-sm text-stone-600">Deliveries received on credit appear here until they are paid.</p>
      )}
      {message ? <Message tone={message.tone} className="mt-3">{message.text}</Message> : null}
    </Card>
  );
}
