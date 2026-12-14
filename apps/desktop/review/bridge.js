/*
 * R29 browser review bridge -- GENERATED FILE.
 * Regenerate with: node review/generate-bridge.mjs   (from apps/desktop)
 *
 * The remote founder review page runs the same command handlers as the
 * acceptance harness. Only the transport and the durable store differ from
 * apps/desktop/mock-review-bridge.cjs: this runs inside the page and keeps its
 * synthetic bookkeeping in localStorage.
 *
 * WHAT THIS IS NOT: the native store. It proves nothing about SQLCipher,
 * encryption, native permissions, printers or durability. Every capture taken
 * through it is browser simulation and must be labelled as such.
 */

// Compact synchronous SHA-256 (FIPS 180-4), injected by generate-bridge.mjs.
// The Node stand-in used node:crypto; a browser page needs the same digest
// without a network round trip or an async ripple through every handler.
const __REVIEW_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
function __reviewSha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, bitLength >>> 0, false);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000), false);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  let h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + __REVIEW_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h = [(h[0] + a) >>> 0, (h[1] + b) >>> 0, (h[2] + c) >>> 0, (h[3] + d) >>> 0,
      (h[4] + e) >>> 0, (h[5] + f) >>> 0, (h[6] + g) >>> 0, (h[7] + hh) >>> 0];
  }
  return h.map(x => x.toString(16).padStart(8, '0')).join('');
}


const fail = code => { const error = new Error(code); error.code = code; return error; };

// The session belongs to the connection that opened it, exactly as the real
// store keeps one session per bridge process. Only the durable records are
// shared between the two bridges the acceptance spawns.
const local = { principal: null };

