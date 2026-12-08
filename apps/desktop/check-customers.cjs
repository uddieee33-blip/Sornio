/* React -> test transport -> real authorized Workspace/SQLCipher integration.
 * No financial engine is mocked. Actual Tauri IPC/Windows UI is check-native.py.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CI runner. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { mkdtempSync, rmSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
const binary = resolve(process.env.SORNIO_REVIEW_BRIDGE || 'packages/local-store/target/debug/examples/cashier_review_bridge');
const directory = mkdtempSync(join(tmpdir(), 'sornio-customer-ui-'));
const database = join(directory, 'synthetic.db');
let nativeScope;
let child, queue = [], stderr = '';
function startBridge() {
  child = spawn(binary, [database], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.on('exit', () => { for (const request of queue.splice(0)) request.reject(new Error(`Native review fixture exited: ${stderr}`)); });
  child.on('error', error => { for (const request of queue.splice(0)) request.reject(error); });
  child.stderr.on('data', data => { stderr += data; });
  createInterface({ input: child.stdout }).on('line', line => {
    const request = queue.shift();
    if (request) { try { request.resolve(JSON.parse(line)); } catch (error) { request.reject(error); } }
  });
}
function rpc(command, args = {}) {
  return new Promise((resolve, reject) => { queue.push({ resolve, reject }); child.stdin.write(`${JSON.stringify({ command, args })}\n`); });
}
async function native(command, args = {}) {
  const reply = await rpc(command, { ...args, scope: nativeScope }); if (!reply.ok) throw new Error(JSON.stringify(reply.error));
  if (['add_local_product', 'adjust_local_stock'].includes(command)) {
    const ack = await rpc('acknowledge_local_inventory', { scope: nativeScope, operationId: args.request.operationId });
    assert.equal(ack.ok, true, 'Fixture must acknowledge its known completed stock save');
  }
  return reply.value;
}
async function stopBridge() {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const stopped = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGKILL'); await stopped;
}
(async () => {
  startBridge();
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 1000 } }); page.setDefaultTimeout(20000);
    const calls = [], errors = []; let losePrepare = false, losePost = false, loseLink = false, hold, release;
    page.on('pageerror', error => errors.push(error.message));
    await page.exposeFunction('customerReviewInvoke', async (command, args) => {
      calls.push({ command, args: structuredClone(args) });
      if (command === 'post_local_credit' && hold) await hold;
      const reply = await rpc(command, args);
      if (command === 'prepare_local_credit' && losePrepare && reply.ok) { losePrepare = false; return { ok: false, error: { code: 'unavailable', message: 'Lost prepare reply. Retry the same entry.' } }; }
      if (command === 'post_local_credit' && losePost && reply.ok) { losePost = false; return { ok: false, error: { code: 'unavailable', message: 'Lost repayment reply. Retry the same entry.' } }; }
      if (command === 'link_local_credit' && loseLink && reply.ok) { loseLink = false; return { ok: false, error: { code: 'unavailable', message: 'Lost link reply. Retry the same link.' } }; }
      return reply;
    });
    await page.addInitScript(() => {
      globalThis.isTauri = true; globalThis.printCount = 0; globalThis.customerFinds = 0; window.print = () => { globalThis.printCount += 1; };
      globalThis.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => { const r = await globalThis.customerReviewInvoke(command, args); if (!r.ok) throw r.error; if (command === 'find_local_customers') globalThis.customerFinds += 1; return r.value; } };
    });
    const label = name => page.getByLabel(name, { exact: true }), button = name => page.getByRole('button', { name, exact: true });
    const panel = page.getByRole('region', { name: 'Customers & credit', exact: true });
    const password = 'Synthetic customer password 2026';
    const nav = area => page.locator(`.rail nav a[data-work-area="${area}"]`);
    const navigate = async area => {
      await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
      await nav(area).click();
      await page.waitForFunction(id=>document.querySelector(`#area-${id}`)?.hidden===false,area);
    };
    const alert = text => page.getByRole('alert').filter({ hasText: text });
    async function ready() { await button('Refresh accounts').click(); await panel.getByText('Customer accounts are up to date.', { exact: true }).waitFor(); }
    async function acknowledge() { await button('Start next credit entry').click(); await panel.getByText('Customer accounts are up to date.', { exact: true }).waitFor(); }
    async function entry(kind, amount, reason = '', extra = '') {
      await label('Credit entry type').selectOption(kind);
      if (kind === 'reversal') await label('Credit entry ID to reverse').fill(extra);
      else await label('Credit entry amount (₹)').fill(amount);
      if (kind === 'opening_due') await label('Opening due date').fill(extra);
      await label('Credit entry reason').fill(reason); await button('Review credit entry').click();
    }
    async function receipt() {
      await panel.getByRole('heading', { name: 'Customer collection saved', exact: true }).waitFor();
      const statement = await native('read_customer_statement', { customerId: 'customer-1', after: 0, through: null });
      const entry = statement.entries.at(-1);
      assert.ok(entry?.operationId, 'The native statement must expose the committed repayment identity to the integration test');
      return entry.operationId;
    }
    async function assertCustomerSummary(outstanding, available, overdue) {
      const summary = await panel.locator('.financial-summary').innerText();
      assert.match(summary, new RegExp(`Outstanding balance\\s+₹${outstanding}\\s+Amount still owed`));
      assert.match(summary, new RegExp(`Available credit\\s+₹${available}`));
      assert.match(summary, new RegExp(`Overdue\\s+₹${overdue}`));
    }
    await page.goto(baseUrl);
    await label('Business name for setup').fill('Customer ledger review'); await label('Owner name').fill('Owner');
    await label('Local password').fill(password); await label('Confirm password').fill(password); await button('Set up local access').click();
    nativeScope = (await native('read_local_session')).scope;
    await navigate('customers');
    await panel.getByText('Customer accounts are up to date.', { exact: true }).waitFor();
    await page.getByText('Add customer', { exact: true }).click();
    await label('Customer ID').fill('customer-1'); await label('Customer name').fill('Asha <shop>');
    await label('Customer phone (optional)').fill('+91 98765 43210'); await label('Credit limit (₹, blank for no limit)').fill('200.00');
    await button('Save customer').click(); await panel.getByText('Customer saved.', { exact: true }).waitFor();
    assert.equal((await native('find_local_customers', { search: '9876543210', overdueOnly: false }))[0].phone, '+919876543210');
    await native('add_local_product', { request: { operationId: 'rice', name: 'Rice', sku: 'RICE', unit: 'kg', unitPricePaise: 10000, openingStockMilli: 10000 } });
    await navigate('counter');
    await page.getByText('Checkout is ready. Totals are previews until the sale is saved.', { exact: true }).waitFor();
    await label('Transaction type').selectOption('credit');
    await page.waitForFunction(() => globalThis.customerFinds >= 2);
    await button('Use customer customer-1').waitFor(); // The native customer lookup refreshes after account creation.
    await button('Refresh checkout').click(); await button('Add Rice to sale').click(); await label('Transaction type').selectOption('credit');
    await label('Find credit customer').fill('9876543210'); await button('Use customer customer-1').click();
    assert.equal(await label('Credit customer reference').inputValue(), 'customer-1');
    await button('Review sale').click(); await button('Confirm sale').click(); await label('Saved invoice ID').waitFor();
    const invoice = await label('Saved invoice ID').inputValue(); await button('Start next sale').click();
    await navigate('customers');
    await ready(); await button('Open customer Asha <shop>').click();
    await assertCustomerSummary('100.00', '100.00', '0.00');
    // No financial writes when leaving review. A delayed/lost response never creates a fresh ID.
    await entry('repayment', '25.01'); await button('Lock workspace').click(); await button('Continue editing').click();
    assert.equal(await label('Credit entry amount (₹)').inputValue(), '25.01');
    await button('Cancel credit review').click();
    assert.equal((await native('read_customer_statement', { customerId: 'customer-1', after: 0, through: null })).entries.length, 1);
    await entry('repayment', '25.01'); losePrepare = true; await button('Confirm credit entry').click();
    await alert('Lost prepare reply').waitFor(); assert.equal(await panel.getByRole('heading', { name: 'Customer collection saved', exact: true }).count(), 0);
    hold = new Promise(resolve => { release = resolve; }); losePost = true; await button('Retry same credit entry').click();
    await page.waitForFunction(() => document.querySelector('.customer-panel')?.getAttribute('aria-busy') === 'true');
    assert.equal(await button('Lock workspace').isDisabled(), true);
    release(); hold = null; await alert('Lost repayment reply').waitFor();
    await button('Retry same credit entry').click(); const payment = await receipt();
    const attempts = calls.filter(c => c.command === 'post_local_credit' && c.args.r.operationId === payment);
    assert.equal(attempts.length, 2); assert.deepEqual(attempts[0].args, attempts[1].args);
    assert.equal((await native('read_cashier_state')).balances.creditPaise, '7499');
    assert.equal((await native('read_cashier_state')).balances.cashPaise, '2501');
    await stopBridge(); startBridge(); await page.reload();
    await label('Local password').fill(password); await button('Unlock workspace').click();
    await navigate('customers');
    assert.equal(await receipt(), payment); await acknowledge();
    await entry('repayment', '100.00'); await button('Confirm credit entry').click();
    await button('Edit refused credit entry').waitFor(); assert.equal(await panel.getByRole('heading', { name: 'Customer collection saved', exact: true }).count(), 0);
    await button('Edit refused credit entry').click(); await panel.getByText('Customer accounts are up to date.', { exact: true }).waitFor();
    await entry('repayment', '74.99'); await button('Confirm credit entry').click(); await receipt(); await acknowledge();
    assert.equal((await native('read_cashier_state')).balances.creditPaise, '0');
    assert.equal((await native('read_cashier_state')).balances.cashPaise, '10000');
    // Owner corrections retain originals and use a separate reversing journal.
    await entry('opening_due', '50.00', 'Opening book verified', '2020-01-01'); await button('Confirm credit entry').click(); const opening = await receipt(); await acknowledge();
    await label('Show overdue accounts').check(); await button('Open customer Asha <shop>').waitFor();
    await assertCustomerSummary('50.00', '150.00', '50.00');
    await label('Show overdue accounts').uncheck();
    await entry('reversal', '', 'Duplicate opening corrected', opening); await button('Confirm credit entry').click(); await receipt(); await acknowledge();
    await button('Prepare full customer statement').click(); await button('Print customer statement').waitFor();
    await ready(); // A same-snapshot refresh must preserve the prepared document.
    // A visible preview does not mean asynchronous authorization/font loading
    // has reached the print call. Hold fonts to verify that ordering explicitly.
    await page.evaluate(() => {
      const ready = document.fonts.ready;
      const gate = new Promise(resolve => { globalThis.releaseStatementFonts = resolve; });
      Object.defineProperty(document.fonts, 'ready', { configurable: true, value: Promise.all([ready, gate]) });
    });
    await button('Print customer statement').click();
    const printable = page.getByRole('region', { name: 'Printable customer statement', exact: true });
    assert.equal(await printable.locator('tbody tr').count(), 5);
    assert.equal(await printable.locator('script, img, iframe').count(), 0);
    await printable.getByText('Asha <shop>', { exact: true }).waitFor();
    await page.locator('[data-sornio-print-kind="statement"]').waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => globalThis.printCount), 0, 'Print must wait for fonts and its second native authorization');
    await page.evaluate(() => { globalThis.releaseStatementFonts(); });
    await panel.getByText(/Check the printer or PDF output/).waitFor();
    assert.equal(await page.evaluate(() => globalThis.printCount), 1);
    await page.evaluate(() => { delete document.fonts.ready; delete globalThis.releaseStatementFonts; });
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.customer-statement-print:visible').count(), 1, 'Prepared customer statement must not be blank in print media');
    await page.emulateMedia({ media: 'screen' });
    assert.ok((await printable.textContent()).includes(invoice));
    // Limits reject the whole original invoice, including stock and native ledger.
    await navigate('counter');
    await button('Add Rice to sale').click(); await label('Quantity for Rice (kg)').fill('3'); await label('Transaction type').selectOption('credit');
    await button('Use customer customer-1').click();
    // The store reads the customer back before a credit sale may be reviewed,
    // and that read is asynchronous. Wait for the store's answer instead of
    // racing it.
    await page.locator('.selected-credit-customer').getByText('Outstanding:', { exact: false }).first().waitFor();
    // The limit is enforced before the sale can be reviewed at all, so nothing
    // is prepared, no invoice is written and no stock moves.
    await page.getByText('This amount exceeds the customer’s available credit. Reduce credit or choose another payment method.', { exact: true }).waitFor();
    assert.equal(await button('Review sale').isDisabled(),true);
    assert.equal((await native('list_local_invoices', { after: 0 })).length, 1);
    assert.equal((await native('list_local_products'))[0].stockMilli, 9000);
    await button('Remove Rice from sale').click();
    await navigate('customers');
    // Link a previously posted credit sale without rewriting its invoice, even
    // if the first transfer reply is lost and account revisions advance.
    for (const id of ['legacy-ref', 'named-account']) await native('save_local_customer', { r: { operationId: `profile-${id}`, id, name: id, phone: null, creditLimitPaise: null, creditDays: 30, expectedRevision: null } });
    const oldSale = { operationId: 'legacy-sale', lines: [{ productId: 'rice', expectedRevision: 2, quantityMilli: 1000 }], taxBasisPoints: 0, tender: 'credit', customerId: 'legacy-ref' };
    const oldQuote = await native('quote_local_invoice', { request: oldSale });
    const reviewedOldSale = { ...oldSale, expectedTotalPaise: oldQuote.totalPaise, reviewDigest: oldQuote.reviewDigest };
    await native('prepare_local_checkout', { request: reviewedOldSale }); await native('post_local_invoice', { request: reviewedOldSale }); await native('clear_local_checkout', { operationId: 'legacy-sale', saved: true });
    await ready(); assert.equal(await button('Print customer statement').count(), 0, 'Changed ledger must invalidate the old print snapshot'); await button('Open customer named-account').click();
    await page.getByText('Advanced account correction', { exact: true }).click();
    await label('Existing credit invoice ID').fill('legacy-sale'); await label('Existing source customer ID').fill('legacy-ref'); await label('Credit link reason').fill('Match the original shop book');
    loseLink = true; await button('Link existing credit sale').click(); await alert('Lost link reply').waitFor();
    await ready(); await button('Link existing credit sale').click(); await panel.getByText('Existing credit sale linked. Original invoice and transfer history were retained.', { exact: true }).waitFor();
    const transfers = calls.filter(c => c.command === 'link_local_credit'); assert.equal(transfers.length, 2); assert.deepEqual(transfers[0].args, transfers[1].args);
    assert.equal((await native('read_customer_statement', { customerId: 'legacy-ref', after: 0, through: null })).closingBalancePaise, '0');
    assert.equal((await native('read_customer_statement', { customerId: 'named-account', after: 0, through: null })).closingBalancePaise, '10000');
    // Native permission and scope checks still apply to forged IPC calls.
    await native('create_local_staff', { details: { username: 'cashier', displayName: 'Cashier', role: 'cashier' }, password });
    await button('Lock workspace').click(); if (await button('Discard edits and lock').count()) await button('Discard edits and lock').click(); await label('Account name').fill('cashier'); await label('Local password').fill(password); await button('Unlock workspace').click();
    await navigate('customers');
    await button('Refresh accounts').waitFor(); await ready(); await button('Open customer Asha <shop>').click();
    assert.equal(await label('Customer name').count(), 0); assert.equal(await label('Show overdue accounts').count(), 0);
    await label('Credit entry type').waitFor();
    assert.deepEqual(await label('Credit entry type').locator('option').allTextContents(), ['Cash repayment']);
    const denied = await rpc('prepare_local_credit', { scope: nativeScope, r: { operationId: 'forged', customerId: 'customer-1', expectedRevision: 1, kind: 'opening_due', amountPaise: 100, reason: 'forged', dueOn: '2020-01-01', reverseOf: null } });
    assert.equal(denied.error.code, 'forbidden');
    const isolated = await rpc('find_local_customers', { scope: { ...nativeScope, businessId: 'other' }, search: '', overdueOnly: false }); assert.equal(isolated.error.code, 'workspace_mismatch');
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0); assert.deepEqual(errors, []);
    console.log('Customer React/native integration passed: profile/phone checkout lookup, atomic credit sale, partial/full cash repayment, lost prepare/post replies, exact retry, process restart, overpayment refusal, owner correction/reversal, overdue filter, escaped full statement/print, limit rollback, exact link retry/retained invoice, native permission and business isolation.');
  } finally { await browser.close(); await stopBridge(); rmSync(directory, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exit(1); });
