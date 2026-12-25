#!/usr/bin/env node
/*
 * R29 review-bridge customer-credit contract.
 *
 * The browser review page is generated from mock-review-bridge.cjs, so the
 * customer-credit behaviour a founder sees in the review must match the native
 * store's contracts. This drives the Node stand-in through the same credit
 * scenarios and asserts the consequences the Rust store guarantees:
 *
 *   - a counter credit sale creates a dated receivable (post_sale);
 *   - a cash repayment reduces the balance (post_credit, negative delta);
 *   - a write-off reduces the balance;
 *   - an opening due increases it and requires a due date;
 *   - a reversal carries amount 0, names an existing entry and mirrors it;
 *   - an overpayment is refused.
 *
 * It is synthetic review state, not native evidence: no SQLCipher, no
 * encryption, no permissions. The native authority is
 * packages/local-store/src/customers.rs.
 *
 * Run: node --test apps/desktop/test-review-credit.mjs
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';

const BRIDGE = resolve('mock-review-bridge.cjs');

function startBridge() {
  const database = join(mkdtempSync(join(tmpdir(), 'sornio-review-credit-')), 'state');
  const child = spawn(process.execPath, [BRIDGE, database], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.on('data', () => {});
  const queue = [];
  createInterface({ input: child.stdout }).on('line', line => {
    const request = queue.shift();
    if (request) request.resolve(JSON.parse(line));
  });
  const call = (command, args) => new Promise((resolvePromise, reject) => {
    queue.push({ resolve: resolvePromise, reject });
    child.stdin.write(`${JSON.stringify({ command, args })}\n`);
  });
  return { child, call };
}

async function openShop(call) {
  await call('setup_local_access', { setup: { businessName: 'Credit test', businessType: 'general', displayName: 'Owner', username: 'owner' }, password: 'pass123' });
  await call('unlock_workspace', { passcode: 'pass123' });
  await call('save_local_customer', { r: { operationId: 'cust-1', id: 'customer-1', name: 'Baljeet Singh', creditLimitPaise: 500000, creditDays: 30, expectedRevision: null } });
  await call('add_local_product', { request: { operationId: 'prod-1', name: 'Cycle Bell', sku: 'BELL', unit: 'pcs', unitPricePaise: 9500, openingStockMilli: 100000 } });
  await call('acknowledge_local_inventory', { operationId: 'prod-1' });
}

function sale(operationId, quantityMilli = 1000) {
  return { operationId, tender: 'credit', customerId: 'customer-1', taxBasisPoints: 0, lines: [{ productId: 'prod-1', quantityMilli }] };
}

test('a credit sale creates a dated receivable and a repayment reduces it', async () => {
  const { child, call } = startBridge();
  try {
    await openShop(call);
    const before = (await call('read_local_customer', { customerId: 'customer-1' })).value;
    assert.equal(before.balancePaise, '0');

    const invoice = (await call('post_local_invoice', { request: sale('inv-1') })).value;
    const afterSale = (await call('read_local_customer', { customerId: 'customer-1' })).value;
    assert.equal(afterSale.balancePaise, String(invoice.totalPaise), 'the sale total must become the receivable');

    const statement = (await call('read_customer_statement', { customerId: 'customer-1' })).value;
    const entry = statement.entries.find(row => row.kind === 'sale');
    assert.ok(entry, 'the sale must appear in the customer ledger');
    assert.ok(entry.dueOn, 'a credit sale entry carries a due date');
    assert.equal(entry.invoiceId, 'inv-1');

    const receipt = (await call('post_local_credit', {
      r: { operationId: 'pay-1', customerId: 'customer-1', expectedRevision: afterSale.revision, kind: 'repayment', amountPaise: 2500, reason: 'Cash received' },
    })).value;
    assert.equal(receipt.amountPaise, 2500, 'the receipt reports the absolute amount');
    assert.equal(receipt.balancePaise, String(invoice.totalPaise - 2500), 'a repayment must reduce the balance');
    const afterPayment = (await call('read_local_customer', { customerId: 'customer-1' })).value;
    assert.equal(afterPayment.balancePaise, receipt.balancePaise);
    assert.equal(afterPayment.revision, afterSale.revision + 1, 'the credit entry bumps the customer revision');
  } finally {
    child.kill();
  }
});

test('a write-off reduces the balance and a reversal mirrors the entry it names', async () => {
  const { child, call } = startBridge();
  try {
    await openShop(call);
    await call('post_local_invoice', { request: sale('inv-2') });
    const customer = (await call('read_local_customer', { customerId: 'customer-1' })).value;

    const written = (await call('post_local_credit', {
      r: { operationId: 'wo-1', customerId: 'customer-1', expectedRevision: customer.revision, kind: 'write_off', amountPaise: 1000, reason: 'Unrecoverable' },
    })).value;
    assert.equal(written.balancePaise, String(9500 - 1000));

    const repayment = (await call('post_local_credit', {
      r: { operationId: 'pay-2', customerId: 'customer-1', expectedRevision: written.revision, kind: 'repayment', amountPaise: 2500, reason: 'Cash received' },
    })).value;

    const reversed = (await call('post_local_credit', {
      r: { operationId: 'rev-1', customerId: 'customer-1', expectedRevision: repayment.revision, kind: 'reversal', amountPaise: 0, reverseOf: 'pay-2', reason: 'Repayment reversed' },
    })).value;
    assert.equal(reversed.amountPaise, 2500, 'a reversal reports the mirrored absolute amount');
    assert.equal(reversed.balancePaise, String(9500 - 1000), 'reversing the repayment must restore the receivable');

    const statement = (await call('read_customer_statement', { customerId: 'customer-1' })).value;
    assert.equal(statement.entries.find(row => row.operationId === 'pay-2').reverseOf, null, 'the original entry is retained');
    assert.equal(statement.entries.find(row => row.operationId === 'rev-1').reverseOf, 'pay-2');
    assert.equal(statement.closingBalancePaise, reversed.balancePaise);
  } finally {
    child.kill();
  }
});

test('an opening due requires a due date and increases the balance', async () => {
  const { child, call } = startBridge();
  try {
    await openShop(call);
    const customer = (await call('read_local_customer', { customerId: 'customer-1' })).value;
    const refused = await call('post_local_credit', {
      r: { operationId: 'od-1', customerId: 'customer-1', expectedRevision: customer.revision, kind: 'opening_due', amountPaise: 125000, reason: 'Opening due' },
    });
    assert.equal(refused.ok, false, 'an opening due without a due date must be refused');

    const due = '2027-01-31';
    const receipt = (await call('post_local_credit', {
      r: { operationId: 'od-2', customerId: 'customer-1', expectedRevision: customer.revision, kind: 'opening_due', amountPaise: 125000, reason: 'Opening due', dueOn: due },
    })).value;
    assert.equal(receipt.balancePaise, '125000');
    const statement = (await call('read_customer_statement', { customerId: 'customer-1' })).value;
    assert.equal(statement.entries.find(row => row.operationId === 'od-2').dueOn, due);
  } finally {
    child.kill();
  }
});

test('a repayment beyond the balance is refused as an overpayment', async () => {
  const { child, call } = startBridge();
  try {
    await openShop(call);
    const customer = (await call('read_local_customer', { customerId: 'customer-1' })).value;
    const refused = await call('post_local_credit', {
      r: { operationId: 'over-1', customerId: 'customer-1', expectedRevision: customer.revision, kind: 'repayment', amountPaise: 1000, reason: 'Too much' },
    });
    assert.equal(refused.ok, false);
    assert.equal(refused.error.code, 'overpayment');
  } finally {
    child.kill();
  }
});

test('a credit sale beyond the credit limit is refused', async () => {
  const { child, call } = startBridge();
  try {
    await openShop(call);
    const refused = await call('post_local_invoice', { request: sale('inv-big', 100000) });
    assert.equal(refused.ok, false);
    assert.equal(refused.error.code, 'credit_limit');
  } finally {
    child.kill();
  }
});
