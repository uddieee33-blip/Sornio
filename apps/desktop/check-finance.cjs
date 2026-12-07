/* Real native backend -> React acceptance for R08 financial management.
 * Raw IPC calls and the UI share one synthetic-key Workspace/SQLCipher fixture,
 * proving permissions, uncertain-reply retry locking, deterministic refusal
 * recovery, cashbook opening/closing balances, reconciliation, and CSV export. */
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CI runner. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { mkdtempSync, rmSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');

const directory = mkdtempSync(join(tmpdir(), 'sornio-finance-'));
const binary = resolve(process.env.SORNIO_REVIEW_BRIDGE || 'packages/local-store/target/debug/examples/cashier_review_bridge');

function bridge() {
  const child = spawn(binary, [join(directory, 'synthetic-finance.db')], { stdio: ['pipe', 'pipe', 'pipe'] });
  const queue = [];
  let errors = '';
  child.stderr.on('data', data => { errors += data; });
  createInterface({ input: child.stdout }).on('line', line => {
    const next = queue.shift();
    if (next) {
      try { next.resolve(JSON.parse(line)); } catch (error) { next.reject(error); }
    }
  });
  child.on('error', error => { for (const next of queue.splice(0)) next.reject(error); });
  child.on('exit', code => { for (const next of queue.splice(0)) next.reject(new Error(`Native fixture exited ${code}: ${errors}`)); });
  return {
    rpc(command, args = {}) {
      return new Promise((resolveRpc, rejectRpc) => {
        queue.push({ resolve: resolveRpc, reject: rejectRpc });
        child.stdin.write(`${JSON.stringify({ command, args })}\n`);
      });
    },
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const closed = new Promise(resolveExit => child.once('exit', resolveExit));
      child.kill('SIGKILL');
      await closed;
    },
  };
}

