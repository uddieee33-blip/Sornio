/**
 * Shapes the native financial-management commands return.
 *
 * Every money figure that can exceed a safe integer arrives as a decimal
 * string of paise and is formatted with BigInt in `money()`. Quantities are
 * milli-units; a report never converts them itself.
 */
export type ReportStatus = 'actual' | 'estimated' | 'incomplete';

export type ProfitReport = {
  from: string;
  to: string;
  grossSalesPaise: string;
  discountsPaise: string;
  discountsRecorded: boolean;
  salesReturnsPaise: string;
  netSalesPaise: string;
  cogsPaise: string;
  grossProfitPaise: string;
  operatingExpensesPaise: string;
  operatingProfitPaise: string;
  otherIncomePaise: string;
  otherExpensesPaise: string;
  netProfitPaise: string;
  gstOnSalesPaise: string;
  gstOnReturnsPaise: string;
  gstNetPayablePaise: string;
  capitalExpensesPaise: string;
  cashFromSalesPaise: string;
  digitalSalesPaise: string;
  creditSalesPaise: string;
  creditCollectionsPaise: string;
  supplierPaymentsPaise: string;
  inventoryPurchasesPaise: string;
  unknownCostMilli: string;
  status: ReportStatus;
  notes: string[];
};

export type PeriodSummary = {
  period: string;
  grossSalesPaise: string;
  salesReturnsPaise: string;
  netSalesPaise: string;
  cogsPaise: string;
  grossProfitPaise: string;
  operatingExpensesPaise: string;
  operatingProfitPaise: string;
  otherIncomePaise: string;
  otherExpensesPaise: string;
  netProfitPaise: string;
  cashInPaise: string;
  cashOutPaise: string;
  status: ReportStatus;
};

export type ExpenseCategoryRow = {
  category: string;
  classification: string;
  source: string;
  entries: number;
  amountPaise: string;
};

export type ExpenseBreakdown = {
  from: string;
  to: string;
  operatingTotalPaise: string;
  capitalTotalPaise: string;
  supplierCashReclassifiedPaise: string;
  rows: ExpenseCategoryRow[];
  status: string;
  notes: string[];
};

export type CashbookRow = {
  book: string;
  businessDate: string;
  timestamp: string;
  operationId: string;
  source: string;
  kind: string;
  reference: string;
  actorId: string | null;
  note: string;
  amountPaise: number;
  direction: string;
  balancePaise: string;
};

export type Cashbook = {
  from: string;
  to: string;
  opening: Record<string, string>;
  closing: Record<string, string>;
  rows: CashbookRow[];
  truncated: boolean;
};

export type InventoryValuationRow = {
  productId: string;
  name: string;
  sku: string;
  unit: string;
  onHandMilli: number;
  knownCostMilli: number;
  unknownCostMilli: number;
  valuePaise: string;
  averageUnitCostPaise: string | null;
  completeness: string;
};

export type InventoryValuation = {
  through: string;
  rows: InventoryValuationRow[];
  totalValuePaise: string;
  totalOnHandMilli: string;
  unknownCostMilli: string;
  unknownProducts: number;
  driftProducts: number;
  status: ReportStatus;
  notes: string[];
};

export type CostEvent = {
  sequence: number;
  operationId: string;
  kind: string;
  businessDate: string;
  quantityMilli: number;
  knownMilli: number;
  unknownMilli: number;
  valuePaise: number;
  cogsPaise: number;
  sourceId: string | null;
  lineIndex: number | null;
  createdAt: string;
};

export type PartyBalance = {
  id: string;
  name: string;
  balancePaise: string;
  entries: number;
  earliestDueOn: string | null;
};

