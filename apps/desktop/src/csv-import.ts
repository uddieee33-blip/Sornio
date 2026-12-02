import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal.ts';

export type CsvImportRow = {
  lineNumber: number;
  name: string;
  sku: string;
  unit: string;
  unitPricePaise: number;
  openingStockMilli: number;
  category?: string;
  purchasePricePaise?: number | null;
};

export type CsvImportError = {
  lineNumber: number;
  message: string;
};

export type CsvImportParseResult = {
  rows: CsvImportRow[];
  errors: CsvImportError[];
};

const MAX_PAISE_OR_MILLI = 9_000_000_000_000;

/**
 * Canonical native storage units (`local_products.unit` CHECK constraint):
 *   'pcs' | 'kg' | 'litre' | 'metre'
 * Common Indian retail UOM aliases are normalized without losing precision:
 *   - pack/box/dozen/nos/pc/piece/pieces -> 'pcs'
 *   - g/gram/grams -> 'kg' (1 g = 1 milli-kg, exact when stock is an integer gram count)
 *   - ml -> 'litre' (1 ml = 1 milli-litre, exact when stock is an integer ml count)
 */
const UNIT_ALIASES: Record<string, { nativeUnit: 'pcs' | 'kg' | 'litre' | 'metre'; divideMilliBy?: number }> = {
  pcs: { nativeUnit: 'pcs' },
  pc: { nativeUnit: 'pcs' },
  piece: { nativeUnit: 'pcs' },
  pieces: { nativeUnit: 'pcs' },
  nos: { nativeUnit: 'pcs' },
  pack: { nativeUnit: 'pcs' },
  pkt: { nativeUnit: 'pcs' },
  box: { nativeUnit: 'pcs' },
  dozen: { nativeUnit: 'pcs' },
  kg: { nativeUnit: 'kg' },
  kgs: { nativeUnit: 'kg' },
  g: { nativeUnit: 'kg', divideMilliBy: 1000 },
  gm: { nativeUnit: 'kg', divideMilliBy: 1000 },
  gram: { nativeUnit: 'kg', divideMilliBy: 1000 },
  grams: { nativeUnit: 'kg', divideMilliBy: 1000 },
  litre: { nativeUnit: 'litre' },
  liter: { nativeUnit: 'litre' },
  ltr: { nativeUnit: 'litre' },
  l: { nativeUnit: 'litre' },
  ml: { nativeUnit: 'litre', divideMilliBy: 1000 },
  metre: { nativeUnit: 'metre' },
  meter: { nativeUnit: 'metre' },
  mtr: { nativeUnit: 'metre' },
  m: { nativeUnit: 'metre' },
};

type HeaderMap = {
  name: number;
  sku: number;
  category: number | null;
  purchasePrice: number | null;
  sellingPrice: number;
  openingStock: number;
  unit: number;
};

function normalizeHeaderKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function detectHeaderMap(cols: string[]): HeaderMap | null {
  const keys = cols.map(normalizeHeaderKey);
  const nameIdx = keys.findIndex(k => ['name', 'product_name', 'item_name', 'product', 'item'].includes(k));
  if (nameIdx === -1) return null;

  const find = (candidates: string[]) => {
    const idx = keys.findIndex(k => candidates.includes(k));
    return idx >= 0 ? idx : null;
  };

  const sku = find(['sku', 'barcode', 'sku_barcode', 'item_code', 'code']) ?? 1;
  const category = find(['category', 'department', 'group', 'item_category']);
  const purchasePrice = find(['purchase_price', 'purchase_price_rupees', 'cost_price', 'cost_rupees', 'buy_price', 'cost']);
  const sellingPrice = find(['selling_price', 'selling_price_rupees', 'price_rupees', 'unit_price', 'mrp', 'price', 'rate']) ?? 3;
  const openingStock = find(['opening_stock', 'opening_quantity', 'opening_qty', 'quantity', 'qty', 'stock']) ?? 4;
  const unit = find(['unit', 'uom', 'unit_of_measurement', 'stock_unit']) ?? 2;

  return { name: nameIdx, sku, category, purchasePrice, sellingPrice, openingStock, unit };
}

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Parse shop catalog CSV supporting both:
 *   1. 5-column starter format: `name,sku,unit,price_rupees,opening_stock`
 *   2. 7-column full retail format: `name,sku,category,purchase_price,selling_price,opening_stock,unit`
 *      (or any header order using recognized column names)
 *
 * Uses exact integer fixed-decimal parsing (never floating-point division or
 * multiplication) so paise and milli-units remain exact. Also flags duplicate
 * SKUs against `existingSkus` when provided.
 */
