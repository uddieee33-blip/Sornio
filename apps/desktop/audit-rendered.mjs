#!/usr/bin/env node
/*
 * Rendered usability audit for the desktop workspaces.
 *
 * WHAT THIS IS: a deterministic, programmatic inspection of the running React
 * UI. It measures the observable properties that the R28.5 design contract
 * cares about — horizontal overflow, text size, line height, text contrast,
 * container density and keyboard focus visibility — at realistic desktop
 * viewports. It writes JSON so a before/after comparison is exact.
 *
 * WHAT THIS IS NOT: a visual taste judgement and not native evidence. It uses
 * the Node review bridge (synthetic data, no SQLCipher/Rust authority), so it
 * says nothing about persisted accounting, permissions or durability. It also
 * does not replace a human screen-reader or visual review.
 *
 * Usage:
 *   node apps/desktop/audit-rendered.mjs [baseUrl] [chromiumPath] [outJson]
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { mkdtempSync, mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');

const baseUrl = process.argv[2] || 'http://127.0.0.1:1420';
const chromiumPath = process.argv[3] || process.env.SORNIO_CHROMIUM || undefined;
const outJson = resolve(process.argv[4] || 'docs/reviews/r28-5-evidence/rendered-audit.json');
const binary = resolve(process.env.SORNIO_REVIEW_BRIDGE || 'apps/desktop/mock-review-bridge.cjs');
const scenario = process.env.SORNIO_CAPTURE_SCENARIO === 'cycle' ? 'cycle' : 'kirana';
const directory = mkdtempSync(join(tmpdir(), 'sornio-audit-'));
const database = join(directory, 'audit.db');

let child, queue = [];
function startBridge() {
  child = spawn(binary, [database], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.on('data', () => {});
  child.on('exit', () => { for (const request of queue.splice(0)) request.reject(new Error('Review bridge exited.')); });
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

const VIEWPORTS = [
  { name: 'desktop-1365', width: 1365, height: 1000 },
  { name: 'laptop-1024', width: 1024, height: 768 },
];

const AREAS = ['overview', 'stock', 'customers', 'suppliers', 'operations', 'finance', 'settings', 'counter'];

(async () => {
  startBridge();
  const browser = await chromium.launch({
    headless: true,
    executablePath: chromiumPath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--hide-scrollbars'],
  });
  const report = { scenario, generatedAt: new Date().toISOString(), viewports: VIEWPORTS, areas: {} };
  try {
    mkdirSync(resolve(outJson, '..'), { recursive: true });
    const page = await browser.newPage({ viewport: VIEWPORTS[0] });
    page.setDefaultTimeout(20000);
    let nativeScope;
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
    await page.exposeFunction('previewInvoke', async (command, args) => rpc(command, args));
    const native = async (command, args) => {
      const reply = await rpc(command, { ...args, scope: nativeScope });
      if (!reply.ok) throw new Error(`${command}: ${JSON.stringify(reply.error)}`);
      return reply.value;
    };

    const setup = await rpc('setup_local_access', {
      setup: { businessName: 'Sornio Audit Store', businessType: 'kirana', displayName: 'Asha', username: 'owner' },
      password: 'Audit password 2026',
    });
    if (!setup.ok) throw new Error(`setup: ${JSON.stringify(setup.error)}`);
    nativeScope = (await rpc('read_local_session', {})).value.scope;
    await native('save_workspace', { expectedRevision: 0, draft: { businessName: 'Sornio Audit Store', businessType: scenario === 'cycle' ? 'general' : 'kirana', note: 'Rendered audit workspace.' } });
    const catalogue = scenario === 'cycle'
      ? [['a-tyre', 'Audit Tyre 26 x 2.10', 'TYRE26210', 'pcs', 52000, 24000], ['a-tube', 'Audit Tube 26 x 2.10', 'TUBE26210', 'pcs', 21000, 46000], ['a-bell', 'Audit Cycle Bell', 'BELL-STD', 'pcs', 9500, 60000]]
      : [['a-rice', 'Audit Basmati Rice', 'RICE500', 'kg', 7450, 250000], ['a-atta', 'Audit Chakki Atta 5kg', 'ATTA5', 'pcs', 26500, 40000], ['a-tea', 'Audit Assam Tea 500g', 'TEA500', 'pcs', 23500, 18000]];
    for (const [id, name, sku, unit, unitPricePaise, openingStockMilli] of catalogue) {
      await native('add_local_product', { request: { operationId: id, name, sku, unit, unitPricePaise, openingStockMilli } });
      await native('acknowledge_local_inventory', { operationId: id });
    }
    await native('save_local_customer', { r: { operationId: 'audit-customer-1', id: 'customer-1', name: 'Asha Kaur', phone: null, creditLimitPaise: null, creditDays: 30, expectedRevision: null } });
    await native('save_local_supplier', { r: { operationId: 'audit-supplier-1', id: 'supplier-1', name: 'Punjab Audit Parts (test)', phone: null, gstin: null, address: null, paymentTermsDays: 30, notes: 'Synthetic audit data only.', archived: false, expectedRevision: null } });

    await page.goto(baseUrl);
    await page.locator('#access-title').waitFor({ state: 'visible' });
    await page.getByLabel('Local password', { exact: true }).fill('Audit password 2026');
    await page.getByRole('button', { name: 'Unlock workspace', exact: true }).click();
    await page.getByText('Your saved draft is ready on this PC.', { exact: true }).waitFor();

    const auditRoot = (selector) => page.evaluate((selector) => {
      const root = document.querySelector(selector);
      if (!root) return { error: `missing ${selector}` };
      const visible = el => {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };
      const parseColor = value => {
        const m = value.match(/rgba?\(([^)]+)\)/);
        if (!m) return null;
        const parts = m[1].split(',').map(part => parseFloat(part.trim()));
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
      };
      const over = (channel) => { const c = channel / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      const luminance = ({ r, g, b }) => 0.2126 * over(r) + 0.7152 * over(g) + 0.0722 * over(b);
      const effectiveBackground = el => {
        let node = el;
        while (node && node !== document.documentElement) {
          const bg = parseColor(getComputedStyle(node).backgroundColor);
          if (bg && bg.a >= 0.92) return bg;
          node = node.parentElement;
        }
        const canvas = parseColor(getComputedStyle(document.documentElement).backgroundColor);
        return canvas && canvas.a >= 0.92 ? canvas : { r: 255, g: 255, b: 255, a: 1 };
      };
      const contrast = (fg, bg) => {
        const l1 = luminance(fg); const l2 = luminance(bg);
        const hi = Math.max(l1, l2); const lo = Math.min(l1, l2);
        return (hi + 0.05) / (lo + 0.05);
      };
      const all = [...root.querySelectorAll('*')];
      const textNodes = all.filter(el => visible(el) && el.children.length === 0 && (el.textContent || '').trim().length > 0);
      const fontSizes = new Set();
      const smallText = [];
      const lowContrast = [];
      for (const el of textNodes) {
        const style = getComputedStyle(el);
        const size = parseFloat(style.fontSize);
        const lineHeight = style.lineHeight === 'normal' ? size * 1.2 : parseFloat(style.lineHeight);
        fontSizes.add(Math.round(size * 10) / 10);
        const text = (el.textContent || '').trim();
        if (size < 12) smallText.push({ text: text.slice(0, 60), size, tag: el.tagName.toLowerCase(), className: el.className?.toString().slice(0, 80) });
        const fg = parseColor(style.color);
        const bg = effectiveBackground(el);
        if (fg) {
          const ratio = contrast(fg, bg);
          const large = size >= 24 || (size >= 18.66 && style.fontWeight >= 700);
          const threshold = large ? 3 : 4.5;
          if (ratio < threshold) lowContrast.push({ text: text.slice(0, 60), size, ratio: Math.round(ratio * 100) / 100, threshold, color: style.color, tag: el.tagName.toLowerCase(), className: el.className?.toString().slice(0, 80) });
        }
        if (lineHeight > 0 && lineHeight / size < 1.25 && text.length > 0) {
          // record cramped leading only for multi-word runs
          if (text.includes(' ')) lowContrast.push({ text: text.slice(0, 60), size, ratio: null, threshold: 'line-height', lineHeight: Math.round(lineHeight * 10) / 10, tag: el.tagName.toLowerCase(), className: el.className?.toString().slice(0, 80) });
        }
      }
      const containers = all.filter(el => visible(el) && /(^|\s)(panel|card)(\s|$)/.test(el.className?.toString() || '')).length;
      const buttons = all.filter(el => visible(el) && (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button')).length;
      const inputs = all.filter(el => visible(el) && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)).length;
      const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      // A control that is wider than the viewport is only a defect when the page
      // itself overflows. Inside a container that scrolls horizontally (a tab
      // strip, a wide table) the control is reachable by scrolling and the
      // document stays at its own width, so it is not counted.
      const scrollsHorizontally = el => {
        let node = el.parentElement;
        while (node && node !== document.documentElement) {
          const style = getComputedStyle(node);
          if (/(auto|scroll|hidden)/.test(style.overflowX)) return true;
          node = node.parentElement;
        }
        return false;
      };
      const wide = all.filter(el => visible(el)
        && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1
        && !scrollsHorizontally(el))
        .map(el => ({ tag: el.tagName.toLowerCase(), className: el.className?.toString().slice(0, 80), right: Math.round(el.getBoundingClientRect().right) })).slice(0, 12);
      const rootRect = root.getBoundingClientRect();
      return {
        heading: document.getElementById('page-heading')?.textContent || '',
        selector,
        containers,
        buttons,
        inputs,
        textElements: textNodes.length,
        fontSizes: [...fontSizes].sort((a, b) => a - b),
        smallestText: smallText.slice(0, 20),
        lowContrast: lowContrast.slice(0, 25),
        docHorizontalOverflowPx: docOverflow,
        elementsPastViewport: wide,
        panelHeight: Math.round(rootRect.height),
        scrollHeight: root.scrollHeight,
        clientHeight: root.clientHeight,
      };
    }, selector);

    const focusAudit = async () => {
      const results = [];
      const seen = new Set();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const shadow = style.boxShadow;
          return {
            key: `${el.tagName}|${el.id || (el.className?.toString().slice(0, 40) || '')}|${(el.textContent || '').trim().slice(0, 30)}`,
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            outlineColor: style.outlineColor,
            boxShadow: shadow === 'none' ? 'none' : shadow.slice(0, 60),
            inViewport: rect.top >= 0 && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth,
            accessibleName: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60),
          };
        });
        if (info && !seen.has(info.key)) { seen.add(info.key); results.push(info); }
        if (results.length >= 25) break;
      }
      return results;
    };

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const area of AREAS) {
        await page.locator(`.rail nav a[data-work-area="${area}"]`).click();
        await page.locator(`#area-${area}`).waitFor({ state: 'visible' });
        await page.waitForTimeout(300);
        await page.evaluate(() => window.scrollTo(0, 0));
        const metrics = await auditRoot(`#area-${area}`);
        report.areas[`${viewport.name}:${area}`] = metrics;
      }
    }
    // Shell chrome (rail, topbar, heading, status) is shared by every area and
    // carries its own readability obligations.
    report.shell = {};
    for (const selector of ['.rail', '.topbar', '.heading', '.status-panel']) {
      report.shell[selector] = await auditRoot(selector);
    }
    await page.setViewportSize({ width: 1365, height: 1000 });
    await page.locator('.rail nav a[data-work-area="overview"]').click();
    await page.locator('#area-overview').waitFor({ state: 'visible' });
    report.focus = await focusAudit();

    writeFileSync(outJson, JSON.stringify(report, null, 2));
    // Console summary: only the signals a designer needs.
    for (const [key, m] of Object.entries(report.areas)) {
      const flags = [];
      if (m.error) { console.log(`${key}: ERROR ${m.error}`); continue; }
      if (m.docHorizontalOverflowPx > 0) flags.push(`h-overflow ${m.docHorizontalOverflowPx}px`);
      if (m.elementsPastViewport?.length) flags.push(`${m.elementsPastViewport.length} el past viewport`);
      if (m.smallestText?.length) flags.push(`${m.smallestText.length} text <12px (min ${m.fontSizes[0]}px)`);
      const contrastFails = (m.lowContrast || []).filter(x => x.ratio !== null);
      if (contrastFails.length) flags.push(`${contrastFails.length} low contrast (worst ${Math.min(...contrastFails.map(x => x.ratio))})`);
      const leadingFails = (m.lowContrast || []).filter(x => x.ratio === null);
      if (leadingFails.length) flags.push(`${leadingFails.length} line-height <1.25`);
      if (m.containers > 8) flags.push(`${m.containers} panel/card containers`);
      if (m.scrollHeight > m.clientHeight + 40) flags.push(`scrolls ${m.scrollHeight - m.clientHeight}px`);
      console.log(`${key}: ${flags.length ? flags.join(' | ') : 'clean'} [containers ${m.containers}, buttons ${m.buttons}, inputs ${m.inputs}]`);
    }
    const focusIssues = (report.focus || []).filter(f => f.outlineStyle === 'none' && f.boxShadow === 'none');
    console.log(`focus: ${report.focus.length} focusable samples, ${focusIssues.length} without outline/shadow`);
    console.log(`\nwrote ${outJson}`);
  } finally {
    await browser.close();
    child.kill('SIGKILL');
  }
})().catch(error => { console.error(error); process.exit(1); });
