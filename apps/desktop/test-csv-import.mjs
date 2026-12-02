import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseProductCatalogCsv } from './src/csv-import.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('parses valid bicycle and spare-parts catalog CSV with exact integer paise and leading zeroes', () => {
  const csv = [
    'name,sku,unit,price_rupees,opening_stock',
    '"Atlas Goldline 26T, Black",0089011122233,pcs,6500.50,5',
    'Loose Brake Cable,,metre,45.25,50.500',
  ].join('\n');
  const result = parseProductCatalogCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows[0], {
    lineNumber: 2,
    name: 'Atlas Goldline 26T, Black',
    sku: '0089011122233',
    unit: 'pcs',
    unitPricePaise: 650050,
    openingStockMilli: 5000,
  });
  assert.deepEqual(result.rows[1], {
    lineNumber: 3,
    name: 'Loose Brake Cable',
    sku: '',
    unit: 'metre',
    unitPricePaise: 4525,
    openingStockMilli: 50500,
  });
});

test('parses realistic bicycle, toys, tricycles, walkers and accessories pilot catalog CSV', () => {
  const csv = [
    'name,sku,unit,price_rupees,opening_stock',
    'Hero Ranger 26T Mountain Bicycle,0089011100001,pcs,7450.00,4',
    'Kids Steel Tricycle with Canopy & Bell,0089011100002,pcs,2499.00,6',
    'Musical Folding Baby Walker (8-Wheel),0089011100003,pcs,1850.50,8',
    'Battery Ride-On Toy Jeep 12V,0089011100004,pcs,9200.00,2',
    'Alloy Bicycle Bell & LED Tail Light Combo,0089011100005,pcs,320.00,25',
    'Loose Galvanised Spokes Bundle,,pcs,8.50,200',
  ].join('\n');
  const result = parseProductCatalogCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, 6);
  assert.equal(result.rows[0].sku, '0089011100001');
  assert.equal(result.rows[0].unitPricePaise, 745000);
  assert.equal(result.rows[1].unitPricePaise, 249900);
  assert.equal(result.rows[2].unitPricePaise, 185050);
  assert.equal(result.rows[3].unitPricePaise, 920000);
  assert.equal(result.rows[4].unitPricePaise, 32000);
  assert.equal(result.rows[5].sku, '');
  assert.equal(result.rows[5].unitPricePaise, 850);
});

test('validates shipped physical acceptance package pilot-starter-catalog.csv fixture', () => {
  const fixturePath = path.resolve(
    __dirname,
    '../../docs/pilot/windows-physical-acceptance-package/pilot-starter-catalog.csv',
  );
  const csv = fs.readFileSync(fixturePath, 'utf8');
  const result = parseProductCatalogCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, 11);
  assert.equal(result.rows[0].sku, '0089011100001');
  assert.equal(result.rows[0].unitPricePaise, 745000);
  assert.equal(result.rows[9].unit, 'metre');
  assert.equal(result.rows[9].sku, '');
  assert.equal(result.rows[10].unitPricePaise, 850);
});

test('rejects duplicate SKUs, bad units, and malformed amounts with exact line numbers', () => {
  const csv = [
    'name,sku,unit,price_rupees,opening_stock',
    'Tube A,SKU-1,pcs,140.00,10',
    'Tube B,sku-1,pcs,150.00,10',
    'Bad Price,SKU-2,pcs,0,10',
    'Bad Unit,SKU-3,buckets,100.00,5',
  ].join('\n');
  const result = parseProductCatalogCsv(csv);
  assert.equal(result.rows.length, 1);
  assert.equal(result.errors.length, 3);
  assert.equal(result.errors[0].lineNumber, 3);
  assert.equal(result.errors[1].lineNumber, 4);
  assert.equal(result.errors[2].lineNumber, 5);
});

