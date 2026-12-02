import { parseFixedDecimal } from '../../../packages/business-domain/src/fixed-decimal.ts';

export type CsvTaxClassification = 'taxable' | 'exempt' | 'nil' | 'zero_rated' | 'non_gst';

/**
 * Product-specific GST supplied by a CSV row. Its presence is an explicit
 * override; an absent object means the item inherits shop defaults.
 */
export type CsvProductTax = {
  hsnSac: string;
  classification: CsvTaxClassification;
  rateBps: number;
  cessBps: number;
  cessFixedPaise: number;
};

export type CsvImportRow = {
  lineNumber: number;
  name: string;
  sku: string;
  unit: string;
  unitPricePaise: number;
  openingStockMilli: number;
  category?: string;
  purchasePricePaise?: number | null;
  tax?: CsvProductTax;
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
  hsn: number | null;
  taxClassification: number | null;
  gstRate: number | null;
  cessRate: number | null;
  cessFixed: number | null;
};

const TAX_CLASSIFICATIONS: Record<string, CsvTaxClassification> = {
  taxable: 'taxable',
  gst: 'taxable',
  exempt: 'exempt',
  exempted: 'exempt',
  nil: 'nil',
  nil_rated: 'nil',
  zero: 'zero_rated',
  zero_rated: 'zero_rated',
  zero_rate: 'zero_rated',
  non_gst: 'non_gst',
  nongst: 'non_gst',
  non_gst_supply: 'non_gst',
  outside_gst: 'non_gst',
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
  // Tax columns are optional. Their presence does not set a rate: a row with
  // every tax cell blank inherits shop defaults, while an explicit 0 is a
  // product-specific zero-rate override.
  const hsn = find(['hsn', 'hsn_sac', 'hsn_code', 'hsn_sac_code', 'sac', 'sac_code']);
  const taxClassification = find([
    'classification', 'tax_classification', 'gst_classification',
    'tax_treatment', 'gst_treatment', 'tax_type', 'gst_type',
  ]);
  const gstRate = find([
    'gst_rate', 'gst_rate_percent', 'gst_rate_percentage', 'gst_rate_pct',
    'gst_percent', 'gst_percentage', 'gst_pct', 'tax_rate', 'tax_rate_percent',
    'tax_rate_percentage', 'tax_percent', 'tax_percentage', 'tax_pct',
    'rate_of_tax',
  ]);
  const cessRate = find([
    'cess_rate', 'cess_rate_percent', 'cess_rate_percentage', 'cess_rate_pct',
    'cess_percent', 'cess_percentage', 'cess_pct',
  ]);
  const cessFixed = find([
    'cess_fixed', 'cess_fixed_rupees', 'cess_fixed_per_unit',
    'cess_fixed_amount', 'fixed_cess', 'fixed_cess_rupees', 'cess_inr',
  ]);

  return {
    name: nameIdx, sku, category, purchasePrice, sellingPrice, openingStock, unit,
    hsn, taxClassification, gstRate, cessRate, cessFixed,
  };
}

function normalizedClassification(raw: string): CsvTaxClassification | null {
  return TAX_CLASSIFICATIONS[raw.trim().toLowerCase().replace(/[\s-]+/g, '_')] ?? null;
}