const state = {
  configured: false,
  unlocked: false,
  scope: { businessId: 'mock-business', workspaceId: 'mock-workspace' },
  staff: [],
  products: [],
  customers: [],
  suppliers: [],
  supplierEntries: [],
  purchaseOrders: [],
  goodsReceipts: [],
  purchaseReturns: [],
  supplierInvoiceTaxes: [],
  invoices: [],
  outbox: [],
  balances: { cashPaise: '0', creditPaise: '0' },
  draft: { revision: 1, draft: null },
  copies: [],
  pendingInventory: null,
  pendingCredit: null,
  prepared: new Map(),
  creditEntries: [],
  retailPayments: {},
  retailFloats: {},
  retailClosings: [],
  cashAdjustments: [],
  retailActivity: [],
  productDetails: {},
  productTax: {},
  catalogImports: {},
  gstConfig: {
    enabled: true,
    pricingMode: 'exclusive',
    defaultRateBps: 0,
    defaultCessBps: 0,
    defaultCessFixedPaise: 0,
    revision: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  shopProfile: {
    retailCategory: 'general',
    ownerPhone: '',
    ownerEmail: '',
    addressLine: '',
    city: '',
    stateName: '',
    stateCode: '',
    postalCode: '',
    gstRegistered: false,
    gstin: '',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    defaultTaxBps: 0,
    onboardingStep: 'shop_profile',
    onboardingCompleted: false,
    revision: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  backupConfig: {
    destinationDir: '',
    reminderFrequency: 'daily',
    lastBackupAt: null,
    lastBackupPath: '',
    lastBackupId: '',
    lastBackupSha256: '',
    revision: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  workstationSettings: {
    receiptLayout: '80mm',
    receiptLanguage: 'en',
    printerName: '',
    barcodeSuffix: 'enter',
    cashDrawerMode: 'none',
    backupDestinationNote: '',
    revision: 1,
    updatedAt: null,
  },
  invoiceOwners: {},
  sequence: 0,
};

// --- R29 browser review storage -------------------------------------------------
// Injected by generate-bridge.mjs in place of the Node stand-in's shared JSON
// file. A browser page has no filesystem, so the same durable bookkeeping lives
// in localStorage. It is still synthetic review state: it proves nothing about
// SQLCipher, native permissions or the real store.
//
// Mirrors packages/local-store/src/ui_preferences.rs, as the Node stand-in does.
const UI_LANGUAGE_CODES = [
  'en', 'as', 'bn', 'brx', 'doi', 'gu', 'hi', 'kn', 'ks', 'kok', 'mai', 'ml', 'mni', 'mr', 'ne',
  'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur',
];
const UI_APPEARANCE_CODES = ['system', 'light', 'dark'];
const REVIEW_STORAGE_KEY = '__sornio_review_state_v1__';
const REVIEW_SIDECAR_KEY = name => `__sornio_review_${name}_v1__`;
const REVIEW_BACKUP_DIR = '';
function requireScope(args) {
  const scope = args?.scope;
  if (!scope || scope.businessId !== state.scope.businessId || scope.workspaceId !== state.scope.workspaceId) {
    throw fail('workspace_mismatch');
  }
}
function readSidecar(fileName, allowed) {
  try {
    const raw = globalThis.localStorage?.getItem(REVIEW_SIDECAR_KEY(fileName));
    if (raw === null || raw.length > 64) return undefined;
    const code = raw.replace(/^\u{feff}/, '').trim();
    return allowed.includes(code) ? code : undefined;
  } catch { return undefined; }
}
function writeSidecar(fileName, allowed, value, invalidCode, args) {
  requireScope(args);
  if (typeof value !== 'string' || !allowed.includes(value)) throw fail(invalidCode);
  try { globalThis.localStorage?.setItem(REVIEW_SIDECAR_KEY(fileName), value); }
  catch { throw fail('unavailable'); }
  return null;
}
function loadState() {
  try {
    const raw = globalThis.localStorage?.getItem(REVIEW_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    Object.assign(state, saved);
    state.prepared = new Map();
  } catch { /* unreadable review state: start clean rather than crash the page */ }
}
function saveState() {
  // The prepared requests are per-page; only the durable bookkeeping persists.
  const rest = { ...state };
  delete rest.prepared;
  delete rest.principal;
  try { globalThis.localStorage?.setItem(REVIEW_STORAGE_KEY, JSON.stringify(rest)); }
  catch { /* storage blocked or full: the review session continues in memory */ }
}


function requireUnlocked() {
  if (!state.configured) throw fail('not_configured');
  if (!state.unlocked) throw fail('locked');
  // A staff account that is disabled has its session revoked: the native
  // store refuses every scoped call with "locked", and the app returns to
  // the access gate.
  const staff = state.staff.find(s => s.username === local.principal?.username);
  if (staff && staff.enabled === false) throw fail('locked');
}

function nextId(prefix) { state.sequence += 1; return `${prefix}-${state.sequence}`; }

function roundPaise(value) { return Math.round(value); }

function productFor(id) {
  const product = state.products.find(p => p.id === id);
  if (!product) throw fail('invalid_product');
  return product;
}

function quoteInvoice(request) {
  const lines = request.lines.map(line => {
    const product = productFor(line.productId);
    const totalPaise = roundPaise(product.unitPricePaise * line.quantityMilli / 1000);
    return { productId: product.id, name: product.name, unit: product.unit, quantityMilli: line.quantityMilli, unitPricePaise: product.unitPricePaise, totalPaise };
  });
  const lineTotalsPaise = lines.map(line => line.totalPaise);
  const reductions = lineTotalsPaise.map(() => 0);
  for (const discount of request.discounts ?? []) {
    const indexes = discount.lineIndex === null || discount.lineIndex === undefined
      ? lineTotalsPaise.map((_, index) => index)
      : [discount.lineIndex];
    const base = indexes.reduce((sum, index) => sum + lineTotalsPaise[index] - reductions[index], 0);
    const amount = discount.kind.endsWith('_percent')
      ? roundPaise(base * discount.basisPoints / 10000)
      : discount.amountPaise;
    if (discount.lineIndex !== null && discount.lineIndex !== undefined) {
      reductions[discount.lineIndex] += amount;
    } else {
      let used = 0;
      indexes.forEach((index, position) => {
        const share = position === indexes.length - 1 ? amount - used : Math.floor(amount * (lineTotalsPaise[index] - reductions[index]) / Math.max(base, 1));
        reductions[index] += share;
        used += share;
      });
    }
  }
  const discounted = lineTotalsPaise.map((total, index) => total - reductions[index]);
  const subtotalPaise = discounted.reduce((sum, total) => sum + total, 0);
  const taxPaise = roundPaise(subtotalPaise * request.taxBasisPoints / 10000);
  const reviewDigest = __reviewSha256Hex(JSON.stringify({
    version: 1,
    lines: request.lines,
    taxBasisPoints: request.taxBasisPoints,
    discounts: request.discounts ?? [],
    lineTotalsPaise: discounted,
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
  }));
  return {
    subtotalPaise,
    taxPaise,
    totalPaise: subtotalPaise + taxPaise,
    lineTotalsPaise: discounted,
    reviewDigest,
  };
}

function buildInvoice(request) {
  const quote = quoteInvoice(request);
  const lines = request.lines.map((line, index) => {
    const product = productFor(line.productId);
    return { productId: product.id, name: product.name, unit: product.unit, quantityMilli: line.quantityMilli, unitPricePaise: product.unitPricePaise, totalPaise: quote.lineTotalsPaise[index] };
  });
  return {
    id: request.operationId,
    invoiceNumber: nextId('no'),
    businessId: state.scope.businessId,
    businessName: state.businessName ?? 'Mock shop',
    createdAt: new Date().toISOString(),
    lines,
    subtotalPaise: quote.subtotalPaise,
    taxPaise: quote.taxPaise,
    totalPaise: quote.totalPaise,
    taxBasisPoints: request.taxBasisPoints,
    tender: request.tender,
    customerId: request.customerId ?? null,
  };
}

function istDay(iso) {
  const ms = new Date(iso || Date.now()).getTime() + 330 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function actorIdForUsername(username) {
  if (!username || username === 'owner') return 'owner';
  const staff = state.staff.find(s => s.username === username);
  if (!staff) throw fail('invalid_payment');
  return staff.id;
}

function ensureOpenMock(actorId, day) {
  const closings = (state.retailClosings ?? []).filter(c => c.actorId === actorId && c.day === day);
  const last = closings.length ? closings[closings.length - 1] : null;
  if (last && last.state !== 'reopened') throw fail('day_closed');
}

/* ------------------------------------------------------------------ *
 * Customer credit ledger — mirrors packages/local-store/src/customers.rs.
 *
 * Signed deltas, exactly as the store records them:
 *   opening_due  +amount   (receivable up; a due date is mandatory)
 *   repayment    -amount   (cash in; receivable down)
 *   write_off    -amount   (receivable down; a reason is mandatory)
 *   reversal     -original (amount must be 0 and names the entry reversed)
 *   sale         +amount   (a credit sale; due = created + credit days)
 *   return       -amount   (a credit sale returned)
 *
 * `balance()` in the store is the sum of every entry's signed amount, so the
 * balance here is derived from the entries rather than stored twice. `overdue()`
 * is the store's FIFO allocation of collections against dated charges, summed
 * only where the due date has passed.
 * ------------------------------------------------------------------ */
const MAX_CREDIT_PAISE = 9000000000000; // catalog::MAX_VALUE
const CREDIT_KINDS = ['repayment', 'opening_due', 'write_off', 'reversal'];
const CREDIT_CHARGE_KINDS = ['sale', 'link_in', 'opening_due'];
const CREDIT_COLLECTION_KINDS = ['repayment', 'write_off', 'return'];

function creditEntriesFor(customerId) {
  return state.creditEntries.filter(e => e.customerId === customerId);
}

function creditOverduePaise(entries) {
  const reversed = new Set(entries.filter(e => e.reverseOf).map(e => e.reverseOf));
  const charges = [];
  let unapplied = 0n;
  for (const entry of entries) {
    if (reversed.has(entry.operationId)) continue;
    const amount = BigInt(entry.amountPaise);
    if (CREDIT_COLLECTION_KINDS.includes(entry.kind)) {
      let credit = -amount; // collections are stored as negative deltas
      charges.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.sequence - b.sequence));
      for (const charge of charges) {
        if (credit === 0n) break;
        const paid = credit < charge.amount ? credit : charge.amount;
        charge.amount -= paid;
        credit -= paid;
      }
      unapplied += credit;
    }
    if (CREDIT_CHARGE_KINDS.includes(entry.kind)) {
      const paid = unapplied < amount ? unapplied : amount;
      unapplied -= paid;
      if (entry.dueOn) charges.push({ due: entry.dueOn, sequence: entry.sequence, amount: amount - paid });
    }
  }
  charges.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.sequence - b.sequence));
  const today = istDay();
  let total = 0n;
  for (const charge of charges) if (charge.due < today) total += charge.amount;
  return total;
}

function recomputeCustomer(customer) {
  let balance = 0n;
  for (const entry of creditEntriesFor(customer.id)) balance += BigInt(entry.amountPaise);
  customer.balancePaise = balance.toString();
  customer.overduePaise = creditOverduePaise(creditEntriesFor(customer.id)).toString();
  customer.availableCreditPaise = customer.creditLimitPaise === null
    ? null
    : String((BigInt(customer.creditLimitPaise) - balance) < 0n ? 0n : BigInt(customer.creditLimitPaise) - balance);
  return customer;
}

function pushCreditEntry(customer, { operationId, kind, delta, reason, dueOn, invoiceId, reverseOf }) {
  const running = BigInt(customer.balancePaise ?? '0') + delta;
  const entry = {
    sequence: state.creditEntries.length + 1,
    customerId: customer.id,
    operationId,
    kind,
    amountPaise: String(delta),
    reason: reason ?? '',
    dueOn: dueOn ?? null,
    invoiceId: invoiceId ?? null,
    reverseOf: reverseOf ?? null,
    createdAt: new Date().toISOString(),
    runningBalancePaise: running.toString(),
  };
  state.creditEntries.push(entry);
  recomputeCustomer(customer);
  return entry;
}

// A credit sale creates the receivable: post_sale / post_split_credit.
function postSaleCredit(customerId, invoice, amountPaise) {
  const customer = state.customers.find(c => c.id === customerId);
  if (!customer) throw fail('customer_missing');
  const amount = BigInt(amountPaise);
  if (!(1n <= amount && amount <= BigInt(MAX_CREDIT_PAISE)) || amount > BigInt(invoice.totalPaise)) {
    throw fail('invalid_credit');
  }
  const next = BigInt(customer.balancePaise ?? '0') + amount;
  if (customer.creditLimitPaise !== null && next > BigInt(customer.creditLimitPaise)) throw fail('credit_limit');
  const created = invoice.createdAt ?? new Date().toISOString();
  const days = Number(customer.creditDays ?? 0);
  const due = new Date(new Date(created).getTime() + (330 + days * 1440) * 60000).toISOString().slice(0, 10);
  pushCreditEntry(customer, {
    operationId: invoice.id, kind: 'sale', delta: amount,
    reason: '', dueOn: due, invoiceId: invoice.id, reverseOf: null,
  });
  return customer;
}

// post_credit: the customer-facing credit entry with its native validations.
function postCredit(customer, request) {
  if (!customer) throw fail('customer_missing');
  const kind = request.kind;
  if (!CREDIT_KINDS.includes(kind)) throw fail('invalid_credit');
  const reason = request.reason ?? '';
  if (reason.length > 800 || /[\u0000-\u001f]/.test(reason)) throw fail('invalid_credit');
  if (kind === 'reversal') {
    if (request.amountPaise !== 0 || !request.reverseOf || request.dueOn) throw fail('invalid_credit');
  } else if (!(1n <= BigInt(request.amountPaise) && BigInt(request.amountPaise) <= BigInt(MAX_CREDIT_PAISE)) || request.reverseOf) {
    throw fail('invalid_credit');
  }
  if (kind === 'opening_due') {
    if (!reason.trim() || !request.dueOn) throw fail('invalid_credit');
  } else if (request.dueOn) {
    throw fail('invalid_credit');
  }
  if (kind === 'write_off' && !reason.trim()) throw fail('invalid_credit');
  if (request.expectedRevision !== undefined && Number(request.expectedRevision) !== Number(customer.revision)) {
    throw fail('credit_conflict');
  }

  let delta;
  let dueOn = null;
  let reverseOf = null;
  if (kind === 'reversal') {
    const original = creditEntriesFor(customer.id).find(e => e.operationId === request.reverseOf);
    if (!original || !['repayment', 'opening_due', 'write_off'].includes(original.kind)) throw fail('invalid_credit');
    if (state.creditEntries.some(e => e.reverseOf === request.reverseOf)) throw fail('invalid_credit');
    delta = -BigInt(original.amountPaise);
    reverseOf = request.reverseOf;
  } else {
    const amount = BigInt(request.amountPaise);
    delta = kind === 'opening_due' ? amount : -amount;
    dueOn = kind === 'opening_due' ? request.dueOn : null;
  }
  const after = BigInt(customer.balancePaise ?? '0') + delta;
  if (after < 0n) throw fail('overpayment');
  const entry = pushCreditEntry(customer, {
    operationId: request.operationId, kind, delta, reason, dueOn, invoiceId: null, reverseOf,
  });
  return {
    operationId: request.operationId,
    customerId: customer.id,
    kind,
    amountPaise: Number(delta < 0n ? -delta : delta),
    balancePaise: customer.balancePaise,
    revision: (customer.revision = Number(customer.revision) + 1),
    createdAt: entry.createdAt,
  };
}

function postInvoice(request) {
  const invoice = buildInvoice(request);
  const actorId = local.principal?.id ?? 'owner';
  ensureOpenMock(actorId, istDay(invoice.createdAt));
  for (const line of invoice.lines) {
    const product = productFor(line.productId);
    product.stockMilli -= line.quantityMilli;
    if (product.stockMilli < 0) throw fail('stock_conflict');
    product.revision += 1;
  }
  const method = request.tender === 'credit' ? 'credit' : 'cash';
  const payment = {
    id: invoice.id,
    invoiceId: invoice.id,
    method,
    amountPaise: invoice.totalPaise,
    refundablePaise: invoice.totalPaise,
    status: method === 'cash' ? 'recorded' : 'credit_due',
    revision: 1,
    reference: '',
    externallyVerified: false,
  };
  state.invoices.push(invoice);
  state.invoiceOwners[invoice.id] = local.principal?.username ?? 'owner';
  state.retailPayments[invoice.id] = [payment];
  const cashDelta = method === 'cash' ? invoice.totalPaise : 0;
  state.retailActivity.push({
    sequence: state.retailActivity.length + 1,
    operationId: invoice.id,
    actorId,
    day: istDay(invoice.createdAt),
    kind: 'invoice',
    cashDelta,
    createdAt: invoice.createdAt,
  });
  let cash = BigInt(state.balances.cashPaise);
  let credit = BigInt(state.balances.creditPaise);
  if (method === 'cash') cash += BigInt(invoice.totalPaise);
  else {
    credit += BigInt(invoice.totalPaise);
    // Tender::Credit posts through customers::post_sale: the invoice total
    // becomes a dated receivable on the customer's account.
    postSaleCredit(invoice.customerId, invoice, invoice.totalPaise);
  }
  state.balances = { cashPaise: String(cash), creditPaise: String(credit) };
  state.outbox.push({ operationId: request.operationId, invoiceId: invoice.id, createdAt: invoice.createdAt });
  return invoice;
}

function computeSummary(day, username) {
  const targetActor = actorIdForUsername(username);
  if (local.principal?.role === 'cashier' && targetActor !== local.principal.id) {
    const error = new Error('This account does not have permission for that action.');
    error.code = 'forbidden';
    throw error;
  }
  const floatKey = `${targetActor}:${day}`;
  const floatRecord = (state.retailFloats ?? {})[floatKey] ?? null;
  const openingFloatPaise = floatRecord ? floatRecord.amountPaise : 0;
  let netCash = 0n;
  let cashRefunds = 0n;
  let creditCollections = 0n;
  let cashExpenses = 0n;
  let cashInflows = 0n;
  for (const act of state.retailActivity ?? []) {
    if (act.day === day && act.actorId === targetActor) {
      netCash += BigInt(act.cashDelta);
      if (act.kind === 'invoice_return' && act.cashDelta < 0) cashRefunds += BigInt(-act.cashDelta);
      if (act.kind === 'credit_entry' && act.cashDelta > 0) creditCollections += BigInt(act.cashDelta);
      if (act.kind === 'cash_expense' && act.cashDelta < 0) cashExpenses += BigInt(-act.cashDelta);
      if (act.kind === 'cash_inflow' && act.cashDelta > 0) cashInflows += BigInt(act.cashDelta);
    }
  }
  let cashRecorded = 0n;
  let upiRecorded = 0n;
  let cardRecorded = 0n;
  let creditSales = 0n;
  let digitalRecorded = 0n;
  let digitalPending = 0n;
  let manuallyMatched = 0n;
  let splitCount = 0;
  for (const inv of state.invoices) {
    const ownerUsername = state.invoiceOwners[inv.id] ?? 'owner';
    if (ownerUsername !== username || istDay(inv.createdAt) !== day) continue;
    const parts = state.retailPayments[inv.id] ?? [];
    if (parts.length > 1) splitCount += 1;
    for (const p of parts) {
      if (p.method === 'cash') cashRecorded += BigInt(p.amountPaise);
      else if (p.method === 'credit') creditSales += BigInt(p.amountPaise);
      else if (p.method === 'upi' || p.method === 'card') {
        if (p.method === 'upi') upiRecorded += BigInt(p.amountPaise);
        else cardRecorded += BigInt(p.amountPaise);
        digitalRecorded += BigInt(p.amountPaise);
        if (p.status === 'pending') digitalPending += BigInt(p.refundablePaise);
        if (p.status === 'manually_reconciled') manuallyMatched += BigInt(p.refundablePaise);
      }
    }
  }
  const closings = (state.retailClosings ?? []).filter(c => c.actorId === targetActor && c.day === day);
  const last = closings.length ? closings[closings.length - 1] : null;
  const captured = last && last.state !== 'reopened' ? last.summary : null;
  const expected = BigInt(openingFloatPaise) + netCash;
  return {
    day,
    username,
    actorId: targetActor,
    through: (state.retailActivity ?? []).length,
    openingFloatPaise,
    openingFloatId: floatRecord ? floatRecord.id : null,
    netCashPaise: String(netCash),
    expectedCashPaise: String(expected),
    countedCashPaise: captured ? captured.countedCashPaise : null,
    variancePaise: captured ? captured.variancePaise : null,
    cashRecordedPaise: String(cashRecorded),
    upiRecordedPaise: String(upiRecorded),
    cardRecordedPaise: String(cardRecorded),
    creditSalesPaise: String(creditSales),
    splitInvoiceCount: splitCount,
    cashRefundsPaise: String(cashRefunds),
    creditCollectionsPaise: String(creditCollections),
    cashExpensesPaise: String(cashExpenses),
    cashInflowsPaise: String(cashInflows),
    digitalRecordedPaise: String(digitalRecorded),
    digitalPendingPaise: String(digitalPending),
    manuallyMatchedPaise: String(manuallyMatched),
    externallyVerifiedPaise: '0',
    refundPendingPaise: '0',
    unattributedCashPaise: '0',
    closingId: last ? last.id : null,
    state: last ? last.state : 'open',
  };
}

function postRetail(request) {
  const action = request.action;
  const requireReportsRole = () => {
    if (!['owner', 'manager'].includes(local.principal?.role ?? '')) {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
  };
  if (action.kind === 'sale') {
    const invoice = buildInvoice(action.invoice);
    const actorId = local.principal?.id ?? 'owner';
    ensureOpenMock(actorId, istDay(invoice.createdAt));
    for (const line of invoice.lines) {
      const product = productFor(line.productId);
      product.stockMilli -= line.quantityMilli;
      if (product.stockMilli < 0) throw fail('stock_conflict');
      product.revision += 1;
    }
    const payments = action.payments.map(part => ({
      id: part.id,
      invoiceId: invoice.id,
      method: part.method,
      amountPaise: part.amountPaise,
      refundablePaise: part.amountPaise,
      status: part.method === 'cash' ? 'recorded' : part.method === 'credit' ? 'credit_due' : 'pending',
      revision: 1,
      reference: part.reference,
      externallyVerified: false,
    }));
    state.invoices.push(invoice);
    state.invoiceOwners[invoice.id] = local.principal?.username ?? 'owner';
    state.retailPayments[invoice.id] = payments;
    let saleCash = 0;
    let saleCredit = 0;
    let cash = BigInt(state.balances.cashPaise);
    let credit = BigInt(state.balances.creditPaise);
    for (const payment of payments) {
      if (payment.method === 'cash') {
        cash += BigInt(payment.amountPaise);
        saleCash += payment.amountPaise;
      }
      if (payment.method === 'credit') {
        credit += BigInt(payment.amountPaise);
        saleCredit += payment.amountPaise;
      }
    }
    // A split tender posts only its credit part through
    // customers::post_split_credit; cash/UPI/card stay in receivables until
    // matched, and the credit part becomes customer debt.
    if (saleCredit > 0) {
      if (!invoice.customerId) throw fail('invalid_payment');
      postSaleCredit(invoice.customerId, invoice, saleCredit);
    }
    state.retailActivity.push({
      sequence: state.retailActivity.length + 1,
      operationId: invoice.id,
      actorId,
      day: istDay(invoice.createdAt),
      kind: 'invoice',
      cashDelta: saleCash,
      createdAt: invoice.createdAt,
    });
    state.balances = { cashPaise: String(cash), creditPaise: String(credit) };
    state.outbox.push({ operationId: request.operationId, invoiceId: invoice.id, createdAt: invoice.createdAt });
    return { operationId: request.operationId, kind: 'sale', data: { invoice, payments } };
  }
  if (action.kind === 'float') {
    requireReportsRole();
    const targetActor = actorIdForUsername(action.username);
    ensureOpenMock(targetActor, action.day);
    const key = `${targetActor}:${action.day}`;
    if ((state.retailFloats ?? {})[key]) throw fail('payment_conflict');
    state.retailFloats[key] = { id: request.operationId, actorId: targetActor, day: action.day, amountPaise: action.amountPaise };
    state.retailActivity.push({
      sequence: state.retailActivity.length + 1,
      operationId: request.operationId,
      actorId: local.principal?.id ?? 'owner',
      day: action.day,
      kind: 'opening_float',
      cashDelta: 0,
      createdAt: new Date().toISOString(),
    });
    return { operationId: request.operationId, kind: 'opening_float', data: { summary: computeSummary(action.day, action.username) } };
  }
  if (action.kind === 'correct_float') {
    requireReportsRole();
    const entry = Object.values(state.retailFloats ?? {}).find(f => f.id === action.openingId);
    if (!entry) throw fail('invalid_payment');
    ensureOpenMock(entry.actorId, entry.day);
    entry.amountPaise = action.amountPaise;
    state.retailActivity.push({
      sequence: state.retailActivity.length + 1,
      operationId: request.operationId,
      actorId: local.principal?.id ?? 'owner',
      day: entry.day,
      kind: 'opening_float_corrected',
      cashDelta: 0,
      createdAt: new Date().toISOString(),
    });
    return { operationId: request.operationId, kind: 'opening_float_corrected', data: { openingId: action.openingId, amountPaise: action.amountPaise } };
  }
  if (action.kind === 'cash_adjustment') {
    requireReportsRole();
    const targetActor = actorIdForUsername(action.username);
    ensureOpenMock(targetActor, action.day);
    const createdAt = new Date().toISOString();
    const delta = action.direction === 'expense_out' ? -action.amountPaise : action.amountPaise;
    const record = {
      id: request.operationId,
      actorId: targetActor,
      day: action.day,
      direction: action.direction,
      category: action.category,
      amountPaise: action.amountPaise,
      reason: (action.reason || '').trim(),
      createdAt,
    };
    state.cashAdjustments.push(record);
    state.retailActivity.push({
      sequence: state.retailActivity.length + 1,
      operationId: request.operationId,
      actorId: targetActor,
      day: action.day,
      kind: action.direction === 'expense_out' ? 'cash_expense' : 'cash_inflow',
      cashDelta: delta,
      createdAt,
    });
    const cash = BigInt(state.balances.cashPaise) + BigInt(delta);
    state.balances = { ...state.balances, cashPaise: String(cash) };
    return { operationId: request.operationId, kind: 'cash_adjustment', data: { adjustment: record, summary: computeSummary(action.day, action.username) } };
  }
  if (action.kind === 'close') {
    const summary = computeSummary(action.day, action.username);
    ensureOpenMock(summary.actorId, action.day);
    if (summary.through !== action.through) throw fail('payment_conflict');
    const variance = BigInt(action.countedPaise) - BigInt(summary.expectedCashPaise);
    const closedSummary = {
      ...summary,
      countedCashPaise: action.countedPaise,
      variancePaise: String(variance),
      closingId: request.operationId,
      state: 'closed',
    };
    state.retailClosings.push({
      sequence: state.retailClosings.length + 1,
      id: request.operationId,
      actorId: summary.actorId,
      username: action.username,
      day: action.day,
      state: 'closed',
      summary: closedSummary,
      createdAt: new Date().toISOString(),
      reason: '',
    });
    return { operationId: request.operationId, kind: 'drawer_closed', data: { closing: closedSummary } };
  }
  if (action.kind === 'correct_close' || action.kind === 'reopen') {
    requireReportsRole();
    const prev = (state.retailClosings ?? []).find(c => c.id === action.closingId);
    if (!prev || prev.state === 'reopened') throw fail('payment_conflict');
    const nextState = action.kind === 'correct_close' ? 'corrected' : 'reopened';
    const nextSummary = { ...prev.summary, closingId: request.operationId, state: nextState };
    if (action.kind === 'correct_close') {
      nextSummary.countedCashPaise = action.countedPaise;
      nextSummary.variancePaise = String(BigInt(action.countedPaise) - BigInt(nextSummary.expectedCashPaise));
    }
    state.retailClosings.push({
      sequence: state.retailClosings.length + 1,
      id: request.operationId,
      actorId: prev.actorId,
      username: prev.username,
      day: prev.day,
      state: nextState,
      summary: nextSummary,
      createdAt: new Date().toISOString(),
      reason: action.reason ?? '',
    });
    return { operationId: request.operationId, kind: action.kind === 'correct_close' ? 'closing_corrected' : 'drawer_reopened', data: { closing: nextSummary } };
  }
  throw fail('invalid_payment');
}

function cashierState() {
  return {
    activeHeldBill: null,
    ...(state.gstEnabled !== undefined ? { gstEnabled: Boolean(state.gstEnabled) } : {}),
    pricingMode: state.gstConfig?.pricingMode ?? 'exclusive',
    products: state.products.map(p => ({ ...p })),
    checkout: null,
    reportsAllowed: local.principal?.role !== 'cashier',
    canApproveDiscounts: local.principal?.role === 'owner' || local.principal?.role === 'manager',
    balances: { ...state.balances },
  };
}

function retailView(day, username, invoiceId) {
  const summary = computeSummary(day, username);
  const invoice = invoiceId ? state.invoices.find(i => i.id === invoiceId) ?? null : null;
  const payments = invoice ? (state.retailPayments[invoice.id] ?? []).map(p => ({ ...p })) : [];
  const reportsAllowed = ['owner', 'manager'].includes(local.principal?.role ?? '');
  const cashAdjustments = (state.cashAdjustments ?? [])
    .filter(a => a.day === day && a.actorId === summary.actorId)
    .slice()
    .reverse();
  const closingHistory = (state.retailClosings ?? [])
    .filter(c => reportsAllowed || c.actorId === summary.actorId)
    .slice()
    .reverse()
    .map(c => ({
      sequence: c.sequence,
      id: c.id,
      day: c.day,
      username: c.username,
      actorId: c.actorId,
      state: c.state,
      openingFloatPaise: c.summary.openingFloatPaise,
      expectedCashPaise: c.summary.expectedCashPaise,
      countedCashPaise: c.summary.countedCashPaise,
      variancePaise: c.summary.variancePaise,
      createdAt: c.createdAt,
      reason: c.reason,
    }));
  return {
    summary,
    pending: null,
    invoice,
    payments,
    refunds: [],
    cashAdjustments,
    closingHistory,
  };
}

function accessStatus(configured, unlocked) {
  const status = { configured, unlocked };
  const language = readSidecar('ui-language.txt', UI_LANGUAGE_CODES);
  const appearance = readSidecar('ui-appearance.txt', UI_APPEARANCE_CODES);
  if (language !== undefined) status.language = language;
  if (appearance !== undefined) status.appearance = appearance;
  return status;
}

const handlers = {
  workspace_access_status: () => accessStatus(state.configured, state.unlocked),
  set_ui_language: args => writeSidecar('ui-language.txt', UI_LANGUAGE_CODES, args.language, 'invalid_language', args),
  set_ui_appearance: args => writeSidecar('ui-appearance.txt', UI_APPEARANCE_CODES, args.appearance, 'invalid_appearance', args),
  read_local_session: () => {
    if (!state.configured) throw fail('not_configured');
    if (!local.principal) throw fail('locked');
    return { scope: { ...state.scope }, businessName: state.businessName ?? 'Mock shop', principal: local.principal };
  },
  setup_local_access: args => {
    if (state.configured) throw fail('already_configured');
    state.configured = true;
    state.unlocked = true;
    state.businessName = args.setup.businessName ?? 'Mock shop';
    local.principal = { id: 'owner', username: args.setup.username ?? 'owner', displayName: args.setup.displayName ?? 'Owner', role: 'owner', enabled: true, revision: 1 };
    return accessStatus(true, true);
  },
  unlock_workspace: args => {
    if (!state.configured) throw fail('not_configured');
    const staff = state.staff.find(s => s.username === args.username);
    if (args.username === 'owner') local.principal = { id: 'owner', username: 'owner', displayName: 'Owner', role: 'owner', enabled: true, revision: 1 };
    else if (staff) local.principal = { ...staff };
    else throw fail('incorrect_password');
    state.unlocked = true;
    return accessStatus(true, true);
  },
  lock_workspace: () => { state.unlocked = false; local.principal = null; return null; },
  list_local_staff: () => state.staff.map(s => ({ ...s })),
  create_local_staff: args => {
    const details = args.details;
    if (state.staff.some(s => s.username === details.username)) throw fail('account_exists');
    const staff = { id: nextId('staff'), username: details.username, displayName: details.displayName, role: details.role, enabled: true, revision: 1 };
    state.staff.push(staff);
    return { ...staff };
  },
  change_local_staff: args => {
    const change = args.change;
    const staff = state.staff.find(s => s.id === change.id);
    if (!staff) throw fail('invalid_identity');
    if (change.role !== undefined) staff.role = change.role;
    if (change.enabled !== undefined) staff.enabled = change.enabled;
    staff.revision += 1;
    return { ...staff };
  },
  load_workspace: () => ({ ...state.draft }),
  save_workspace: args => {
    state.draft = { revision: (state.draft.revision ?? 1) + 1, draft: args.draft ?? null };
    return { ...state.draft };
  },
  restore_workspace: () => ({ ...state.draft }),
  list_workspace_copies: () => state.copies.map(c => ({ ...c })),
  pending_local_inventory: () => state.pendingInventory,
  acknowledge_local_inventory: () => { state.pendingInventory = null; return null; },
  pending_local_credit: () => state.pendingCredit,
  list_local_held_bills: () => [],
  mutate_local_held_bill: () => { throw fail('invalid_held_bill'); },
  prepare_local_held_checkout: () => { throw fail('invalid_held_bill'); },
  add_local_product: args => {
    const request = args.request;
    if (state.products.some(p => p.sku === request.sku)) throw fail('duplicate_sku');
    if (request.tax && local.principal?.role !== 'owner') throw fail('forbidden');
    const product = {
      id: request.operationId, name: request.name, sku: (request.sku || '').toUpperCase(), unit: request.unit,
      unitPricePaise: request.unitPricePaise, stockMilli: request.openingStockMilli, revision: 1,
    };
    state.products.push(product);
    if (request.category !== undefined || request.purchasePricePaise !== undefined) {
      state.productDetails[product.id] = {
        productId: product.id,
        category: (request.category || '').trim(),
        purchasePricePaise: request.purchasePricePaise ?? null,
        updatedAt: new Date().toISOString(),
      };
    }
    if (request.tax) {
      state.productTax[product.id] = {
        productId: product.id,
        hsnSac: (request.tax.hsnSac || '').trim().toUpperCase(),
        classification: request.tax.classification,
        rateBps: request.tax.rateBps,
        cessBps: request.tax.cessBps ?? 0,
        cessFixedPaise: request.tax.cessFixedPaise ?? 0,
        revision: 1,
        updatedAt: new Date().toISOString(),
      };
    }
    state.pendingInventory = {
      operationId: request.operationId,
      command: 'add_local_product',
      request: structuredClone(request),
      product: { ...product },
    };
    return { ...product };
  },
  list_local_products: () => state.products.map(p => ({ ...p })),
  adjust_local_stock: args => {
    const product = productFor(args.request.productId);
    product.stockMilli = args.request.stockMilli ?? product.stockMilli + (args.request.deltaMilli ?? 0);
    product.revision += 1;
    return { ...product };
  },
  read_cashier_state: () => cashierState(),
  // Synthetic review-bridge report for the Overview card. This is deliberately
  // simple display data, not the native financial engine; CI's real bridge and
  // Windows acceptance remain authoritative for paise, permissions and reports.
  read_finance_overview: args => {
    if (!['owner', 'manager'].includes(local.principal?.role)) throw fail('forbidden');
    const invoices = state.invoices.filter(invoice => {
      const day = istDay(invoice.createdAt);
      return day >= args.from && day <= args.to;
    });
    const subtotal = invoices.reduce((sum, invoice) => sum + BigInt(invoice.subtotalPaise), 0n);
    const tax = invoices.reduce((sum, invoice) => sum + BigInt(invoice.taxPaise), 0n);
    const zero = {
      from: args.from, to: args.to, status: 'actual', grossSalesPaise: String(subtotal),
      discountsPaise: '0', discountsRecorded: false, salesReturnsPaise: '0', netSalesPaise: String(subtotal),
      cogsPaise: '0', grossProfitPaise: String(subtotal), operatingExpensesPaise: '0', operatingProfitPaise: String(subtotal),
      otherIncomePaise: '0', otherExpensesPaise: '0', netProfitPaise: String(subtotal),
      gstOnSalesPaise: String(tax), gstOnReturnsPaise: '0', gstNetPayablePaise: String(tax), capitalExpensesPaise: '0',
      cashFromSalesPaise: '0', digitalSalesPaise: '0', creditSalesPaise: '0', creditCollectionsPaise: '0',
      supplierPaymentsPaise: '0', inventoryPurchasesPaise: '0', unknownCostMilli: '0', notes: [],
    };
    return {
      from: args.from, to: args.to, profit: zero,
      position: {
        asOf: args.to, cashPaise: state.balances.cashPaise, bankPaise: '0', upiClearingPaise: '0', cardClearingPaise: '0',
        receivablesPaise: state.balances.creditPaise, payablesPaise: '0', inventoryPaise: '0', gstPayablePaise: String(tax),
      },
      cashOpening: {}, cashClosing: {}, reconciliationStatus: 'reconciled', alerts: [],
    };
  },
  quote_local_invoice: args => quoteInvoice(args.request),
  prepare_local_checkout: args => {
    if (!/^[0-9a-f]{64}$/.test(args.request.reviewDigest ?? '')) throw fail('stale_review');
    state.prepared.set(args.request.operationId, args.request); return null;
  },
  post_local_invoice: args => {
    const invoice = postInvoice(args.request);
    state.prepared.delete(args.request.operationId);
    return invoice;
  },
  clear_local_checkout: () => null,
  prepare_local_retail: args => { state.prepared.set(args.r.operationId, args.r); return null; },
  post_local_retail: args => {
    const receipt = postRetail(args.r);
    state.prepared.delete(args.r.operationId);
    return receipt;
  },
  clear_local_retail: () => null,
  list_local_invoices: args => {
    if (local.principal?.role === 'cashier') { const error = new Error('This account does not have permission for that action.'); error.code = 'forbidden'; throw error; }
    const after = args.after ?? 0;
    return state.invoices
      .map((invoice, index) => ({ sequence: index + 1, invoice }))
      .filter(record => record.sequence > after);
  },
  read_local_invoice: args => {
    const invoice = state.invoices.find(i => i.id === args.invoiceId);
    if (!invoice) throw fail('invoice_missing');
    if (local.principal?.role === 'cashier' && state.invoiceOwners[invoice.id] !== local.principal.username) {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    return invoice;
  },
  read_billing_outbox: args => {
    const after = args.after ?? 0;
    return state.outbox.slice(after);
  },
  read_local_retail: args => retailView(args.day, args.username, args.invoiceId ?? null),
  // The mock proves nothing about GST; returning the same shapes the UI
  // tolerates keeps non-GST flows working end to end.
  read_discount_approvers: () => state.staff.filter(p => p.role === 'owner' || p.role === 'manager').map(p => ({ id: p.id, username: p.username, displayName: p.displayName, role: p.role })),
  read_gst_document: () => null,
  read_gst_config: () => {
    if (!['owner', 'manager'].includes(local.principal?.role)) throw fail('forbidden');
    return { ...state.gstConfig };
  },
  list_product_tax: () => {
    if (!['owner', 'manager'].includes(local.principal?.role)) throw fail('forbidden');
    return Object.values(state.productTax).map(row => ({ ...row }));
  },
  save_product_tax: args => {
    if (local.principal?.role !== 'owner') throw fail('forbidden');
    const request = args.r;
    const prior = state.productTax[request.productId];
    if ((prior?.revision ?? 0) !== request.expectedRevision) throw fail('revision_conflict');
    const row = {
      productId: request.productId,
      hsnSac: (request.hsnSac || '').trim().toUpperCase(),
      classification: request.classification,
      rateBps: request.rateBps,
      cessBps: request.cessBps ?? 0,
      cessFixedPaise: request.cessFixedPaise ?? 0,
      revision: request.expectedRevision + 1,
      updatedAt: new Date().toISOString(),
    };
    state.productTax[request.productId] = row;
    return { ...row };
  },
  find_local_suppliers: args => {
    const search = (args.search ?? '').trim().toLowerCase();
    return state.suppliers.filter(supplier => (args.includeArchived || !supplier.archived)
      && (!search || supplier.name.toLowerCase().includes(search) || supplier.id.toLowerCase().includes(search) || String(supplier.phone ?? '').toLowerCase().includes(search)))
      .map(supplier => ({ ...supplier }));
  },
  save_local_supplier: args => {
    const request = args.r;
    const existing = state.suppliers.find(supplier => supplier.id === request.id);
    if (existing && request.expectedRevision !== existing.revision) throw fail('revision_conflict');
    if (!existing && request.expectedRevision !== null) throw fail('supplier_missing');
    const supplier = {
      id: request.id, name: request.name, phone: request.phone ?? null, gstin: request.gstin ?? null,
      address: request.address ?? null, paymentTermsDays: request.paymentTermsDays, notes: request.notes ?? '',
      archived: request.archived ?? false, revision: (existing?.revision ?? 0) + 1,
      balancePaise: existing?.balancePaise ?? '0', overduePaise: existing?.overduePaise ?? '0',
    };
    if (existing) Object.assign(existing, supplier); else state.suppliers.push(supplier);
    return { ...supplier };
  },
  read_supplier_statement: args => {
    const supplier = state.suppliers.find(row => row.id === args.supplierId);
    if (!supplier) throw fail('supplier_missing');
    const entries = state.supplierEntries.filter(row => row.supplierId === supplier.id);
    const after = args.after ?? 0;
    const page = entries.filter(row => row.sequence > after).slice(0, 100);
    return {
      supplier: { ...supplier }, through: entries.length, nextAfter: page.length ? page.at(-1).sequence : after,
      hasMore: false, openingBalancePaise: '0', closingBalancePaise: supplier.balancePaise,
      aging: { currentPaise: supplier.balancePaise, days1To30Paise: '0', days31To60Paise: '0', days61To90Paise: '0', days90PlusPaise: '0' },
      entries: page.map(row => ({ ...row })),
    };
  },
  find_purchase_orders: args => state.purchaseOrders.filter(order => order.supplierId === args.supplierId && (!args.status || order.status === args.status)).map(order => ({ ...order })),
  list_goods_receipts: args => state.goodsReceipts.filter(receipt => !args.orderId || receipt.orderId === args.orderId).map(receipt => ({ ...receipt })),
  list_purchase_returns: args => state.purchaseReturns.filter(row => row.supplierId === args.supplierId).map(row => ({ ...row })),
  list_supplier_invoice_tax: args => state.supplierInvoiceTaxes.filter(row => row.supplierId === args.supplierId).map(row => ({ ...row })),
  save_local_customer: args => {
    const request = args.r;
    const existing = state.customers.find(c => c.id === request.id);
    const customer = {
      id: request.id, name: request.name,
      phone: request.phone?.trim() ? request.phone.replace(/[ ()-]/g, '') : null,
      creditLimitPaise: request.creditLimitPaise ?? null, creditDays: request.creditDays ?? 0,
      balancePaise: existing?.balancePaise ?? '0', overduePaise: '0',
      availableCreditPaise: request.creditLimitPaise === null ? null : String(request.creditLimitPaise - Number(existing?.balancePaise ?? 0)),
      revision: (existing?.revision ?? 0) + 1,
    };
    if (existing) Object.assign(existing, customer); else state.customers.push(customer);
    return { ...customer };
  },
  read_local_customer: args => {
    const customer = state.customers.find(c => c.id === args.customerId);
    if (!customer) throw fail('customer_missing');
    return { ...customer };
  },
  find_local_customers: args => {
    const search = (args.search ?? '').toLowerCase();
    const phoneSearch = search.replace(/\D/g, '');
    return state.customers.filter(c => !search || c.name.toLowerCase().includes(search) || c.id.toLowerCase().includes(search)
      || (phoneSearch && String(c.phone ?? '').replace(/\D/g, '').includes(phoneSearch))).map(c => ({ ...c }));
  },
  prepare_local_credit: () => null,
  post_local_credit: args => postCredit(state.customers.find(c => c.id === args.r.customerId), args.r),
  clear_local_credit: () => null,
  link_local_credit: () => { throw fail('invalid_credit'); },
  read_customer_statement: args => {
    if (globalThis.__SORNIO_REVIEW_DEBUG__) null.appendFileSync(globalThis.__SORNIO_REVIEW_DEBUG__, `statement entries=${state.creditEntries.length} after=${args.after}\n`);
    const customer = state.customers.find(c => c.id === args.customerId);
    if (!customer) throw fail('customer_missing');
    const entries = state.creditEntries.filter(e => e.customerId === customer.id);
    const after = args.after ?? 0;
    const page = entries.filter(e => e.sequence > after).slice(0, 50);
    const nextAfter = page.length ? page[page.length - 1].sequence : after;
    return {
      customer: { ...customer },
      through: entries.length,
      nextAfter,
      hasMore: entries.some(e => e.sequence > nextAfter),
      openingBalancePaise: '0',
      closingBalancePaise: entries.length ? entries[entries.length - 1].runningBalancePaise : '0',
      entries: page.map(e => ({ ...e })),
    };
  },
  render_customer_statement: args => {
    if (globalThis.__SORNIO_REVIEW_DEBUG__) null.appendFileSync(globalThis.__SORNIO_REVIEW_DEBUG__, `render entries=${state.creditEntries.length}\n`);
    const customer = state.customers.find(c => c.id === args.customerId);
    if (!customer) throw fail('customer_missing');
    const entries = state.creditEntries.filter(e => e.customerId === customer.id);
    const escape = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let html = `<article><h1>Customer statement</h1><p>${escape(state.businessName ?? 'Mock shop')}</p><h2>${escape(customer.name)}</h2><p>Account: ${escape(customer.id)} · Phone: ${escape(customer.phone ?? '—')}</p><p>Snapshot: ${entries.length} · Outstanding: ${escape(customer.balancePaise)}</p><table><thead><tr><th>Date (IST)</th><th>Entry / reference</th><th>Due</th><th>Change (₹)</th><th>Balance (₹)</th></tr></thead><tbody>`;
    for (const entry of entries) {
      html += `<tr><td>${escape(entry.createdAt)}</td><td>${escape(entry.kind)}<br>${escape(entry.operationId)}<br>${escape(entry.reason)}<br>Invoice: ${escape(entry.invoiceId ?? '—')} · Reverses: ${escape(entry.reverseOf ?? '—')}</td><td>${escape(entry.dueOn ?? '—')}</td><td>${escape(entry.amountPaise)}</td><td>${escape(entry.runningBalancePaise)}</td></tr>`;
    }
    html += '</tbody></table><p>Repayments, write-offs, opening dues and credit sales are separate entries; reversals retain the original.</p></article>';
    return html;
  },
  read_workstation_settings: () => ({ ...(state.workstationSettings ?? {
    receiptLayout: '80mm',
    receiptLanguage: 'en',
    printerName: '',
    barcodeSuffix: 'enter',
    cashDrawerMode: 'none',
    backupDestinationNote: '',
    revision: 1,
    updatedAt: null,
  }) }),
  save_workstation_settings: args => {
    const r = args.r;
    const current = state.workstationSettings ?? { revision: 1 };
    if (r.expectedRevision !== current.revision) throw fail('invalid_settings');
    state.workstationSettings = {
      receiptLayout: r.receiptLayout,
      receiptLanguage: r.receiptLanguage,
      printerName: r.printerName ?? '',
      barcodeSuffix: r.barcodeSuffix,
      cashDrawerMode: r.cashDrawerMode,
      backupDestinationNote: r.backupDestinationNote ?? '',
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    return { ...state.workstationSettings };
  },
  list_local_printers: () => [],
  read_shop_profile: () => ({
    businessName: state.businessName ?? 'Mock shop',
    businessType: 'general',
    ownerDisplayName: 'Owner',
    ...(state.shopProfile ?? {
      retailCategory: 'general',
      ownerPhone: '',
      ownerEmail: '',
      addressLine: '',
      city: '',
      stateName: '',
      stateCode: '',
      postalCode: '',
      gstRegistered: false,
      gstin: '',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      defaultTaxBps: 0,
      onboardingStep: 'shop_profile',
      onboardingCompleted: false,
      revision: 1,
      updatedAt: '2026-12-01T00:00:00.000Z',
    }),
  }),
  save_shop_profile: args => {
    if (local.principal?.role !== 'owner') {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    const r = args.r;
    const current = state.shopProfile ?? { revision: 1 };
    if (r.expectedRevision !== current.revision) throw fail('conflict');
    const gstin = (r.gstin || '').trim().toUpperCase();
    if (r.gstRegistered && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
      throw fail('invalid_shop_profile');
    }
    state.businessName = r.businessName.trim();
    state.shopProfile = {
      retailCategory: r.retailCategory,
      ownerPhone: (r.ownerPhone || '').trim(),
      ownerEmail: (r.ownerEmail || '').trim().toLowerCase(),
      addressLine: (r.addressLine || '').trim(),
      city: (r.city || '').trim(),
      stateName: (r.stateName || '').trim(),
      stateCode: r.gstRegistered ? gstin.slice(0, 2) : '',
      postalCode: (r.postalCode || '').trim(),
      gstRegistered: Boolean(r.gstRegistered),
      gstin: r.gstRegistered ? gstin : '',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      defaultTaxBps: r.defaultTaxBps ?? 0,
      onboardingStep: r.onboardingCompleted ? 'completed' : r.onboardingStep,
      onboardingCompleted: Boolean(r.onboardingCompleted),
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    return handlers.read_shop_profile();
  },
  list_local_product_details: () => Object.values(state.productDetails ?? {}),
  save_local_product_details: args => {
    if (local.principal?.role === 'cashier') {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    const r = args.r;
    productFor(r.productId);
    const detail = {
      productId: r.productId,
      category: (r.category || '').trim(),
      purchasePricePaise: r.purchasePricePaise ?? null,
      updatedAt: new Date().toISOString(),
    };
    state.productDetails[r.productId] = detail;
    return { ...detail };
  },
  import_local_products: args => {
    if (local.principal?.role === 'cashier') {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    const r = args.r;
    if ((r.items ?? []).some(item => item.tax) && local.principal?.role !== 'owner') {
      throw fail('forbidden');
    }
    const prior = (state.catalogImports ?? {})[r.operationId];
    const serialized = JSON.stringify(r);
    if (prior) {
      if (prior.request !== serialized) throw fail('operation_conflict');
      return prior.receipt;
    }
    const seenIds = new Set();
    const seenSkus = new Set();
    for (const item of r.items ?? []) {
      if (!item.itemId || seenIds.has(item.itemId)) throw fail('invalid_catalog_import');
      seenIds.add(item.itemId);
      const sku = (item.sku || '').trim().toUpperCase();
      if (sku) {
        if (seenSkus.has(sku) || state.products.some(p => p.sku === sku)) throw fail('duplicate_sku');
        seenSkus.add(sku);
      }
      if (state.products.some(p => p.id === item.itemId)) throw fail('operation_conflict');
    }
    const createdAt = new Date().toISOString();
    const products = [];
    const details = [];
    const taxRows = [];
    for (const item of r.items) {
      const sku = (item.sku || '').trim().toUpperCase();
      const product = {
        id: item.itemId,
        name: item.name.trim(),
        sku,
        unit: item.unit,
        unitPricePaise: item.unitPricePaise,
        stockMilli: item.openingStockMilli,
        revision: 1,
      };
      state.products.push(product);
      products.push(product);
      const category = (item.category || '').trim();
      if (category || item.purchasePricePaise !== null) {
        const detail = {
          productId: product.id,
          category,
          purchasePricePaise: item.purchasePricePaise ?? null,
          updatedAt: createdAt,
        };
        state.productDetails[product.id] = detail;
        details.push(detail);
      }
      if (item.tax) {
        const tax = {
          productId: product.id,
          hsnSac: (item.tax.hsnSac || '').trim().toUpperCase(),
          classification: item.tax.classification,
          rateBps: item.tax.rateBps,
          cessBps: item.tax.cessBps ?? 0,
          cessFixedPaise: item.tax.cessFixedPaise ?? 0,
          revision: 1,
          updatedAt: createdAt,
        };
        state.productTax[product.id] = tax;
        taxRows.push(tax);
      }
    }
    const receipt = {
      operationId: r.operationId,
      importedCount: products.length,
      products,
      details,
      createdAt,
      ...(taxRows.length > 0 ? { tax: taxRows } : {}),
    };
    state.catalogImports[r.operationId] = { request: serialized, receipt };
    return receipt;
  },
  read_backup_config: () => {
    if (local.principal?.role !== 'owner') {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    return { ...(state.backupConfig ?? {
      destinationDir: '',
      reminderFrequency: 'daily',
      lastBackupAt: null,
      lastBackupPath: '',
      lastBackupId: '',
      lastBackupSha256: '',
      revision: 1,
      updatedAt: '2026-12-01T00:00:00.000Z',
    }) };
  },
  save_backup_config: args => {
    if (local.principal?.role !== 'owner') {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    const r = args.r;
    const current = state.backupConfig ?? { revision: 1 };
    if (r.expectedRevision !== current.revision) throw fail('conflict');
    state.backupConfig = {
      ...current,
      destinationDir: (r.destinationDir || '').trim(),
      reminderFrequency: r.reminderFrequency || 'daily',
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    return { ...state.backupConfig };
  },
  choose_backup_destination: () => {
    if (local.principal?.role !== 'owner') {
      const error = new Error('This account does not have permission for that action.');
      error.code = 'forbidden';
      throw error;
    }
    const dir = REVIEW_BACKUP_DIR;
    if (!dir) return null;
    const current = state.backupConfig ?? { revision: 1, reminderFrequency: 'daily', lastBackupAt: null, lastBackupPath: '', lastBackupId: '', lastBackupSha256: '' };
    state.backupConfig = {
      ...current,
      destinationDir: dir,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    return { ...state.backupConfig };
  },
};

// --- R29 browser transport ------------------------------------------------------
// Injected by generate-bridge.mjs in place of the stdio readline loop.
const OPEN_COMMANDS = new Set(['workspace_access_status', 'read_local_session', 'setup_local_access', 'unlock_workspace', 'lock_workspace']);

function reviewError(error) {
  return { code: error?.code ?? 'workspace_error', message: String(error?.message ?? error) };
}

async function invokeReview(command, args = {}) {
  loadState();
  // Snapshot BEFORE the call so a read-only command is recognised as one and
  // does not rewrite durable state, exactly as the native stand-in does.
  const before = JSON.stringify({ ...state, prepared: undefined });
  try {
    if (!OPEN_COMMANDS.has(command)) requireUnlocked();
    const handler = handlers[command];
    if (!handler) throw fail('invalid_invoice');
    const value = await handler(args ?? {});
    if (JSON.stringify({ ...state, prepared: undefined }) !== before) saveState();
    return value;
  } catch (error) {
    // A refused command changes nothing, exactly as a rolled-back transaction.
    loadState();
    throw reviewError(error);
  }
}

globalThis.__SORNIO_REVIEW__ = { invoke: invokeReview, loadState, saveState, REVIEW_STORAGE_KEY };