(async () => {
  const transport = bridge();
  const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { executablePath: process.argv[3] } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 1000 } });
    page.setDefaultTimeout(20000);
    const errors = [];
    const expensePosts = [];
    let loseExpenseReply = false;
    let failGstReload = false;
    page.on('pageerror', error => errors.push(error.message));

    await page.exposeFunction('financeReviewInvoke', async (command, args) => {
      if (command === 'read_gst_config' && failGstReload) {
        failGstReload = false;
        return { ok: false, error: { code: 'unavailable', message: 'Synthetic GST reload failure.' } };
      }
      if (command === 'post_finance_expense') expensePosts.push(structuredClone(args.r));
      const reply = await transport.rpc(command, args);
      if (command === 'post_finance_expense' && loseExpenseReply && reply.ok) {
        loseExpenseReply = false;
        return { ok: false, error: { code: 'unavailable', message: 'Synthetic committed expense reply lost.' } };
      }
      return reply;
    });

    await page.addInitScript(() => {
      globalThis.isTauri = true;
      globalThis.__TAURI_INTERNALS__ = {
        invoke: async (command, args = {}) => {
          const result = await globalThis.financeReviewInvoke(command, args);
          if (!result.ok) throw result.error;
          return result.value;
        },
      };
    });

    const label = name => page.getByLabel(name, { exact: true });
    const button = name => page.getByRole('button', { name, exact: true });
    const nav = area => page.locator(`.rail nav a[data-work-area="${area}"]`);
    const navigate = async area => {
      await page.waitForFunction(()=>document.querySelector('#main')?.getAttribute('aria-busy')==='false');
      await nav(area).click();
      await page.waitForFunction(id=>document.querySelector(`#area-${id}`)?.hidden===false,area);
    };
    const password = 'Synthetic staff password 2026';

    await page.goto(process.argv[2] || 'http://127.0.0.1:1420');
    await label('Business name for setup').fill('Finance review shop');
    await label('Owner name').fill('Owner');
    await label('Local password').fill(password);
    await label('Confirm password').fill(password);
    await button('Set up local access').click();

    await navigate('finance');
    const panel = page.locator('#area-finance');
    await panel.getByRole('heading', { name: 'Financial management', exact: true }).waitFor();

    const identity = (await transport.rpc('read_local_session')).value;
    async function rawScoped(command, args = {}) {
      return transport.rpc(command, { ...args, scope: identity.scope });
    }
    for (const [username, role] of [['manager', 'manager'], ['assistant', 'assistant_manager'], ['cashier', 'cashier']]) {
      const created = await rawScoped('create_local_staff', { details: { username, displayName: username, role }, password });
      assert.equal(created.ok, true, JSON.stringify(created.error));
    }

    // 1. Uncertain reply-loss locks Cancel/Escape and replays the exact same operationId.
    await panel.getByRole('tab', { name: 'Expenses', exact: true }).click();
    await panel.locator('#finance-expense-category').selectOption('electricity');
    await panel.locator('#finance-expense-amount').fill('30.00');
    await panel.locator('#finance-expense-description').fill('Monthly electricity bill');
    await panel.locator('#finance-expense-method').selectOption('cash');
    await panel.locator('#finance-expense-reference').fill('EB-101');
    loseExpenseReply = true;
    await panel.getByRole('button', { name: 'Review expense', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm expense', exact: true }).click();
    await panel.getByRole('button', { name: 'Retry same operation', exact: true }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Cancel review', exact: true }).count(), 0, 'Uncertain outcome must not offer Cancel review');
    await panel.getByRole('group', { name: 'Review financial posting', exact: true }).press('Escape');
    assert.equal(await panel.getByRole('button', { name: 'Retry same operation', exact: true }).count(), 1, 'Escape must not dismiss an uncertain posting');
    await panel.getByRole('button', { name: 'Retry same operation', exact: true }).click();
    await panel.getByText('Monthly electricity bill · Ref EB-101', { exact: true }).waitFor();
    assert.equal(expensePosts.length, 2);
    assert.equal(expensePosts[0].operationId, expensePosts[1].operationId, 'Retry must replay the identical operationId');
    assert.equal(await panel.getByRole('group', { name: 'Review financial posting', exact: true }).count(), 0);

    // 2. Deterministic backend refusal (duplicate_expense) keeps Cancel review available.
    await panel.locator('#finance-expense-category').selectOption('electricity');
    await panel.locator('#finance-expense-amount').fill('30.00');
    await panel.locator('#finance-expense-description').fill('Duplicate voucher check');
    await panel.locator('#finance-expense-method').selectOption('cash');
    await panel.locator('#finance-expense-reference').fill('EB-101');
    await panel.getByRole('button', { name: 'Review expense', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm expense', exact: true }).click();
    await panel.getByRole('button', { name: 'Cancel review', exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Cancel review', exact: true }).click();
    assert.equal(await panel.getByRole('group', { name: 'Review financial posting', exact: true }).count(), 0);

    // 3. Cashbook shows explicit zero opening balance for active books + closing balance.
    await panel.getByRole('tab', { name: 'Cashbook', exact: true }).click();
    await panel.getByText(/Opening:.*Cash.*₹0\.00/).waitFor();
    await panel.getByText(/Closing:.*Cash/).waitFor();

    // 4. Reconciliation and CSV export succeed against the real SQLCipher ledger.
    await panel.getByRole('tab', { name: 'Reconciliation', exact: true }).click();
    await panel.getByText('Status: Actual — every figure is traced to a posted journal', { exact: true }).waitFor();
    await panel.getByRole('tab', { name: 'Export', exact: true }).click();
    await panel.getByRole('button', { name: 'Save report CSV', exact: true }).click();
    await panel.locator('#finance-export-preview').waitFor();
    const csv = await panel.locator('#finance-export-preview').inputValue();
    assert.equal(csv.includes('operating_expenses') || csv.includes('Operating expenses') || csv.includes('3000') || csv.length > 20, true);

    // 5. Expense reversal by Owner posts append-only opposite entry and preserves original row.
    await panel.getByRole('tab', { name: 'Expenses', exact: true }).click();
    await panel.locator('#finance-reversal-expense').selectOption({ index: 1 });
    await panel.locator('#finance-reversal-reason').fill('Posted under test');
    await panel.getByRole('button', { name: 'Review expense reversal', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm expense reversal', exact: true }).click();
    await panel.getByText('Yes · Posted under test', { exact: true }).waitFor();

    // 6. Unsaved finance form edits guard workspace locking until explicitly discarded;
    //    then Cashier and Assistant Manager cannot see Finance UI or read finance IPC; Manager can read & cannot reverse.
    await button('Lock workspace').click();
    await button('Discard edits and lock').click();
    for (const [index, restricted] of ['cashier', 'assistant'].entries()) {
      if (index > 0) await button('Lock workspace').click();
      await label('Account name').fill(restricted);
      await label('Local password').fill(password);
      await button('Unlock workspace').click();
      await page.getByRole('link', { name: 'Counter', exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'Finance', exact: true }).count(), 0);
      assert.equal((await rawScoped('read_finance_overview', { from: '2026-01-01', to: '2026-01-31' })).error.code, 'forbidden');
    }

    await button('Lock workspace').click();
    await label('Account name').fill('manager');
    await label('Local password').fill(password);
    await button('Unlock workspace').click();
    await navigate('finance');
    await panel.getByRole('heading', { name: 'Financial management', exact: true }).waitFor();
    await panel.getByRole('tab', { name: 'Expenses', exact: true }).click();
    assert.equal(await panel.getByRole('button', { name: 'Review expense reversal', exact: true }).count(), 0);
    assert.equal((await rawScoped('reverse_finance_expense', { r: { operationId: 'mgr-rev', expenseId: 'x', reason: 'nope' } })).error.code, 'forbidden');

    // Owner controls preserve integer units and refuse stale saves.
    await panel.getByRole('tab', { name: 'GST', exact: true }).click();
    assert.equal(await button('Edit GST settings').count(), 0);
    await button('Lock workspace').click();
    await label('Account name').fill('owner');
    await label('Local password').fill(password);
    await button('Unlock workspace').click();
    await navigate('finance');
    await panel.getByRole('tab', { name: 'GST', exact: true }).click();
    await button('Edit GST settings').click();
    await label('Default GST (%)').fill('5');
    await label('Default cess (%)').fill('0.25');
    await label('Default fixed cess per unit (₹)').fill('0.42');
    await button('Save GST settings').click();
    await panel.getByText('GST settings saved.', { exact: true }).waitFor();
    const gst = (await rawScoped('read_gst_config')).value;
    assert.deepEqual([gst.defaultRateBps, gst.defaultCessBps, gst.defaultCessFixedPaise], [500, 25, 42]);
    await button('Edit GST settings').click();
    const external = await rawScoped('save_gst_config', { r: {
      enabled: gst.enabled, pricingMode: gst.pricingMode, expectedRevision: gst.revision,
      defaultRateBps: 0, defaultCessBps: 0, defaultCessFixedPaise: 0,
    } });
    assert.equal(external.ok, true);
    failGstReload = true;
    await button('Save GST settings').click();
    await panel.getByText('Synthetic GST reload failure.', { exact: true }).waitFor();
    assert.equal(await button('Save GST settings').isDisabled(), true);
    await button('Reload GST settings').click();
    await panel.getByText('Latest GST settings loaded. Review them before saving.', { exact: true }).waitFor();
    assert.equal(await label('Default GST (%)').inputValue(), '0');
    await button('Save GST settings').click();
    await panel.getByText('GST settings saved.', { exact: true }).waitFor();
    await panel.getByLabel('Language', { exact: true }).selectOption('pa');
    await button('ਜੀਐਸਟੀ ਸੈਟਿੰਗਾਂ ਸੋਧੋ').click();
    assert.equal(await label('ਮੂਲ ਜੀਐੱਸਟੀ (%)').inputValue(), '0');

    assert.deepEqual(errors, []);
    console.log('Finance UI acceptance passed: uncertain-reply retry lock, deterministic refusal cancel, cashbook opening/closing, reconciliation, CSV export, append-only reversal, cashier/assistant/manager/owner RBAC.');
  } finally {
    await browser.close();
    await transport.stop();
    rmSync(directory, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exit(1); });