function parseOptionalBasisPoints(raw: string): number | null {
  if (raw.trim() === '') return 0;
  const parsed = parseFixedDecimal(raw, 2);
  if (parsed === null || parsed < 0 || parsed > 10_000) return null;
  return parsed;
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
    let rawHsn = '';
    let rawTaxClassification = '';
    let rawGstRate = '';
    let rawCessRate = '';
    let rawCessFixed = '';

    if (headerMap) {
      const taxColumns = [
        headerMap.hsn,
        headerMap.taxClassification,
        headerMap.gstRate,
        headerMap.cessRate,
        headerMap.cessFixed,
      ];
      const requiredMax = Math.max(
        headerMap.name,
        headerMap.sku,
        headerMap.sellingPrice,
        headerMap.openingStock,
        headerMap.unit,
        // A declared tax column must be present in each row, even when the
        // row leaves it blank to mean "no override" or "explicit zero".
        ...taxColumns.filter((index): index is number => index !== null),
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
      rawHsn = headerMap.hsn !== null ? (cols[headerMap.hsn] ?? '') : '';
      rawTaxClassification = headerMap.taxClassification !== null
        ? (cols[headerMap.taxClassification] ?? '')
        : '';
      rawGstRate = headerMap.gstRate !== null ? (cols[headerMap.gstRate] ?? '') : '';
      rawCessRate = headerMap.cessRate !== null ? (cols[headerMap.cessRate] ?? '') : '';
      rawCessFixed = headerMap.cessFixed !== null ? (cols[headerMap.cessFixed] ?? '') : '';
    } else if (cols.length >= 12) {
      // Optional headerless tax-aware layout, documented in the template:
      // name,sku,category,purchase_price,selling_price,opening_stock,unit,
      // hsn_sac,tax_classification,gst_rate,cess_rate,cess_fixed_rupees
      [
        name, sku, category, rawPurchasePrice, rawPrice, rawStock, rawUnit,
        rawHsn, rawTaxClassification, rawGstRate, rawCessRate, rawCessFixed,
      ] = cols;
    } else if (cols.length >= 7) {
      [name, sku, category, rawPurchasePrice, rawPrice, rawStock, rawUnit] = cols;
    } else if (cols.length >= 5) {
      [name, sku, rawUnit, rawPrice, rawStock] = cols;
    } else {
      errors.push({
        lineNumber,
        message:
          'Expected 5 columns (name, sku, unit, price_rupees, opening_stock), 7 columns (name, sku, category, purchase_price, selling_price, opening_stock, unit), or a header row with optional HSN/GST columns.',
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

    // Tax is a row-level choice: all tax cells blank means "inherit shop
    // defaults"; any supplied cell makes an explicit override, so a rate is
    // required and no statutory rate is guessed from the HSN code.
    let tax: CsvProductTax | undefined;
    const hasTaxInput = [rawHsn, rawTaxClassification, rawGstRate, rawCessRate, rawCessFixed]
      .some(value => value.trim() !== '');
    if (hasTaxInput) {
      if (rawGstRate.trim() === '') {
        errors.push({
          lineNumber,
          message: 'GST rate is required when HSN/tax details are supplied. Use 0 for an explicit zero rate, or leave all tax cells blank to inherit shop defaults.',
        });
        continue;
      }
      const rateBps = parseOptionalBasisPoints(rawGstRate);
      if (rateBps === null) {
        errors.push({
          lineNumber,
          message: `Invalid GST rate "${rawGstRate}". Enter 0 to 100 percent with up to 2 decimals; a rate is never inferred from HSN.`,
        });
        continue;
      }
      const classification = rawTaxClassification.trim() === ''
        ? 'taxable'
        : normalizedClassification(rawTaxClassification);
      if (classification === null) {
        errors.push({
          lineNumber,
          message: `Invalid tax classification "${rawTaxClassification}". Use taxable, exempt, nil, zero_rated, or non_gst.`,
        });
        continue;
      }
      const hsnSac = rawHsn.trim();
      if (hsnSac !== '' && (!/^\d+$/.test(hsnSac) || ![4, 6, 8].includes(hsnSac.length))) {
        errors.push({
          lineNumber,
          message: `Invalid HSN/SAC "${rawHsn}". Use 4, 6 or 8 digits, or leave it blank.`,
        });
        continue;
      }
      const cessBps = parseOptionalBasisPoints(rawCessRate);
      if (cessBps === null) {
        errors.push({
          lineNumber,
          message: `Invalid cess rate "${rawCessRate}". Enter 0 to 100 percent with up to 2 decimals.`,
        });
        continue;
      }
      let cessFixedPaise = 0;
      if (rawCessFixed.trim() !== '') {
        const parsedFixed = parseFixedDecimal(rawCessFixed, 2);
        if (parsedFixed === null || parsedFixed < 0 || parsedFixed > MAX_PAISE_OR_MILLI) {
          errors.push({
            lineNumber,
            message: `Invalid fixed cess "${rawCessFixed}". Enter zero or a positive rupee amount with up to 2 decimals.`,
          });
          continue;
        }
        cessFixedPaise = parsedFixed;
      }
      tax = { hsnSac, classification, rateBps, cessBps, cessFixedPaise };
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
    if (tax) row.tax = tax;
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
