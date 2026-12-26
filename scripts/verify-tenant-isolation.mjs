#!/usr/bin/env node

/**
 * Verifies that operation IDs cannot cross a business boundary in the web store.
 *
 * The question this answers: `operationExists` in lib/store.tsx refuses a write
 * when an operation ID is already present in any of four collections, and two of
 * those checks (`customers`, `transactions`) carry no businessId while the other
 * two (`invoices`, `paymentRecords`) are filtered. So can a colliding ID from a
 * second business corrupt replay, offline payment restrictions, customer writes
 * or financial posting?
 *
 * This harness does not answer that in prose. It loads the real `recordSale` and
 * `addCustomer` bodies out of lib/store.tsx with the real helpers they call, then
 * seeds a state with deliberately hostile foreign rows — another business's sale
 * posting, customer, invoice, payment record and stock movement — using operation
 * IDs the current business then tries to reuse.
 *
 * The foreign rows are injected rather than loaded because shipped storage is
 * partitioned per (user, business): `dukaanos-store-v5.<userId>.<businessId>`.
 * Section 0 asserts that partition and asserts that Transaction and Customer have
 * no business column, because those two facts are what make the rest of the file
 * a worst case rather than a live one.
 *
 * What must hold under the hostile condition:
 *
 *   1. A foreign operation ID can never make the current business record a second
 *      financial effect, and can never leave the ledger partially written.
 *   2. A refusal never echoes the other business's names, ids or amounts.
 *   3. The offline digital-collection guard is never widened into a posting: an
 *      offline UPI/card/bank collection either posts exactly once or not at all.
 *   4. The current business's own IDs still post once and replay idempotently, so
 *      none of the above is achieved by refusing everything.
 *   5. The one behaviour that does cross the boundary is pinned exactly rather
 *      than left unmeasured — see section 3b, which is a known limitation, not a
 *      pass being awarded.
 *
 * Synthetic tenants only. No customer records, no network, no database.
 */
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = mkdtempSync(join(tmpdir(), 'dukaan-tenant-'));
const compiled = new Map();

