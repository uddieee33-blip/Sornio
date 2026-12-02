/** Native contract: integer paise, thousandths of a unit, tax in basis points.
 * Catalogue snapshots come from native storage, never renderer prices for posting.
 */
export const NATIVE_INVOICE_MAX = 9_000_000_000_000;

export type NativeDiscountKind = 'item_fixed' | 'item_percent' | 'invoice_fixed' | 'invoice_percent';
export type NativeDiscount = {
  lineIndex: number | null;
  kind: NativeDiscountKind;
  basisPoints: number | null;
  amountPaise: number | null;
  reason: string;
};
export type NativeInvoiceRequest = {
  operationId: string;
  lines: { productId: string; expectedRevision: number; quantityMilli: number }[];
  taxBasisPoints: number;
  tender: 'cash' | 'credit';
  customerId?: string | null;
  expectedTotalPaise?: number | null;
  discounts?: NativeDiscount[];
  authorizedBy?: string | null;
  /** Native quote's authoritative financial review identity. Optional for
   * historical/legacy callers; new production checkout must carry it. */
  reviewDigest?: string | null;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 80
    && !/[^A-Za-z0-9_-]/.test(value);
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function validReviewDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

const DISCOUNT_KINDS = ['item_fixed', 'item_percent', 'invoice_fixed', 'invoice_percent'];
function validDiscount(value: unknown, lines: number): boolean {
  if (!record(value)) return false;
  if (Object.keys(value).some(key => !['lineIndex', 'kind', 'basisPoints', 'amountPaise', 'reason'].includes(key))) return false;
  if (typeof value.kind !== 'string' || !DISCOUNT_KINDS.includes(value.kind)) return false;
  if (typeof value.reason !== 'string') return false;
  const reason = value.reason;
  if (reason.length < 1 || [...reason].length > 500 || /[\u0000-\u001f\u007f]/.test(reason)) return false;
  const kind = value.kind as NativeDiscountKind;
  const item = kind.startsWith('item');
  if (item) {
    if (!integer(value.lineIndex, 0, Math.max(lines - 1, 0))) return false;
  } else if (value.lineIndex != null) return false;
  if (kind.endsWith('_percent')) {
    if (!integer(value.basisPoints, 0, 10000) || value.amountPaise != null) return false;
  } else if (!integer(value.amountPaise, 1, NATIVE_INVOICE_MAX) || value.basisPoints != null) return false;
  return true;
}

/** Renderer preflight only. Native storage repeats validation and owns stock/prices.
 * Omitted and null cash customer references are equivalent in the native request.
 * Callers retain the same operation ID and input until posting is acknowledged.
 */
export function validateNativeInvoiceRequest(value: unknown): asserts value is NativeInvoiceRequest {
  if (!record(value)
    || Object.keys(value).some(key => !['operationId', 'lines', 'taxBasisPoints', 'tender', 'customerId', 'expectedTotalPaise', 'discounts', 'authorizedBy', 'reviewDigest'].includes(key))
    || !validId(value.operationId)
    || !Array.isArray(value.lines) || value.lines.length < 1 || value.lines.length > 100
    || !integer(value.taxBasisPoints, 0, 10000)
    || (value.expectedTotalPaise != null && !integer(value.expectedTotalPaise, 1, NATIVE_INVOICE_MAX))
    || (value.reviewDigest != null && !validReviewDigest(value.reviewDigest))
    || (value.tender !== 'cash' && value.tender !== 'credit')
    || (value.customerId !== undefined && value.customerId !== null && !validId(value.customerId))
    || (value.tender === 'credit' && !validId(value.customerId))
    || (value.authorizedBy !== undefined && value.authorizedBy !== null && !validId(value.authorizedBy))
    || (value.discounts !== undefined && (!Array.isArray(value.discounts) || value.discounts.length > 100))) {
    throw new Error('Invalid native invoice request');
  }
  if (Array.isArray(value.discounts)) {
    for (const discount of value.discounts) {
      if (!validDiscount(discount, value.lines.length)) {
        throw new Error('Invalid native discount');
      }
    }
  }
  for (const line of value.lines) {
    if (!record(line)
      || Object.keys(line).some(key => !['productId', 'expectedRevision', 'quantityMilli'].includes(key))
      || !validId(line.productId)
      || !integer(line.expectedRevision, 1, Number.MAX_SAFE_INTEGER)
      || !integer(line.quantityMilli, 1, NATIVE_INVOICE_MAX)) {
      throw new Error('Invalid native invoice line');
    }
  }
}

/** Deterministic largest-remainder allocation identical to the native store.
 * Returns the per-line discount paise in line order. Throws on invalid discounts. */
export function allocateNativeDiscounts(
  discounts: readonly NativeDiscount[],
  lineTotalsPaise: readonly number[],
): number[] {
  const allocated = lineTotalsPaise.map(() => 0);
  const halfUp = (numerator: bigint, denominator: bigint): number => {
    const q = numerator / denominator;
    const r = numerator % denominator;
    return Number(r * 2n >= denominator ? q + 1n : q);
  };
  for (const d of discounts) {
    if (d.kind === 'item_fixed' || d.kind === 'item_percent') {
      const index = d.lineIndex as number;
      const shelf = lineTotalsPaise[index];
      const amount = d.kind === 'item_fixed'
        ? Number(d.amountPaise)
        : halfUp(BigInt(shelf) * BigInt(d.basisPoints as number), 10000n);
      const next = allocated[index] + amount;
      if (amount < 0 || next > shelf) throw new Error('Invalid discount');
      allocated[index] = next;
      continue;
    }
    const remaining = lineTotalsPaise.map((total, index) => total - allocated[index]);
    const base = remaining.reduce((sum, share) => sum + share, 0);
    const amount = d.kind === 'invoice_fixed'
      ? Number(d.amountPaise)
      : halfUp(BigInt(base) * BigInt(d.basisPoints as number), 10000n);
    if (base < 0 || amount < 0 || amount > base) throw new Error('Invalid discount');
    const total = BigInt(amount);
    const weights = remaining.map(share => BigInt(share));
    const weightSum = weights.reduce((sum, weight) => sum + weight, 0n);
    const shares = remaining.map(() => 0);
    if (weightSum === 0n) {
      if (amount === 0) continue;
      throw new Error('Invalid discount');
    }
    let used = 0n;
    const remainders = weights.map(weight => {
      const product = weight * total;
      const share = product / weightSum;
      used += share;
      return { share, remainder: product % weightSum, weight };
    });
    remainders.forEach((entry, index) => { shares[index] = Number(entry.share); });
    let leftover = Number(total - used);
    const order = remainders.map((entry, index) => ({ ...entry, index })).sort((a, b) => (a.remainder < b.remainder ? 1 : a.remainder > b.remainder ? -1 : a.weight < b.weight ? 1 : a.weight > b.weight ? -1 : a.index - b.index));
    for (const entry of order) { if (leftover <= 0) break; shares[entry.index] += 1; leftover -= 1; }
    for (let index = 0; index < allocated.length; index++) allocated[index] += shares[index];
  }
  return allocated;
}

export function calculateNativeInvoice(
  lines: readonly { quantityMilli: number; unitPricePaise: number }[],
  taxBasisPoints: number,
  discounts?: readonly NativeDiscount[],
) {
  if (!lines.length || lines.length > 100 || !integer(taxBasisPoints, 0, 10000)) {
    throw new Error('Invalid native invoice');
  }
  const max = BigInt(NATIVE_INVOICE_MAX);
  const lineTotalsPaise = lines.map(line => {
    if (!integer(line.quantityMilli, 1, NATIVE_INVOICE_MAX)
      || !integer(line.unitPricePaise, 0, NATIVE_INVOICE_MAX)) {
      throw new Error('Invalid native line');
    }
    const total = (BigInt(line.quantityMilli) * BigInt(line.unitPricePaise) + 500n) / 1000n;
    if (total > max) throw new Error('Invoice overflow');
    return Number(total);
  });
  if (discounts && discounts.length) {
    const reductions = allocateNativeDiscounts(discounts, lineTotalsPaise);
    for (let index = 0; index < lineTotalsPaise.length; index++) {
      lineTotalsPaise[index] -= reductions[index];
    }
  }
  const subtotal = lineTotalsPaise.reduce((sum, total) => sum + BigInt(total), 0n);
  const tax = (subtotal * BigInt(taxBasisPoints) + 5000n) / 10000n;
  if (subtotal <= 0n || subtotal + tax > max) throw new Error('Invoice overflow');
  return {
    lineTotalsPaise,
    subtotalPaise: Number(subtotal),
    taxPaise: Number(tax),
    totalPaise: Number(subtotal + tax),
  };
}
