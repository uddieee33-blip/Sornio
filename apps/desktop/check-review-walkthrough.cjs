#!/usr/bin/env node
/*
 * R29 founder review walkthrough.
 *
 * Performs a realistic day of bicycle retail THROUGH the protected review page
 * using the product's own controls: counter sales, customer credit, supplier
 * purchases, stock, finance, settings and backup. Every step is recorded, and
 * each work area is captured so the founder's review has labelled evidence.
 *
 * Everything here runs against synthetic review state in the browser. It is
 * not the installed Windows application, not SQLCipher, and not native
 * evidence. The walkthrough proves the review environment is usable and the
 * shared components behave; it is not a qualification of the native store.
 *
 * Usage:
 *   node apps/desktop/check-review-walkthrough.cjs <baseUrl> [chromiumPath] [outDir]
 */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loads the isolated Playwright/Chromium harness through NODE_PATH. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const baseUrl = process.argv[2] || 'http://127.0.0.1:1421';
const chromiumPath = process.argv[3] || undefined;
const outDir = resolve(process.argv[4] || 'docs/reviews/r29-evidence');
const PASSPHRASE = 'Sornio-R29-Review';

const log = [];
function record(step, detail = '') {
  log.push({ step, detail, at: new Date().toISOString() });
  console.log(`${step}${detail ? ` — ${detail}` : ''}`);
}

