/* eslint-disable @typescript-eslint/no-require-imports -- This harness intercepts the CommonJS loader to run real store commands. */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
let state,
  stateIndex = 0,
  initial;
const react = {
  createContext: () => ({ Provider: Symbol('provider') }),
  useContext: () => null,
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
  useRef: (value) => ({ current: value }),
  useState: (value) => {
    const i = stateIndex++;
    let local =
      i === 0
        ? (initial ?? (typeof value === 'function' ? value() : value))
        : i === 1
          ? true
          : typeof value === 'function'
            ? value()
            : value;
    if (i === 0) state = local;
    return [
      local,
      (next) => {
        local = typeof next === 'function' ? next(local) : next;
        if (i === 0) state = local;
      },
    ];
  },
};
const data = new Map();
global.window = {
  localStorage: {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  },
};

const originalLoad = Module._load;
Module._load = function (spec, parent, isMain) {
  if (spec === 'react') return react;
  if (spec === 'react/jsx-runtime')
    return {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
    };
  if (spec.startsWith('@/')) spec = path.join(root, spec.slice(2));
  return originalLoad.call(this, spec, parent, isMain);
};
for (const ext of ['.ts', '.tsx'])
  Module._extensions[ext] = function (mod, file) {
    const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
    mod._compile(output, file);
  };
const store = require(path.join(root, 'lib/store.tsx'));
function mount(seed, role = 'owner') {
  stateIndex = 0;
  initial = seed;
  const rendered = store.DukaanStoreProvider({
    children: null,
    initialIdentity: {
      userId: `test-${role}`,
      role,
      provider: 'local',
      displayName: 'Owner',
      expiresAt: null,
      remember: false,
    },
  });
  return rendered.props.children.props.value;
}
const product = {
  id: 'p-test',
  name: 'Soap',
  category: 'Goods',
  itemType: 'product',
  sellingPrice: 100,
  cost: 60,
  stock: 5,
  reorderLevel: 1,
  status: 'Active',
};

