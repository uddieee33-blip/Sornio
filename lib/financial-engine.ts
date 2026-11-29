/**
 * Compatibility shim — kept for the exported `FinancialTransaction` type only.
 *
 * The authoritative financial-summary implementation is `lib/business-data.ts`
 * (`summarizeFinancials`): net revenue (refunds reduce revenue), honest COGS
 * from stock adjustments, unclamped (negative) profits, and inventory value at
 * cost taken from the catalogue — never from fabricated ratios.
 *
 * This module previously exported a summarizer that invented a 0.42 cost ratio
 * (`grossProfit = revenue * 0.58`), clamped every profit figure to zero (hiding
 * trading losses), and returned hardcoded `customerReceivables: 18000` and
 * `payables: 12000` presented as live ledger figures. No route, component,
 * store or desktop caller imports it (verified by exhaustive grep + `tsc`).
 * The fabricated maths is removed; callers, if any ever appear, get correct
 * arithmetic or an explicit build error — never a plausible-looking fake.
 */
import { getActiveFormattingLocale } from './locale';

export type FinancialTransaction = {
  type: 'sale' | 'expense' | 'payment' | 'stock_adjustment' | 'opening';
  category: string;
  amount: number;
  direction: 'in' | 'out';
  account: 'cash' | 'bank' | 'upi' | 'card' | 'revenue' | 'expense' | 'inventory' | 'receivables';
};

/**
 * @deprecated Use `summarizeFinancials` from `@/lib/business-data`.
 * Correct arithmetic retained for legacy external consumers only:
 * COGS comes from stock_adjustment outflows; profits may be negative;
 * no clamping; no fabricated receivables/payables.
 */
export function summarizeFinancials(transactions: FinancialTransaction[]) {
  const revenue = transactions
    .filter((item) => item.type === 'sale' && item.direction === 'in')
    .reduce((sum, item) => sum + item.amount, 0);

  const operatingExpenses = transactions
    .filter((item) => item.type === 'expense' && item.direction === 'out')
    .reduce((sum, item) => sum + item.amount, 0);

  const cogs = transactions
    .filter((item) => item.type === 'stock_adjustment' && item.direction === 'out')
    .reduce((sum, item) => sum + item.amount, 0);

  // A loss is a real figure: never clamped to zero.
  const grossProfit = revenue - cogs;
  const operatingProfit = grossProfit - operatingExpenses;
  const netProfit = operatingProfit;

  const cashIn = transactions
    .filter((item) => item.direction === 'in' && ['cash', 'upi', 'bank', 'card'].includes(item.account))
    .reduce((sum, item) => sum + item.amount, 0);
  const cashOut = transactions
    .filter((item) => item.direction === 'out' && ['cash', 'bank', 'upi', 'card'].includes(item.account))
    .reduce((sum, item) => sum + item.amount, 0);

  const cashBalance = cashIn - cashOut;

  return {
    revenue,
    grossProfit,
    operatingExpenses,
    grossMargin: revenue ? (grossProfit / revenue) * 100 : 0,
    operatingProfit,
    netProfit,
    cashBalance,
    cashIn,
    cashOut,
    netCashFlow: cashIn - cashOut,
    /** COGS proxy from stock_adjustment outflows; shelf value at cost lives in business-data. */
    inventoryValue: cogs,
  };
}

export function formatCurrency(value: number, locale = getActiveFormattingLocale()) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}
