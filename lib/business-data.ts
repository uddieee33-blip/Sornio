import { getActiveFormattingLocale } from './locale';
import { stockValueAtCost } from './inventory';

export type Product = {
  id: string;
  name: string;
  category: string;
  itemType: 'product' | 'service';
  sellingPrice: number;
  cost: number;
  stock: number;
  reorderLevel: number;
  status: 'Active' | 'Inactive';
  supplier?: string;
  description?: string;
  /** GST / tax rate in percent, if applicable */
  taxRate?: number;
  /** SKU / item code (optional) */
  sku?: string;
  /** Unit of measure, e.g. pcs, kg, hour */
  unit?: string;
  /**
   * The printed retail barcode — EAN-13, EAN-8, UPC-A or the ITF-14 case code
   * on a carton — or a supplier's own Code 128 reference. This is the code the
   * scanner at the counter reads (see `lib/scanning`).
   */
  barcode?: string;
  /**
   * The shop's own scannable code, for everything that will never carry a
   * manufacturer barcode: loose grain, house brands, stitched stock, spare
   * parts. Minted by DukaanOS with a check digit, printed as Code 128.
   */
  internalCode?: string;
  /**
   * How this item is read when there is nothing to scan:
   * `weight` — the counter scale prints the weight onto an in-store label;
   * `price`  — the scale prints the amount instead;
   * `none`   — a plain packet or piece.
   */
  looseMode?: 'none' | 'weight' | 'price';
  /** For loose items: the shop's short counter number used on weigh-scale labels. */
  scaleNumber?: number;
};

/** A sold line item recorded on the sale transaction for full traceability. */
export type SaleItemRef = { productId: string; name: string; quantity: number; rate: number; cost: number;
};
/** Immutable input snapshot used to distinguish an exact retry from a reused ID. */
export type SaleLineSnapshot = {
  productId?: string;
  name?: string;
  category?: string;
  quantity: number;
  rate: number;
};

export type Transaction = {
  id: string;
  type: 'sale' | 'expense' | 'payment' | 'stock_adjustment' | 'refund' | 'transfer';
  description: string;
  amount: number;
  direction: 'in' | 'out';
  account: 'cash' | 'bank' | 'upi' | 'card' | 'receivables' | 'payables' | 'revenue' | 'expense' | 'inventory' | 'tax';
  customerId?: string;
  invoiceId?: string;
  operationId?: string;
  supplierId?: string;
  paymentReference?: string;
  paymentMethod?: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit' | 'Other';
  date: string;
  /** Present on sale transactions: the exact items sold (product profitability + history). */
  items?: SaleItemRef[];
  /** Full input lines, including custom lines, for durable operation replay. */
  sourceLines?: SaleLineSnapshot[];
};

// Empty business starts at zero
export const emptyTransactions: Transaction[] = [];

export const demoProducts: Product[] = [
  { id: 'p1', name: 'Organic Soap', category: 'Personal Care', itemType: 'product', sellingPrice: 280, cost: 130, stock: 18, reorderLevel: 8, status: 'Active', supplier: 'Urban Goods Co.', sku: 'SOAP-001', unit: 'pcs', barcode: '8901234567890',
  },
  { id: 'p2', name: 'Signature Tea', category: 'Food', itemType: 'product', sellingPrice: 120, cost: 56, stock: 32, reorderLevel: 10, status: 'Active', supplier: 'Fresh Harvest', sku: 'TEA-500', unit: 'pcs', barcode: '8902345678901',
  },
  { id: 'p3', name: 'Web Design Package', category: 'Services', itemType: 'service', sellingPrice: 15000, cost: 6500, stock: 0, reorderLevel: 0, status: 'Active', supplier: 'Creative Studio',
  },
  { id: 'p4', name: 'Bamboo Mug', category: 'Home', itemType: 'product', sellingPrice: 499, cost: 260, stock: 12, reorderLevel: 15, status: 'Inactive', supplier: 'Daily Needs Supply', sku: 'MUG-01', unit: 'pcs', barcode: '8903456789012',
  },
  // A loose item, so the demo shows the other half of scanning: no barcode on
  // the sack, a DukaanOS internal code on the scale label, weight carried in
  // the code itself.
  { id: 'p5', name: 'Loose Almonds', category: 'Dry Fruit', itemType: 'product', sellingPrice: 900, cost: 640, stock: 12, reorderLevel: 4, status: 'Active', supplier: 'Fresh Harvest', unit: 'kg', internalCode: 'DK000000042', looseMode: 'weight', scaleNumber: 1,
  },
];

