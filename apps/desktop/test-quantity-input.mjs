import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quantity, quantityInput } from './src/billing-types.ts';
import { setActiveFormattingLocale } from './src/i18n/format.ts';
import { parseFixedDecimal } from '../../packages/business-domain/src/fixed-decimal.ts';

test('editable quantity seeds stay Latin ASCII under a Bengali-digit UI locale', () => {
  setActiveFormattingLocale('bn-IN');
  try {
    // Display formatting remains localized...
    assert.equal(quantity(1000), '১');
    assert.equal(quantity(1250), '১.২৫');
    // ...but the editable-input seed is canonical Latin, identical to en-IN.
    assert.equal(quantityInput(1000), '1');
    assert.equal(quantityInput(1250), '1.25');
    assert.equal(quantityInput(1), '0.001');
    assert.equal(quantityInput(0), '0');
    // The fixed-decimal parser accepts only ASCII digits: a display-formatted
    // seed would parse to null (no preview, blocked sale) until retyped.
    assert.equal(parseFixedDecimal(quantityInput(1250), 3), 1250);
    assert.equal(parseFixedDecimal(quantity(1000), 3), null);
  } finally {
    setActiveFormattingLocale('en-IN');
  }
});

test('CheckoutPanel seeds every editable typedQuantity with quantityInput, never display quantity', () => {
  const source = readFileSync(new URL('./src/CheckoutPanel.tsx', import.meta.url), 'utf8');
  const offenders = [];
  for (const [index, line] of source.split('\n').entries()) {
    if (line.includes('typedQuantity:') && /\bquantity\(/.test(line)) offenders.push(`${index + 1}: ${line.trim()}`);
  }
  assert.deepEqual(offenders, []);
  // The scan-restore fallback seeds typedQuantity through the `restored`
  // variable rather than a typedQuantity: literal on the same line.
  assert.equal(/const restored =[^;]*\bquantity\(/.test(source), false);
});

test('SupplierPanel seeds its editable order-line quantity with quantityInput, never display quantity', () => {
  const source = readFileSync(new URL('./src/SupplierPanel.tsx', import.meta.url), 'utf8');
  assert.equal(/quantity:\s*quantity\(/.test(source), false);
});
