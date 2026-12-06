import type { CheckoutRequest, RetailRequest } from './retail-types';
export type Product = { id: string; name: string; sku: string; unit: string; unitPricePaise: number; stockMilli: number; revision: number };
export type Invoice = {
  id: string; invoiceNumber?: string; businessId?: string; businessName?: string; createdAt: string;
  lines: { productId: string; name: string; unit: string; quantityMilli: number; unitPricePaise: number; totalPaise: number }[];
  subtotalPaise: number; taxPaise: number; totalPaise: number; taxBasisPoints: number;
  tender: 'cash' | 'credit' | 'retail'; customerId: string | null;
};
export type CashierState = {
  gstEnabled?: boolean;
  pricingMode?: 'inclusive' | 'exclusive';
  activeHeldBill?: import('./held-bills').ResumedBill | null;
  products: Product[];
  checkout: { request: CheckoutRequest; invoice: Invoice | null; retailRequest?: RetailRequest } | null;
  reportsAllowed: boolean;
  canApproveDiscounts: boolean;
  balances: { cashPaise: string; creditPaise: string };
};
import { formatPaiseDisplay, formatQuantityDisplay } from './i18n/format.ts';

/** Display only; the active locale changes glyphs/grouping, never the value. */
export const quantity = (milli: number) => formatQuantityDisplay(milli);
/**
 * Editable-input seed: ALWAYS Latin ASCII digits, identical to the original
 * en-IN representation, in every language. parseFixedDecimal (and the native
 * Rust parser) accept only ASCII digits, so localized display must never be
 * fed back into an input that will be parsed.
 */
export const quantityInput = (milli: number) => (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3, useGrouping: false });
/** Formatting only: never convert a cumulative native balance to a JS number. */
export function money(paise: number | string) {
  const exact = BigInt(paise);
  return formatPaiseDisplay(exact.toString());
}
export function formatPaiseInput(paise: number | string, zeroText = ''): string {
  const value = BigInt(paise);
  if (value < 0n) return '';
  if (value === 0n) return zeroText;
  const rupees = value / 100n, remainder = value % 100n;
  return remainder === 0n ? String(rupees) : `${rupees}.${String(remainder).padStart(2, '0')}`;
}