export function parseProductCatalogCsv(
  text: string,
  existingSkus?: Iterable<string>,
): CsvImportParseResult {
  const rows: CsvImportRow[] = [];
  const errors: CsvImportError[] = [];
  const rawLines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const seenSkus = new Set<string>();
  const catalogSkus = new Set<string>();
  if (existingSkus) {
    for (const s of existingSkus) {
      const clean = s.trim().toLowerCase();
      if (clean) catalogSkus.add(clean);
    }
  }

  let headerProcessed = false;
  let headerMap: HeaderMap | null = null;

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const lineNumber = idx + 1;
    const raw = rawLines[idx].trim();
    if (!raw) continue;
    const cols = splitCsvLine(raw);

    if (!headerProcessed) {
      headerProcessed = true;
      const detected = detectHeaderMap(cols);
      if (detected) {
        headerMap = detected;
        continue;
      }
    }

    let name = '';
    let sku = '';
    let category = '';
    let rawPurchasePrice = '';
    let rawPrice = '';
    let rawStock = '';
    let rawUnit = '';

    if (headerMap) {
      const requiredMax = Math.max(
        headerMap.name,
        headerMap.sku,
        headerMap.sellingPrice,
        headerMap.openingStock,
        headerMap.unit,
      );
      if (cols.length <= requiredMax) {
        errors.push({
          lineNumber,
          message: `Expected at least ${requiredMax + 1} columns matching the CSV header.`,
        });
        continue;
      }
      name = cols[headerMap.name] ?? '';
      sku = cols[headerMap.sku] ?? '';
      category = headerMap.category !== null ? (cols[headerMap.category] ?? '') : '';
      rawPurchasePrice = headerMap.purchasePrice !== null ? (cols[headerMap.purchasePrice] ?? '') : '';
      rawPrice = cols[headerMap.sellingPrice] ?? '';
      rawStock = cols[headerMap.openingStock] ?? '';
      rawUnit = cols[headerMap.unit] ?? '';
    } else if (cols.length >= 7) {
      [name, sku, category, rawPurchasePrice, rawPrice, rawStock, rawUnit] = cols;
    } else if (cols.length >= 5) {
      [name, sku, rawUnit, rawPrice, rawStock] = cols;
    } else {
      errors.push({
        lineNumber,
        message:
          'Expected 5 columns (name, sku, unit, price_rupees, opening_stock) or 7 columns (name, sku, category, purchase_price, selling_price, opening_stock, unit).',
      });
      continue;
    }

    if (!name || name.length > 120) {
      errors.push({ lineNumber, message: 'Product name must be 1 to 120 characters.' });
      continue;
    }
    if (sku.length > 64) {
      errors.push({ lineNumber, message: 'SKU / barcode must be 64 characters or fewer.' });
      continue;
    }
    if (category.length > 80) {
      errors.push({ lineNumber, message: 'Category must be 80 characters or fewer.' });
      continue;
    }
    if (sku) {
      const normalized = sku.toLowerCase();
      if (seenSkus.has(normalized)) {
        errors.push({ lineNumber, message: `Duplicate SKU "${sku}" within this CSV file.` });
        continue;
      }
      if (catalogSkus.has(normalized)) {
        errors.push({ lineNumber, message: `SKU "${sku}" already exists in this shop's inventory.` });
        continue;
      }
      seenSkus.add(normalized);
    }

    const unitKey = (rawUnit || 'pcs').toLowerCase();
    const alias = UNIT_ALIASES[unitKey];
    if (!alias) {
      errors.push({
        lineNumber,
        message: `Unsupported unit "${rawUnit}". Use pcs, kg, g, litre, ml, box, pack, dozen, or metre.`,
      });
      continue;
    }

    let purchasePricePaise: number | null = null;
    if (rawPurchasePrice !== '') {
      const parsedCost = parseFixedDecimal(rawPurchasePrice, 2);
      if (parsedCost === null || parsedCost < 0 || parsedCost > MAX_PAISE_OR_MILLI) {
        errors.push({
          lineNumber,
          message: `Invalid purchase price "${rawPurchasePrice}". Enter zero or a positive rupee amount with up to 2 decimals.`,
        });
        continue;
      }
      purchasePricePaise = parsedCost;
    }

    const unitPricePaise = parseFixedDecimal(rawPrice, 2);
    if (unitPricePaise === null || unitPricePaise <= 0 || unitPricePaise > MAX_PAISE_OR_MILLI) {
      errors.push({
        lineNumber,
        message: `Invalid selling price "${rawPrice}". Enter a positive amount with up to 2 decimals.`,
      });
      continue;
    }

    const parsedStockMilli = parseFixedDecimal(rawStock, 3);
    if (parsedStockMilli === null || parsedStockMilli < 0 || parsedStockMilli > MAX_PAISE_OR_MILLI) {
      errors.push({
        lineNumber,
        message: `Invalid opening stock "${rawStock}". Enter zero or a positive quantity with up to 3 decimals.`,
      });
      continue;
    }

    let openingStockMilli = parsedStockMilli;
    let finalUnitPricePaise = unitPricePaise;
    let finalPurchasePricePaise = purchasePricePaise;

    if (alias.divideMilliBy) {
      if (parsedStockMilli % alias.divideMilliBy !== 0) {
        errors.push({
          lineNumber,
          message: `Quantity "${rawStock} ${rawUnit}" cannot exceed 1 gram / 1 ml precision.`,
        });
        continue;
      }
      openingStockMilli = parsedStockMilli / alias.divideMilliBy;
      // When CSV specifies per-gram or per-ml pricing, convert exact unit price to per-kg / per-litre:
      finalUnitPricePaise = unitPricePaise * alias.divideMilliBy;
      if (finalUnitPricePaise > MAX_PAISE_OR_MILLI) {
        errors.push({
          lineNumber,
          message: `Converted unit price for "${rawUnit}" exceeds maximum supported amount.`,
        });
        continue;
      }
      if (finalPurchasePricePaise !== null) {
        finalPurchasePricePaise *= alias.divideMilliBy;
        if (finalPurchasePricePaise > MAX_PAISE_OR_MILLI) {
          errors.push({
            lineNumber,
            message: `Converted purchase price for "${rawUnit}" exceeds maximum supported amount.`,
          });
          continue;
        }
      }
    }

    const row: CsvImportRow = {
      lineNumber,
      name,
      sku,
      unit: alias.nativeUnit,
      unitPricePaise: finalUnitPricePaise,
      openingStockMilli,
    };
    if (category) row.category = category;
    if (finalPurchasePricePaise !== null) row.purchasePricePaise = finalPurchasePricePaise;
    rows.push(row);
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push({
      lineNumber: 1,
      message: 'Paste or load at least one product row (name,sku,unit,price_rupees,opening_stock).',
    });
  }

  return { rows, errors };
}
