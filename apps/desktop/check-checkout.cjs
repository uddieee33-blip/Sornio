/* React -> test transport -> real authorized Workspace/SQLCipher integration.
 * No financial engine is mocked. Actual Tauri IPC/Windows UI is check-native.py.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CI runner. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { mkdtempSync, rmSync, mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
const binary = resolve(process.env.SORNIO_REVIEW_BRIDGE || 'packages/local-store/target/debug/examples/cashier_review_bridge');
const directory = mkdtempSync(join(tmpdir(), 'sornio-checkout-ui-'));
const database = join(directory, 'synthetic.db');
let nativeScope;
let child, queue = [], stderr = '';
function startBridge() {
  child = spawn(binary, [database], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.on('exit', () => { for (const request of queue.splice(0)) request.reject(new Error('Native review fixture exited.')); });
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
    const page = await browser.newPage({ viewport: { width: 1365, height: 1000 } });
    page.setDefaultTimeout(15000);
    const errors = [], calls = [];
    page.on('pageerror', error => errors.push(error.message));
    let holdPost, releasePost, holdQuote = null, losePost = false, losePrepare = false, failRead = false, failAfterPost = false, failInventoryRead = false;
    // UI-only malformed-response fixture; normal catalog creation enforces unique SKUs.
    let injectAmbiguousCode = false;
    let holdNextRead = false, releaseRead, readHeld;
    const heldRead = new Promise(resolve => { releaseRead = resolve; });
    const readReady = new Promise(resolve => { readHeld = resolve; });
    await page.exposeFunction('nativeReviewInvoke', async (command, args) => {
      calls.push({ command, args: structuredClone(args) });
      if (command === 'quote_local_invoice' && holdQuote) await holdQuote;
      if (command === 'post_local_invoice' && holdPost) await holdPost;
      // The interruption lasts until the check clears it. Two panels read the
      // product list, and a failure that only reached the first of them would
      // leave the second panel free to record a stock change against counts
      // it had never re-read.
      if (command === 'list_local_products' && failInventoryRead) { return { ok: false, error: { code: 'unavailable', message: 'Injected inventory read interruption.' } }; }
      if (command === 'read_cashier_state' && failRead) { failRead = false; return { ok: false, error: { code: 'unavailable', message: 'Injected read interruption.' } }; }
      const reply = await rpc(command, args);
      if (command === 'read_cashier_state' && injectAmbiguousCode && reply.ok) {
        const product = reply.value.products.find(p => p.sku === '001234');
        if (product) reply.value.products.push({ ...product, id: 'synthetic-duplicate', name: 'Synthetic duplicate' });
      }
      if (command === 'read_cashier_state' && holdNextRead) {
        holdNextRead = false; readHeld(); await heldRead;
      }
      if (command === 'prepare_local_checkout' && losePrepare) { losePrepare = false; return { ok: false, error: { code: 'unavailable', message: 'Prepare reply was lost. Retry the same sale.' } }; }
      if (command === 'post_local_invoice' && reply.ok) {
        if (failAfterPost) { failAfterPost = false; failRead = true; failInventoryRead = true; }
        if (losePost) { losePost = false; return { ok: false, error: { code: 'unavailable', message: 'Posting reply was lost. Retry the same sale.' } }; }
      }
      return reply;
    });
    await page.addInitScript(() => {
      globalThis.isTauri = true;
      globalThis.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
        const result = await globalThis.nativeReviewInvoke(command, args);
        if (command === 'read_cashier_state') globalThis.reviewCashierReads = (globalThis.reviewCashierReads || 0) + 1;
        if (!result.ok) throw result.error;
        return result.value;
      } };
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const label = name => page.getByLabel(name, { exact: true });
    const saved = () => page.getByRole('heading', { name: 'Sale saved on this PC', exact: true });
    const alert = text => page.getByRole('alert').filter({ hasText: text });
    const password = 'Review checkout password';
    await page.goto(baseUrl);
    await label('Business name for setup').fill('Checkout review'); await label('Owner name').fill('Review owner');
    await label('Local password').fill(password); await label('Confirm password').fill(password);
    await button('Set up local access').click();
    nativeScope = (await native('read_local_session')).scope;
    await native('save_local_customer', { r: { operationId: 'profile-customer-1', id: 'customer-1', name: 'Customer One', phone: null, creditLimitPaise: null, creditDays: 30, expectedRevision: null } });
    const nav = area => page.locator(`.rail nav a[data-work-area="${area}"]`);
    const navigate = async area => {
      await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
      await nav(area).click();
      await page.waitForFunction(id=>document.querySelector(`#area-${id}`)?.hidden===false,area);
    };
    await navigate('counter');
    await page.getByText('Checkout is ready. Totals are previews until the sale is saved.', { exact: true }).waitFor();
    await navigate('stock');
    await label('Item name').fill('Review rice'); await label('Item code (optional)').fill('RICE');
    await label('Stock unit').selectOption('kg'); await label('Unit price (₹)').fill('42.50'); await label('Opening stock').fill('10');
    await button('Save item on this PC').click();
    await page.getByText('Saved item changes to this PC.', { exact: true }).waitFor();
    await button('Acknowledge item save').click();
    for (const [id, name, unit, price, stock] of [['oil','Review oil','litre',10000,5000],['cloth','Review cloth','metre',1999,3000],['widget','Review widget','pcs',199,2000],['burst','Review burst','pcs',199,10000]]) {
      await native('add_local_product', { request: { operationId: id, name, sku: id === 'widget' ? '001234' : id.toUpperCase(), unit, unitPricePaise: price, openingStockMilli: stock } });
    }
    // Hold the first read caused by entering Counter, not a hidden-panel read:
    // CheckoutPanel intentionally does not read while inactive. The explicit
    // refresh below must win over this older in-flight response.
    holdNextRead = true;
    await navigate('counter');
    await readReady;
    await button('Refresh checkout').click();
    await page.getByText('Cash recorded: ₹0.00', { exact: true }).waitFor();
    await button('Add Review oil to sale').waitFor();
    const readsBeforeRelease = await page.evaluate(() => globalThis.reviewCashierReads);
    releaseRead();
    await page.waitForFunction(before => globalThis.reviewCashierReads > before, readsBeforeRelease);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await button('Add Review oil to sale').count(), 1, 'An old background read replaced the newer explicit checkout snapshot');
    // R28.5 progressive disclosure: the optional discount form is collapsed
    // until the cashier asks for it, so a no-discount sale stays short. The
    // native acceptance harness opens the same disclosure before applying one.
    assert.equal(await page.locator('#sale-discount-value').count(), 0, 'the discount form must start collapsed');
    await button('Add discount').click();
    await page.locator('#sale-discount-value').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#sale-discount-value').count(), 1, 'the discount form opens on request');
    await button('Cancel').click();
    assert.equal(await page.locator('#sale-discount-value').count(), 0, 'cancelling collapses the discount form again');
    // Physical scanners act as keyboards; exercise exact code input and review safety.
    const search = label('Search items for sale');
    await search.fill('001234'); await search.press('Enter');
    assert.equal(await label('Quantity for Review widget (pcs)').inputValue(), '1');
    await search.fill('001234'); await search.press('Enter');
    assert.equal(await label('Quantity for Review widget (pcs)').inputValue(), '2');
    // Changing counter jobs must not discard the unsaved cart. The shell and
    // tabs must also agree on the selected job when a shortcut navigates back.
    await page.getByRole('tab', { name: 'Take payment', exact: true }).click();
    await page.getByRole('tab', { name: 'Take payment', exact: true }).waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Take payment', exact: true }).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', { name: 'Sell', exact: true }).click();
    assert.equal(await label('Quantity for Review widget (pcs)').inputValue(), '2', 'switching jobs lost the unsaved cart');
    await search.fill('1234'); await search.press('Enter');
    await alert('No exact item code found').waitFor();
    assert.equal(await label('Quantity for Review widget (pcs)').inputValue(), '2');
    await button('Remove Review widget from sale').click();
    // A malformed duplicated catalog response must never choose either item.
    injectAmbiguousCode = true;
    await button('Refresh checkout').click();
    await button('Add Synthetic duplicate to sale').waitFor();
    await search.fill('001234'); await search.press('Enter');
    await alert('This code matches more than one item').waitFor();
    assert.equal(await label('Quantity for Review widget (pcs)').count(), 0);
    assert.equal(await label('Quantity for Synthetic duplicate (pcs)').count(), 0);
    assert.equal((await native('list_local_invoices', { after: 0 })).length, 0);
    injectAmbiguousCode = false;
    await button('Refresh checkout').click();
    await button('Add Synthetic duplicate to sale').waitFor({ state: 'detached' });

    // Simulate a burst of keyboard-wedge scans, without UI-state waits between scans.
    await search.fill(''); await search.focus();
    for (let i = 0; i < 5; i++) { await page.keyboard.type('BURST'); await page.keyboard.press('Enter'); }
    assert.equal(await label('Quantity for Review burst (pcs)').inputValue(), '5');
    await button('Remove Review burst from sale').click();
    for (const [code, name, unit, amount] of [['OIL','Review oil','litre','1.25'],['CLOTH','Review cloth','metre','0.5']]) {
      await search.fill(code); await search.press('Enter');
      const quantity = label(`Quantity for ${name} (${unit})`);
      assert.equal(await quantity.inputValue(), '');
      assert.equal(await quantity.evaluate(el => document.activeElement === el), true);
      await quantity.fill(amount);
      await button(`Remove ${name} from sale`).click();
    }
    await search.fill('RICE'); await search.press('Enter');
    assert.equal(await label('Quantity for Review rice (kg)').inputValue(), '');
    assert.equal(await label('Quantity for Review rice (kg)').evaluate(el => document.activeElement === el), true);
    await label('Quantity for Review rice (kg)').fill('1');
    await button('Review sale').click();
    assert.equal(await button('Confirm sale').evaluate(el => document.activeElement === el), true);
    const postsBeforeScanner = calls.filter(c => c.command === 'post_local_invoice').length;
    await page.keyboard.type('001234'); await page.keyboard.press('Enter');
    assert.equal(calls.filter(c => c.command === 'post_local_invoice').length, postsBeforeScanner);
    await page.keyboard.press('Escape');
    await button('Remove Review rice from sale').click();
    async function add(name, unit, quantity) {
      await label('Search items for sale').fill(name);
      await button(`Add ${name} to sale`).click();
      await label(`Quantity for ${name} (${unit})`).fill(quantity);
    }
    await add('Review rice','kg','1.250'); await label('Tax (%)').fill('5.00');
    await page.getByText('Total: ₹55.79', { exact: true }).waitFor();
    await label('Cash received from customer (₹)').fill('55.78');
    assert.equal(await button('Review sale').isDisabled(), true, 'insufficient received cash must block review');
    await label('Cash received from customer (₹)').fill('56');
    await page.locator('#cash-tender-result').getByText('₹0.21', { exact: true }).waitFor();
    await button('Lock workspace').click(); await button('Continue editing').click();
    assert.equal(await label('Quantity for Review rice (kg)').inputValue(),'1.250');
    await label('Quantity for Review rice (kg)').fill('1.2501');
    assert.equal(await button('Review sale').isDisabled(),true);
    await label('Quantity for Review rice (kg)').fill('11');
    assert.equal(await button('Review sale').isDisabled(),true);
    await label('Quantity for Review rice (kg)').fill('1.250');
    holdPost = new Promise(resolve => { releasePost = resolve; }); losePost = true;
    await button('Review sale').click();
    await button('Confirm sale').focus(); await page.keyboard.press('Alt+Enter');
    await page.keyboard.press('Alt+Enter');
    await page.getByText('Confirming sale on this PC…',{exact:true}).waitFor();
    assert.equal(await saved().count(),0);
    assert.equal((await native('list_local_invoices',{after:0})).length,0);
    assert.equal(await button('Lock workspace').isDisabled(),true);
    releasePost(); holdPost = null;
    await alert('Posting reply was lost').waitFor();
    assert.equal(await saved().count(),0);
    const attemptsBeforeScanner = calls.filter(call => call.command === 'post_local_invoice').length;
    await button('Retry same sale').focus(); await page.keyboard.type('001234'); await page.keyboard.press('Enter');
    assert.equal(calls.filter(call => call.command === 'post_local_invoice').length, attemptsBeforeScanner);
    await button('Retry same sale').click(); await saved().waitFor();
    const firstId = await label('Saved invoice ID').inputValue();
    assert.match(firstId,/^[a-f0-9-]{36}$/);
    assert.equal(await label('Saved invoice ID').getAttribute('readonly'),'');
    await page.getByText('Cash recorded: ₹55.79',{exact:true}).waitFor();
    // Inventory is hidden while Counter is selected; inspect the actual
    // refreshed count in its visible work area rather than a hidden row.
    await navigate('stock');
    await page.getByRole('list',{name:'Saved local items'}).getByText('8.75 kg',{exact:true}).waitFor();
    await navigate('counter');
    const firstRequest = calls.find(call=>call.command==='post_local_invoice').args.request;
    assert.deepEqual(Object.keys(firstRequest.lines[0]).sort(),['expectedRevision','productId','quantityMilli']);
    assert.equal(firstRequest.operationId,firstId);
    const cashAttempts = calls.filter(call=>call.command==='post_local_invoice'&&call.args.request.operationId===firstId);
    assert.equal(cashAttempts.length,2); assert.deepEqual(cashAttempts[0].args,cashAttempts[1].args);
    await button('Start next sale').click();
    await add('Review rice','kg','0.750');
    assert.equal(await label('Cash received from customer (₹)').inputValue(), '', 'next sale must not inherit tendered cash'); await label('Transaction type').selectOption('credit');
    assert.equal(await button('Review sale').isDisabled(),true);
    await label('Credit customer reference').fill('customer-1');
    assert.deepEqual(await label('Transaction type').locator('option').allTextContents(),['Cash','UPI / card / split','Credit']);
    losePost = true;
    await button('Review sale').click(); await button('Confirm sale').click();
    await alert('Posting reply was lost').waitFor();
    assert.equal(await saved().count(),0);
    assert.equal(await label('Quantity for Review rice (kg)').isDisabled(),true);
    assert.equal((await native('list_local_invoices',{after:0})).length,2);
    const uncertain = calls.filter(call=>call.command==='post_local_invoice').at(-1).args.request;
    await stopBridge(); startBridge(); await page.reload();
    await label('Local password').fill(password); await button('Unlock workspace').click();
    await navigate('counter');
    await saved().waitFor();
    assert.equal(await label('Saved invoice ID').inputValue(),uncertain.operationId);
    const attempts = calls.filter(call=>call.command==='post_local_invoice'&&call.args.request.operationId===uncertain.operationId);
    assert.equal(attempts.length,1); // Restart recovers the durable receipt without posting again.
    const creditState = await native('read_cashier_state');
    assert.equal(creditState.products.find(p=>p.sku==='RICE').stockMilli,8000);
    assert.deepEqual(creditState.balances,{cashPaise:'5579',creditPaise:'3188'});
    await page.getByText('Credit receivable: ₹31.88',{exact:true}).waitFor();
    await button('Start next sale').click();

    // Prepare reply loss: no posting was invoked, but the durable request must
    // survive both the window reload and forced native-process termination.
    await add('Review oil','litre','1.250'); losePrepare = true;
    await button('Review sale').click(); await button('Confirm sale').click();
    await alert('Prepare reply was lost').waitFor();
    const prepared = (await native('read_cashier_state')).checkout.request;
    assert.equal((await native('list_local_invoices',{after:0})).length,2);
    await stopBridge(); startBridge(); await page.reload();
    await page.getByRole('heading',{name:'Welcome back.',exact:true}).waitFor();
    assert.equal(await label('Saved invoice ID').count(),0);
    assert.equal((await rpc('read_cashier_state', {scope: nativeScope})).error.code,'locked');
    await label('Local password').fill(password); await button('Unlock workspace').click();
    await navigate('counter');
    await button('Retry same sale').waitFor();
    await button('Retry same sale').click(); await saved().waitFor();
    assert.equal(await label('Saved invoice ID').inputValue(),prepared.operationId);
    assert.deepEqual(calls.filter(call=>call.command==='post_local_invoice').at(-1).args.request,prepared);
    assert.deepEqual((await native('read_cashier_state')).balances,{cashPaise:'18079',creditPaise:'3188'});
    await button('Start next sale').click();

    // Scenario A: Stock changes BEFORE native quotation.
    let releaseQuote;
    holdQuote = new Promise(resolve => { releaseQuote = resolve; });
    await add('Review cloth','metre','0.500');
    await native('adjust_local_stock',{request:{operationId:'other-window-before-quote',productId:'cloth',expectedRevision:1,deltaMilli:1000,reason:'Counted delivery before quote'}});
    releaseQuote(); holdQuote = null;
    await alert('Another window changed this stock or price.').waitFor();
    assert.equal(await button('Review sale').isDisabled(),true);
    await button('Refresh prices, stock and tax').click();
    await page.getByText('Total: ₹10.00',{exact:true}).waitFor();
    assert.equal(await button('Review sale').isDisabled(),false);
    assert.equal((await native('list_local_invoices',{after:0})).length,3,'Recovery refresh must never auto-post');

    // Scenario B: Stock changes AFTER quotation but BEFORE review.
    await native('adjust_local_stock',{request:{operationId:'other-window-after-quote',productId:'cloth',expectedRevision:2,deltaMilli:500,reason:'Counted delivery after quote'}});
    await button('Review sale').click(); await button('Confirm sale').click();
    await alert('Another window changed this stock').waitFor();
    assert.equal((await native('list_local_invoices',{after:0})).length,3);
    await button('Edit refused sale').click();
    await page.getByText('Total: ₹10.00',{exact:true}).waitFor();

    // Scenario C: Stock changes AFTER review but BEFORE posting.
    await button('Review sale').click();
    assert.equal(await button('Confirm sale').evaluate(el => document.activeElement === el),true);
    await native('adjust_local_stock',{request:{operationId:'other-window-after-review',productId:'cloth',expectedRevision:3,deltaMilli:500,reason:'Counted delivery after review'}});
    await button('Confirm sale').click();
    await alert('Another window changed this stock').waitFor();
    assert.equal((await native('list_local_invoices',{after:0})).length,3);

    // Scenario E: Recovery after a refused pending sale.
    await button('Edit refused sale').click();
    await page.getByText('Checkout is ready. Totals are previews until the sale is saved.',{exact:true}).waitFor();
    await page.getByText('Total: ₹10.00',{exact:true}).waitFor();
    await button('Review sale').click(); await button('Confirm sale').click(); await saved().waitFor();
    assert.equal((await native('list_local_invoices',{after:0})).length,4);
    await button('Start next sale').click();

    // Scenario D: Same-gross tax allocation changes AFTER review (frozen digest refusal + recovery).
    const profile = await native('read_shop_profile');
    await native('save_shop_profile',{r:{
      expectedRevision: profile.revision,
      businessName: profile.businessName,
      retailCategory: profile.retailCategory,
      ownerPhone: profile.ownerPhone || '9876543210',
      ownerEmail: profile.ownerEmail || '',
      addressLine: profile.addressLine || 'GT Road',
      city: profile.city || 'Ludhiana',
      stateName: profile.stateName || 'Punjab',
      postalCode: profile.postalCode || '141001',
      gstRegistered: true,
      gstin: '03AABCU9603R1ZX',
      defaultTaxBps: 0,
      onboardingStep: profile.onboardingStep,
      onboardingCompleted: true,
    }});
    const gstBefore = await native('read_gst_config');
    const gstEnabledCfg = await native('save_gst_config',{r:{
      expectedRevision: gstBefore.revision,
      enabled: true,
      pricingMode: 'inclusive',
      defaultRateBps: 500,
      defaultCessBps: 0,
      defaultCessFixedPaise: 0,
    }});
    await button('Refresh checkout').click();
    await add('Review cloth','metre','1.000');
    await page.getByText('Total: ₹19.99',{exact:true}).waitFor();
    await button('Review sale').click();
    assert.equal(await button('Confirm sale').evaluate(el => document.activeElement === el),true);
    // Change product GST rate from inherited 5% to 12% inclusive: same ₹19.99 gross, different tax allocation.
    await native('save_product_tax',{r:{
      productId: 'cloth',
      expectedRevision: 0,
      hsnSac: '5208',
      classification: 'taxable',
      rateBps: 1200,
      cessBps: 0,
      cessFixedPaise: 0,
    }});
    await button('Confirm sale').click();
    await alert('Sale values changed.').waitFor();
    assert.equal((await native('list_local_invoices',{after:0})).length,4);
    await button('Edit refused sale').click();
    await page.getByText('Total: ₹19.99',{exact:true}).waitFor();
    await button('Review sale').click(); await button('Confirm sale').click(); await saved().waitFor();
    assert.equal((await native('list_local_invoices',{after:0})).length,5);
    await button('Start next sale').click();
    await native('save_gst_config',{r:{
      expectedRevision: gstEnabledCfg.revision,
      enabled: false,
      pricingMode: 'inclusive',
      defaultRateBps: 0,
      defaultCessBps: 0,
      defaultCessFixedPaise: 0,
    }});
    await button('Refresh checkout').click();

    await add('Review widget','pcs','0.125'); failAfterPost = true;
    await button('Review sale').click(); await button('Confirm sale').click();
    await alert('Sale was saved.').waitFor(); await saved().waitFor();
    const finalId = await label('Saved invoice ID').inputValue();
    // Assert the fail-closed state before any navigation can perform a new
    // successful checkout read and legitimately make the next sale available.
    await page.getByText('Sale was saved. Stock or balances could not be refreshed. Refresh checkout before the next sale.',{exact:true}).waitFor();
    assert.equal(await button('Start next sale').isDisabled(),true);
    await navigate('stock');
    await alert('Injected inventory read interruption.').first().waitFor();
    // The counts could not be opened, so no stock change may be recorded
    // against them until the panel reads them again.
    assert.equal(await button('Save item on this PC').isDisabled(),true);
    await navigate('counter');
    assert.equal(await button('Retry same sale').count(),0);
    await button('Refresh checkout').click();
    await page.getByText('Cash recorded: ₹211.03',{exact:true}).waitFor();
    await navigate('stock');
    // The product read is still interrupted, so the stock review panel cannot
    // show a count it has never read: the item still carries the count the
    // panel last read, and the count it could not read is nowhere on screen.
    // A fresh number here would mean the panel invented it.
    await page.getByRole('list',{name:'Saved local items'}).getByText('2 pcs',{exact:true}).waitFor();
    assert.equal(await page.getByRole('list',{name:'Saved local items'}).getByText('1.875 pcs',{exact:true}).count(),0,'A count the panel could not read must not be shown.');
    assert.equal(await button('Save item on this PC').isDisabled(),true);
    // The transport recovers, the panel re-reads the counts, and only then may
    // a stock change be recorded.
    failInventoryRead = false;
    await button('Reload item counts').click();
    await page.getByText('Reopened the latest item counts from this PC.',{exact:true}).waitFor();
    await page.getByRole('list',{name:'Saved local items'}).getByText('1.875 pcs',{exact:true}).waitFor();
    assert.equal(await button('Save item on this PC').isDisabled(),false);
    assert.equal(await label('Saved invoice ID').inputValue(),finalId);
    assert.equal((await native('list_local_invoices',{after:0})).length,6);
    assert.equal((await native('read_cashier_state')).products.find(p=>p.id==='widget').stockMilli,1875);
    for (const width of [390,760,1365]) {
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow at ${width}`);
    }
    if(process.argv[4]) {
      mkdirSync(process.argv[4],{recursive:true});
      await page.screenshot({path:join(process.argv[4],'checkout-saved-light.png'),fullPage:true});
      await page.emulateMedia({colorScheme:'dark'});
      await page.screenshot({path:join(process.argv[4],'checkout-saved-dark.png'),fullPage:true});
    }
    await button('Lock workspace').click();
    await page.getByRole('heading',{name:'Welcome back.',exact:true}).waitFor();
    assert.equal(await saved().count(),0); assert.equal(await label('Saved invoice ID').count(),0);
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.deepEqual(errors,[]);
    console.log('Checkout integration passed: real SQLCipher/Workspace; stale background read fencing; shared preview; kg/litre/metre/pcs quantities; no success before commit; cash/credit; stock/balance refresh; exact-ID retry after lost post/prepare replies; native-process restart and unlock recovery; stale-stock refusal/edit; saved-sale/read-failure handling; locking; responsive light/dark UI.');
  } finally { await browser.close(); await stopBridge(); rmSync(directory,{recursive:true,force:true}); }
})().catch(error=>{console.error(error,stderr);process.exit(1);});
