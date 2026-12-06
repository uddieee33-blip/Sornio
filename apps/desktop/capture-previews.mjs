#!/usr/bin/env node
/*
 * Visual evidence harness for design reviews.
 *
 * WHAT THIS IS: a screenshot driver for the real desktop React UI. It boots the
 * Vite-served application against the Node review bridge (the same stand-in the
 * acceptance checks use on machines without a Rust toolchain) and captures the
 * actual rendered interface at fixed states and viewports. Every image it
 * writes is a genuine screenshot of the running application — never a mockup.
 *
 * WHAT THIS IS NOT: a behaviour test. It asserts nothing about correctness; the
 * check-*.cjs acceptance scripts remain the authority for behaviour. The mock
 * review bridge proves nothing about SQLCipher or native permissions (see the
 * header of mock-review-bridge.cjs).
 *
 * Usage:
 *   node apps/desktop/capture-previews.mjs [baseUrl] [chromiumPath] [outDir] [prefix]
 *
 * Defaults: http://127.0.0.1:1420 , auto-detected chromium, docs/reviews/screens, ''.
 * Set SORNIO_REVIEW_BRIDGE to use the real Rust review bridge instead of the
 * Node stand-in.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { mkdtempSync, mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');

const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
const chromiumPath = process.argv[3] || process.env.SORNIO_CHROMIUM || undefined;
const outDir = resolve(process.argv[4] || 'docs/reviews/screens');
const prefix = process.argv[5] || '';
const binary = resolve(process.env.SORNIO_REVIEW_BRIDGE || 'apps/desktop/mock-review-bridge.cjs');
const directory = mkdtempSync(join(tmpdir(), 'sornio-capture-'));
const database = join(directory, 'preview.db');

let child, queue = [];
function startBridge() {
  child = spawn(binary, [database], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.on('data', () => {});
  child.on('exit', () => { for (const request of queue.splice(0)) request.reject(new Error('Review bridge exited.')); });
  child.on('error', error => { for (const request of queue.splice(0)) request.reject(error); });
  createInterface({ input: child.stdout }).on('line', line => {
    const request = queue.shift();
    if (request) { try { request.resolve(JSON.parse(line)); } catch (error) { request.reject(error); } }
  });
}
function rpc(command, args = {}) {
  return new Promise((resolvePromise, reject) => {
    queue.push({ resolve: resolvePromise, reject });
    child.stdin.write(`${JSON.stringify({ command, args })}\n`);
  });
}

(async () => {
  startBridge();
  const browser = await chromium.launch({ headless: true, ...(chromiumPath ? { executablePath: chromiumPath } : {}) });
  const captured = [];
  try {
    mkdirSync(outDir, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1365, height: 1000 } });
    page.setDefaultTimeout(20000);
    let nativeScope;
    let financeMode = 'normal';
    await page.exposeFunction('previewSetFinanceMode', mode => { financeMode = mode; });
    await page.exposeFunction('previewInvoke', async (command, args) => {
      if (command === 'read_finance_overview' && financeMode === 'error') {
        return { ok: false, error: { code: 'unavailable', message: 'Synthetic finance read failure for gallery evidence.' } };
      }
      if (command === 'read_finance_overview' && financeMode === 'loading') {
        await new Promise(resolve => setTimeout(resolve, 4000));
      }
      const reply = await rpc(command, args);
      if (['add_local_product', 'adjust_local_stock'].includes(command) && reply.ok) {
        await rpc('acknowledge_local_inventory', { scope: nativeScope, operationId: args.request.operationId });
      }
      return reply;
    });
    await page.addInitScript(() => {
      globalThis.isTauri = true;
      globalThis.__TAURI_INTERNALS__ = {
        invoke: async (command, args = {}) => {
          const result = await globalThis.previewInvoke(command, args);
          if (!result.ok) throw result.error;
          return result.value;
        },
      };
    });

    const native = async (command, args = {}) => {
      const reply = await rpc(command, { ...args, scope: nativeScope });
      if (!reply.ok) throw new Error(`${command}: ${JSON.stringify(reply.error)}`);
      return reply.value;
    };
    const shot = async (name, what = page) => {
      const path = join(outDir, `${prefix}${name}.png`);
      if (what === page) await page.screenshot({ path });
      else await what.screenshot({ path });
      captured.push(path);
      console.log(`captured ${path}`);
    };
    // R26 is a single visible work area, not a scroll-only document. Navigate
    // through the same rail control a keyboard user uses and wait for the
    // destination panel before capturing it.
    const openArea = async (area, focusId) => {
      await page.locator(`.rail nav a[data-work-area="${area}"]`).click();
      const panel = page.locator(`#area-${area}`);
      await panel.waitFor({ state: 'visible' });
      if (focusId) await page.locator(`#${focusId}`).waitFor({ state: 'visible' });
      await page.evaluate(() => window.scrollTo(0, 0));
    };

    // Seed a small kirana catalogue through the review bridge before the UI opens.
    const setup = await rpc('setup_local_access', {
      setup: { businessName: 'Sornio Preview Store', businessType: 'kirana', displayName: 'Asha', username: 'owner' },
      password: 'Preview password 2026',
    });
    if (!setup.ok) throw new Error(`setup: ${JSON.stringify(setup.error)}`);
    nativeScope = (await rpc('read_local_session', {})).value.scope;
    await native('save_workspace', { expectedRevision: 0, draft: { businessName: 'Sornio Preview Store', businessType: 'kirana', note: 'Preview workspace for design evidence.' } });
    const catalogue = [
      ['preview-rice', 'Preview Basmati Rice', 'RICE500', 'kg', 7450, 250000],
      ['preview-atta', 'Preview Chakki Atta 5kg', 'ATTA5', 'pcs', 26500, 40000],
      ['preview-oil', 'Preview Sunflower Oil 1L', 'OIL1L', 'pcs', 14900, 36000],
      ['preview-tea', 'Preview Assam Tea 500g', 'TEA500', 'pcs', 23500, 18000],
      ['preview-soap', 'Preview Bath Soap', 'SOAP4', 'pcs', 4200, 96000],
      ['preview-masala', 'Preview Garam Masala 200g', 'MAS200', 'pcs', 8600, 24000],
    ];
    for (const [id, name, sku, unit, unitPricePaise, openingStockMilli] of catalogue) {
      await native('add_local_product', { request: { operationId: id, name, sku, unit, unitPricePaise, openingStockMilli } });
      await native('acknowledge_local_inventory', { operationId: id });
    }
    await native('save_local_customer', { r: { operationId: 'preview-customer-1', id: 'customer-1', name: 'Asha Kaur', phone: null, creditLimitPaise: null, creditDays: 30, expectedRevision: null } });

    // 1. Access screen (light + dark): the first surface a shop sees.
    await page.goto(baseUrl);
    await page.locator('#access-title').waitFor({ state: 'visible' });
    await shot('access-light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot('access-dark');
    await page.emulateMedia({ colorScheme: 'light' });

    // Unlock into the workspace.
    await page.getByLabel('Local password', { exact: true }).fill('Preview password 2026');
    await page.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await page.getByText('Your saved draft is ready on this PC.', { exact: true }).waitFor();

    // 2. Application shell / workspace home.
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('shell-light');
    await page.locator('.rail').screenshot({ path: join(outDir, `${prefix}nav-rail.png`) }).then(() => { captured.push(join(outDir, `${prefix}nav-rail.png`)); console.log(`captured ${join(outDir, `${prefix}nav-rail.png`)}`); });

    // R27 Overview evidence includes explicit loading and read-failure states.
    // R26 has no finance cards, so the same harness simply records its shell.
    if (await page.locator('[data-overview-metric="sales"]').count()) {
      await page.evaluate(() => globalThis.previewSetFinanceMode('loading'));
      await openArea('stock'); await openArea('overview');
      await page.locator('[data-overview-value="sales"]').getByText('Loading…', { exact: true }).waitFor();
      await shot('overview-loading');
      await page.evaluate(() => globalThis.previewSetFinanceMode('normal'));
      await page.locator('[data-overview-value="sales"]').filter({ hasNotText: 'Loading…' }).waitFor();
      await page.evaluate(() => globalThis.previewSetFinanceMode('error'));
      await openArea('stock'); await openArea('overview');
      await page.locator('[data-overview-value="sales"]').getByText('Unavailable', { exact: true }).waitFor();
      await shot('overview-error');
      await page.evaluate(() => globalThis.previewSetFinanceMode('normal'));
      await openArea('stock'); await openArea('overview');
      await page.locator('[data-overview-value="sales"]').filter({ hasNotText: 'Unavailable' }).waitFor();
      await shot('overview-light');
    }

    // 3. Checkout: empty search + catalogue, then a filled cart.
    await openArea('counter', 'checkout-search');
    await page.getByRole('button', { name: 'Refresh checkout', exact: true }).click();
    await page.getByText('Checkout is ready. Totals are previews until the sale is saved.', { exact: true }).waitFor();
    await page.locator('#checkout').screenshot({ path: join(outDir, `${prefix}checkout-empty.png`) }).then(() => { captured.push(join(outDir, `${prefix}checkout-empty.png`)); console.log(`captured ${join(outDir, `${prefix}checkout-empty.png`)}`); });

    const search = page.getByLabel('Search items for sale', { exact: true });
    for (const sku of ['RICE500', 'ATTA5', 'TEA500', 'SOAP4']) {
      await search.fill(sku);
      await search.press('Enter');
    }
    await page.getByLabel('Quantity for Preview Basmati Rice (kg)', { exact: true }).fill('2.5');
    await shot('checkout-cart');

    // 4. Payment: split tender allocation.
    await page.getByLabel('Transaction type', { exact: true }).selectOption('retail');
    await page.locator('.payment-allocation').scrollIntoViewIfNeeded();
    await page.getByLabel('Split cash amount (₹)', { exact: true }).fill('500');
    await page.getByRole('button', { name: 'Use remaining for UPI', exact: true }).click();
    await page.getByLabel('UPI reference (optional, unverified)', { exact: true }).fill('UPI-DEMO-4417');
    await page.locator('.payment-allocation').screenshot({ path: join(outDir, `${prefix}checkout-payment.png`) }).then(() => { captured.push(join(outDir, `${prefix}checkout-payment.png`)); console.log(`captured ${join(outDir, `${prefix}checkout-payment.png`)}`); });

    // 5. Transaction review, then the saved receipt.
    await page.getByRole('button', { name: 'Review sale', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm sale', exact: true }).waitFor();
    await page.locator('#checkout').screenshot({ path: join(outDir, `${prefix}checkout-review.png`) }).then(() => { captured.push(join(outDir, `${prefix}checkout-review.png`)); console.log(`captured ${join(outDir, `${prefix}checkout-review.png`)}`); });
    await page.getByRole('button', { name: 'Confirm sale', exact: true }).click();
    await page.getByRole('heading', { name: 'Sale saved on this PC', exact: true }).waitFor();
    await page.locator('#checkout').screenshot({ path: join(outDir, `${prefix}checkout-receipt.png`) }).then(() => { captured.push(join(outDir, `${prefix}checkout-receipt.png`)); console.log(`captured ${join(outDir, `${prefix}checkout-receipt.png`)}`); });
    await page.getByRole('button', { name: 'Start next sale', exact: true }).click();

    // 6. Every real work area, light. Empty supplier/cart lists are genuine
    // rendered states; the figures come from the synthetic review bridge.
    for (const area of ['stock', 'customers', 'suppliers', 'operations', 'finance']) {
      await openArea(area);
      await page.waitForTimeout(350);
      await shot(`${area}-light`);
    }
    await openArea('settings');
    await shot('settings-light');

    // 7. Dark appearance across the same product surfaces.
    await page.emulateMedia({ colorScheme: 'dark' });
    await openArea('overview');
    await shot('shell-dark');
    await openArea('counter', 'checkout-search');
    await shot('checkout-dark');
    for (const area of ['stock', 'customers', 'suppliers', 'operations', 'finance']) {
      await openArea(area);
      await page.waitForTimeout(350);
      await shot(`${area}-dark`);
    }
    await openArea('settings');
    await shot('settings-dark');
    await page.emulateMedia({ colorScheme: 'light' });

    // 8. Smaller Windows display (1024x768 class).
    await page.setViewportSize({ width: 1024, height: 768 });
    await openArea('overview');
    await shot('shell-1024');
    await openArea('counter', 'checkout-search');
    await shot('checkout-1024');
    await page.setViewportSize({ width: 1365, height: 1000 });

    console.log(`\n${captured.length} screenshots written to ${outDir}`);
  } finally {
    await browser.close();
    child.kill('SIGKILL');
  }
})().catch(error => { console.error(error); process.exit(1); });