// Demo transactions for testing
export const demoTransactions: Transaction[] = [
  { id: 't1', type: 'sale', description: 'Retail sale - Organic Soap', amount: 125000, direction: 'in', account: 'revenue', paymentMethod: 'Cash', date: '2026-10-02',
  },
  { id: 't2', type: 'sale', description: 'Retail sale - Signature Tea', amount: 35000, direction: 'in', account: 'revenue', paymentMethod: 'UPI', date: '2026-10-02',
  },
  { id: 't3', type: 'expense', description: 'Rent payment', amount: 28000, direction: 'out', account: 'expense', paymentMethod: 'Bank Transfer', date: '2026-10-02',
  },
  { id: 't4', type: 'expense', description: 'Electricity bill', amount: 4200, direction: 'out', account: 'expense', paymentMethod: 'Cash', date: '2026-10-02',
  },
  { id: 't5', type: 'payment', description: 'Cash collection', amount: 30000, direction: 'in', account: 'cash', paymentMethod: 'Cash', date: '2026-10-02',
  },
  { id: 't6', type: 'payment', description: 'UPI settlement', amount: 12000, direction: 'in', account: 'upi', paymentMethod: 'UPI', date: '2026-10-02',
  },
  { id: 't7', type: 'stock_adjustment', description: 'Inventory reduction due to sale', amount: 6000, direction: 'out', account: 'inventory', date: '2026-10-02',
  },
  { id: 't8', type: 'refund', description: 'Customer refund issued', amount: 4500, direction: 'out', account: 'revenue', date: '2026-10-02',
  },
  { id: 't9', type: 'transfer', description: 'Cash to bank transfer', amount: 15000, direction: 'out', account: 'bank', date: '2026-10-02',
  },
];

export const demoCustomers = [
  { name: 'Riya Sharma', balance: 12500, sales: 3, status: 'Outstanding' },
  { name: 'Amit Verma', balance: 7800, sales: 2, status: 'Partial' },
  { name: 'Nisha Patel', balance: 0, sales: 5, status: 'Paid' },
];

export const demoSuppliers = [
  { name: 'Urban Goods Co.', payable: 18000, orders: 4 },
  { name: 'Fresh Harvest', payable: 6500, orders: 2 },
  { name: 'Daily Needs Supply', payable: 0, orders: 1 },
];

export type BusinessSnapshot = {
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossMargin: number;
  operatingExpenses: number;
  operatingProfit: number;
  netProfit: number;
  cashIn: number;
  cashOut: number;
  netCashFlow: number;
  cashBalance: number;
  bankBalance: number;
  upiBalance: number;
  cardReceivables: number;
  inventoryValue: number;
  customerReceivables: number;
  payables: number;
};

/**
 * Summarize financials from actual recorded transactions.
 * Financial values are ONLY calculated from transaction records.
 * No values are hardcoded or fabricated.
 */
export function summarizeFinancials(
  transactions: Transaction[],
  products: Product[],
  customers: Array<{ openingBalance?: number }> = [],
): BusinessSnapshot {
  // REVENUE: sum of all sales recorded as incoming revenue
  const revenue = transactions
    .filter((t) => t.type === 'sale' && t.direction === 'in')
    .reduce((sum, t) => sum + t.amount, 0);

  // COST OF GOODS SOLD: sum of stock adjustments (inventory reduction)
  const cogs = transactions
    .filter((t) => t.type === 'stock_adjustment' && t.direction === 'out')
    .reduce((sum, t) => sum + t.amount, 0);

  // OPERATING EXPENSES: sum of expense records
  const operatingExpenses = transactions
    .filter((t) => t.type === 'expense' && t.direction === 'out')
    .reduce((sum, t) => sum + t.amount, 0);

  // REFUNDS: reduce revenue for refunds issued
  const refunds = transactions
    .filter((t) => t.type === 'refund' && t.direction === 'out')
    .reduce((sum, t) => sum + t.amount, 0);

  const netRevenue = revenue - refunds;

  // GROSS PROFIT: revenue - COGS. A loss is shown as a negative figure, never
  // clamped to zero: clamping hid trading losses from the owner.
  const grossProfit = netRevenue - cogs;
  const grossMargin = netRevenue > 0 ? (grossProfit / netRevenue) * 100 : 0;

  // OPERATING PROFIT: gross profit - operating expenses
  const operatingProfit = grossProfit - operatingExpenses;

  // NET PROFIT: operating profit (simplified, excluding taxes for now)
  const netProfit = operatingProfit;

  // CASH IN: all incoming cash/upi/bank/card payments
  const cashIn = transactions
    .filter((t) => t.direction === 'in' && ['cash', 'upi', 'bank', 'card'].includes(t.account))
    .reduce((sum, t) => sum + t.amount, 0);

  // CASH OUT: all outgoing cash/upi/bank/card payments
  const cashOut = transactions
    .filter((t) => t.direction === 'out' && ['cash', 'upi', 'bank', 'card'].includes(t.account))
    .reduce((sum, t) => sum + t.amount, 0);

  const netCashFlow = cashIn - cashOut;

  // CASH BALANCE: net cash flow from recorded transactions
  const cashBalance = netCashFlow;

  // INVENTORY VALUE: stock on the shelf today, at cost (on-hand x cost, from the
  // catalogue). It used to sum stock adjustments, which is the cost of goods
  // already sold, not the stock still held.
  const inventoryValue = stockValueAtCost(products);

  // Per-account balances are net: money in less money out. Expenses and payments
  // post an outflow to the account they were paid from, so counting inflows alone
  // overstated every account that spends.
  const netFor = (account: Transaction['account']) =>
    transactions
      .filter((t) => t.account === account)
      .reduce((sum, t) => sum + (t.direction === 'in' ? t.amount : -t.amount), 0);

  // BANK BALANCE: net bank account movement
  const bankBalance = netFor('bank');

  // UPI BALANCE: net UPI account movement
  const upiBalance = netFor('upi');

  // CARD: net card account movement (settlement is not modelled yet)
  const cardReceivables = netFor('card');

  // CUSTOMER RECEIVABLES: credit sales and opening balances, less dues collected.
  // Collections are not yet attributed to a single customer, so the balance is
  // one shop-wide figure; the opening balances are added here.
  const openingDues = customers.reduce((sum, customer) => sum + (customer.openingBalance ?? 0), 0);
  const customerReceivables = netFor('receivables') + openingDues;

  // PAYABLES: goods received on credit, less supplier payments.
  const payables = netFor('payables');

  return {
    revenue: netRevenue,
    cogs,
    grossProfit,
    grossMargin,
    operatingExpenses,
    operatingProfit,
    netProfit,
    cashIn,
    cashOut,
    netCashFlow,
    cashBalance,
    bankBalance,
    upiBalance,
    cardReceivables,
    inventoryValue,
    customerReceivables,
    payables,
  } satisfies BusinessSnapshot;
}