export type Reconciliation = {
  from: string;
  to: string;
  cashLegsNetPaise: string;
  drawerActivityNetPaise: string;
  drawerOpeningFloatPaise: string;
  supplierCashOutsideDrawerPaise: string;
  cashDifferencePaise: string;
  cashStatus: string;
  undatedCashLegs: number;
  inventorySubledgerPaise: string;
  inventoryConsolidatedPaise: string;
  inventoryDifferencePaise: string;
  inventoryStatus: string;
  purchasesWithoutReceiptPaise: string;
  customerBalancesPaise: string;
  receivablesConsolidatedPaise: string;
  receivablesDifferencePaise: string;
  digitalPendingPaise: string;
  refundsPendingPaise: string;
  receivablesStatus: string;
  supplierBalancesPaise: string;
  payablesConsolidatedPaise: string;
  payablesDifferencePaise: string;
  supplierCashAdjustmentsPaise: string;
  payablesStatus: string;
  gstOutputPaise: string;
  gstReturnsPaise: string;
  gstNetPayablePaise: string;
  gstInputRecorded: boolean;
  unbalancedOperations: number;
  unknownCostOnHandMilli: string;
  status: ReportStatus;
  notes: string[];
};

export type Position = {
  asOf: string;
  cashPaise: string;
  bankPaise: string;
  upiClearingPaise: string;
  cardClearingPaise: string;
  receivablesPaise: string;
  payablesPaise: string;
  inventoryPaise: string;
  gstPayablePaise: string;
};

export type Overview = {
  profit: ProfitReport;
  position: Position;
  cashOpening: Record<string, string>;
  cashClosing: Record<string, string>;
  reconciliationStatus: string;
  alerts: string[];
};

export type SavedFinanceExport = {
  fileName: string;
  path: string;
  rowCount: number;
  csv: string;
};

export type Expense = {
  id: string;
  expenseDate: string;
  category: string;
  classification: string;
  amountPaise: number;
  description: string;
  paymentMethod: string;
  reference: string;
  attachmentReference: string;
  attachmentNote: string;
  createdBy: string | null;
  authorizedBy: string | null;
  createdAt: string;
  reversedBy: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
};

export type ExpenseReversal = {
  operationId: string;
  expenseId: string;
  expenseDate: string;
  category: string;
  amountPaise: number;
  paymentMethod: string;
  reason: string;
  actorId: string | null;
  createdAt: string;
};

export type CashMovement = {
  id: string;
  movementDate: string;
  kind: string;
  direction: string;
  amountPaise: number;
  reason: string;
  reference: string;
  actorId: string | null;
  createdAt: string;
};

export type OpeningCost = {
  operationId: string;
  productId: string;
  quantityMilli: number;
  unitCostPaise: number;
  valuePaise: number;
  effectiveDate: string;
  reason: string;
  actorId: string | null;
  createdAt: string;
};

export type PostExpenseRequest = {
  operationId: string;
  expenseDate: string;
  category: string;
  amountPaise: number;
  description: string;
  paymentMethod: string;
  reference: string | null;
  attachmentReference: string | null;
  attachmentNote: string | null;
  authorizedBy: string | null;
};

export type ReverseExpenseRequest = { operationId: string; expenseId: string; reason: string };

export type PostCashMovementRequest = {
  operationId: string;
  movementDate: string;
  kind: string;
  amountPaise: number;
  reason: string;
  reference: string | null;
};

export type PostOpeningCostRequest = {
  operationId: string;
  productId: string;
  quantityMilli: number;
  unitCostPaise: number;
  effectiveDate: string;
  reason: string;
};

/** Native expense categories. `equipment_purchase` is capital expenditure. */
export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  shop_rent: 'Shop rent',
  electricity: 'Electricity',
  internet_telephone: 'Internet & telephone',
  employee_salaries: 'Employee salaries',
  transportation_delivery: 'Transportation & delivery',
  packaging: 'Packaging',
  repairs_maintenance: 'Repairs & maintenance',
  cleaning: 'Cleaning',
  marketing: 'Marketing',
  bank_payment_charges: 'Bank & payment charges',
  equipment_purchase: 'Equipment purchase (capital)',
  other_operating: 'Other operating expense',
};

export const EXPENSE_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash from drawer',
  upi: 'UPI',
  bank: 'Bank transfer',
};

