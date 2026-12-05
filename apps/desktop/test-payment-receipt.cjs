/* eslint-disable @typescript-eslint/no-require-imports -- Node receipt rendering harness. */
/* Render the real receipt component in Node. This is not browser/print acceptance. */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: filename,
  }).outputText, filename);
}
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { SavedInvoice } = require('./src/SavedInvoice.tsx');
const invoice = { id: 'split', invoiceNumber: 'S-1', businessName: 'Test shop', createdAt: '2026-11-11T04:00:00Z',
  tender: 'retail', customerId: 'c1', lines: [{ productId: 'p1', name: 'Product', unit: 'pcs', quantityMilli: 1000, unitPricePaise: 100000, totalPaise: 100000 }],
  subtotalPaise: 100000, taxPaise: 0, taxBasisPoints: 0, totalPaise: 100000 };
const payments = [ { id: 'p1', method: 'cash', amountPaise: 60000, reference: '' }, { id: 'p2', method: 'credit', amountPaise: 40000, reference: '' } ];
const render = props => renderToStaticMarkup(React.createElement(SavedInvoice, { invoice, payments, username: 'owner', ...props }));
test('real receipt renders full total, tender breakdown, and only the unpaid credit due', () => {
  const html = render({});
  assert.match(html, /Cash received<\/span><strong>₹600\.00/);
  assert.match(html, /Customer credit<\/span><strong>₹400\.00/);
  assert.match(html, /Saved total: ₹1,000\.00/);
  assert.match(html, /Amount due at sale: ₹400\.00/);
  for (const layout of ['58mm', '80mm', 'a4']) assert.match(html, new RegExp(`value="${layout}"`));
});
test('digital tender is still labelled unverified and is not customer udhar', () => {
  const html = render({ payments: [{ ...payments[0], amountPaise: 50000 }, { id: 'upi', method: 'upi', amountPaise: 10000, reference: 'UTR1' }, payments[1]] });
  assert.match(html, /UPI \(unverified\)/);
  assert.match(html, /Amount due at sale: ₹400\.00/);
});
test('missing payment breakdown blocks printing rather than showing zero debt', () => {
  const html = render({ payments: [] });
  assert.match(html, /disabled="">Print saved receipt/);
  assert.match(html, /Payment breakdown unavailable/);
  assert.doesNotMatch(html, /Amount due at sale: ₹0/);
});

const { classifyReceiptGst, matchingSaleSnapshot, receiptGstBlocked, ReceiptGstSummary } = require('./src/receipt-gst.tsx');
const gst = { documentId: invoice.id, kind: 'sale', componentsKnown: true, shopGstin: '03ABCDE1234F1Z5',
  taxablePaise: 90000, cgstPaise: 4500, sgstPaise: 4500, igstPaise: 0, cessPaise: 1000, discountPaise: 10000,
  exemptPaise: 0, nilPaise: 0, zeroRatedPaise: 0, nonGstPaise: 0, grossPaise: 100000,
  lines: [{ productId: 'p1', quantityMilli: 1000, hsnSac: '1234', discountPaise: 10000 }] };
test('GST snapshot must belong to this sale and match its recorded lines', () => {
  assert.equal(matchingSaleSnapshot(invoice, gst), true);
  for (const invalid of [{ ...gst, documentId: 'other' }, { ...gst, kind: 'purchase' },
    { ...gst, lines: [] }, { ...gst, lines: [{ ...gst.lines[0], quantityMilli: 2000 }] }]) {
    assert.equal(matchingSaleSnapshot(invoice, invalid), false);
  }
});
test('receipt summary displays stored GST and discounts, never invents historical components', () => {
  // The summary formats through the receipt's OWN money formatter (it must not
  // reach for a global locale), so the harness supplies one explicitly.
  const { formatPaiseDisplay } = require('./src/i18n/format.ts');
  const summary = (document, locale = 'en-IN') => renderToStaticMarkup(React.createElement(ReceiptGstSummary, {
    document, translate: s => s, money: paise => formatPaiseDisplay(paise, locale),
  }));
  assert.match(summary(gst), /Discount: ₹100\.00/);
  assert.match(summary(gst), /CGST: ₹45\.00/);
  assert.match(summary(gst), /Cess: ₹10\.00/);
  assert.match(summary(null), /No GST details were saved with this sale/);
  assert.doesNotMatch(summary(null), /₹0\.00/);
  assert.match(summary({ ...gst, componentsKnown: false }), /components were not recorded/);
  assert.doesNotMatch(summary({ ...gst, componentsKnown: false }), /CGST:/);

  // The GST lines belong to the receipt, so they follow the receipt's language
  // rather than the UI locale. An Assamese receipt must not print a Latin
  // taxable value under translated labels (the installed Windows failure).
  const { languageEntry } = require('./src/i18n/registry.ts');
  const assamese = summary(gst, languageEntry('as').locale);
  assert.match(assamese, /Discount: ₹১০০\.০০/);
  assert.match(assamese, /Taxable value: ₹৯০০\.০০/);
  assert.match(assamese, /CGST: ₹৪৫\.০০/);
  assert.doesNotMatch(assamese, /₹900\.00/, 'Assamese GST summary must not contain a Latin taxable value');
  assert.doesNotMatch(assamese, /[0-9]/, 'Assamese GST summary must not contain any Latin digit');
});

test('a failed read is never reported as historical absence', () => {
  // Only a confirmed null document means the sale carried no GST snapshot.
  assert.equal(classifyReceiptGst(invoice, null).status, 'absent');
  assert.equal(receiptGstBlocked({ status: 'absent' }), false);
  assert.equal(receiptGstBlocked({ status: 'loading' }), false);
  // Storage failure and permission refusal keep their own blocking state.
  assert.equal(receiptGstBlocked({ status: 'unreadable' }), true);
  assert.equal(receiptGstBlocked({ status: 'inconsistent' }), true);
});
test('only a matching, internally consistent snapshot may be printed', () => {
  assert.equal(classifyReceiptGst(invoice, gst).status, 'valid');
  const inconsistent = [
    { ...gst, grossPaise: invoice.totalPaise + 1 },
    { ...gst, grossPaise: 99999 },
    { ...gst, documentId: 'other-sale' },
    { ...gst, kind: 'sales_return' },
    { ...gst, lines: [] },
    { ...gst, lines: [{ ...gst.lines[0], quantityMilli: 2000 }] },
    { ...gst, cgstPaise: 4600 },
  ];
  for (const document of inconsistent) assert.equal(classifyReceiptGst(invoice, document).status, 'inconsistent', JSON.stringify(document));
  assert.equal(classifyReceiptGst(invoice, { ...gst, componentsKnown: false }).status, 'valid');
});
test('GST-disabled discounted snapshot reconciles the recorded legacy scalar tax', () => {
  const legacyInvoice = { ...invoice, subtotalPaise: 90000, taxPaise: 4500, totalPaise: 94500 };
  const legacy = { ...gst, componentsKnown: false, taxablePaise: 90000, cgstPaise: 0,
    sgstPaise: 0, igstPaise: 0, cessPaise: 0, grossPaise: 90000 };
  assert.equal(classifyReceiptGst(legacyInvoice, legacy).status, 'valid');
  assert.equal(classifyReceiptGst({ ...legacyInvoice, totalPaise: 94501 }, legacy).status, 'inconsistent');
  assert.equal(classifyReceiptGst(legacyInvoice, { ...legacy, taxablePaise: 89999 }).status, 'inconsistent');
});
