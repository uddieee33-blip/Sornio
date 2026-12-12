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

test('checkout discloses the optional discount form only on request', () => {
  const checkout = source('CheckoutPanel.tsx');
  assert.match(checkout, /const \[discountFormOpen, setDiscountFormOpen\] = useState\(false\)/,
    'the discount form must default to collapsed');
  assert.match(checkout, /discountFormOpen \? <div className="discount-form">/,
    'the discount form must be conditional on the disclosure state');
  assert.match(checkout, /Apply discount/);
  assert.match(checkout, /setDiscountFormOpen\(true\)/);
  assert.match(checkout, /setDiscountFormOpen\(false\)/);
  // The native acceptance harness must open the disclosure before filling it.
  const native = readFileSync(new URL('./native_gst_scenario.py', import.meta.url), 'utf8');
  const open = native.indexOf('activate("Add discount")');
  const type = native.indexOf('\n    select_discount_type()');
  const apply = native.indexOf('activate("Apply discount")');
  assert.ok(open >= 0 && type > open && apply > type,
    'the native harness must open the discount form before choosing a type and applying it');
});

test('commercial workspaces are responsive, token-driven and reduced-motion aware', () => {
  assert.match(styles, /@media \(max-width: 980px\)/);
  assert.match(styles, /@media \(max-width: 620px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /:focus-visible/);
  assert.doesNotMatch(styles, /#[0-9a-fA-F]{3,8}\b/);
});

test('settings categories appear only when their panel actually renders', () => {
  const hub = source('SettingsHub.tsx');
  const main = source('main.tsx');
  // Empty categories must be hidden at the source, not merely unpicked.
  assert.match(hub, /export function hasVisibleSettingsCategory\(category: SettingsCategory, ready: SettingsReadiness\): boolean/);
  assert.match(hub, /if \(category === 'billing-taxes'\) return ready\.shopProfile;/);
  assert.match(hub, /if \(category === 'my-business'\) return true;/);
  assert.match(main, /const visibleSettingsCategories = settingsCategoriesFor\(owner\)\s*\.filter\(category => hasVisibleSettingsCategory\(category\.id, settingsReadiness\)\)/);
  assert.match(main, /hidden=\{!\(settingsReadiness\.shopProfile && \(effectiveSettingsCategory === 'all' \|\| effectiveSettingsCategory === 'billing-taxes'\)\)\}/);
  // The hub must honour the caller's readiness list rather than re-deriving it.
  assert.match(hub, /visibleCategories\.includes\(category\.id\)/);
  // A category that becomes unavailable must not leave a stale selection: the
  // rendered category is derived, so a hidden selection reads as the full list.
  assert.match(main, /const effectiveSettingsCategory = settingsCategory !== 'all'[\s\S]{0,200}visibleSettingsCategories\.some\(category => category\.id === settingsCategory\)[\s\S]{0,80}: settingsCategory;/);
  assert.match(main, /<SettingsHub active=\{effectiveSettingsCategory\}/);
});

test('finance reports use one underline tab strip, not nine boxed buttons', () => {
  const finance = source('FinancePanel.tsx');
  assert.match(finance, /<div className="workspace-tabs-bar">/);
  assert.match(finance, /className="finance-tabs" role="tablist"/);
  assert.doesNotMatch(finance, /finance-tabs button\.selected/);
  const styles = readFileSync(new URL('./src/workspace.css', import.meta.url), 'utf8');
  assert.match(styles, /\.finance-tabs \{[\s\S]{0,200}overflow-x: auto;/);
  // The strip must be a real no-wrap flex row: without `display:flex` the
  // buttons wrap to a second row at 1024px instead of scrolling, which moves
  // the report panel and breaks the stable layout the strip exists to give.
  assert.match(styles, /\.finance-tabs \{[\s\S]{0,120}display: flex;[\s\S]{0,120}flex-wrap: nowrap;/);
  assert.match(styles, /\.finance-tabs button\[aria-selected="true"\] \{[\s\S]{0,200}inset 0 -2px 0 var\(--accent\)/);
  assert.doesNotMatch(styles, /\.finance-tabs button \{[\s\S]{0,200}border-radius: var\(--radius-control\)/);
});
