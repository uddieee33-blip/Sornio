export type Supplier = { id: string; name: string; phone: string | null; gstin: string | null; address: string | null; paymentTermsDays: number; notes: string; archived: boolean; revision: number; balancePaise: string; overduePaise: string };
export type PurchaseOrderLineInput = { productId: string; quantityMilli: number; unitCostPaise: number; taxBps: number | null };
export type PurchaseOrderLine = { lineIndex: number; productId: string; name: string; sku: string; unit: string; quantityMilli: number; receivedMilli: number; unitCostPaise: number; taxBps: number; lineSubtotalPaise: number; taxPaise: number; lineTotalPaise: number };
export type PurchaseOrder = { id: string; number: number; supplierId: string; supplierName: string; status: string; note: string; lines: PurchaseOrderLine[]; subtotalPaise: number; taxPaise: number; totalPaise: number; revision: number; createdAt: string; updatedAt: string; approvedAt: string | null };
export type PurchaseOrderSummary = { id: string; number: number; supplierId: string; supplierName: string; status: string; totalPaise: number; revision: number; itemCount: number; updatedAt: string };
export type GoodsReceiptLine = { lineIndex: number; productId: string; quantityMilli: number; damagedMilli: number; unitCostPaise: number; lineTotalPaise: number; note: string };
export type GoodsReceipt = { id: string; orderId: string; orderNumber: number; supplierId: string; reference: string | null; note: string; lines: GoodsReceiptLine[]; goodsTotalPaise: number; damagedTotalPaise: number; orderStatus: string; createdAt: string };
export type SupplierInvoice = { id: string; supplierId: string; receiptId: string | null; purchaseOrderId: string | null; reference: string; totalPaise: number; variancePaise: number; dueOn: string | null; createdAt: string };
export type SupplierPayment = { id: string; supplierId: string; invoiceId: string | null; method: string; amountPaise: number; reference: string; paidOn: string | null; balancePaise: string; createdAt: string };
export type SupplierReceipt = { operationId: string; supplierId: string; kind: string; amountPaise: number; balancePaise: string; revision: number; createdAt: string };
export type PurchaseReturn = { id: string; supplierId: string; receiptId: string; disposition: string; refundMethod: string | null; totalPaise: number; reason: string; createdAt: string };
export type StatementLine = { sequence: number; operationId: string; kind: string; amountPaise: string; runningBalancePaise: string; createdAt: string; dueOn: string | null; reference: string | null; purchaseOrderId: string | null; receiptId: string | null; invoiceId: string | null; reverseOf: string | null; reason: string };
export type AgingSummary = { currentPaise: string; days1To30Paise: string; days31To60Paise: string; days61To90Paise: string; days90PlusPaise: string };
export type SupplierStatement = { supplier: Supplier; through: number; nextAfter: number; hasMore: boolean; openingBalancePaise: string; closingBalancePaise: string; aging: AgingSummary; entries: StatementLine[] };

export type SupplierInvoiceTaxStatus = Pick<SupplierInvoice, 'id' | 'supplierId' | 'receiptId' | 'reference' | 'totalPaise'> & {
  revision: number;
  taxStatus: 'pending' | 'unknown' | 'recorded';
};
