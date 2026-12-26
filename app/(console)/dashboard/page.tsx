'use client';

import { useLocaleRefresh } from '@/lib/i18n';

import Link from 'next/link';
import { Activity, AlertTriangle, Banknote, CheckCircle2, Coins, PiggyBank, TrendingUp, Wallet, Zap } from 'lucide-react';
import { businessDate } from '@/lib/accounting';
import { StatCard } from '@/components/ui/stat-card';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Message } from '@/components/ui/Message';
import { DualAreaChart } from '@/components/charts/RevenueAreaChart';
import { HBarList } from '@/components/charts/HBarList';
import { formatCurrency, getAlerts } from '@/lib/business-data';
import { expensesByCategory, expenseSeries, revenueSeries } from '@/lib/chart-data';
import { useDukaanStore, useFinancialSnapshot } from '@/lib/store';

export default function DashboardPage() {
  useLocaleRefresh();
  const { state } = useDukaanStore();
  const snapshot = useFinancialSnapshot();
  const alerts = getAlerts(snapshot, state.products);

  const today = businessDate(new Date(), state.profile.timezone);
  const todays = state.transactions.filter((tx) => tx.date === today);
  const salesToday = todays.filter((tx) => tx.type === 'sale');
  const revenueToday = salesToday.reduce((sum, tx) => sum + tx.amount, 0);

  return (
    <div className="p-4 sm:p-6 md:p-8">
      <PageHeader
        eyebrow="Owner Cockpit"
        title="Business reality dashboard"
        actions={<Badge tone={state.demoMode ? 'amber' : 'emerald'} dot>{state.demoMode ? 'Demo data' : 'Real data only'}</Badge>}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard index={0} label="Revenue" value={formatCurrency(snapshot.revenue)} numeric={snapshot.revenue} format={formatCurrency} sensitive icon={Banknote} tone="emerald" />
        <StatCard index={1} label="Gross Profit" value={formatCurrency(snapshot.grossProfit)} numeric={snapshot.grossProfit} format={formatCurrency} sensitive icon={Coins} tone="brand" />
        <StatCard index={2} label="Operating Profit" value={formatCurrency(snapshot.operatingProfit)} numeric={snapshot.operatingProfit} format={formatCurrency} sensitive icon={PiggyBank} tone="violet" />
        <StatCard index={3} label="Cash Position" value={formatCurrency(snapshot.cashBalance)} numeric={snapshot.cashBalance} format={formatCurrency} sensitive icon={Wallet} tone="amber" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Card className="animate-fade-up">
          <div className="mb-4 flex items-center justify-between">
            <CardTitle icon={<Activity size={17} />}>Revenue vs Expenses</CardTitle>
            <div className="flex items-center gap-3 text-xs text-stone-600">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-400" /> Revenue</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-400" /> Expenses</span>
            </div>
          </div>
          <DualAreaChart revenue={revenueSeries(state.transactions)} expenses={expenseSeries(state.transactions)} height={260} />
        </Card>

        <Card className="animate-fade-up">
          <div className="mb-4 flex items-center justify-between">
            <CardTitle icon={<Zap size={17} />}>Expenses by category</CardTitle>
            <Badge tone="red">{formatCurrency(snapshot.operatingExpenses)}</Badge>
          </div>
          <HBarList data={expensesByCategory(state.transactions)} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="animate-fade-up">
          <div className="mb-5 flex items-center justify-between">
            <CardTitle icon={<Activity size={17} />}>What Changed Today?</CardTitle>
            <Badge tone="brand">{todays.length} entries</Badge>
          </div>
          <ul className="space-y-3">
            {salesToday.length > 0 ? (
              <li className="flex items-start gap-3 rounded-2xl border border-emerald-500/15 bg-emerald-500/[0.06] p-3.5 text-sm text-stone-700">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-700" />
                <span>Revenue increased by <strong className="text-emerald-700">{formatCurrency(revenueToday)}</strong> across {salesToday.length} sale(s).</span>
              </li>
            ) : (
              <li className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-sm text-stone-600">
                <Zap size={18} className="mt-0.5 shrink-0 text-brand-400" />
                <span>No sales recorded yet today. <Link href="/sales" className="font-semibold text-brand-600 hover:underline">Record the first one.</Link></span>
              </li>
            )}
            <li className="flex items-start gap-3 rounded-2xl border border-brand-500/20 bg-brand-500/[0.07] p-3.5 text-sm text-stone-700">
              <TrendingUp size={18} className="mt-0.5 shrink-0 text-brand-600" />
              <span>Cash position is <strong className="text-stone-900">{formatCurrency(snapshot.cashBalance)}</strong> and inventory value is <strong className="text-stone-900">{formatCurrency(snapshot.inventoryValue)}</strong>.</span>
            </li>
          </ul>
        </Card>

        <Card className="animate-fade-up">
          <div className="mb-5 flex items-center justify-between">
            <CardTitle icon={<AlertTriangle size={17} />}>Alerts</CardTitle>
            <Badge tone={alerts.length ? 'amber' : 'emerald'} dot>{alerts.length ? `${alerts.length} active` : 'All clear'}</Badge>
          </div>
          <div className="space-y-3">
            {alerts.map((alert) => (
              <Message
                key={alert.type}
                tone={alert.tone === 'red' ? 'error' : alert.tone === 'amber' ? 'warning' : 'info'}
                variant="card"
                className="p-3.5"
              >
                {alert.message}
              </Message>
            ))}
            {alerts.length === 0 ? (
              <Message tone="ok" variant="card" className="p-4">
                <span className="flex items-center gap-3">
                  <CheckCircle2 size={18} className="shrink-0 text-emerald-700" />
                  Nothing needs attention right now.
                </span>
              </Message>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
