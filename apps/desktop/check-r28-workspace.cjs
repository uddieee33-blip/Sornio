/* Mocked-IPC composition checks for the R28.1 shell. Native acceptance is check-native.py. */
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loads isolated Playwright through NODE_PATH. */
/*
 * These checks drive the real React shell against an in-memory IPC fixture.
 * They prove the *composition* work and nothing about the native store:
 *
 *   - the counter shows exactly one job at a time, and switching jobs reveals
 *     the panel that owns the work rather than a placeholder;
 *   - the tab strip is a real tablist (arrow keys, Home/End, roving tabindex)
 *     and the panel it reveals is the one the tab says it controls;
 *   - a hidden panel is genuinely out of the layout, so the page no longer
 *     scrolls for a kilometre;
 *   - the command palette opens from Ctrl-K inside a text field, filters, and
 *     returns focus to the control that opened it;
 *   - the stock screen keeps search, honest counts and one action stage.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
const executablePath = process.argv[3] || undefined;

(async () => {
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(baseUrl);
    await page.getByRole('heading', { name: 'Installed app required', exact: true }).waitFor();

    await page.addInitScript(() => {
      globalThis.isTauri = true;
      const scope = { businessId: 'review-business', workspaceId: 'review-workspace' };
      const product = (id, name, sku, unit, price, stock) => ({ id, name, sku, unit, unitPricePaise: price, stockMilli: stock, revision: 1 });
      const state = {
        scope,
        access: { configured: true, unlocked: false },
        password: 'Review password 2026',
        products: [
          product('p-tyre', 'Tyre 26 x 2.10', 'TYRE26210', 'pcs', 52000, 24000),
          product('p-tube', 'Tube 26 x 2.10', 'TUBE26210', 'pcs', 21000, 46000),
          product('p-brake', 'Brake Shoe Set', 'BRAKE-SET', 'pcs', 18500, 0),
        ],
        customers: [{ id: 'cust-1', name: 'Rider Singh', phone: null, balancePaise: 0, overduePaise: 0, creditLimitPaise: null, creditDays: 15, revision: 1 }],
        calls: [],
      };
      globalThis.review = state;
      globalThis.__TAURI_INTERNALS__ = {
        invoke: async (command, args = {}) => {
          await new Promise(resolve => setTimeout(resolve, 5));
          state.calls.push(command);
          if (command === 'read_local_session') return { scope, businessName: 'Review Cycles', principal: { id: 'owner', username: 'owner', displayName: 'Owner', role: 'owner', enabled: true, revision: 1 } };
          if (command === 'workspace_access_status') return structuredClone(state.access);
          if (command === 'unlock_workspace') {
            if (args.password !== state.password) throw { code: 'incorrect_password', message: 'That password did not unlock this workspace.' };
            state.access.unlocked = true;
            return structuredClone(state.access);
          }
          if (command === 'lock_workspace') { state.access.unlocked = false; return null; }
          if (!state.access.unlocked) throw { code: 'locked', message: 'Unlock this workspace to continue.' };
          if (command === 'load_workspace') return { revision: 1, draft: { businessName: 'Review Cycles', businessType: 'general', note: '' } };
          if (command === 'read_workstation_settings') return { receiptLayout: '80mm', receiptLanguage: 'en', printerName: '', barcodeSuffix: 'enter', cashDrawerMode: 'none', backupDestinationNote: '', revision: 1, updatedAt: '2026-12-01T00:00:00.000Z' };
          if (command === 'read_shop_profile') return { businessName: 'Review Cycles', retailCategory: 'cycle_store', ownerPhone: '', ownerEmail: '', addressLine: '', city: '', stateName: '', stateCode: '', postalCode: '', gstRegistered: false, gstin: '', currencyCode: 'INR', timezone: 'Asia/Kolkata', defaultTaxBps: 0, onboardingStep: 'completed', onboardingCompleted: true, revision: 1, updatedAt: '2026-12-01T00:00:00.000Z' };
          if (command === 'list_local_printers') return [];
          if (command === 'list_local_products') return state.products.map(item => ({ ...item }));
          if (command === 'list_local_product_details') return state.products.map(item => ({ productId: item.id, category: 'Spares', purchasePricePaise: item.unitPricePaise - 5000 }));
          if (command === 'list_local_held_bills') return [];
          if (command === 'list_local_staff') return [{ id: 'owner', username: 'owner', displayName: 'Owner', role: 'owner', enabled: true, revision: 1 }];
          if (command === 'read_backup_config') return { destinationDir: '', reminderFrequency: 'daily', lastBackupAt: null, lastBackupPath: '', lastBackupId: '', lastBackupSha256: '', revision: 1, updatedAt: '2026-12-01T00:00:00.000Z' };
          // The retail (payments & closing) panel needs a whole day's read. Its
          // own acceptance lives in check-retail.cjs; here it only has to
          // render so the counter job can prove it swapped in.
          if (command === 'read_local_retail') return {
            summary: {
              day: '2026-12-07', username: 'owner', actorId: 'owner', through: 0, openingFloatPaise: 0,
              openingFloatId: null, netCashPaise: '0', expectedCashPaise: '0', countedCashPaise: null,
              variancePaise: null, cashRecordedPaise: '0', upiRecordedPaise: '0', cardRecordedPaise: '0',
              creditSalesPaise: '0', splitInvoiceCount: 0, cashRefundsPaise: '0', creditCollectionsPaise: '0',
              cashExpensesPaise: '0', cashInflowsPaise: '0', digitalRecordedPaise: '0', digitalPendingPaise: '0',
              manuallyMatchedPaise: '0', externallyVerifiedPaise: '0', refundPendingPaise: '0',
              unattributedCashPaise: '0', closingId: null, state: 'open',
            },
            pending: null, invoice: null, payments: [], refunds: [],
          };
          if (command === 'find_local_customers') return state.customers.map(row => ({ ...row }));
          // The retail (payments & closing) panel needs a whole day's read. Its
          // own acceptance lives in check-retail.cjs; here it only has to
          // render so the counter job can prove it swapped in.
          if (command === 'read_local_retail_summary') return {
            businessDate: '2026-12-07', openingFloatPaise: 0, cashRecordedPaise: 0, upiRecordedPaise: 0,
            cardRecordedPaise: 0, cashVariancePaise: 0, expectedCashPaise: 0, countedCashPaise: null,
            closedAt: null, closedBy: null, state: 'open', reconciliation: 'not_started',
            pendingRefunds: [], settlements: [], lastSettlement: null,
          };
          if (command === 'pending_local_credit') return null;

          if (command === 'read_finance_overview') throw { code: 'unavailable', message: 'Synthetic finance read unavailable.' };

          if (command === 'list_local_invoices' || command === 'list_workspace_copies' || command === 'list_product_tax' || command === 'find_local_suppliers') return [];
          if (command === 'read_cashier_state') return { products: state.products, balances: { cashPaise: 0, creditPaise: 0 }, checkout: null, activeHeldBill: null, reportsAllowed: true, canApproveDiscounts: true, gstEnabled: false, pricingMode: 'exclusive' };
          return null;
        },
      };
    });

    await page.reload();
    await page.getByLabel('Local password', { exact: true }).fill('Review password 2026');
    await page.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await page.getByText('Your saved draft is ready on this PC.', { exact: true }).waitFor();
    const busyFree = () => page.waitForFunction(() => document.querySelector('#main')?.getAttribute('aria-busy') === 'false');
    const nav = area => page.locator(`.rail a[data-work-area="${area}"]`);
    const tab = name => page.getByRole('tab', { name, exact: true });
    const revealed = id => page.waitForFunction(panel => {
      const node = document.querySelector(`#workspace-panel-${panel}`);
      return node !== null && !node.hidden;
    }, id);

    // --- 1. The counter is one job at a time ---------------------------------
    await busyFree();
    await nav('counter').click();
    await page.locator('#area-counter').waitFor({ state: 'visible' });
    await revealed('sell');
    await page.getByRole('tablist', { name: 'Counter sections', exact: true }).waitFor();
    assert.equal(await page.getByRole('tablist', { name: 'Counter sections', exact: true }).count(), 1, 'counter tablist missing');
    assert.equal(await page.locator('#workspace-panel-sell').isVisible(), true, 'sell panel is not visible');
    for (const hidden of ['payments', 'accounts', 'history', 'activity']) {
      assert.equal(await page.locator(`#workspace-panel-${hidden}`).count(), 1, `${hidden} panel missing`);
      assert.equal(await page.locator(`#workspace-panel-${hidden}`).isVisible(), false, `${hidden} panel is visible alongside sell`);
    }
    // An unfinished cart survives job switches; the shell's F2 command must
    // select the actual Sell tab, not just change the heading.
    await page.getByRole('button', { name: 'Add Tyre 26 x 2.10 to sale', exact: true }).click();
    assert.equal(await page.getByLabel('Quantity for Tyre 26 x 2.10 (pcs)', { exact: true }).inputValue(), '1');
    // Payment inputs and cart controls must fit the actual column, not merely
    // the outer viewport. This caught collapsed amount fields and overlapping
    // quantity controls after the three-column workbench was introduced.
    for (const viewport of [{width:1280,height:720}, {width:1366,height:768}, {width:1920,height:1080}]) {
      await page.setViewportSize(viewport);
      await page.getByLabel('Transaction type', { exact: true }).selectOption('retail');
      const amount = await page.getByLabel('Split cash amount (₹)', { exact: true }).boundingBox();
      const remaining = await page.getByRole('button', { name: 'Use remaining for cash', exact: true }).boundingBox();
      assert.ok(amount && remaining && amount.width >= 80 && amount.x + amount.width <= remaining.x + 1, `split controls collapsed at ${viewport.width}`);
      const qty = await page.getByLabel('Quantity for Tyre 26 x 2.10 (pcs)', { exact: true }).boundingBox();
      const step = await page.getByRole('button', { name: 'Increase quantity · Tyre 26 x 2.10', exact: true }).boundingBox();
      assert.ok(qty && step && qty.x + qty.width <= step.x + 1, `quantity controls overlap at ${viewport.width}`);
      await page.getByLabel('Transaction type', { exact: true }).selectOption('cash');
    }
    await page.setViewportSize({ width: 1365, height: 1000 });
    await tab('Take payment').click();
    await revealed('payments');
    await page.keyboard.press('F2');
    await revealed('sell');
    assert.equal(await tab('Sell').getAttribute('aria-selected'), 'true');
    assert.equal(await page.getByLabel('Quantity for Tyre 26 x 2.10 (pcs)', { exact: true }).inputValue(), '1', 'switching jobs lost the cart');
    await page.getByRole('button', { name: 'Remove Tyre 26 x 2.10 from sale', exact: true }).click();
    // A hidden panel is not merely scrolled away: the document is short.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(height < 6000, `the counter page is ${height}px tall; one job at a time should fit a desktop screen`);

    // --- 2. Switching jobs reveals the panel that owns the work ---------------
    await tab('Take payment').click();
    await revealed('payments');
    await page.getByRole('heading', { name: 'Payments & closing', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Your day, at a glance.' }).count(), 0);
    assert.match(await page.locator('#page-heading').textContent(), /Take payment/, 'the page title must follow the counter job');

    await tab('Find a customer').click();
    await revealed('accounts');
    await page.getByRole('heading', { name: 'Customers & credit', exact: true }).waitFor();

    await tab('Saved copies').click();
    await revealed('history');
    await page.getByRole('button', { name: 'Find saved receipt', exact: true }).waitFor();

    // A job whose work lives in another work area hands off, and the handoff
    // really navigates rather than looking like a button.
    await tab('Correct an item').click();
    await revealed('items');
    await page.getByRole('button', { name: 'Open Items & stock', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#area-stock')?.hidden === false);

    // --- 3. The tab strip is a real tablist ----------------------------------
    // Re-entering the mounted counter retains its in-memory job.
    await nav('counter').click();
    await page.getByRole('tablist', { name: 'Counter sections', exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('#main')?.getAttribute('aria-busy') === 'false');
    await tab('Sell').click();
    await revealed('sell');
    await tab('Sell').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'tab' && document.activeElement?.getAttribute('aria-selected') === 'true' && document.activeElement?.textContent?.includes('Take payment'));
    await revealed('payments');
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'tab' && document.activeElement?.textContent?.includes('Cashier activity'));
    await revealed('activity');
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'tab' && document.activeElement?.textContent?.includes('Sell'));
    await revealed('sell');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'tab' && document.activeElement?.textContent?.includes('Cashier activity'));
    // Roving tabindex: only the selected tab is in the tab order.
    const tabStops = await page.getByRole('tablist', { name: 'Counter sections', exact: true }).locator('[role=tab][tabindex="0"]').count();
    assert.equal(tabStops, 1, 'exactly one tab should be in the tab order');
    await tab('Sell').click();
    await revealed('sell');

    // --- 4. The command palette navigates, and returns focus ------------------
    await page.locator('#checkout-search').focus();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Find a task', exact: true });
    await dialog.waitFor();
    assert.equal(await dialog.getAttribute('aria-modal'), 'true', 'the palette must be modal');
    // Focus must wrap inside a modal in both directions, including empty results.
    const paletteInput = dialog.locator('input');
    const paletteButtons = dialog.locator('button');
    await paletteInput.focus();
    await page.keyboard.press('Shift+Tab');
    assert.equal(await paletteButtons.last().evaluate(el => document.activeElement === el), true, 'reverse Tab escaped the palette');
    await page.keyboard.press('Tab');
    assert.equal(await paletteInput.evaluate(el => document.activeElement === el), true, 'Tab escaped the palette');
    await page.keyboard.type('udhar');
    await page.waitForFunction(() => (document.querySelector('.palette-count')?.textContent ?? '').includes('results'));
    const firstMatch = page.locator('.palette-item').first();
    await firstMatch.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.id === 'checkout-search');
    await page.keyboard.press('Control+k');
    await dialog.waitFor();
    await page.keyboard.type('finance');
    await page.locator('.palette-item').first().waitFor();
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.querySelector('#area-finance')?.hidden === false);
    assert.equal(await page.locator('#nav-finance').getAttribute('aria-current'), 'page', 'palette navigation must select the rail destination');

    // --- 5. Stock keeps search, counts and one action stage ------------------
    await nav('stock').click();
    await page.waitForFunction(() => document.querySelector('#area-stock')?.hidden === false);
    await busyFree();
    // Mounted Counter and Stock have distinct IDs; every visible tab controls a
    // unique panel with the reciprocal accessible label.
    const tabRelationships = await page.evaluate(() => [...document.querySelectorAll('.workspace-tabs [role=tab]')].map(tab => {
      const id = tab.getAttribute('aria-controls');
      const panels = [...document.querySelectorAll('[id]')].filter(node => node.id === id);
      return { id, count: panels.length, labelledBy: panels[0]?.getAttribute('aria-labelledby'), tabId: tab.id };
    }));
    for (const relation of tabRelationships) {
      assert.equal(relation.count, 1, `tab panel ${relation.id} is missing or duplicated`);
      assert.equal(relation.labelledBy, relation.tabId, `tab panel ${relation.id} has the wrong label`);
    }
    const search = page.getByLabel('Find an item', { exact: true });
    await search.waitFor();
    assert.equal(await page.getByLabel('Item name', { exact: true }).count(), 1, 'the add-item stage should be the open one');
    assert.equal(await page.getByLabel('Quantity change', { exact: true }).count(), 0, 'a second action stage is open at the same time');
    const counts = await page.locator('.stock-counts dd').allTextContents();
    assert.deepEqual(counts, ['3', '1'], `stock counts are wrong: ${counts.join('/')}`);
    await search.fill('tube');
    await page.waitForFunction(() => (document.querySelector('[aria-label="Saved local items"]')?.textContent ?? '').includes('Tube 26 x 2.10'));
    assert.equal((await page.locator('[aria-label="Saved local items"] li').count()), 1, 'search did not narrow the item list');
    await search.fill('');
    await page.getByRole('tab', { name: 'Count or delivery', exact: true }).click();
    await page.getByLabel('Quantity change', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Item name', { exact: true }).count(), 0, 'the add-item stage stayed open beside the stock stage');

    assert.deepEqual(errors, [], 'No uncaught browser exceptions');
    console.log('R28.1 composition checks passed: one counter job at a time, tablist keyboard behaviour, role-honest handoffs, palette navigation with focus return, and a single stock action stage.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