test('parses 7-column Indian retail CSV with category, purchase price, UOM normalization, and existing SKU duplicate detection', () => {
  const csv = [
    'product_name,barcode,category,purchase_price,selling_price,opening_quantity,uom',
    'Tata Salt Vacuum Evaporated,8904043901015,Staples,22.50,28.00,40,pack',
    'Loose Jeera Whole,JEERA-100,Spices,0.45,0.65,2500,g',
    'Duplicate Existing Item,8900000000999,Snacks,15.00,20.00,12,pcs',
  ].join('\n');
  const result = parseProductCatalogCsv(csv, ['8900000000999']);
  assert.equal(result.rows.length, 2);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].lineNumber, 4);
  assert.match(result.errors[0].message, /already exists/);
  assert.deepEqual(result.rows[0], {
    lineNumber: 2,
    name: 'Tata Salt Vacuum Evaporated',
    sku: '8904043901015',
    category: 'Staples',
    unit: 'pcs',
    purchasePricePaise: 2250,
    unitPricePaise: 2800,
    openingStockMilli: 40000,
  });
  assert.deepEqual(result.rows[1], {
    lineNumber: 3,
    name: 'Loose Jeera Whole',
    sku: 'JEERA-100',
    category: 'Spices',
    unit: 'kg',
    purchasePricePaise: 45000,
    unitPricePaise: 65000,
    openingStockMilli: 2500,
  });
});

test('parses optional HSN/GST columns with absent-versus-explicit-zero semantics', () => {
  const csv = [
    'name,sku,category,unit,purchase_price_rupees,price_rupees,opening_stock,hsn_sac,tax_classification,gst_rate,cess_rate,cess_fixed_rupees',
    'Inherited item,SKU-INHERIT,Staples,pcs,10.00,12.00,5,,,,,',
    'Explicit zero,SKU-ZERO,Staples,pcs,10.00,12.00,5,1101,taxable,0,0,0',
    'Taxed item,SKU-TAX,Spices,kg,40.00,55.00,2.5,0904,taxable,5.25,1.5,2.50',
  ].join('\n');
  const result = parseProductCatalogCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].tax, undefined, 'blank tax cells inherit shop defaults');
  assert.deepEqual(result.rows[1].tax, {
    hsnSac: '1101', classification: 'taxable', rateBps: 0, cessBps: 0, cessFixedPaise: 0,
  });
  assert.deepEqual(result.rows[2].tax, {
    hsnSac: '0904', classification: 'taxable', rateBps: 525, cessBps: 150, cessFixedPaise: 250,
  });
});

test('supports headerless 12-column tax-aware rows without changing 5/7-column behavior', () => {
  const csv = 'Headerless taxed,SKU-12,Staples,10.00,12.00,5,pcs,1101,zero_rated,0,0,0';
  const result = parseProductCatalogCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.rows[0].tax, {
    hsnSac: '1101', classification: 'zero_rated', rateBps: 0, cessBps: 0, cessFixedPaise: 0,
  });
});

test('never infers a statutory rate and rejects malformed tax cells strictly', () => {
  const hsnOnly = [
    'name,sku,unit,price_rupees,opening_stock,hsn_sac',
    'No rate,SKU-HSN,pcs,10.00,5,1101',
  ].join('\n');
  const missingRate = parseProductCatalogCsv(hsnOnly);
  assert.equal(missingRate.rows.length, 0);
  assert.match(missingRate.errors[0].message, /GST rate is required/);

  const invalid = [
    'name,sku,unit,price_rupees,opening_stock,hsn_sac,tax_classification,gst_rate',
    'Bad HSN,SKU-BAD-HSN,pcs,10.00,5,12,taxable,5',
    'Bad class,SKU-BAD-CLASS,pcs,10.00,5,1101,standard,5',
    'Bad rate,SKU-BAD-RATE,pcs,10.00,5,1101,taxable,100.01',
  ].join('\n');
  const result = parseProductCatalogCsv(invalid);
  assert.equal(result.rows.length, 0);
  assert.deepEqual(result.errors.map(error => error.lineNumber), [2, 3, 4]);
});

test('accepts common tax-column aliases and displays explicit zero distinctly from no override', () => {
  const csv = [
    'product_name,barcode,department,uom,cost_price,selling_price,opening_quantity,hsn_code,gst_treatment,gst_percent,cess_percent,fixed_cess',
    'Zero GST,SKU-Z,Staples,pcs,10.00,12.00,5,1101,zero rated,0,0,0.00',
    'No override,SKU-N,Staples,pcs,10.00,12.00,5,,,,,',
  ].join('\n');
  const result = parseProductCatalogCsv(csv);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.rows[0].tax, {
    hsnSac: '1101', classification: 'zero_rated', rateBps: 0, cessBps: 0, cessFixedPaise: 0,
  });
  assert.equal(result.rows[1].tax, undefined);
});
