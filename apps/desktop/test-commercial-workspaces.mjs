import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = name => readFileSync(new URL(`./src/${name}`, import.meta.url), 'utf8');
const en = JSON.parse(source('locales/en.json'));
const as = JSON.parse(source('locales/as.json'));
const customer = source('CustomerPanel.tsx');
const supplier = source('SupplierPanel.tsx');
const retail = source('RetailPanel.tsx');
const styles = source('commercial-workspaces.css');

test('new commercial-workspace phrases have English/Assamese catalogue parity', () => {
  assert.deepEqual(Object.keys(as).sort(), Object.keys(en).sort());
  for (const phrase of [
    'Customer accounts', 'Customer profile', 'No customers found', 'Available credit',
    'Contact details are restricted', 'Select a customer', 'Purchasing', 'Supplier profile',
    'Follow each order from approval and delivery through invoices, payments and returns.',
    'Select a supplier', 'Payment register', 'Offline payment status',
    'UPI and card records are not verified by a payment gateway. A manual bank-statement match is separate from external verification.',
  ]) {
    assert.ok(en[phrase], `English phrase missing: ${phrase}`);
    assert.ok(as[phrase], `Assamese phrase missing: ${phrase}`);
    assert.notEqual(as[phrase], phrase, `Assamese phrase has no translation: ${phrase}`);
  }
});

test('customer presentation distinguishes balance, credit capacity and collections', () => {
  assert.match(customer, /Outstanding balance/);
  assert.match(customer, /Available credit/);
  assert.match(customer, /Cash repayment/);
  assert.match(customer, /statement && manage/);
  assert.match(customer, /Contact details are restricted/);
  assert.match(customer, /manage \? \(c\.phone/);
  assert.match(customer, /role=\{failed \? 'alert' : 'status'\}/);
  assert.match(customer, /Retry the same entry/);
  assert.doesNotMatch(customer, /readOnly value=\{receipt\.operationId\}/);
  assert.match(customer, /<details ref=\{profileDisclosure\} className="directory-create">/);
  assert.match(customer, /profileDisclosure\.current\.open = false/);
});

test('supplier workflows keep existing native purchasing lifecycle commands', () => {
  for (const command of [
    'find_local_suppliers', 'read_supplier_statement', 'create_purchase_order',
    'post_goods_receipt', 'post_supplier_invoice', 'post_supplier_payment',
    'post_purchase_return', 'record_supplier_tax',
  ]) assert.ok(supplier.includes(command), `Missing existing native command ${command}`);
  assert.match(supplier, /role !== 'cashier'/);
  assert.match(supplier, /purchase-lifecycle/);
  assert.match(supplier, /Damaged goods do not enter stock or the payable\./);
  assert.match(supplier, /The payable is already recorded\./);
  assert.match(supplier, /<details ref=\{profileDisclosure\} className="directory-create">/);
  assert.match(supplier, /profileDisclosure\.current\.open = false/);
});

test('payment register makes unverified, pending and manually reconciled states explicit', () => {
  assert.match(retail, /not verified by a payment gateway/);
  assert.match(retail, /manually_reconciled/);
  assert.match(retail, /settlement-\$\{p\.status\}/);
  assert.match(retail, /Review manual match/);
  assert.match(retail, /Manual matches do not verify a payment externally\./);
  assert.doesNotMatch(retail, /Payment ID: \{p\.id\}/);
});

test('commercial workspaces are responsive, token-driven and reduced-motion aware', () => {
  assert.match(styles, /@media \(max-width: 980px\)/);
  assert.match(styles, /@media \(max-width: 620px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /:focus-visible/);
  assert.doesNotMatch(styles, /#[0-9a-fA-F]{3,8}\b/);
});