/** Native cash-movement kinds. The first three create or take owner money. */
export const CASH_MOVEMENT_LABELS: Record<string, string> = {
  opening_balance: 'Opening cash balance (once)',
  owner_contribution: 'Owner contribution',
  owner_withdrawal: 'Owner withdrawal',
  bank_deposit: 'Cash deposited to bank',
  other_cash_in: 'Other cash in',
  other_cash_out: 'Other cash out',
};

export const OWNER_ONLY_MOVEMENTS = ['opening_balance', 'owner_contribution', 'owner_withdrawal'];

export const BOOK_LABELS: Record<string, string> = {
  cash: 'Cash drawer',
  bank: 'Bank',
  upi_clearing: 'UPI clearing',
  card_clearing: 'Card clearing',
};

export const EXPORT_REPORTS: Record<string, string> = {
  profit: 'Profit & loss',
  daily: 'Daily summary',
  weekly: 'Weekly summary',
  monthly: 'Monthly summary',
  expenses: 'Expense breakdown',
  cashbook: 'Cashbook',
  inventory: 'Inventory valuation',
  payables: 'Supplier payables',
  customers: 'Customer credit',
  reconciliation: 'Reconciliation',
  gst: 'GST components',
};

export function reportStatusLabel(status: string): string {
  return ({
    actual: 'Actual — every figure is traced to a posted journal',
    estimated: 'Estimated — opening inventory came from purchase history',
    incomplete: 'Incomplete — some cost of goods sold is unknown or a journal does not balance',
    reconciled: 'Reconciled',
    attention: 'Needs attention',
    difference: 'Difference found',
  } as Record<string, string>)[status] ?? status;
}

export function categoryLabel(category: string): string {
  return EXPENSE_CATEGORY_LABELS[category] ?? category.replaceAll('_', ' ');
}

export function movementLabel(kind: string): string {
  return CASH_MOVEMENT_LABELS[kind] ?? kind.replaceAll('_', ' ');
}

export function costEventLabel(kind: string): string {
  return ({
    opening_balance: 'Opening balance',
    goods_received: 'Goods received',
    invoice_variance: 'Invoice variance',
    variance_reversal: 'Variance reversal',
    purchase_return: 'Purchase return',
    sale: 'Sale',
    sales_return: 'Sales return',
    stock_adjustment: 'Stock adjustment',
    opening_cost: 'Opening cost',
  } as Record<string, string>)[kind] ?? kind;
}

export type GstConfig = {
  enabled: boolean; pricingMode: 'exclusive' | 'inclusive'; defaultRateBps: number;
  defaultCessBps: number; defaultCessFixedPaise: number; revision: number; updatedAt: string;
};
export type ProductTaxClassification = 'taxable' | 'exempt' | 'nil' | 'zero_rated' | 'non_gst';

export type ProductTax = {
  productId: string; hsnSac: string; classification: ProductTaxClassification;
  rateBps: number; cessBps: number; cessFixedPaise: number; revision: number; updatedAt: string;
};

/** Product-specific tax supplied in one atomic AddProduct or import command. */
export type ProductTaxInput = {
  hsnSac: string;
  classification: ProductTaxClassification;
  rateBps: number;
  cessBps: number;
  cessFixedPaise: number;
};
export type GstReportLine = {
  documentId: string; kind: string; businessDate: string; sourceId: string | null; supply: string;
  hsnSac: string; classification: string; rateBps: number; taxablePaise: number; cgstPaise: number;
  sgstPaise: number; igstPaise: number; cessPaise: number; discountPaise: number; grossPaise: number;
  itcEligibility: string; componentsKnown: boolean;
};
export type GstReport = {
  from: string; to: string; status: string;
  outputCgstPaise: number; outputSgstPaise: number; outputIgstPaise: number; outputCessPaise: number;
  inputUnverifiedPaise: number; inputIneligiblePaise: number; discountPaise: number;
  unknownDocuments: number; lines: GstReportLine[]; limitations: string[];
};
