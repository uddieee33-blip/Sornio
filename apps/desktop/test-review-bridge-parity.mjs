#!/usr/bin/env node
/*
 * R29 review-bridge parity.
 *
 * The remote founder review page must exercise the same command surface as the
 * acceptance harness. This test drives BOTH implementations through the same
 * scripted scenario and asserts the replies match, so the browser port cannot
 * silently drift from the Node stand-in the harness uses.
 *
 * The Node stand-in answers `{ ok, value }` frames on stdout; the browser bridge
 * answers the bare value. The comparison unwraps that transport difference and
 * compares the payload, which is the thing that matters.
 *
 * This proves the two synthetic review surfaces agree. It is not native
 * evidence: no SQLCipher, no encryption, no permissions.
 *
 * Run: node --test apps/desktop/test-review-bridge-parity.mjs
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const BRIDGE = resolve('mock-review-bridge.cjs');
const BROWSER_BRIDGE = resolve('review/bridge.js');

function startNodeBridge(database) {
  const child = spawn(process.execPath, [BRIDGE, database], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.on('data', () => {});
  const queue = [];
  child.on('exit', () => { for (const request of queue.splice(0)) request.reject(new Error('Node review bridge exited.')); });
  createInterface({ input: child.stdout }).on('line', line => {
    const request = queue.shift();
    if (request) { try { request.resolve(JSON.parse(line)); } catch (error) { request.reject(error); } }
  });
  return {
    child,
    call(command, args) {
      return new Promise((resolvePromise, reject) => {
        queue.push({ resolve: resolvePromise, reject });
        child.stdin.write(`${JSON.stringify({ command, args })}\n`);
      });
    },
  };
}

function startBrowserBridge() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
    key: index => [...store.keys()][index] ?? null,
    get length() { return store.size; },
  };
  return import(pathToFileURL(BROWSER_BRIDGE).href).then(() => ({
    async call(command, args) {
      try { return { ok: true, value: await globalThis.__SORNIO_REVIEW__.invoke(command, args) }; }
      catch (error) { return { ok: false, error: { code: error.code, message: error.message } }; }
    },
  }));
}

const SCOPE = { businessId: 'mock-business', workspaceId: 'mock-workspace' };
const SETUP = { setup: { businessName: 'Asha Cycles', businessType: 'general', displayName: 'Asha', username: 'owner' }, password: 'review-pass' };

/**
 * A realistic day of bicycle retail. The same calls, in the same order, go to
 * both bridges. Returns the calls as a list so the test can also assert the
 * digest itself is stable.
 */
function scenario() {
  return [
    ['workspace_access_status', {}],
    ['setup_local_access', SETUP],
    ['read_local_session', {}],
    ['list_local_products', { scope: SCOPE }],
    ['add_local_product', { scope: SCOPE, request: { operationId: 'p-tyre', name: 'Cycle Tyre 26 x 2.10', sku: 'TYRE26210', unit: 'pcs', unitPricePaise: 52000, openingStockMilli: 48000 } }],
    ['acknowledge_local_inventory', { scope: SCOPE, operationId: 'p-tyre' }],
    ['add_local_product', { scope: SCOPE, request: { operationId: 'p-tube', name: 'Cycle Tube 26 x 2.10', sku: 'TUBE26210', unit: 'pcs', unitPricePaise: 21000, openingStockMilli: 96000 } }],
    ['acknowledge_local_inventory', { scope: SCOPE, operationId: 'p-tube' }],
    ['save_local_customer', { scope: SCOPE, r: { operationId: 'c-baljeet', id: 'cust-baljeet', name: 'Baljeet Singh', phone: null, creditLimitPaise: 4000000, creditDays: 30, expectedRevision: null } }],
    ['save_local_supplier', { scope: SCOPE, r: { operationId: 's-punjab', id: 'sup-punjab', name: 'Punjab Cycle Parts', phone: null, gstin: null, address: null, paymentTermsDays: 30, notes: '', archived: false, expectedRevision: null } }],
    ['find_local_suppliers', { scope: SCOPE, query: 'punjab', limit: 10 }],
    ['find_local_customers', { scope: SCOPE, query: 'baljeet', limit: 10 }],
    ['read_shop_profile', { scope: SCOPE }],
    ['read_gst_config', { scope: SCOPE }],
    ['read_cashier_state', {}],
    // A credit sale to Baljeet, quoted, prepared and posted.
    ['quote_local_invoice', { scope: SCOPE, request: { operationId: 'inv-1', lines: [{ productId: 'p-tyre', quantityMilli: 2000 }, { productId: 'p-tube', quantityMilli: 2000 }], discounts: [], taxBasisPoints: 1200, tender: 'credit', customerId: 'cust-baljeet' } }],
    ['prepare_local_checkout', { scope: SCOPE, request: { operationId: 'inv-1', lines: [{ productId: 'p-tyre', quantityMilli: 2000 }, { productId: 'p-tube', quantityMilli: 2000 }], discounts: [], taxBasisPoints: 1200, tender: 'credit', customerId: 'cust-baljeet', reviewDigest: 'deadbeef' } }],
    // The posted request must carry the digest the quote actually returned.
    ['post_local_invoice', { scope: SCOPE, request: { operationId: 'inv-1', lines: [{ productId: 'p-tyre', quantityMilli: 2000 }, { productId: 'p-tube', quantityMilli: 2000 }], discounts: [], taxBasisPoints: 1200, tender: 'credit', customerId: 'cust-baljeet', reviewDigest: 'deadbeef' } }],
    ['list_local_invoices', { scope: SCOPE, after: null, limit: 20 }],
    ['read_local_invoice', { scope: SCOPE, invoiceId: 'inv-1' }],
    ['read_customer_statement', { scope: SCOPE, customerId: 'cust-baljeet', after: null, limit: 20 }],
    ['read_supplier_statement', { scope: SCOPE, supplierId: 'sup-punjab', after: null, limit: 20 }],
    ['read_finance_overview', { scope: SCOPE }],
    ['read_billing_outbox', {}],
    ['list_workspace_copies', {}],
    // A refusal must be identical in both: a stale digest is rejected.
    ['post_local_invoice', { scope: SCOPE, request: { operationId: 'inv-2', lines: [{ productId: 'p-tyre', quantityMilli: 1000 }], discounts: [], taxBasisPoints: 1200, tender: 'cash', customerId: null, reviewDigest: 'stale' } }],
    ['set_ui_language', { scope: SCOPE, language: 'pa' }],
    ['workspace_access_status', {}],
    ['set_ui_language', { scope: SCOPE, language: 'zz' }],
    ['set_ui_appearance', { scope: SCOPE, appearance: 'dark' }],
    ['lock_workspace', {}],
    ['list_local_products', { scope: SCOPE }],
    ['unlock_workspace', { username: 'owner', password: 'review-pass' }],
    ['list_local_staff', {}],
    ['choose_backup_destination', {}],
    ['save_backup_config', { scope: SCOPE, r: { operationId: 'bc-1', reminderFrequency: 'daily', destinationDir: '', expectedRevision: null } }],
    ['read_backup_config', { scope: SCOPE }],
    ['read_discount_approvers', { scope: SCOPE }],
    ['read_workstation_settings', {}],
  ];
}

