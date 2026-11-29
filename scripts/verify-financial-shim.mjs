#!/usr/bin/env node
/**
 * Regression pin for the 2026-11-29 financial-engine defect fix.
 *
 * lib/financial-engine.ts used to fabricate: grossProfit = revenue * (1 - 0.42)
 * clamped to zero, plus hardcoded `customerReceivables: 18000` and
 * `payables: 12000` returned as if they were live ledger figures.
 *
 * This gate fails if any of that ever returns, and asserts the shim keeps
 * arithmetically honest, unclamped maths. Zero dependencies; runs anywhere
 * Node >= 22.18 can strip TypeScript types (import of the module is done from
 * a temp copy with the type-only relative import removed, because raw Node ESM
 * cannot resolve extensionless TS specifiers).
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let failures = 0;
const ok = (cond, label) => {
  console.log((cond ? 'ok  ' : 'FAIL') + '  ' + label);
  if (!cond) failures += 1;
};

const sourcePath = new URL('../lib/financial-engine.ts', import.meta.url);
const source = readFileSync(sourcePath, 'utf8');
ok(!/\*\s*0\.42/.test(source), 'no fabricated 0.42 cost ratio remains in the shim');
const body = source.slice(source.indexOf('export function summarizeFinancials'), source.indexOf('export function formatCurrency'));
ok(!/customerReceivables:\s*18000/.test(body), 'no hardcoded customerReceivables 18000 in the shim body');
ok(!/payables:\s*12000/.test(body), 'no hardcoded payables 12000 in the shim body');
ok(/deprecated/i.test(source), 'module is explicitly marked deprecated');

const tempDir = mkdtempSync(join(tmpdir(), 'financial-shim-'));
const tempModule = join(tempDir, 'financial-engine.ts');
try {
  // Remove the single type-only relative import; the shim only uses it for formatCurrency's default.
  const stripped = source.replace(/^import[^\n]*from\s+['"]\.\/locale['"];\s*$/m, "const getActiveFormattingLocale = () => 'en-IN';\n");
  writeFileSync(tempModule, stripped);
  const { summarizeFinancials } = await import(pathToFileURL(tempModule).href);

  const txns = [
    { type: 'sale', category: 'rice', amount: 10000, direction: 'in', account: 'cash' },
    { type: 'stock_adjustment', category: 'rice', amount: 9000, direction: 'out', account: 'inventory' },
    { type: 'expense', category: 'electricity', amount: 3000, direction: 'out', account: 'cash' },
  ];
  const out = summarizeFinancials(txns);
  ok(out.revenue === 10000, 'revenue sums sales only');
  ok(out.grossProfit === 1000, 'grossProfit = revenue - COGS from stock adjustments (no invented ratio)');
  ok(out.operatingProfit === -2000, 'operating profit may be negative (loss is not clamped)');
  ok(out.netProfit === -2000, 'net profit may be negative (loss is not clamped)');
  ok(out.cashBalance === 7000, 'cash balance nets sales minus expense');
  ok(!('customerReceivables' in out) && !('payables' in out), 'fabricated receivables/payables are gone from the shape');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

process.exit(failures ? 1 : 0);
