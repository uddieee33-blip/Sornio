'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Banknote, Building2, Check, Copy, Download, Landmark, QrCode, Wallet, X } from 'lucide-react';
import { WorkspaceDialog } from '@/components/ui/WorkspaceDialog';
import { Badge } from '@/components/ui/Badge';
import { Field, FieldLabel } from '@/components/ui/Field';
import { TextInput } from '@/components/ui/TextInput';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Message } from '@/components/ui/Message';
import { useSubmissionLock } from '@/lib/use-submission-lock';
import type { PaymentMethod } from '@/lib/models/billing';
import { buildUpiDeepLink, isValidUpiId, maskAccountNumber, paymentReference, upiAccentColor } from '@/lib/upi';
import { useDukaanStore, type Customer } from '@/lib/store';
import { customerBalance } from '@/lib/accounting';
import { useI18n } from '@/lib/i18n';

export function CustomerDetailModal({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { locale } = useI18n();
  const { state, actions } = useDukaanStore();
  const outstanding = customerBalance(state.customers.find((row) => row.id === customer.id) ?? customer, state.transactions);
  const [amount, setAmount] = useState('');
  const [collectionAmount, setCollectionAmount] = useState('');
  const [collectionMethod, setCollectionMethod] = useState<PaymentMethod>('Cash');
  const [collectionMessage, setCollectionMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const { acquire, release, locked: collectionLocked, getOperationId, resetOperationId } = useSubmissionLock();
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement>(null);

  const upiId = state.profile.upiId || state.profile.bank?.upiId;
  const hasUpi = isValidUpiId(upiId);
  const accent = upiAccentColor(upiId);
  const amountValue = Number(amount || 0);
  const history = useMemo(
    () => state.transactions.filter((transaction) => transaction.customerId === customer.id).slice(-12).reverse(),
    [state.transactions, customer.id],
  );

  useEffect(() => {
    resetOperationId();
    if (!collectionAmount) release();
  }, [collectionAmount, collectionMethod, customer.id, release, resetOperationId]);

  const collectDue = () => {
    if (!acquire()) return;
    const result = actions.collectDue({
      amount: Number(collectionAmount),
      method: collectionMethod,
      customerId: customer.id,
      operationId: getOperationId(),
    });
    if (result.ok) {
      setCollectionAmount('');
      setCollectionMessage({ tone: 'ok', text: 'Payment recorded separately' });
    } else {
      release();
      setCollectionMessage({ tone: 'error', text: result.error ?? 'Could not record the payment.' });
    }
  };

  const deepLink = useMemo(() => {
    if (!hasUpi || !upiId) return '';
    return buildUpiDeepLink({
      payeeVpa: upiId,
      payeeName: state.profile.bank?.accountHolder || state.profile.name,
      amount: amountValue > 0 ? amountValue : undefined,
      note: `Payment from ${customer.name}`,
      transactionRef: paymentReference(customer.id),
    });
  }, [hasUpi, upiId, customer, amountValue, state.profile]);

  const handleCopy = async () => {
    if (!deepLink) return;
    try {
      await navigator.clipboard.writeText(deepLink);
    } catch {
      const helper = document.createElement('textarea');
      helper.value = deepLink;
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      helper.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const canvas = qrWrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${customer.name.toLowerCase().replace(/\s+/g, '-')}-upi-qr.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <WorkspaceDialog label={customer.name} onClose={onClose}>
      <div
        className="workspace-dialog-panel relative w-full max-w-2xl overflow-hidden rounded-t-3xl border border-stone-200 bg-panel shadow-2xl animate-fade-up sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
          style={{
            background: `linear-gradient(90deg, ${accent}, transparent 70%)`,
          }}
        />
        <button
          onClick={onClose}
          className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-stone-600 transition hover:bg-stone-200 hover:text-stone-900"
          aria-label="Close"
        >
          <X size={17} />
        </button>

        <div className="grid gap-0 md:grid-cols-[1.05fr_0.95fr]">
          {/* Left: QR + payment request */}
          <div className="border-b border-stone-200 p-6 md:border-b-0 md:border-r">
            <div
              className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em]"
              style={{ color: accent }}
            >
              <QrCode size={14} /> Customer payment QR
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold text-stone-900">{customer.name}</h2>
            <p className="mt-1 text-sm text-stone-600">
              Scan in any UPI app to pay your business.
            </p>

            {hasUpi ? (
              <>
                <div
                  ref={qrWrapRef}
                  className="mx-auto mt-6 w-fit rounded-2xl bg-white p-4"
                  style={{ boxShadow: `0 0 60px -12px ${accent}66` }}
                >
                  <QRCodeCanvas
                    value={deepLink}
                    size={480}
                    level="M"
                    fgColor="#0B0D12"
                    bgColor="#ffffff"
                    style={{ width: 200, height: 200 }}
                  />
                </div>
                <p className="mt-3 text-center text-xs font-semibold tracking-wide text-stone-600">{upiId}</p>

                <Field className="mt-5">
                  <FieldLabel htmlFor="customer-request-amount">Request an amount (optional)</FieldLabel>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-stone-600" aria-hidden="true">
                      ₹
                    </span>
                    <TextInput
                      id="customer-request-amount"
                      type="number"
                      min={0}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0 — payer chooses"
                      className="pl-8"
                    />
                  </div>
                  {amountValue > 0 ? (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <Banknote size={13} /> QR now requests{' '}
                      {amountValue.toLocaleString(locale, {
                        style: 'currency',
                        currency: 'INR',
                      })}
                    </p>
                  ) : null}
                </Field>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    onClick={handleCopy}
                    className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm font-semibold text-stone-800 transition hover:border-brand-400/40 hover:bg-stone-100"
                  >
                    {copied ? <Check size={15} className="text-emerald-700" /> : <Copy size={15} />}{' '}
                    {copied ? 'Copied' : 'Copy UPI link'}
                  </button>
                  <button
                    onClick={handleDownload}
                    className="flex items-center justify-center gap-2 rounded-xl bg-brand-gradient px-3 py-2.5 text-sm font-semibold text-white shadow-glow-sm transition hover:brightness-110"
                  >
                    <Download size={15} /> Download QR
                  </button>
                </div>
              </>
            ) : (
              <div className="mt-6 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-6 text-center">
                <Wallet size={26} className="mx-auto text-stone-600" />
                <p className="mt-3 text-sm font-semibold text-stone-700">No UPI ID on file</p>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
                  Add your business UPI ID in Settings to collect payments.
                </p>
              </div>
            )}
          </div>

          {/* Right: details */}
          <div className="p-6">
            <div className="space-y-5">
              <section>
                <h3 className="text-[11px] font-bold uppercase tracking-[0.18em] text-stone-600">Contact</h3>
                <div className="mt-3 space-y-2.5 text-sm">
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">Phone</span>
                    <span className="text-right font-medium text-stone-800">{customer.phone ?? '—'}</span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">Email</span>
                    <span className="text-right font-medium text-stone-800">{customer.email ?? '—'}</span>
                  </p>
                  {customer.details ? (
                    <p className="flex justify-between gap-3">
                      <span className="text-stone-600">Details</span>
                      <span className="max-w-[60%] text-right font-medium text-stone-800">{customer.details}</span>
                    </p>
                  ) : null}
                </div>
              </section>

              <section>
                <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-stone-600">
                  <Landmark size={13} /> Bank details
                </h3>
                <div className="mt-3 space-y-2.5 text-sm">
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">UPI ID</span>
                    <span className="text-right font-semibold">
                      {customer.bank?.upiId ?? '—'}
                    </span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">Bank</span>
                    <span className="text-right font-medium text-stone-800">{customer.bank?.bankName ?? '—'}</span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">Account</span>
                    <span className="text-right font-medium text-stone-800 tabular-nums">
                      {maskAccountNumber(customer.bank?.accountNumber) || '—'}
                    </span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">IFSC</span>
                    <span className="text-right font-medium text-stone-800 tabular-nums">
                      {customer.bank?.ifsc ?? '—'}
                    </span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-stone-600">Holder</span>
                    <span className="text-right font-medium text-stone-800">
                      {customer.bank?.accountHolder ?? customer.name}
                    </span>
                  </p>
                </div>
              </section>

              <section className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-stone-600">
                    <Building2 size={15} /> Outstanding balance
                  </span>
                  <Badge tone={outstanding > 0 ? 'amber' : 'emerald'} dot>
                    {outstanding > 0
                      ? `${outstanding.toLocaleString(locale, { style: 'currency', currency: 'INR' })} due`
                      : 'Settled'}
                  </Badge>
                </div>
                {outstanding > 0 && hasUpi ? (
                  <button
                    onClick={() => setAmount(String(outstanding))}
                    className="mt-3 w-full rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/20"
                  >
                    Request the full due amount via QR
                  </button>
                ) : null}
              </section>

              {outstanding > 0 ? (
                <section className="rounded-2xl border border-stone-200 bg-white p-4" aria-label="Collect payment">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.18em] text-stone-600">Collect payment</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="customer-collection-amount">Amount received</FieldLabel>
                      <TextInput
                        id="customer-collection-amount"
                        type="number"
                        min="0.01"
                        max={outstanding}
                        step="0.01"
                        value={collectionAmount}
                        onChange={(event) => { setCollectionAmount(event.target.value); setCollectionMessage(null); release(); }}
                        placeholder={String(outstanding)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="customer-collection-method">Received via</FieldLabel>
                      <Select
                        id="customer-collection-method"
                        value={collectionMethod}
                        onChange={(event) => { setCollectionMethod(event.target.value as PaymentMethod); release(); }}
                      >
                        {(['Cash', 'UPI', 'Card', 'Bank Transfer'] as PaymentMethod[]).map((method) => <option key={method}>{method}</option>)}
                      </Select>
                    </Field>
                  </div>
                  {collectionMessage ? <Message tone={collectionMessage.tone} className="mt-3">{collectionMessage.text}</Message> : null}
                  <Button
                    className="mt-3 w-full"
                    disabled={collectionLocked || !Number.isFinite(Number(collectionAmount)) || Number(collectionAmount) <= 0}
                    aria-busy={collectionLocked}
                    onClick={collectDue}
                  >
                    Record payment
                  </Button>
                </section>
              ) : null}

              <section aria-label="Audit history">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.18em] text-stone-600">Audit history</h3>
                {history.length ? (
                  <ol className="mt-3 space-y-2">
                    {history.map((transaction) => (
                      <li key={transaction.id} className="rounded-xl bg-stone-50 p-3 text-xs ring-1 ring-inset ring-stone-200">
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-medium text-stone-800">{transaction.description}</span>
                          <span className={`shrink-0 font-bold tabular-nums ${transaction.direction === 'in' ? 'text-emerald-700' : 'text-stone-700'}`}>
                            {transaction.direction === 'in' ? '+' : '−'}₹{transaction.amount.toLocaleString(locale)}
                          </span>
                        </div>
                        <p className="mt-1 text-stone-600">{transaction.date} · {transaction.account}</p>
                        {transaction.operationId ? <p className="mt-1 break-all font-mono text-[10px] text-stone-500">{transaction.operationId}</p> : null}
                      </li>
                    ))}
                  </ol>
                ) : <p className="mt-3 text-sm text-stone-600">No sales recorded yet.</p>}
              </section>
            </div>
          </div>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
