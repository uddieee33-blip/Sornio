#!/usr/bin/env node
/*
 * R29 remote review environment check.
 *
 * Drives the protected review page the way a founder on an iPad would: gate,
 * sample-shop seed, unlock, then the real workspace. It also exercises both
 * review modes and captures labelled evidence.
 *
 * This is browser simulation against synthetic data. It proves nothing about
 * the installed Windows application, SQLCipher or native permissions.
 *
 * Usage:
 *   node apps/desktop/check-review-env.cjs <baseUrl> [chromiumPath] [outDir]
 */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loads the isolated Playwright/Chromium harness through NODE_PATH. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');

const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
const chromiumPath = process.argv[3] || undefined;
const outDir = resolve(process.argv[4] || 'docs/reviews/r29-evidence');

const PASSPHRASE = 'Sornio-R29-Review';

(async () => {
  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, ...(chromiumPath ? { executablePath: chromiumPath } : {}) });
  const problems = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 1000 } });
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => problems.push(`pageerror: ${error.message}`));

    await page.goto(`${baseUrl}/review.html`);
    await page.locator('#review-gate').waitFor({ state: 'visible' });
    await page.screenshot({ path: join(outDir, 'r29-review-gate.png') });

    // A wrong passphrase must be refused and must not unlock anything.
    await page.locator('#review-pass').fill('wrong-passphrase');
    await page.locator('#review-gate-form button[type="submit"]').click();
    await page.getByText('That passphrase is not correct.').waitFor();
    assert.equal(await page.locator('#review-toolbar').getAttribute('data-hidden'), 'true');
    assert.equal(await page.evaluate(() => globalThis.isTauri), true);
    assert.equal(await page.evaluate(() => globalThis.__SORNIO_REVIEW__ === undefined), false);

    // The correct passphrase seeds the synthetic bicycle shop and mounts the app.
    await page.locator('#review-pass').fill(PASSPHRASE);
    await page.locator('#review-gate-form button[type="submit"]').click();
    await page.getByLabel('Local password', { exact: true }).waitFor({ state: 'visible' });
    await page.screenshot({ path: join(outDir, 'r29-review-unlock.png') });

    await page.getByLabel('Local password', { exact: true }).fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await page.locator('.rail').waitFor({ state: 'visible' });
    await page.locator('#area-overview').waitFor({ state: 'visible' });

    // The seeded bicycle shop must be what the mounted application shows.
    const bodyText = await page.locator('body').innerText();
    assert.match(bodyText, /Asha Cycles/, 'the seeded shop name should be visible');
    await page.screenshot({ path: join(outDir, 'r29-review-overview-desktop.png') });

    // Stock must list the seeded bicycle products.
    await page.locator('.rail nav a[data-work-area="stock"]').click();
    await page.locator('#area-stock').waitFor({ state: 'visible' });
    const stockText = await page.locator('#area-stock').textContent();
    assert.match(stockText ?? '', /Hero Cycles Hero 26 Tuffy/);
    assert.match(stockText ?? '', /BTwin Rockrider ST100/);

    // Tablet review mode keeps the real application inside a device frame.
    await page.locator('#review-mode-tablet').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-review-mode')), 'tablet');
    await page.locator('#area-stock').waitFor({ state: 'visible' });
    await page.screenshot({ path: join(outDir, 'r29-review-stock-tablet.png') });

    await page.locator('#review-mode-desktop').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-review-mode')), 'desktop');

    // A returning reviewer bypasses the passphrase gate; the application still
    // asks for the workspace password, exactly as the native app does.
    await page.reload();
    assert.equal(await page.locator('#review-gate').getAttribute('data-hidden'), 'true');
    assert.equal(await page.locator('#review-toolbar').getAttribute('data-hidden'), 'false');
    await page.getByLabel('Local password', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Local password', { exact: true }).fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await page.locator('.rail').waitFor({ state: 'visible' });

    // Re-seeding an already-seeded shop must be a no-op, not a duplicate-item
    // failure. The button reloads the page after seeding, so unlock again and
    // prove the catalogue is still exactly one bicycle shop.
    await page.locator('#review-seed').click();
    // UNLOCK_KEY survives the reload, so the gate is bypassed and the workspace
    // password screen appears instead.
    await page.getByLabel('Local password', { exact: true }).waitFor({ state: 'visible' });
    await page.getByLabel('Local password', { exact: true }).fill(PASSPHRASE);
    await page.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await page.locator('.rail').waitFor({ state: 'visible' });
    await page.locator('.rail nav a[data-work-area="stock"]').click();
    await page.locator('#area-stock').waitFor({ state: 'visible' });
    const items = await page.evaluate(() => globalThis.__SORNIO_REVIEW__.invoke('list_local_products', {
      scope: JSON.parse(globalThis.localStorage.getItem('__sornio_review_state_v1__')).scope,
    }));
    assert.equal(items.length, 12, `the catalogue must stay at 12 items after a re-seed, got ${items.length}`);

    // Reset returns the page to a clean, unseeded state.
    await page.locator('#review-reset').click();
    await page.locator('#review-gate').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => globalThis.localStorage.getItem('sornio-r29-seeded-v1')), null);

    assert.deepEqual(problems, []);
    console.log('R29 review environment check passed.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