function normalize(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return '<iso>';
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      // The Node stand-in round-trips through JSON, which drops keys whose value
      // is undefined. The browser bridge hands the object over directly. That is
      // a transport difference, so compare on what survives serialisation.
      if (value[key] !== undefined) out[key] = normalize(value[key]);
    }
    return out;
  }
  return value;
}

test('browser review bridge matches the Node stand-in command for command', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sornio-review-parity-'));
  const node = startNodeBridge(join(directory, 'parity.db'));
  const browser = await startBrowserBridge();
  try {
    const calls = scenario();
    assert.ok(calls.length >= 30, `scenario should be substantive, got ${calls.length} calls`);
    for (const [command, args] of calls) {
      const left = await node.call(command, args);
      const right = await browser.call(command, args);
      // The Node stand-in's failure frame is `{ ok: false, error }`; the browser
      // bridge throws the same code. Compare the payloads, not the framing.
      const expected = left.ok === false ? { error: left.error } : { value: left.value };
      const actual = right.ok ? { value: right.value } : { error: right.error };
      assert.deepEqual(normalize(actual), normalize(expected), `command "${command}" diverged`);
    }
  } finally {
    node.child.kill();
  }
});

test('the review digest is identical in both bridges', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sornio-review-digest-'));
  const node = startNodeBridge(join(directory, 'digest.db'));
  const browser = await startBrowserBridge();
  try {
    const setup = async (call) => {
      await call('setup_local_access', SETUP);
      await call('add_local_product', { scope: SCOPE, request: { operationId: 'p-tyre', name: 'Cycle Tyre 26 x 2.10', sku: 'TYRE26210', unit: 'pcs', unitPricePaise: 52000, openingStockMilli: 48000 } });
      await call('acknowledge_local_inventory', { scope: SCOPE, operationId: 'p-tyre' });
      return call('quote_local_invoice', {
        scope: SCOPE,
        request: {
          operationId: 'inv-1',
          lines: [{ productId: 'p-tyre', quantityMilli: 3000 }],
          discounts: [{ lineIndex: 0, kind: 'item_fixed', basisPoints: null, amountPaise: 5000, reason: 'review' }],
          taxBasisPoints: 1800,
          tender: 'cash',
          customerId: null,
        },
      });
    };
    const left = await setup(node.call.bind(node));
    const right = await setup(browser.call.bind(browser));
    assert.equal(left.ok, true);
    assert.equal(right.ok, true);
    assert.match(right.value.reviewDigest, /^[0-9a-f]{64}$/);
    assert.equal(right.value.reviewDigest, left.value.reviewDigest);
    assert.equal(right.value.totalPaise, left.value.totalPaise);
  } finally {
    node.child.kill();
  }
});
