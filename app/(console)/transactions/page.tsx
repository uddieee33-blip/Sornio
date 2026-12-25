'use client';

import { useLocaleRefresh } from '@/lib/i18n';

import { useState } from 'react';
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, Layers, Package, Receipt, Wallet } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Select } from '@/components/ui/Select';
import { formatCurrency } from '@/lib/business-data';
import { useDukaanStore } from '@/lib/store';
import { usePortal } from '@/lib/portals/portal-provider';

/**
 * Filter tabs are built from the console this business runs: a plans tab only
 * exists where plans exist, and a stock tab only where stock does.
 */
const BASE_FILTERS = ['all', 'sales', 'payments', 'expenses'] as const;
type FilterId = (typeof BASE_FILTERS)[number] | 'memberships' | 'adjustments';

const filterLabels: Record<FilterId, string> = {
  all: 'Everything',
  sales: 'Sales',
  payments: 'Payments',
  expenses: 'Expenses',
  memberships: 'Memberships',
  adjustments: 'Stock',
};

const typeMeta: Record<string, { label: string; tone: BadgeTone }> = {
  sale: { label: 'Sale', tone: 'emerald' },
  payment: { label: 'Payment', tone: 'brand' },
  expense: { label: 'Expense', tone: 'red' },
  membership_revenue: { label: 'Plan', tone: 'violet' },
  membership_payment: { label: 'Plan paid', tone: 'sky' },
  stock_adjustment: { label: 'Stock', tone: 'slate' },
  transfer: { label: 'Transfer', tone: 'amber' },
};

const accountLabels: Record<string, string> = { cash: 'Cash', bank: 'Bank', revenue: 'Revenue', inventory: 'Inventory', accounts_receivable: 'Receivables', accounts_payable: 'Payables' };

export default function TransactionsPage() {
  useLocaleRefresh();
  const { state } = useDukaanStore();
  const { allows } = usePortal();
  const [filter, setFilter] = useState<FilterId>('all');
  const [account, setAccount] = useState('all');
  const [limit, setLimit] = useState(25);

  // Only offer the tabs this console has records for.
  const filters: FilterId[] = [
    ...BASE_FILTERS,
    ...(allows('/memberships') ? (['memberships'] as const) : []),
    ...(allows('/inventory') ? (['adjustments'] as const) : []),
  ];

  const sorted = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const visible = sorted.filter((tx) => {
    if (filter === 'sales' && tx.type !== 'sale') return false;
    if (filter === 'payments' && tx.type !== 'payment') return false;
    if (filter === 'expenses' && tx.type !== 'expense') return false;
    if (filter === 'memberships' && !tx.type.startsWith('membership')) return false;
    if (filter === 'adjustments' && tx.type !== 'stock_adjustment') return false;
    if (account !== 'all' && tx.account !== account) return false;
    return true;
  });

  const transactionColumns: DataTableColumn<(typeof visible)[number]>[] = [
    {
      header: <>Date</>,
      cell: (tx) => <span className="whitespace-nowrap text-stone-600 tabular-nums">{tx.date}</span>,
    },
    {
      header: <>Description</>,
      cell: (tx) => (
        <div className="flex items-center gap-2.5">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tx.direction === 'in' ? 'bg-emerald-500/10 text-emerald-700' : 'bg-red-500/10 text-red-700'}`}>
            {tx.type === 'payment' ? <Wallet size={13} /> : tx.type === 'sale' ? <Receipt size={13} /> : tx.type.startsWith('membership') ? <Layers size={13} /> : tx.type === 'transfer' ? <ArrowLeftRight size={13} /> : <Package size={13} />}
          </span>
          <span className="max-w-[280px] truncate font-medium text-stone-700">{tx.description}</span>
        </div>
      ),
    },
    {
      header: <>Type</>,
      cell: (tx) => {
        const meta = typeMeta[tx.type] ?? { label: tx.type, tone: 'slate' as BadgeTone };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      header: <>Account</>,
      cell: (tx) => <span className="text-stone-600">{accountLabels[tx.account] ?? tx.account}</span>,
    },
    {
      header: <>Amount</>,
      align: 'right',
      cell: (tx) => (
        <span className={`whitespace-nowrap font-semibold tabular-nums ${tx.direction === 'in' ? 'text-emerald-700' : 'text-red-700'}`}>
          {tx.direction === 'in' ? '+' : '−'}{formatCurrency(tx.amount)}
        </span>
      ),
    },
  ];

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <PageHeader
        eyebrow="Ledger"
        title="Transactions"
        subtitle={`${state.transactions.length} entries across ${new Set(state.transactions.map((tx) => tx.account)).size} accounts`}
        actions={<Badge tone="brand" dot>Live ledger</Badge>}
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 animate-fade-up">
        {filters.map((item) => (
          <button
            key={item}
            onClick={() => { setFilter(item); setLimit(25); }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${filter === item ? 'bg-brand-500/15 text-brand-600 ring-brand-400/30' : 'text-stone-600 ring-stone-200 hover:bg-stone-50 hover:text-stone-700'}`}
          >
            {filterLabels[item]}
          </button>
        ))}
        <div className="ml-auto w-full sm:w-48">
          <Select
            aria-label="Account"
            value={account}
            onChange={(e) => { setAccount(e.target.value); setLimit(25); }}
          >
            <option value="all">All accounts</option>
            {Object.entries(accountLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </div>
      </div>

      <Card className="animate-fade-up overflow-hidden">
        <DataTable
          caption={<>Transactions</>}
          columns={transactionColumns}
          rows={visible.slice(0, limit)}
          rowKey={(tx) => tx.id}
          rowClassName={() => 'transition hover:bg-stone-50'}
        />
        {visible.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-600">No transactions match the current filter.</div>
        ) : null}
      </Card>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-stone-600">
        <span className="flex items-center gap-1.5"><ArrowUpRight size={13} className="text-emerald-700" /> money in</span>
        <span className="flex items-center gap-1.5"><ArrowDownRight size={13} className="text-red-700" /> money out</span>
        <span>Showing {Math.min(visible.length, limit)} of {visible.length}</span>
        {visible.length > limit ? <Button variant="secondary" onClick={() => setLimit(visible.length)} className="ml-auto min-h-9 px-3 py-1.5 text-xs">View all</Button> : null}
      </div>
    </div>
  );
}
