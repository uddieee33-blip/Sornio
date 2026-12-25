/*
 * R29 founder review shell.
 *
 * This page mounts the REAL desktop application (src/main.tsx) and supplies the
 * R29 browser review bridge in place of the native Tauri command surface. Every
 * component, stylesheet and interaction is the product's own; only the data
 * source is synthetic.
 *
 * It is a review aid, not a product surface and not native evidence:
 *   - no SQLCipher, no encryption, no native permissions, no printers,
 *   - no production credentials, no real customer or financial data,
 *   - every capture must be labelled browser simulation.
 *
 * The page is gated by a shared review passphrase so it is not an open public
 * link. That is a review access control, not a security boundary.
 */
import './bridge.js';

const REVIEW_PASSPHRASE = 'Sornio-R29-Review';
const UNLOCK_KEY = 'sornio-r29-review-unlocked';
const SEED_KEY = 'sornio-r29-seeded-v1';

const review = globalThis.__SORNIO_REVIEW__;
if (!review) {
  document.getElementById('review-gate-error').textContent = 'Review bridge failed to load.';
  throw new Error('Review bridge missing');
}

/* Install the Tauri-shaped command surface before the application mounts. */
globalThis.isTauri = true;
globalThis.__TAURI_INTERNALS__ = {
  invoke: (command, args = {}) => review.invoke(command, args),
};

const html = document.documentElement;
const gate = document.getElementById('review-gate');
const gateForm = document.getElementById('review-gate-form');
const gateError = document.getElementById('review-gate-error');
const toolbar = document.getElementById('review-toolbar');

/* ------------------------------------------------------------------ modes */
const DESKTOP = 'desktop';
const TABLET = 'tablet';
function setMode(mode) {
  html.setAttribute('data-review-mode', mode);
  document.getElementById('review-mode-desktop').setAttribute('aria-pressed', String(mode === DESKTOP));
  document.getElementById('review-mode-tablet').setAttribute('aria-pressed', String(mode === TABLET));
  try { globalThis.localStorage?.setItem('sornio-r29-review-mode', mode); } catch { /* private mode */ }
}
document.getElementById('review-mode-desktop').addEventListener('click', () => setMode(DESKTOP));
document.getElementById('review-mode-tablet').addEventListener('click', () => setMode(TABLET));

/* ------------------------------------------------------------- sample data */
/* A bicycle retailer in Ludhiana, Punjab. Every record is synthetic. */
const BICYCLE_CATALOGUE = [
  ['r29-hero-26', 'Hero Cycles Hero 26 Tuffy', 'HERO26', 'pcs', 500000, 12000],
  ['r29-hercules-roadeo', 'Hercules Roadeo A300 27.5', 'HERC-A300', 'pcs', 1180000, 6000],
  ['r29-btwin-rockrider', 'BTwin Rockrider ST100 27.5', 'BTWIN-ST100', 'pcs', 1899000, 4000],
  ['r29-tyre-26', 'Cycle Tyre 26 x 2.10', 'TYRE26210', 'pcs', 52000, 48000],
  ['r29-tube-26', 'Cycle Tube 26 x 2.10', 'TUBE26210', 'pcs', 21000, 96000],
  ['r29-chain-116', 'Chain 116 Link', 'CHAIN116', 'pcs', 64000, 30000],
  ['r29-brake-shoe', 'Brake Shoe Set', 'BRAKE-SET', 'pcs', 18500, 60000],
  ['r29-bell', 'Cycle Bell', 'BELL-STD', 'pcs', 9500, 120000],
  ['r29-pedal', 'Pedal Set (pair)', 'PEDAL-PR', 'pcs', 24000, 40000],
  ['r29-saddle', 'Comfort Saddle', 'SADDLE-C', 'pcs', 38000, 25000],
  ['r29-gear-cable', 'Gear Cable Set', 'GEAR-CBL', 'pcs', 16000, 50000],
  ['r29-service-full', 'Full Service Labour', 'SVC-FULL', 'pcs', 45000, 0],
];

