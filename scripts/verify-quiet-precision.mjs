#!/usr/bin/env node
/** Static contracts for the R27 Quiet Precision desktop layer. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const theme = read('apps/desktop/src/theme.css');
const quiet = read('apps/desktop/src/quiet-precision.css');
const workspace = read('apps/desktop/src/workspace.css');
const main = read('apps/desktop/src/main.tsx');
const overview = read('apps/desktop/src/WorkspaceOverview.tsx');
const capture = read('apps/desktop/capture-previews.mjs');

assert.match(theme, /Sornio — Quiet Precision desktop foundation/);
for (const token of [
  '--canvas', '--surface', '--surface-subtle', '--text-primary', '--text-secondary',
  '--border', '--accent', '--focus-ring', '--font-ui', '--text-xs', '--space-4',
  '--radius-control', '--radius-card', '--shadow-1', '--motion-fast',
  '--status-success-text', '--status-warning-text', '--status-error-text',
  '--control-height', '--control-height-compact', '--row-height',
]) assert.ok(theme.includes(`${token}:`), `missing reusable token ${token}`);

assert.match(theme, /@media \(prefers-color-scheme: dark\)/);
assert.match(theme, /:root\[data-appearance='dark'\]/);
assert.match(theme, /@media \(prefers-reduced-motion: reduce\)/);
assert.match(quiet, /\.skip-link:focus/);
assert.match(quiet, /\.customer-panel,\s*\.supplier-panel,\s*\.finance-panel/);
assert.match(quiet, /data-script="latn"/);
assert.match(main, /import '\.\/quiet-precision\.css'/);
assert.match(main, /id="area-overview"/);
assert.match(main, /useState<WorkArea>\('overview'\)/);
assert.match(main, /id=\{`nav-\$\{id\}`\}/);
assert.match(main, /invoke<FinanceOverview>\('read_finance_overview'/);
assert.match(overview, /formatPaiseDisplay\(finance\.profit\.netSalesPaise, locale\)/);
assert.match(overview, /formatPaiseDisplay\(finance\.position\.receivablesPaise, locale\)/);
assert.match(overview, /data-overview-metric="sales"/);
assert.match(overview, /financeState === 'loading'/);
assert.match(overview, /financeState === 'error'/);
assert.doesNotMatch(overview, /(?:netSalesPaise|receivablesPaise)\s*\/\s*100/);
assert.doesNotMatch(overview, /Number\([^)]*Paise/);
assert.match(workspace, /\.overview-metrics/);
assert.match(capture, /data-work-area=/);
assert.doesNotMatch(capture, /#area-settings'\)\.scrollIntoViewIfNeeded/);
assert.match(capture, /overview-loading/);
assert.match(capture, /overview-error/);

console.log('Quiet Precision tokens, Overview-first navigation, native finance formatting, state coverage and capture contracts passed.');