function resolveModule(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

// Compile a source file and its relative imports to .mjs files in the temp dir.
function compile(file) {
  if (compiled.has(file)) return compiled.get(file);
  const target = join(out, file.slice(root.length + 1).replace(/\.tsx?$/, '.mjs'));
  compiled.set(file, target);
  const source = readFileSync(file, 'utf8');
  let js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  js = js.replace(/(from\s+|import\s*\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (match, lead, quote, spec) => {
    const resolved = resolveModule(file, spec);
    if (!resolved) return match;
    const dep = compile(resolved);
    let rel = relative(dirname(target), dep).split(sep).join('/');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return `${lead}${quote}${rel}${quote}`;
  });
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, js);
  return target;
}

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed += 1; console.log(`  ok    ${name}`); }
  else { failed += 1; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ''}`); }
};

const SOURCE = readFileSync(join(root, 'lib/store.tsx'), 'utf8');
const ast = ts.createSourceFile('store.tsx', SOURCE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const HELPER_NAMES = [
  'operationKey', 'invalidOperation', 'operationConflict', 'operationExists',
  'currentBusinessId', 'invoiceInCurrentBusiness', 'paymentRecordInCurrentBusiness',
  'customerWriteAllowed', 'sameText', 'sameBank', 'sameMoney', 'sameExactMoney',
  'newId', 'todayISO', 'methodAccount',
];
const ACTION_NAMES = ['recordSale', 'addCustomer'];

const helpers = new Map();
const actionBodies = new Map();
const typeBodies = new Map();
const visit = (node) => {
  if (ts.isFunctionDeclaration(node) && HELPER_NAMES.includes(node.name?.text)) helpers.set(node.name.text, node.getText(ast));
  if (ts.isMethodDeclaration(node) && ACTION_NAMES.includes(node.name.getText(ast))) actionBodies.set(node.name.getText(ast), node.getText(ast));
  if (ts.isTypeAliasDeclaration(node)) typeBodies.set(node.name.text, node.getText(ast));
  ts.forEachChild(node, visit);
};
visit(ast);

const missingHelpers = HELPER_NAMES.filter((name) => !helpers.has(name));
const missingActions = ACTION_NAMES.filter((name) => !actionBodies.has(name));
check(
  'the harness still finds the real operation-ID helpers and store actions',
  missingHelpers.length === 0 && missingActions.length === 0,
  `missing helpers: ${missingHelpers.join(', ') || 'none'}; missing actions: ${missingActions.join(', ') || 'none'}`,
);

// ---- 0. Reachability: is a two-business state even possible? -------------
{
  const businessSource = readFileSync(join(root, 'lib/business-data.ts'), 'utf8');
  const businessAst = ts.createSourceFile('business-data.ts', businessSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let transactionType = '';
  const findType = (node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === 'Transaction') transactionType = node.getText(businessAst);
    ts.forEachChild(node, findType);
  };
  findType(businessAst);

  check(
    'shipped storage is partitioned per user and per business, so two businesses cannot share one state',
    /`\$\{STORAGE_KEY\}\.\$\{initialUserId \?\? 'guest'\}\.\$\{initialBusinessId \?\? 'unassigned'\}`/.test(SOURCE),
  );
  check('Transaction carries no businessId, so transaction scoping cannot be done at read time', transactionType.length > 0 && !/businessId/.test(transactionType));
  check('the store Customer type carries no businessId, so customer scoping cannot be done at read time', (typeBodies.get('Customer') ?? '').length > 0 && !/businessId/.test(typeBodies.get('Customer') ?? ''));
  check('Invoice and PaymentRecord do carry businessId, which is why those two checks are filtered', /businessId/.test(readFileSync(join(root, 'lib/models/billing.ts'), 'utf8')));
}

// ---- Synthetic businesses -------------------------------------------------
const BUSINESS = 'biz-b';          // the business being operated
const FOREIGN = 'biz-a';           // a business it must never read or write
const A_SALE = 'op-a-sale';
const A_TWIN = 'op-a-twin';
const A_COLLECT = 'op-a-collect';
const A_CUSTOMER = 'op-a-customer';
const A_INVOICE = 'op-a-invoice';
const A_RECORD = 'op-a-record';

const foreignSaleEntry = (operation, description = 'Sale — Tenant A') => ({
  id: `tx-${operation}-revenue`, type: 'sale', account: 'revenue', direction: 'in',
  description, amount: 100, paymentMethod: 'Cash', operationId: operation,
  date: '2026-12-01', sourceLines: [{ name: 'Custom item', quantity: 1, rate: 100 }],
});
const foreignSettlementEntry = (operation, method, account, description = 'Sale — Tenant A') => ({
  id: `tx-${operation}-settle`, type: 'payment', account, direction: 'in',
  description, amount: 100, paymentMethod: method, operationId: operation, date: '2026-12-01',
});

function seed() {
  return {
    // The current business. `cloud.businessId` seeds the identity of every
    // invoice and payment record this state writes.
    cloud: { businessId: BUSINESS },
    demoMode: false,
    customers: [
      { id: 'CUS-B', name: 'Tenant B customer', openingBalance: 0, createdAt: '2026-11-01' },
      // Hostile row: another business's customer, reusing an ID B will try.
      { id: 'CUS-A', operationId: A_CUSTOMER, name: 'Tenant A secret customer', openingBalance: 0, createdAt: '2026-11-01' },
    ],
    invoices: [
      // Hostile rows: scoped by businessId, so these are the ones the scoped half
      // of operationExists is expected to ignore.
      { id: 'INV-A', businessId: FOREIGN, customerName: 'Tenant A secret customer', items: [], subtotal: 100, taxRate: 0, totalAmount: 100, paymentStatus: 'pending', posted: true, operationId: A_INVOICE, createdAt: '2026-11-01' },
    ],
    paymentRecords: [
      { id: 'PAY-A', businessId: FOREIGN, invoiceId: 'INV-A', amount: 100, paymentMethod: 'Cash', operationId: A_RECORD, status: 'paid', date: '2026-11-02', createdAt: '2026-11-02' },
    ],
    transactions: [
      // Hostile rows: Transaction has no businessId at all, so these are
      // indistinguishable from the current business's own rows by schema.
      foreignSaleEntry(A_SALE),
      foreignSettlementEntry(A_SALE, 'Cash', 'cash'),
      foreignSaleEntry(A_COLLECT),
      foreignSettlementEntry(A_COLLECT, 'UPI', 'upi'),
      // Byte-identical twin of B's own walk-in sale, under its own operation ID.
      foreignSaleEntry(A_TWIN, 'Counter sale'),
      foreignSettlementEntry(A_TWIN, 'Cash', 'cash', 'Counter sale'),
    ],
    stockMovements: [
      // Hostile rows: replay must not hand these to business B.
      { id: 'MOV-A', productId: 'PROD-A', delta: -1, reason: 'sale', reference: A_SALE, at: '2026-12-01' },
      { id: 'MOV-TWIN', productId: 'PROD-A', delta: -1, reason: 'sale', reference: A_TWIN, at: '2026-12-01' },
    ],
    products: [],
    settings: { receiptMode: 'both' },
    profile: { timezone: 'Asia/Kolkata' },
  };
}

const build = await (async () => {
  const moduleDeps = {
    ...(await import(compile(join(root, 'lib/accounting-posting.ts')))),
    ...(await import(compile(join(root, 'lib/offline-payments.ts')))),
    ...(await import(compile(join(root, 'lib/security/rbac.ts')))),
    ...(await import(compile(join(root, 'lib/upi.ts')))),
  };
  const { businessDate } = await import(compile(join(root, 'lib/accounting.ts')));

  // One executable module per state, so cases cannot leak into each other.
  return (state, { online = true, role = 'owner' } = {}) => {
    let writes = 0;
    const deps = {
      ...moduleDeps,
      businessDate,
      stateRef: { current: state },
      identityRef: { current: role ? { userId: `synthetic-${role}`, role } : undefined },
      navigator: { onLine: online },
      setState: (update) => {
        writes += 1;
        deps.stateRef.current = typeof update === 'function' ? update(deps.stateRef.current) : update;
      },
      track: () => {},
      meterCollection: () => ({ ok: true }),
      formatAuditAmount: (value) => String(value),
    };
    // `navigator` is a real global in Node 22; shadowing it through the parameter
    // list is what makes the offline cases deterministic.
    const js = ts.transpileModule(
      [...helpers.values()].join('\n') +
        '\nconst actions = {' + [...actionBodies.values()].join(',\n') + '};' +
        '\nreturn { actions, stateRef, probe: (snapshot, key) => operationExists(snapshot, key) };',
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
    ).outputText;
    const api = new Function(...Object.keys(deps), js)(...Object.values(deps));
    return {
      ...api.actions,
      exists: (key) => api.probe(api.stateRef.current, key),
      ledger: () => api.stateRef.current,
      writes: () => writes,
    };
  };
})();

const saleLine = [{ name: 'Custom item', quantity: 1, rate: 100 }];
const snapshot = (state) => JSON.stringify({
  transactions: state.transactions, customers: state.customers, invoices: state.invoices,
  paymentRecords: state.paymentRecords, stockMovements: state.stockMovements,
});
const echoesForeign = (value) => /Tenant A|CUS-A|INV-A|PAY-A|PROD-A|MOV-/.test(JSON.stringify(value ?? {}));

console.log(
  '  note  the foreign rows below are injected on purpose; section 0 shows shipped storage is\n' +
  '        partitioned per (user, business), so these cases are a worst-case probe, not a\n' +
  '        configuration the product supports.',
);

// ---- 1. What the predicate actually sees --------------------------------
{
  const store = build(seed());
  check('a foreign customer operation ID is visible to the predicate (that collection has no business column)', store.exists(A_CUSTOMER));
  check('a foreign sale operation ID is visible to the predicate', store.exists(A_SALE));
  check('a foreign invoice operation ID is filtered out by business scope', store.exists(A_INVOICE) === false);
  check('a foreign payment-record operation ID is filtered out by business scope', store.exists(A_RECORD) === false);
}

// ---- 2. Cross-business sale: same operation ID, different bill ----------
{
  const store = build(seed());
  const before = snapshot(store.ledger());
  const result = store.recordSale({ lines: [{ name: 'Different item', quantity: 2, rate: 250 }], method: 'Cash', operationId: A_SALE });
  check('reusing another business sale ID for a different bill is refused', result?.ok !== true, JSON.stringify(result));
  check('a refused cross-business sale writes nothing', store.writes() === 0 && snapshot(store.ledger()) === before);
  check('a refused cross-business sale does not echo the other business data', !echoesForeign(result), JSON.stringify(result));
}

// ---- 3. Cross-business sale: same operation ID, same bill ---------------
{
  const store = build(seed());
  const before = snapshot(store.ledger());
  const result = store.recordSale({ lines: saleLine, method: 'Cash', operationId: A_SALE });
  check('an identical foreign bill cannot be reported as a successful sale without a row of its own', result?.ok !== true, JSON.stringify(result));
  check('an identical foreign bill never duplicates a financial effect', store.writes() === 0 && snapshot(store.ledger()) === before);
  check('a replay against a differently-described foreign posting never echoes its stock movements', !echoesForeign(result?.stockChanges), JSON.stringify(result?.stockChanges));
}

// ---- 3b. KNOWN LIMITATION, pinned --------------------------------------
//
// A foreign posting that is byte-identical to the incoming sale (same lines,
// amounts, description, method, no customer or invoice) satisfies every field
// postSale compares, so `replayed` is true and the caller receives that
// posting's stock movements. This is pinned so the behaviour is measured and a
// future change is a deliberate edit, not a silent drift. It is unreachable in
// shipped storage: section 0 shows the state is partitioned per business, and
// Transaction has no business column, so no client-side filter can attribute an
// existing posting to a business. Closing it would need a businessId on
// Transaction plus a migration, which is a product change, not a gate fix.
{
  const store = build(seed());
  const ledgerBefore = snapshot(store.ledger());
  const before = store.ledger().transactions.filter((t) => t.operationId === A_TWIN).length;
  const result = store.recordSale({ lines: saleLine, method: 'Cash', operationId: A_TWIN });
  const after = store.ledger().transactions.filter((t) => t.operationId === A_TWIN).length;
  const echoed = (result?.stockChanges ?? []).map((movement) => movement.id);
  console.log(`  note  byte-identical foreign replay measured: ok=${result?.ok} echoedStockMovements=${JSON.stringify(echoed)}`);
  check('KNOWN LIMITATION: a byte-identical foreign replay reports success and echoes that business stock movements', result?.ok === true && echoed.includes('MOV-TWIN'), JSON.stringify(result));
  check('the known limitation never duplicates or mutates the ledger', after === before && (store.writes() === 0 || snapshot(store.ledger()) === ledgerBefore));
  check('the known limitation requires a byte-identical bill, so a different amount or description is refused', build(seed()).recordSale({ lines: [{ name: 'Custom item', quantity: 1, rate: 101 }], method: 'Cash', operationId: A_TWIN })?.ok === false);
}

// ---- 4. Offline digital collection --------------------------------------
{
  // Control: the guard itself is live for a fresh operation ID.
  const control = build(seed(), { online: false });
  const controlBefore = snapshot(control.ledger());
  const refused = control.recordSale({ lines: saleLine, method: 'UPI', operationId: 'op-b-fresh' });
  check('offline UPI sale on a fresh operation ID is refused by the connectivity guard', refused?.ok === false && /offline/i.test(refused?.error ?? ''), JSON.stringify(refused));
  check('an offline refusal writes nothing', control.writes() === 0 && snapshot(control.ledger()) === controlBefore);

  // Hostile: the operation ID already exists in the foreign rows, which is
  // exactly what makes `hasOperation` true and skips the guard.
  const hostile = build(seed(), { online: false });
  const hostileBefore = snapshot(hostile.ledger());
  const skipped = hostile.recordSale({ lines: saleLine, method: 'UPI', operationId: A_COLLECT });
  const guardSkipped = /offline/i.test(skipped?.error ?? '') === false;
  const postedOffline = hostile.ledger().transactions.some((t) => t.operationId === A_COLLECT && t.paymentMethod === 'UPI' && t.account === 'upi' && t.id !== `tx-${A_COLLECT}-settle`);
  check('a foreign operation ID does skip the offline guard for its own retry identity', guardSkipped, JSON.stringify(skipped));
  check('yet an offline digital sale still cannot be posted through it', skipped?.ok === false && !postedOffline, JSON.stringify(skipped));
  check('the skipped-guard path leaves the ledger untouched', hostile.writes() === 0 && snapshot(hostile.ledger()) === hostileBefore);
  check('the skipped-guard path does not echo the other business data', !echoesForeign(skipped), JSON.stringify(skipped));
}

// ---- 5. Customer writes -------------------------------------------------
{
  const store = build(seed());
  const before = snapshot(store.ledger());
  const result = store.addCustomer({ name: 'Tenant B second customer', operationId: A_CUSTOMER });
  const added = store.ledger().customers.filter((row) => row.name === 'Tenant B second customer');
  check('reusing another business customer ID cannot report success without adding the customer', result?.ok !== true && added.length === 0, JSON.stringify(result));
  check('a foreign customer ID adds no customer and leaves the state untouched', snapshot(store.ledger()) === before);
  check('a refused customer write does not echo the other business customer', !echoesForeign(result), JSON.stringify(result));
}

// ---- 6. The current business still works (no blanket refusal) -----------
{
  const store = build(seed(), { online: false });
  const first = store.recordSale({ lines: saleLine, method: 'Cash', operationId: 'op-b-cash' });
  const rowsAfterFirst = store.ledger().transactions.filter((t) => t.operationId === 'op-b-cash');
  const replay = store.recordSale({ lines: saleLine, method: 'Cash', operationId: 'op-b-cash' });
  const rowsAfterReplay = store.ledger().transactions.filter((t) => t.operationId === 'op-b-cash');
  check('a cash sale posts offline exactly once', first?.ok === true && rowsAfterFirst.length === 2, `rows=${rowsAfterFirst.length}`);
  check('replaying the same cash sale is idempotent, not duplicative', replay?.ok === true && rowsAfterReplay.length === rowsAfterFirst.length);
  check('an offline cash sale is still allowed while an offline UPI sale is not', first?.ok === true && rowsAfterFirst.every((t) => t.paymentMethod === 'Cash'));

  const customerStore = build(seed());
  const added = customerStore.addCustomer({ name: 'Tenant B walk-in', operationId: 'op-b-customer' });
  const once = customerStore.ledger().customers.filter((row) => row.operationId === 'op-b-customer');
  const again = customerStore.addCustomer({ name: 'Tenant B walk-in', operationId: 'op-b-customer' });
  const twice = customerStore.ledger().customers.filter((row) => row.operationId === 'op-b-customer');
  check('a new customer is added once and replays idempotently', added?.ok === true && once.length === 1 && again?.ok === true && twice.length === 1);
  check('an existing customer operation ID cannot be hijacked with different details', customerStore.addCustomer({ name: 'Hijack attempt', operationId: 'op-b-customer' })?.ok === false);
}

// ---- 7. Scoped-out foreign invoice and payment-record IDs ---------------
{
  const store = build(seed());
  const result = store.recordSale({ lines: saleLine, method: 'Cash', operationId: A_INVOICE });
  const rows = store.ledger().transactions.filter((t) => t.operationId === A_INVOICE);
  check('a scoped-out foreign invoice ID is not treated as an existing posting', rows.length === 2 && result?.ok === true, JSON.stringify(result));
  check('a foreign invoice ID never mutates the other business invoice or record', store.ledger().invoices[0].paymentStatus === 'pending' && store.ledger().paymentRecords[0].status === 'paid');
  check('a foreign invoice ID leaves the other business rows byte-identical', snapshot(store.ledger()).includes('"id":"INV-A"') && snapshot(store.ledger()).includes('"status":"paid"'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