async function seedSampleShop() {
  const call = (command, args) => review.invoke(command, args);
  // A seed that dies halfway would leave a partial catalogue, and the next
  // attempt would fail on a duplicate item code. The caller clears the review
  // storage on failure so a retry always starts from nothing.
  const status = await call('workspace_access_status');
  // Already seeded? Then this is a re-run, not a first run. Adding the catalogue
  // again would fail on a duplicate item code, so leave the existing shop alone.
  if (status.configured) {
    const existing = await call('list_local_products', { scope: (await call('read_local_session')).scope });
    if (existing.length) return;
  }
  if (!status.configured) {
    await call('setup_local_access', {
      setup: { businessName: 'Asha Cycles', businessType: 'general', displayName: 'Asha', username: 'owner' },
      password: REVIEW_PASSPHRASE,
    });
  }
  const session = await call('read_local_session');
  const scope = session.scope;
  const draft = {
    businessName: 'Asha Cycles',
    businessType: 'general',
    note: 'Synthetic bicycle retail review workspace. No real customer or financial data.',
  };
  await call('save_workspace', { ...scope, expectedRevision: 0, draft });

  for (const [operationId, name, sku, unit, unitPricePaise, openingStockMilli] of BICYCLE_CATALOGUE) {
    await call('add_local_product', { ...scope, request: { operationId, name, sku, unit, unitPricePaise, openingStockMilli } });
    await call('acknowledge_local_inventory', { ...scope, operationId });
  }

  await call('save_local_customer', {
    ...scope,
    r: { operationId: 'r29-customer-baljeet', id: 'customer-baljeet', name: 'Baljeet Singh', phone: null, creditLimitPaise: 4000000, creditDays: 30, expectedRevision: null },
  });
  await call('save_local_customer', {
    ...scope,
    r: { operationId: 'r29-customer-simran', id: 'customer-simran', name: 'Simran Kaur', phone: null, creditLimitPaise: 2500000, creditDays: 15, expectedRevision: null },
  });

  await call('save_local_supplier', {
    ...scope,
    r: { operationId: 'r29-supplier-punjab', id: 'supplier-punjab', name: 'Punjab Cycle Parts (synthetic)', phone: null, gstin: null, address: null, paymentTermsDays: 30, notes: 'Synthetic review supplier.', archived: false, expectedRevision: null },
  });
  await call('save_local_supplier', {
    ...scope,
    r: { operationId: 'r29-supplier-hero', id: 'supplier-hero', name: 'Hero Cycles Limited (synthetic)', phone: null, gstin: null, address: null, paymentTermsDays: 45, notes: 'Synthetic review supplier.', archived: false, expectedRevision: null },
  });

  await call('create_local_staff', {
    ...scope,
    details: { username: 'cashier', displayName: 'Counter Cashier', role: 'cashier' },
  });
  await call('create_local_staff', {
    ...scope,
    details: { username: 'manager', displayName: 'Shop Manager', role: 'manager' },
  });

  /* Two populated sales so the overview, finance and credit screens have
     realistic content on first open. Same quote -> prepare -> post sequence
     the application itself uses. */
  const sales = [
    { operationId: 'r29-invoice-1', customerId: 'customer-baljeet', tender: 'credit', lines: [['r29-tyre-26', 2000], ['r29-tube-26', 2000]], taxBasisPoints: 1200 },
    { operationId: 'r29-invoice-2', customerId: null, tender: 'cash', lines: [['r29-bell', 1000], ['r29-pedal', 1000]], taxBasisPoints: 1200 },
  ];
  for (const sale of sales) {
    const request = {
      operationId: sale.operationId,
      lines: sale.lines.map(([productId, quantityMilli]) => ({ productId, quantityMilli })),
      discounts: [],
      taxBasisPoints: sale.taxBasisPoints,
      tender: sale.tender,
      customerId: sale.customerId,
    };
    const quote = await call('quote_local_invoice', { ...scope, request });
    await call('prepare_local_checkout', { ...scope, request: { ...request, reviewDigest: quote.reviewDigest } });
    await call('post_local_invoice', { ...scope, request: { ...request, reviewDigest: quote.reviewDigest } });
  }

  try { globalThis.localStorage?.setItem(SEED_KEY, '1'); } catch { /* private mode */ }
}

/* ------------------------------------------------------------------- gate */
let booted = false;
async function boot() {
  if (booted) return;
  booted = true;
  try {
    const stored = globalThis.localStorage?.getItem('sornio-r29-review-mode');
    setMode(stored === TABLET ? TABLET : DESKTOP);
    await import('/src/main.tsx');
  } catch (error) {
    gateError.textContent = `Review application failed to load: ${error?.message ?? error}`;
    booted = false;
  }
}

gateForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = document.getElementById('review-pass');
  if (input.value !== REVIEW_PASSPHRASE) {
    gateError.textContent = 'That passphrase is not correct.';
    return;
  }
  gateError.textContent = '';
  try {
    if (!globalThis.localStorage?.getItem(SEED_KEY)) {
      gateError.textContent = 'Loading the sample bicycle shop…';
      await seedSampleShop();
    }
  } catch (error) {
    // Leave nothing half-seeded behind: a retry must start from a clean shop.
    try {
      for (const key of Object.keys(globalThis.localStorage ?? {})) {
        if (key.startsWith('__sornio_review_')) globalThis.localStorage.removeItem(key);
      }
    } catch { /* private mode */ }
    gateError.textContent = `Could not load the sample shop (${error?.message ?? error}). The partial shop was cleared — try again.`;
    return;
  }
  try { globalThis.localStorage?.setItem(UNLOCK_KEY, '1'); } catch { /* private mode */ }
  gateError.textContent = '';
  gate.setAttribute('data-hidden', 'true');
  toolbar.setAttribute('data-hidden', 'false');
  await boot();
});

document.getElementById('review-seed').addEventListener('click', async () => {
  try { await seedSampleShop(); } catch (error) { window.alert(`Could not load the sample shop: ${error?.message ?? error}`); }
  window.location.reload();
});
document.getElementById('review-reset').addEventListener('click', () => {
  try {
    globalThis.localStorage?.removeItem(SEED_KEY);
    globalThis.localStorage?.removeItem(UNLOCK_KEY);
    globalThis.localStorage?.removeItem(review.REVIEW_STORAGE_KEY);
    for (const key of Object.keys(globalThis.localStorage ?? {})) {
      if (key.startsWith('__sornio_review_')) globalThis.localStorage.removeItem(key);
    }
  } catch { /* private mode */ }
  window.location.reload();
});

/* A returning reviewer goes straight in. */
if (globalThis.localStorage?.getItem(UNLOCK_KEY) === '1') {
  gate.setAttribute('data-hidden', 'true');
  toolbar.setAttribute('data-hidden', 'false');
  void boot();
}