export function getAlerts(snapshot: BusinessSnapshot, products: Product[]) {
  const alerts: { type: string; message: string; tone: 'amber' | 'red' | 'sky';
  }[] = [];

  // Stock below zero means a sale or a count ran ahead of the recorded deliveries.
  const oversold = products.filter((p) => p.itemType !== 'service' && p.stock < 0);
  if (oversold.length > 0) {
    alerts.push({
      type: 'oversold',
      message: `${oversold.length} item(s) show negative stock — check the count against the shelf and record any missing delivery.`,
      tone: 'red',
    });
  }

  const lowStockProducts = products.filter((p) => p.stock <= p.reorderLevel && p.status === 'Active');
  if (lowStockProducts.length > 0) {
    alerts.push({
      type: 'low-stock',
      message: `${lowStockProducts.length} item(s) are below their reorder level.`,
      tone: 'amber',
    });
  }

  if (snapshot.customerReceivables > 0) {
    alerts.push({
      type: 'receivables',
      message: `Outstanding customer balance of ${formatCurrency(snapshot.customerReceivables)} remains unpaid.`,
      tone: 'red',
    });
  }

  if (snapshot.payables > 0) {
    alerts.push({
      type: 'payables',
      message: `Supplier payables total ${formatCurrency(snapshot.payables)}.`,
      tone: 'sky',
    });
  }

  return alerts;
}

export function getInsights(snapshot: BusinessSnapshot) {
  return [
    `Net revenue recorded is ${formatCurrency(snapshot.revenue)}.`,
    `Cash balance is ${formatCurrency(snapshot.cashBalance)} after recorded inflows and outflows.`,
    `Inventory on hand is worth ${formatCurrency(snapshot.inventoryValue)} at cost.`,
    `Gross profit is ${formatCurrency(snapshot.grossProfit)} at ${snapshot.grossMargin.toFixed(1)}% margin.`,
  ];
}

/**
 * Current figures against the previous period. `previous` is null until the
 * ledger holds real prior-period activity. It used to be the current figure
 * multiplied by invented factors (0.82, 0.76, 1.13, 0.91) and presented as history.
 */
export function getComparisonData(
  snapshot: BusinessSnapshot,
): { label: string; current: number; previous: number | null }[] {
  return [
    { label: 'Revenue', current: snapshot.revenue, previous: null },
    { label: 'Gross Profit', current: snapshot.grossProfit, previous: null },
    {
      label: 'Operating Expenses',
      current: snapshot.operatingExpenses,
      previous: null,
    },
    { label: 'Net Cash Flow', current: snapshot.netCashFlow, previous: null },
  ];
}

export function formatCurrency(value: number, locale = getActiveFormattingLocale()) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);
}