const assert = require('node:assert/strict');
const { customerBalance, businessDate } = require(path.join(root, 'lib/accounting.ts'));
const { mergeSnapshot, stateRecords, changesFor } = require(path.join(root, 'lib/sync/records.ts'));
let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok', name);
}
check('offline digital collections do not change stock, dues or invoices', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(global, 'navigator');
  Object.defineProperty(global, 'navigator', { configurable: true, value: { onLine: false } });
  try {
    const a = mount({ ...store.buildEmptyState(), products: [product], customers: [{ id: 'c1', name: 'A', openingBalance: 50, createdAt: '2026-10-24' }] });
    const beforeStock = state.products[0].stock;
    assert.equal(a.recordSale({ lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'UPI' }).ok, false);
    assert.equal(state.products[0].stock, beforeStock);
    assert.equal(state.transactions.length, 0);
    assert.equal(a.collectDue({ amount: 50, method: 'Bank Transfer', customerId: 'c1', reference: 'UTR-123456' }).ok, false);
    assert.equal(state.transactions.length, 0);
    assert.equal(a.createInvoice({ customerName: 'A', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 10 }], method: 'Cash', taxRate: 0 }).ok, true);
    const invoiceId = state.invoices[0].id;
    assert.equal(a.markInvoicePaid(invoiceId, 'Card', { reference: 'RRN-123456' }).ok, false);
    assert.equal(state.invoices[0].paymentStatus, 'pending');
    assert.equal(state.paymentRecords.length, 0);
    assert.equal(a.markInvoicePaid(invoiceId, 'Cash').ok, true);
  } finally {
    if (originalNavigator) Object.defineProperty(global, 'navigator', originalNavigator);
    else delete global.navigator;
  }
});
check('duplicate sale lines validate their combined stock', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  const result = a.recordSale({
    lines: [
      { productId: product.id, quantity: 3, rate: 100 },
      { productId: product.id, quantity: 3, rate: 100 },
    ],
    method: 'Cash',
  });
  assert.equal(result.ok, false);
  assert.equal(state.products[0].stock, 5);
  assert.equal(state.transactions.length, 0);
});
check('duplicate lines deduct the entire quantity exactly once', () => {
  const a = mount({
    ...store.buildEmptyState(),
    products: [{ ...product, stock: 10 }],
  });
  assert.equal(
    a.recordSale({
      lines: [
        { productId: product.id, quantity: 3, rate: 100 },
        { productId: product.id, quantity: 2, rate: 90 },
      ],
      method: 'Cash',
    }).ok,
    true,
  );
  assert.equal(state.products[0].stock, 5);
  assert.equal(
    state.stockMovements.reduce((n, m) => n + m.delta, 0),
    -5,
  );
  assert.equal(state.transactions.find((t) => t.type === 'sale').amount, 480);
});
check('repeated delivery lines keep the catalogue and stock ledger in agreement', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  assert.equal(
    a.recordStockInward({
      lines: [
        { productId: product.id, quantity: 2, cost: 60 },
        { productId: product.id, quantity: 3, cost: 60 },
      ],
      payment: { mode: 'credit' },
    }).ok,
    true,
  );
  assert.equal(state.products[0].stock, 10);
  assert.equal(
    state.stockMovements.reduce((sum, m) => sum + m.delta, 0),
    5,
  );
  assert.equal(state.transactions.find((t) => t.account === 'payables').amount, 300);
});
check('rapid successive actions read the latest committed stock', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  assert.equal(
    a.recordSale({
      lines: [{ productId: product.id, quantity: 3, rate: 100 }],
      method: 'Cash',
    }).ok,
    true,
  );
  assert.equal(
    a.recordSale({
      lines: [{ productId: product.id, quantity: 3, rate: 100 }],
      method: 'Cash',
    }).ok,
    false,
  );
});
check('invoice issue posts stock, net revenue, tax and customer dues', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  assert.equal(
    a.createInvoice({
      customerName: 'A',
      lines: [
        {
          productId: product.id,
          name: 'Soap',
          category: 'Goods',
          quantity: 1,
          unitPrice: 100,
        },
      ],
      method: 'Cash',
      taxRate: 18,
    }).ok,
    true,
  );
  assert.equal(state.products[0].stock, 4);
  assert.equal(state.invoices[0].totalAmount, 118);
  let money = require(path.join(root, 'lib/business-data.ts')).summarizeFinancials(
    state.transactions,
    state.products,
    state.customers,
  );
  assert.equal(money.revenue, 100);
  assert.equal(money.cogs, 60);
  assert.equal(money.netProfit, 40);
  assert.equal(money.customerReceivables, 118);
  assert.equal(money.cashIn, 0);
  const inv = state.invoices[0];
  const b = mount(state);
  assert.equal(b.markInvoicePaid(inv.id, 'Cash', { amount: 50 }).ok, true);
  assert.equal(state.invoices[0].paymentStatus, 'partial');
  assert.equal(
    b.markInvoicePaid(inv.id, 'Bank Transfer', {
      reference: 'UTR-123',
      amount: 68,
    }).ok,
    true,
  );
  assert.equal(state.invoices[0].paymentStatus, 'paid');
  assert.equal(state.paymentRecords[1].reference, 'UTR-123');
  assert.equal(b.markInvoicePaid(inv.id, 'Cash').ok, false);
  money = require(path.join(root, 'lib/business-data.ts')).summarizeFinancials(
    state.transactions,
    state.products,
    state.customers,
  );
  assert.equal(money.revenue, 100);
  assert.equal(money.customerReceivables, 0);
  assert.equal(money.cashIn, 118);
});
check('an invoice cannot be marked paid on credit or without a bank reference', () => {
  const a = mount(store.buildEmptyState());
  a.createInvoice({
    customerName: 'A',
    lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 10 }],
    method: 'Cash',
    taxRate: 0,
  });
  const id = state.invoices[0].id,
    b = mount(state);
  assert.equal(b.markInvoicePaid(id, 'Credit').ok, false);
  assert.equal(b.markInvoicePaid(id, 'Bank Transfer').ok, false);
});
check('customer collection changes the same balance every screen uses', () => {
  const c = {
    id: 'a',
    name: 'A',
    openingBalance: 100,
    createdAt: new Date().toISOString(),
  };
  const a = mount({ ...store.buildEmptyState(), customers: [c] });
  assert.equal(a.collectDue({ amount: 100, method: 'Cash', customerId: 'a' }).ok, true);
  assert.equal(customerBalance(c, state.transactions), 0);
  assert.equal(a.collectDue({ amount: 1, method: 'Cash', customerId: 'a' }).ok, false);
});
check('customer dues collections allocate to open invoices', () => {
  const a = mount(store.buildEmptyState());
  a.createInvoice({
    customerName: 'A',
    lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }],
    method: 'Cash',
    taxRate: 0,
  });
  const customer = state.customers[0],
    invoice = state.invoices[0],
    b = mount(state);
  assert.equal(b.collectDue({ amount: 40, method: 'Cash', customerId: customer.id }).ok, true);
  assert.equal(state.invoices[0].paymentStatus, 'partial');
  assert.equal(b.markInvoicePaid(invoice.id, 'Cash').ok, true);
  assert.equal(customerBalance(customer, state.transactions), 0);
  assert.equal(
    state.paymentRecords.reduce((sum, p) => sum + p.amount, 0),
    100,
  );
});
check('money retains paise and dates follow the business timezone', () => {
  const a = mount(store.buildEmptyState());
  a.createInvoice({
    customerName: 'A',
    lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 10 }],
    method: 'Cash',
    taxRate: 18,
  });
  assert.equal(state.invoices[0].tax, 1.8);
  assert.equal(businessDate(new Date('2026-10-21T18:45:00Z'), 'Asia/Kolkata'), '2026-10-22');
});
check('demo exploration can return to the untouched real business', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  a.loadDemoBusiness();
  assert.equal(state.demoMode, true);
  a.leaveDemo();
  assert.equal(state.demoMode, false);
  assert.equal(state.products[0].id, product.id);
});
check('every durable collection is represented in sync', () => {
  const seeded = store.buildSeedState(),
    keys = new Set(stateRecords(seeded).map((row) => row.kind));
  for (const key of ['invoices', 'paymentRecords', 'members', 'plans', 'subscriptions', 'stockMovements', 'audit'])
    assert(keys.has(key), key);
});
check('a populated device adopts another devices new ledger records', () => {
  let local = store.buildEmptyState();
  local.audit = [];
  const snapshot = {
    businessId: 'shop',
    generation: 0,
    records: [
      {
        kind: 'transactions',
        id: 't1',
        data: {
          id: 't1',
          type: 'sale',
          amount: 10,
          account: 'revenue',
          direction: 'in',
          date: '2026-10-21',
        },
        revision: 1,
      },
    ],
  };
  local = mergeSnapshot(local, snapshot);
  local = mergeSnapshot(local, {
    ...snapshot,
    records: [
      ...snapshot.records,
      {
        kind: 'transactions',
        id: 't2',
        data: { ...snapshot.records[0].data, id: 't2' },
        revision: 1,
      },
    ],
  });
  assert.equal(local.transactions.length, 2);
  assert.throws(() => mergeSnapshot(local, { ...snapshot, generation: 1 }), /reset/);
  assert.throws(() => mergeSnapshot(local, { ...snapshot, businessId: 'other' }), /different business/);
});
check('acknowledged saves preserve edits made while a request was in flight', () => {
  let local = { ...store.buildEmptyState(), products: [product] };
  local = mergeSnapshot(local, {
    businessId: 'shop',
    generation: 0,
    records: [],
  });
  const sent = local;
  const after = { ...local, products: [{ ...product, name: 'New name' }] };
  const row = stateRecords(sent).find((r) => r.kind === 'products');
  const merged = mergeSnapshot(after, { businessId: 'shop', generation: 0, records: [{ ...row, revision: 1 }] }, sent);
  assert.equal(merged.products[0].name, 'New name');
  assert(changesFor(merged).some((r) => r.kind === 'products'));
  const conflict = {
    ...merged,
    products: [{ ...merged.products[0], name: 'Local' }],
  };
  assert.throws(
    () =>
      mergeSnapshot(conflict, {
        businessId: 'shop',
        generation: 0,
        records: [{ ...row, data: { ...row.data, name: 'Remote' }, revision: 2 }],
      }),
    /same record/,
  );
});
check('a revoked device credential stays revoked through pull-before-push', () => {
  const credential = {
    id: 'bio',
    memberId: 'm',
    credentialId: 'credential',
    memberName: 'Member',
    createdAt: '2026-10-21',
    useCount: 0,
    attachment: 'platform',
    label: 'Desk',
  };
  let local = store.buildEmptyState();
  local.biometricCredentials = [credential];
  const snapshot = {
    businessId: 'shop',
    generation: 0,
    records: [{ kind: 'biometricCredentials', id: 'bio', data: credential, revision: 1 }],
  };
  local = mergeSnapshot(local, snapshot);
  local = { ...local, biometricCredentials: [] };
  local = mergeSnapshot(local, snapshot);
  assert.equal(local.biometricCredentials.length, 0);
  assert.equal(changesFor(local).find((r) => r.kind === 'biometricCredentials').data.revoked, true);
});
check('operation IDs replay one sale and reject an altered retry', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product], customers: [{ id: 'c1', name: 'A', openingBalance: 0, createdAt: '2026-10-24' }] });
  const input = { lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'Cash', customerId: 'c1', operationId: 'retry-sale' };
  assert.equal(a.recordSale(input).ok, true);
  const transactions = state.transactions.length;
  assert.equal(a.recordSale(input).ok, true);
  assert.equal(state.transactions.length, transactions);
  assert.equal(state.products[0].stock, 4);
  assert.equal(a.recordSale({ ...input, method: 'UPI' }).ok, false);
  assert.equal(state.transactions.length, transactions);
});
check('an invoice payment retry without an amount replays the original settlement', () => {
  const a = mount(store.buildEmptyState());
  assert.equal(a.createInvoice({ customerName: 'Retry', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  const invoiceId = state.invoices[0].id;
  const b = mount(state);
  assert.equal(b.markInvoicePaid(invoiceId, 'Cash', { operationId: 'retry-payment' }).ok, true);
  const transactions = state.transactions.length;
  const records = state.paymentRecords.length;
  assert.equal(b.markInvoicePaid(invoiceId, 'Cash', { operationId: 'retry-payment' }).ok, true);
  assert.equal(state.transactions.length, transactions);
  assert.equal(state.paymentRecords.length, records);
});
check('custom sale lines are part of the operation replay identity', () => {
  const a = mount(store.buildEmptyState());
  const input = { lines: [{ name: 'Custom service', category: 'Services', quantity: 1, rate: 100 }], method: 'Cash', operationId: 'custom-replay' };
  assert.equal(a.recordSale(input).ok, true);
  const transactions = state.transactions.length;
  assert.equal(a.recordSale(input).ok, true);
  assert.equal(state.transactions.length, transactions);
  assert.equal(a.recordSale({ ...input, lines: [{ ...input.lines[0], name: 'Changed service' }] }).ok, false);
  assert.equal(state.transactions.length, transactions);
});
check('an invoice retry can identify the saved customer only by id', () => {
  const customer = { id: 'c1', name: 'Saved Customer', phone: '9876543210', openingBalance: 0, createdAt: '2026-10-24' };
  const a = mount({ ...store.buildEmptyState(), customers: [customer] });
  const input = { customerId: 'c1', customerName: '', customerPhone: '', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0, operationId: 'saved-customer-invoice' };
  assert.equal(a.createInvoice(input).ok, true);
  assert.equal(a.createInvoice(input).ok, true);
  assert.equal(state.invoices.length, 1);
  assert.equal(state.invoices[0].customerId, 'c1');
});
check('blank counter rows, unknown accounts and phone-only invoices are atomic refusals', () => {
  const known = { id: 'known', name: 'Known', phone: '9876543210', openingBalance: 0, createdAt: '2026-10-24' };
  const a = mount({ ...store.buildEmptyState(), products: [product], customers: [known] });
  assert.equal(a.recordSale({ lines: [{ productId: '', quantity: 1, rate: 100 }], method: 'Cash', operationId: 'blank-counter' }).ok, false);
  assert.equal(state.transactions.length, 0);
  assert.equal(state.products[0].stock, 5);
  assert.equal(a.recordSale({ lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'Cash', customerId: 'missing', operationId: 'unknown-sale' }).ok, false);
  assert.equal(state.transactions.length, 0);
  assert.equal(a.createInvoice({ customerName: '', customerPhone: '9999999999', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0, operationId: 'phone-only' }).ok, false);
  assert.equal(a.createInvoice({ customerName: '', lines: [null], method: 'Cash', taxRate: 0, operationId: 'malformed-line' }).ok, false);
  assert.equal(state.invoices.length, 0);
  assert.equal(state.customers.length, 1);
});
check('a blank walk-in does not attach to an existing display-label account', () => {
  const a = mount(store.buildEmptyState());
  const lines = [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }];
  assert.equal(a.createInvoice({ customerName: 'Walk-in customer', lines, method: 'Cash', taxRate: 0, operationId: 'named-walkin' }).ok, true);
  assert.equal(state.customers.length, 1);
  assert.equal(a.createInvoice({ customerName: '', lines, method: 'Cash', taxRate: 0, operationId: 'blank-walkin' }).ok, true);
  assert.equal(state.invoices.length, 2);
  assert.equal(state.invoices[1].customerId, undefined);
  assert.equal(state.customers.length, 1);
});
check('invoice account matching rejects conflicts and requires an account for credit', () => {
  const known = { id: 'known', name: 'Known', phone: '9876543210', openingBalance: 0, createdAt: '2026-10-24' };
  const other = { id: 'other', name: 'Other', phone: '9876543210', openingBalance: 0, createdAt: '2026-10-24' };
  const a = mount({ ...store.buildEmptyState(), customers: [known, other] });
  const lines = [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }];
  assert.equal(a.createInvoice({ customerName: 'Known', customerPhone: '9999999999', lines, method: 'Cash', taxRate: 0 }).ok, false);
  assert.equal(a.createInvoice({ customerName: 'Known', customerPhone: '9876543210', lines, method: 'Cash', taxRate: 0 }).ok, false);
  assert.equal(state.invoices.length, 0);
  assert.equal(a.createInvoice({ customerName: 'New Person', lines, method: 'Credit', taxRate: 0 }).ok, false);
  assert.equal(state.customers.length, 2);
  assert.equal(state.invoices.length, 0);
  const b = mount({ ...store.buildEmptyState(), customers: [known] });
  assert.equal(b.createInvoice({ customerName: '', customerPhone: known.phone, lines, method: 'Cash', taxRate: 0, operationId: 'phone-account-invoice' }).ok, true);
  assert.equal(state.invoices[0].customerId, known.id);
  assert.equal(state.customers.length, 1);
});
check('customer, invoice, collection and payment retries preserve one operation', () => {
  const a = mount(store.buildEmptyState());
  const customerInput = { name: 'Replay Customer', phone: '9876543210', operationId: 'customer-replay' };
  assert.equal(a.addCustomer(customerInput).ok, true);
  assert.equal(a.addCustomer(customerInput).ok, true);
  assert.equal(state.customers.length, 1);
  assert.equal(a.addCustomer({ ...customerInput, phone: '9999999999' }).ok, false);
  assert.equal(state.customers.length, 1);

  const b = mount(store.buildEmptyState());
  const invoiceInput = { customerName: 'Invoice Replay', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0, operationId: 'invoice-replay' };
  assert.equal(b.createInvoice(invoiceInput).ok, true);
  assert.equal(b.createInvoice(invoiceInput).ok, true);
  assert.equal(state.invoices.length, 1);
  assert.equal(state.transactions.length, 2);
  assert.equal(b.createInvoice({ ...invoiceInput, taxRate: 5 }).ok, false);
  assert.equal(state.invoices.length, 1);
  assert.equal(state.transactions.length, 2);

  const customer = { id: 'c1', name: 'A', openingBalance: 100, createdAt: '2026-10-24' };
  const c = mount({ ...store.buildEmptyState(), customers: [customer] });
  const collectionInput = { amount: 40, method: 'Cash', customerId: 'c1', operationId: 'collection-replay' };
  assert.equal(c.collectDue(collectionInput).ok, true);
  assert.equal(c.collectDue(collectionInput).ok, true);
  assert.equal(state.transactions.length, 2);
  assert.equal(customerBalance(customer, state.transactions), 60);
  assert.equal(c.collectDue({ ...collectionInput, amount: 50 }).ok, false);
  assert.equal(state.transactions.length, 2);
  assert.equal(customerBalance(customer, state.transactions), 60);

  const d = mount(store.buildEmptyState());
  assert.equal(d.createInvoice({ customerName: 'Payment Replay', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  const invoiceId = state.invoices[0].id;
  const paymentInput = { amount: 40, operationId: 'payment-replay' };
  assert.equal(d.markInvoicePaid(invoiceId, 'Cash', paymentInput).ok, true);
  assert.equal(d.markInvoicePaid(invoiceId, 'Cash', paymentInput).ok, true);
  assert.equal(state.paymentRecords.length, 1);
  assert.equal(state.transactions.length, 4);
  assert.equal(d.markInvoicePaid(invoiceId, 'Cash', { ...paymentInput, amount: 50 }).ok, false);
  assert.equal(d.markInvoicePaid(invoiceId, 'Cash', { ...paymentInput, amount: 40.004 }).ok, false);
  assert.equal(state.paymentRecords.length, 1);
  assert.equal(state.transactions.length, 4);
});
check('exact digital retries remain idempotent after connectivity is lost', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(global, 'navigator');
  const offline = (fn) => {
    Object.defineProperty(global, 'navigator', { configurable: true, value: { onLine: false } });
    try { return fn(); } finally {
      if (originalNavigator) Object.defineProperty(global, 'navigator', originalNavigator);
      else delete global.navigator;
    }
  };
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  const sale = { lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'UPI', operationId: 'offline-sale' };
  assert.equal(a.recordSale(sale).ok, true);
  const saleTransactions = state.transactions.length;
  assert.equal(offline(() => a.recordSale(sale).ok), true);
  assert.equal(state.transactions.length, saleTransactions);
  assert.equal(state.products[0].stock, 4);

  const customer = { id: 'c1', name: 'A', openingBalance: 100, createdAt: '2026-10-24' };
  const b = mount({ ...store.buildEmptyState(), customers: [customer] });
  const collection = { amount: 40, method: 'UPI', customerId: 'c1', reference: 'UTR-123456', operationId: 'offline-collection' };
  assert.equal(b.collectDue(collection).ok, true);
  const collectionTransactions = state.transactions.length;
  assert.equal(offline(() => b.collectDue(collection).ok), true);
  assert.equal(state.transactions.length, collectionTransactions);

  const c = mount(store.buildEmptyState());
  assert.equal(c.createInvoice({ customerName: 'Offline Payment', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  const invoiceId = state.invoices[0].id;
  const payment = { amount: 40, reference: 'UTR-123456', operationId: 'offline-payment' };
  assert.equal(c.markInvoicePaid(invoiceId, 'UPI', payment).ok, true);
  const paymentTransactions = state.transactions.length;
  assert.equal(offline(() => c.markInvoicePaid(invoiceId, 'UPI', payment).ok), true);
  assert.equal(state.transactions.length, paymentTransactions);
  assert.equal(state.paymentRecords.length, 1);
});
check('cashier and auditor permissions cover indirect customer writes in demo mode', () => {
  const known = { id: 'known', name: 'Known', openingBalance: 0, createdAt: '2026-10-24' };
  const seed = { ...store.buildEmptyState(), demoMode: true, products: [product], customers: [known] };
  const cashier = mount(seed, 'cashier');
  assert.equal(cashier.addCustomer({ name: 'Cashier Created' }).ok, false);
  assert.equal(cashier.recordSale({ lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'Cash', customerName: 'New Person' }).ok, false);
  assert.equal(state.customers.length, 1);
  assert.equal(state.transactions.length, 0);
  assert.equal(cashier.createInvoice({ customerName: 'New Person', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, false);
  assert.equal(state.invoices.length, 0);
  assert.equal(cashier.recordSale({ lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'Cash', customerId: 'known' }).ok, true);
  assert.equal(state.transactions.length, 3);
  const walkIn = mount(seed, 'cashier');
  assert.equal(walkIn.createInvoice({ customerName: '', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  assert.equal(state.customers.length, 1);
  const auditor = mount(seed, 'auditor');
  assert.equal(auditor.recordSale({ lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'Cash' }).ok, false);
  assert.equal(state.transactions.length, 0);
});
check('foreign payment records cannot settle a local invoice', () => {
  const a = mount(store.buildEmptyState());
  assert.equal(a.createInvoice({ customerName: 'Isolation', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  const invoice = state.invoices[0], customer = state.customers[0];
  state.paymentRecords.push({ id: 'foreign-payment', businessId: 'other-business', invoiceId: invoice.id, customerId: customer.id, customerName: customer.name, amount: 100, paymentMethod: 'Cash', status: 'paid', paymentDate: new Date().toISOString(), gateway: 'Cash' });
  const b = mount(state);
  assert.equal(b.collectDue({ amount: 40, method: 'Cash', customerId: customer.id, operationId: 'isolation-collection' }).ok, true);
  const { invoiceBalance } = require(path.join(root, 'lib/invoices.ts'));
  assert.equal(invoiceBalance(state.invoices[0], state.paymentRecords), 60);
  assert.equal(state.invoices[0].paymentStatus, 'partial');
  assert.equal(state.paymentRecords.at(-1).businessId, invoice.businessId);
});
check('payment and collection amounts reject sub-paise input without posting', () => {
  const a = mount(store.buildEmptyState());
  assert.equal(a.createInvoice({ customerName: 'Paise', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  const invoiceId = state.invoices[0].id;
  assert.equal(a.markInvoicePaid(invoiceId, 'Cash', { amount: 100.004, operationId: 'sub-paise-payment' }).ok, false);
  assert.equal(state.paymentRecords.length, 0);
  const customer = { id: 'c1', name: 'Paise Customer', openingBalance: 100, createdAt: '2026-10-24' };
  const b = mount({ ...store.buildEmptyState(), customers: [customer] });
  assert.equal(b.collectDue({ amount: 40.001, method: 'Cash', customerId: 'c1', operationId: 'sub-paise-collection' }).ok, false);
  assert.equal(state.transactions.length, 0);
});
check('a foreign payment alone leaves the local invoice fully due', () => {
  const a = mount(store.buildEmptyState());
  assert.equal(a.createInvoice({ customerName: 'Isolation', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100 }], method: 'Cash', taxRate: 0 }).ok, true);
  const localInvoice = state.invoices[0];
  const foreign = { id: 'foreign-only-payment', businessId: 'other-business', invoiceId: localInvoice.id, customerId: state.customers[0].id, customerName: state.customers[0].name, amount: 100, paymentMethod: 'Cash', status: 'paid', paymentDate: new Date().toISOString(), gateway: 'Cash' };
  const seed = { ...state, paymentRecords: [foreign] };
  const b = mount(seed);
  const { invoiceBalance } = require(path.join(root, 'lib/invoices.ts'));
  assert.equal(invoiceBalance(localInvoice, seed.paymentRecords), 100);
  assert.equal(b.markInvoicePaid(localInvoice.id, 'Cash', { operationId: 'local-after-foreign' }).ok, true);
  assert.equal(state.invoices[0].paymentStatus, 'paid');
  assert.equal(state.paymentRecords.filter((record) => record.businessId === 'local').length, 1);
  assert.equal(state.paymentRecords.filter((record) => record.businessId === 'other-business').length, 1);
});
check('foreign invoices are not allocated or settled by a local customer', () => {
  const customer = { id: 'c1', name: 'A', openingBalance: 100, createdAt: '2026-10-24' };
  const foreignInvoice = { id: 'foreign-invoice', businessId: 'other-business', customerId: customer.id, customerName: customer.name, items: [], subtotal: 100, tax: 0, totalAmount: 100, paymentMethod: 'Cash', paymentStatus: 'pending', posted: true, createdAt: new Date().toISOString() };
  const a = mount({ ...store.buildEmptyState(), customers: [customer], invoices: [foreignInvoice] });
  assert.equal(a.collectDue({ amount: 40, method: 'Cash', customerId: customer.id, operationId: 'foreign-invoice-collection' }).ok, true);
  assert.equal(state.invoices[0].paymentStatus, 'pending');
  assert.equal(state.paymentRecords.length, 0);
  assert.equal(state.transactions.at(-1).invoiceId, undefined);
  assert.equal(a.markInvoicePaid(foreignInvoice.id, 'Cash', { operationId: 'foreign-invoice-settlement' }).ok, false);
  assert.equal(state.invoices[0].paymentStatus, 'pending');
  assert.equal(state.paymentRecords.length, 0);
});
check('custom replay survives blank product ID normalization', () => {
  const a = mount(store.buildEmptyState());
  const input = { lines: [{ productId: '', name: 'Custom service', category: 'Services', quantity: 1, rate: 100 }], method: 'Cash', operationId: 'normalized-custom-sale' };
  assert.equal(a.recordSale(input).ok, true);
  const normalized = { ...state, transactions: state.transactions.map((transaction) => ({ ...transaction, sourceLines: transaction.sourceLines?.map((line) => ({ ...line, productId: undefined })) })) };
  const b = mount(normalized);
  const count = state.transactions.length;
  assert.equal(b.recordSale(input).ok, true);
  assert.equal(state.transactions.length, count);
});
check('legacy custom sales cannot be replayed by total alone', () => {
  const a = mount(store.buildEmptyState());
  const input = { lines: [{ name: 'Custom service', category: 'Services', quantity: 1, rate: 100 }], method: 'Cash', operationId: 'legacy-custom-sale' };
  assert.equal(a.recordSale(input).ok, true);
  const legacy = { ...state, transactions: state.transactions.map((transaction) => ({ ...transaction, sourceLines: undefined })) };
  const b = mount(legacy);
  const count = state.transactions.length;
  assert.equal(b.recordSale({ ...input, lines: [{ ...input.lines[0], name: 'Changed service' }] }).ok, false);
  assert.equal(state.transactions.length, count);
});
check('legacy product sales retain exact replay fallback', () => {
  const a = mount({ ...store.buildEmptyState(), products: [product] });
  const input = { lines: [{ productId: product.id, quantity: 1, rate: 100 }], method: 'Cash', operationId: 'legacy-product-sale' };
  assert.equal(a.recordSale(input).ok, true);
  const legacy = { ...state, transactions: state.transactions.map((transaction) => ({ ...transaction, sourceLines: undefined })) };
  const b = mount(legacy);
  const count = state.transactions.length;
  assert.equal(b.recordSale(input).ok, true);
  assert.equal(state.transactions.length, count);
  assert.equal(state.products[0].stock, 4);
  assert.equal(b.recordSale({ ...input, lines: [{ ...input.lines[0], rate: 101 }] }).ok, false);
  assert.equal(state.transactions.length, count);
});
check('exact paise boundaries accept a valid paise amount and reject fractions', () => {
  const a = mount(store.buildEmptyState());
  assert.equal(a.createInvoice({ customerName: 'Paise boundary', lines: [{ name: 'Service', category: 'Services', quantity: 1, unitPrice: 100.01 }], method: 'Cash', taxRate: 0 }).ok, true);
  const invoiceId = state.invoices[0].id;
  assert.equal(a.markInvoicePaid(invoiceId, 'Cash', { amount: 100.01, operationId: 'exact-paise-payment' }).ok, true);
  assert.equal(state.invoices[0].paymentStatus, 'paid');
  assert.equal(state.paymentRecords.length, 1);
  const customer = { id: 'c1', name: 'Paise Customer', openingBalance: 100.01, createdAt: '2026-10-24' };
  const b = mount({ ...store.buildEmptyState(), customers: [customer] });
  assert.equal(b.collectDue({ amount: 40.01, method: 'Cash', customerId: 'c1', operationId: 'exact-paise-collection' }).ok, true);
  assert.equal(customerBalance(customer, state.transactions), 60);
  assert.equal(b.collectDue({ amount: 60.005, method: 'Cash', customerId: 'c1', operationId: 'fractional-paise-collection' }).ok, false);
  assert.equal(customerBalance(customer, state.transactions), 60);
});
console.log(passed + ' reliability scenarios passed');