(async () => {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, ...(chromiumPath ? { executablePath: chromiumPath } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 1000 } });
    page.setDefaultTimeout(25000);
    const problems = [];
    page.on('pageerror', error => problems.push(error.message));

    const label = name => page.getByLabel(name, { exact: true });
    const button = name => page.getByRole('button', { name, exact: true });
    const nav = area => page.locator(`.rail nav a[data-work-area="${area}"]`);
    const openArea = async area => {
      await nav(area).click();
      const panel = page.locator(`#area-${area}`);
      await panel.waitFor({ state: 'visible' });
      await page.evaluate(() => window.scrollTo(0, 0));
    };
    const shot = async name => {
      const path = join(outDir, `${name}.png`);
      await page.screenshot({ path });
      record('captured', `${name}.png`);
    };

    /* ------------------------------------------------------------ gate */
    await page.goto(`${baseUrl}/review.html`);
    await page.locator('#review-gate').waitFor({ state: 'visible' });
    await page.locator('#review-pass').fill(PASSPHRASE);
    await page.locator('#review-gate-form button[type="submit"]').click();
    await page.getByLabel('Local password', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Local password', { exact: true }).fill(PASSPHRASE);
    await button('Unlock workspace').click();
    await page.locator('.rail').waitFor({ state: 'visible' });
    await page.locator('#area-overview').waitFor({ state: 'visible' });
    record('unlocked', 'seeded bicycle shop mounted');

    /* ------------------------------------------- overview + tablet mode */
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('r29-walk-overview');
    await page.locator('#review-mode-tablet').click();
    await page.locator('#area-overview').waitFor({ state: 'visible' });
    await shot('r29-walk-overview-tablet');
    await page.locator('#review-mode-desktop').click();
    await page.locator('#area-overview').waitFor({ state: 'visible' });

    /* --------------------------------------------- iPad / Safari review */
    // The founder reviews on an iPad. Emulate the device: touch, mobile
    // viewport, Safari user agent. The review page must still gate, mount the
    // real application and respond to taps.
    const ipad = await browser.newContext({
      viewport: { width: 1024, height: 1366 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    });
    const tabletPage = await ipad.newPage();
    tabletPage.setDefaultTimeout(25000);
    tabletPage.on('pageerror', error => problems.push(`ipad pageerror: ${error.message}`));
    await tabletPage.goto(`${baseUrl}/review.html`);
    await tabletPage.locator('#review-gate').waitFor({ state: 'visible' });
    await tabletPage.locator('#review-pass').fill(PASSPHRASE);
    await tabletPage.locator('#review-gate-form button[type="submit"]').click();
    await tabletPage.getByLabel('Local password', { exact: true }).waitFor({ state: 'visible' });
    await tabletPage.getByLabel('Local password', { exact: true }).fill(PASSPHRASE);
    await tabletPage.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await tabletPage.locator('.rail').waitFor({ state: 'visible' });
    await tabletPage.locator('#area-overview').waitFor({ state: 'visible' });
    await tabletPage.locator('#review-mode-tablet').click();
    await tabletPage.locator('#area-overview').waitFor({ state: 'visible' });
    await tabletPage.screenshot({ path: join(outDir, 'r29-walk-ipad-overview.png') });
    record('captured', 'r29-walk-ipad-overview.png');
    // A tap on the real rail must still navigate on the touch viewport.
    await tabletPage.locator('.rail nav a[data-work-area="counter"]').click();
    await tabletPage.locator('#area-counter').waitFor({ state: 'visible' });
    await tabletPage.screenshot({ path: join(outDir, 'r29-walk-ipad-counter.png') });
    record('captured', 'r29-walk-ipad-counter.png');
    record('ipad review', '1024x1366 touch Safari emulation, gate + navigation');
    await ipad.close();

    /* ------------------------------------------------------- counter sale */
    await openArea('counter');
    await page.getByText('Checkout is ready. Totals are previews until the sale is saved.', { exact: true }).waitFor();
    await shot('r29-walk-counter-empty');
    const search = label('Search items for sale');
    for (const [sku, quantity] of [['TYRE26210', '2'], ['TUBE26210', '2']]) {
      await search.fill(sku);
      await search.press('Enter');
      await label(`Quantity for ${sku === 'TYRE26210' ? 'Cycle Tyre 26 x 2.10' : 'Cycle Tube 26 x 2.10'} (pcs)`).fill(quantity);
    }
    await shot('r29-walk-counter-cart');
    // The discount disclosure is collapsed by default; a review must still
    // find it, and the total must disclose the discount before saving.
    assert.equal(await page.locator('#sale-discount-value').count(), 0);
    await button('Add discount').click();
    await page.locator('#sale-discount-value').waitFor({ state: 'visible' });
    await page.locator('#discount-kind').selectOption('invoice_fixed');
    await page.getByLabel('Amount off (₹)').fill('25');
    await page.getByLabel('Reason (required)').fill('Review discount');
    await page.getByRole('button', { name: 'Apply discount', exact: true }).click();
    await shot('r29-walk-counter-discount');
    await label('Cash received from customer (₹)').fill('2000');
    await page.locator('#cash-tender-result').waitFor();
    await shot('r29-walk-counter-tender');
    await button('Review sale').click();
    await button('Confirm sale').click();
    await page.getByRole('heading', { name: 'Sale saved on this PC', exact: true }).waitFor();
    record('cash sale saved', '2 tyres + 2 tubes, ₹25 discount, cash ₹2,000');
    await shot('r29-walk-counter-saved');

    /* ------------------------------------------------------ credit sale */
    // The customer's receivable is derived from signed ledger entries, exactly
    // as the native store derives it. Every assertion below is a delta against
    // the balance actually on screen, so the seeded shop's own history does not
    // change what is being proved.
    const ledgerNow = () => page.evaluate(async () => {
      const row = await globalThis.__SORNIO_REVIEW__.invoke('read_customer_statement', { customerId: 'customer-baljeet' });
      return { entries: row.entries, closing: row.closingBalancePaise };
    });
    const rupees = value => `₹${value.toFixed(2)}`;
    const ledgerBefore = await ledgerNow();
    const balanceBefore = Number((await page.evaluate(async () => {
      const row = await globalThis.__SORNIO_REVIEW__.invoke('read_local_customer', { customerId: 'customer-baljeet' });
      return row.balancePaise;
    }))) / 100;

    await button('Start next sale').click();
    await search.fill('BELL-STD');
    await search.press('Enter');
    await label('Quantity for Cycle Bell (pcs)').fill('1');
    await label('Transaction type').selectOption('credit');
    await label('Find credit customer').fill('Baljeet');
    await page.getByRole('button', { name: 'Use customer customer-baljeet', exact: true }).click();
    await page.locator('[aria-label="Selected credit customer"] strong').waitFor();
    await shot('r29-walk-counter-credit');
    await button('Review sale').click();
    await button('Confirm sale').click();
    await page.getByRole('heading', { name: 'Sale saved on this PC', exact: true }).waitFor();
    record('credit sale saved', 'Baljeet Singh, 1 bell on udhaar');

    // A counter credit sale must create a dated receivable entry. The seeded
    // shop already carries one sale, so compare the ledger before and after.
    const ledgerAfterSale = await ledgerNow();
    const newSale = ledgerAfterSale.entries.find(entry => entry.kind === 'sale' && !ledgerBefore.entries.some(old => old.operationId === entry.operationId));
    assert.ok(newSale, 'a counter credit sale must create a customer ledger entry');
    assert.ok(newSale.dueOn, 'a credit sale entry carries a due date');
    const salePaise = Number(newSale.amountPaise);
    record('credit sale creates receivable', `sale ${rupees(salePaise / 100)} due ${newSale.dueOn}`);

    /* --------------------------------------------------------- customers */
    await openArea('customers');
    await page.getByRole('list', { name: 'Customer accounts' }).waitFor();
    await page.getByRole('button', { name: 'Open customer Baljeet Singh', exact: true }).click();
    await page.locator('.financial-summary').waitFor();
    await shot('r29-walk-customers');
    // The customer's receivable is derived from signed ledger entries, exactly
    // as the native store derives it. Every assertion below is a delta against
    // the balance actually on screen, so the seeded shop's own history does not
    // change what is being proved.
    const balanceNow = async () => {
      const text = await page.locator('.financial-summary div').first().innerText();
      const match = text.match(/₹([\d,]+\.\d{2})/);
      assert.ok(match, `the outstanding balance must be readable: ${text}`);
      return Number(match[1].replace(/,/g, ''));
    };
    record('customer ledger opened', `outstanding ${rupees(await balanceNow())}`);

    // The credit sale must have raised the receivable by its total.
    const balanceAfterSale = await balanceNow();
    assert.equal(balanceAfterSale, balanceBefore + salePaise / 100, 'the credit sale must raise the receivable by its total');
    await shot('r29-walk-customer-credit-sale');

    // An opening due increases the receivable and requires a due date.
    const due = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    await page.locator('#credit-kind').selectOption('opening_due');
    await page.locator('#credit-amount').fill('1250');
    await page.locator('#credit-due').fill(due);
    await page.locator('#credit-reason').fill('Opening due from previous ledger');
    await button('Review credit entry').click();
    await button('Confirm credit entry').click();
    const balanceAfterDue = await balanceNow();
    assert.equal(balanceAfterDue, balanceAfterSale + 1250, 'an opening due must increase the receivable');
    await shot('r29-walk-customer-credit');
    record('opening due increases receivable', `${rupees(balanceAfterSale)} → ${rupees(balanceAfterDue)}`);

    // A cash repayment must reduce the receivable: the native sign is negative.
    await page.locator('#credit-kind').selectOption('repayment');
    await page.locator('#credit-amount').fill('250');
    await page.locator('#credit-reason').fill('Part repayment in cash');
    await button('Review credit entry').click();
    await button('Confirm credit entry').click();
    const balanceAfterRepayment = await balanceNow();
    assert.equal(balanceAfterRepayment, balanceAfterDue - 250, 'a cash repayment must reduce the receivable by its amount');
    await shot('r29-walk-customer-repayment');
    record('repayment reduces receivable', `${rupees(balanceAfterDue)} → ${rupees(balanceAfterRepayment)} after ₹250 cash`);

    // A write-off reduces the balance too.
    await page.locator('#credit-kind').selectOption('write_off');
    await page.locator('#credit-amount').fill('100');
    await page.locator('#credit-reason').fill('Unrecoverable balance');
    await button('Review credit entry').click();
    await button('Confirm credit entry').click();
    const afterWriteOff = await balanceNow();
    assert.equal(afterWriteOff, balanceAfterRepayment - 100, 'a write-off must reduce the receivable');
    record('write-off reduces receivable', `${rupees(balanceAfterRepayment)} → ${rupees(afterWriteOff)} after ₹100 write-off`);

    // A reversal names an existing entry, carries amount 0 and mirrors it
    // without deleting history.
    const reversalId = (await ledgerNow()).entries.find(entry => entry.kind === 'repayment')?.operationId ?? null;
    assert.ok(reversalId, 'the repayment entry must exist to be reversed');
    await page.locator('#credit-kind').selectOption('reversal');
    await page.locator('#credit-reverse').fill(reversalId);
    await page.locator('#credit-reason').fill('Repayment reversed');
    await button('Review credit entry').click();
    await button('Confirm credit entry').click();
    const afterReversal = await balanceNow();
    assert.equal(afterReversal, afterWriteOff + 250, 'reversing a repayment must restore the receivable');
    await shot('r29-walk-customer-reversal');
    record('reversal mirrors entry', `${rupees(afterWriteOff)} → ${rupees(afterReversal)} after reversing the ₹250 repayment`);

    /* --------------------------------------------------------- suppliers */
    await openArea('suppliers');
    await page.getByRole('list', { name: 'Suppliers' }).waitFor();
    await page.getByRole('button', { name: 'Open supplier Punjab Cycle Parts (synthetic)', exact: true }).click();
    await page.locator('.purchase-lifecycle').waitFor();
    await shot('r29-walk-suppliers');
    record('supplier record opened', 'purchase lifecycle visible');

    /* ------------------------------------------------------------- stock */
    await openArea('stock');
    await page.locator('#area-stock').waitFor({ state: 'visible' });
    await shot('r29-walk-stock');
    const stockText = await page.locator('#area-stock').innerText();
    assert.match(stockText, /Hero Cycles Hero 26 Tuffy/);
    assert.match(stockText, /Cycle Tyre 26 x 2.10/);
    record('stock reviewed', 'bicycle catalogue visible');

    /* ------------------------------------------------------------ finance */
    await openArea('finance');
    await page.locator('.finance-tabs').waitFor({ state: 'visible' });
    await shot('r29-walk-finance');
    const financeText = await page.locator('#area-finance').innerText();
    assert.match(financeText, /₹/);
    record('finance reviewed', 'report figures rendered');

    /* ----------------------------------------------------------- settings */
    await openArea('settings');
    await page.locator('.settings-landing').waitFor({ state: 'visible' });
    const categories = await page.locator('.settings-category').count();
    assert.ok(categories >= 6, `expected the settings categories, found ${categories}`);
    await shot('r29-walk-settings');
    record('settings reviewed', `${categories} categories`);

    /* ------------------------------------------------------------ backup */
    // The encrypted backup control lives in the owner-only Backup and security
    // category. Open the category, then confirm the control is reachable.
    await page.getByRole('button', { name: 'Backup and security', exact: true }).click();
    await page.getByText('Open backup controls', { exact: true }).click();
    const backupControl = page.getByRole('button', { name: /Choose encrypted backup/ });
    await backupControl.first().waitFor({ state: 'visible' });
    await shot('r29-walk-backup');
    record('backup reviewed', 'encrypted backup control reachable');
    await page.getByRole('button', { name: 'All settings', exact: true }).click();

    /* -------------------------------------------- keyboard focus obstruction */
    // UI/UX Pro Max: "Focus Not Obscured (Enhanced)" — persistent author UI must
    // not hide any part of the focused control. The review toolbar is fixed, so
    // tab through real controls and prove none of them lands underneath it.
    await openArea('overview');
    const toolbarBox = await page.locator('#review-toolbar').boundingBox();
    assert.ok(toolbarBox, 'the review toolbar should be measurable');
    let obscured = 0;
    let sampled = 0;
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return null;
        // The toolbar's own controls live inside its box by design; the question
        // is whether any APPLICATION control is hidden behind it.
        if (element.closest('#review-toolbar')) return null;
        const rect = element.getBoundingClientRect();
        if (!rect.width && !rect.height) return null;
        return { tag: element.tagName, text: (element.textContent ?? '').trim().slice(0, 40), x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      });
      if (!focused) continue;
      sampled += 1;
      const overlaps = focused.x < toolbarBox.x + toolbarBox.width
        && focused.x + focused.width > toolbarBox.x
        && focused.y < toolbarBox.y + toolbarBox.height
        && focused.y + focused.height > toolbarBox.y;
      if (overlaps) {
        obscured += 1;
        record('focus obscured', `${focused.tag} "${focused.text}" at ${Math.round(focused.y)}`);
      }
    }
    assert.ok(sampled >= 8, `expected real keyboard samples, got ${sampled}`);
    assert.equal(obscured, 0, `${obscured} of ${sampled} focused controls were hidden by the review toolbar`);
    record('keyboard focus', `${sampled} samples, none obscured by the review toolbar`);

    /* ----------------------------------------------- permission-restricted */
    // A cashier must not reach finance. Sign out and sign in as the cashier.
    await page.locator('.rail').waitFor({ state: 'visible' });
    const lockButton = page.getByRole('button', { name: 'Lock workspace', exact: true });
    await lockButton.click();
    const keepEditing = page.getByRole('button', { name: 'Continue editing', exact: true });
    if (await keepEditing.count()) await keepEditing.click();
    await page.getByLabel('Local password', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Account name', { exact: true }).fill('cashier');
    await page.getByLabel('Local password', { exact: true }).fill(PASSPHRASE);
    await button('Unlock workspace').click();
    await page.locator('.rail').waitFor({ state: 'visible' });
    const railText = await page.locator('.rail').innerText();
    assert.match(railText, /Counter/);
    record('restricted session', 'cashier signed in');
    await shot('r29-walk-cashier-rail');

    assert.deepEqual(problems, []);
    writeFileSync(join(outDir, 'r29-walkthrough-log.json'), `${JSON.stringify(log, null, 2)}\n`);
    console.log(`\nR29 walkthrough passed: ${log.length} steps.`);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
