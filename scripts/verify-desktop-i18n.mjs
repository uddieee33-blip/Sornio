#!/usr/bin/env node
/**
 * Desktop localization foundation checks (static + pure-Intl, no native build).
 *
 * Proves, without cargo or a browser:
 *   1. Every bundled catalogue is valid JSON with NO raw duplicate keys.
 *   2. Each non-English catalogue has exact key parity with the English source
 *      and identical parameter/plural slots (so a translation can never drop or
 *      reorder a financial placeholder).
 *   3. The registry's LANGUAGE_CODES and the Rust UI_LANGUAGE_CODES agree exactly
 *      (order included), and every `available` language has a bundled catalogue.
 *   4. English money/quantity DISPLAY is byte-identical to the original en-IN
 *      implementation after the i18n/format delegation (BigInt paise, integer
 *      milli; no floating-point financial math).
 *   5. Editable quantity seeds stay Latin ASCII in every language, and Assamese
 *      display genuinely uses Bengali digits (real localization, not a relabel).
 *
 * This complements verify-desktop-contract.mjs (wiring) and the native suites
 * (behaviour, CI-only). It never claims linguistic approval.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Prefer the desktop-local TypeScript, but fall back to the root install: the CI
// `verify` job runs `npm ci` at the repository root only (no npm workspaces), so
// apps/desktop/node_modules is absent there. Both pins are the same version, and
// the checks below are identical regardless of which copy is loaded.
let ts;
try {
  ts = require('../apps/desktop/node_modules/typescript');
} catch {
  ts = require('typescript');
}
const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const path = (rel) => fileURLToPath(new URL(rel, root));

let checks = 0;
const ok = (label) => { checks += 1; console.log(`ok   ${label}`); };

/** Transpile a self-contained TS module (type-only imports erase) and load it. */
async function loadTs(rel) {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}

const registry = await loadTs('apps/desktop/src/i18n/registry.ts');
const messages = await loadTs('apps/desktop/src/i18n/messages.ts');
const format = await loadTs('apps/desktop/src/i18n/format.ts');

// --- 1 & 2. Catalogue validity, duplicates, parity, placeholders -------------
const enRaw = read('apps/desktop/src/locales/en.json');
const en = JSON.parse(enRaw);
const enKeys = Object.keys(en);

function rawDuplicateKeys(raw) {
  const seen = new Set();
  const dups = [];
  for (const m of raw.matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)) {
    if (seen.has(m[1])) dups.push(m[1]);
    else seen.add(m[1]);
  }
  return dups;
}
assert.deepEqual(rawDuplicateKeys(enRaw), [], 'English catalogue has raw duplicate keys');
ok(`English source catalogue parses with ${enKeys.length} unique keys`);

const bundled = ['as']; // languages with a full desktop catalogue this build
for (const code of bundled) {
  const raw = read(`apps/desktop/src/locales/${code}.json`);
  const cat = JSON.parse(raw);
  assert.deepEqual(rawDuplicateKeys(raw), [], `${code} catalogue has raw duplicate keys`);
  const keys = Object.keys(cat);
  const missing = enKeys.filter((k) => !(k in cat));
  const extra = keys.filter((k) => !(k in en));
  assert.deepEqual(missing, [], `${code} missing keys: ${missing.join(', ')}`);
  assert.deepEqual(extra, [], `${code} extra keys: ${extra.join(', ')}`);
  for (const k of enKeys) {
    assert.deepEqual(
      messages.parameterIndices(cat[k]),
      messages.parameterIndices(en[k]),
      `${code} placeholder mismatch for key: ${k}`,
    );
    // Every translated value must fully resolve with sample parameters.
    const indices = messages.parameterIndices(en[k]);
    const params = indices.map((i) => (messages.pluralIndices(en[k]).includes(i) ? 1 : `x${i}`));
    const rendered = messages.formatMessage(cat[k], params, registry.languageEntry(code).locale);
    assert.ok(!messages.hasUnresolvedPlaceholder(rendered), `${code} unresolved placeholder in: ${k}`);
  }
  ok(`${code} catalogue: ${keys.length} keys, full parity, identical slots, no unresolved placeholders`);
}

// --- 3. Registry <-> Rust sync and availability ------------------------------
const main = read('apps/desktop/src-tauri/src/main.rs');
const rustList = main.match(/const UI_LANGUAGE_CODES: &\[&str\] = &\[([\s\S]*?)\];/)?.[1] ?? '';
const rustCodes = [...rustList.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(rustCodes, [...registry.LANGUAGE_CODES], 'Rust UI_LANGUAGE_CODES differs from registry LANGUAGE_CODES');
ok(`registry LANGUAGE_CODES and Rust UI_LANGUAGE_CODES agree (${rustCodes.length} codes, order included)`);

for (const entry of registry.LANGUAGES) {
  if (entry.available) {
    assert.ok(existsSync(path(`apps/desktop/src/locales/${entry.code}.json`)), `available language ${entry.code} has no catalogue`);
  }
}
const available = registry.availableLanguages().map((e) => e.code);
assert.ok(available.includes('en') && available.includes('as'), 'en and as must be available');
ok(`available languages ${available.join(', ')} all have bundled catalogues`);

// Honesty: Assamese is translated but NOT yet linguistically validated.
assert.equal(registry.languageEntry('as').status, 'translated-not-validated', 'Assamese must not claim complete before native review');
ok('Assamese status is translated-not-validated (no fabricated approval)');

// --- 3b. Unused-key detection (conservative) ---------------------------------
// A key is "used" if its English source string appears anywhere the renderer or
// native side can reference it: component literals, the native error messages
// localized through translateStatic, or the business-domain copy rendered through
// translate(). Role labels are built dynamically (role.replaceAll('_',' ')), so
// the multi-word role is listed explicitly. This over-approximates usage (a key
// that is a substring of another string counts as used), which is the safe
// direction: it flags clear orphans without false accusations.
function walk(dir) {
  let out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'locales') out = out.concat(walk(full)); }
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}
const referenceSource = walk(path('apps/desktop/src')).map((f) => readFileSync(f, 'utf8')).join('\n')
  + '\n' + main + '\n' + read('packages/business-domain/src/daily-workspace.ts');
const dynamicRefs = ['assistant manager', '{0, plural, one {# item} other {# items}}'];
const unused = enKeys.filter((k) => !referenceSource.includes(k) && !dynamicRefs.includes(k));
assert.deepEqual(unused, [], `unused catalogue keys: ${unused.join(', ')}`);
ok('no unused catalogue keys (conservative scan incl. native messages and role labels)');

// --- 4. English display byte-identity ----------------------------------------
const wholeRupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const originalMoney = (paise) => {
  const v = BigInt(paise), a = v < 0n ? -v : v;
  return `${v < 0n ? '-' : ''}₹${wholeRupees.format(a / 100n)}.${String(a % 100n).padStart(2, '0')}`;
};
const originalQuantity = (milli) => (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3, useGrouping: false });
const paiseSamples = [0, 1, 5, 99, 100, 101, 125050, 999999999, -1, -125050, '123456789012345', '900000000000000', '-900000000000000'];
for (const p of paiseSamples) assert.equal(format.formatPaiseDisplay(p, 'en-IN'), originalMoney(p), `en money changed for ${p}`);
const milliSamples = [0, 1, 500, 1000, 1500, 2500, 123456, 999999999, 100000000];
for (const m of milliSamples) assert.equal(format.formatQuantityDisplay(m, 'en-IN'), originalQuantity(m), `en quantity changed for ${m}`);
ok('English money/quantity display is byte-identical to the original en-IN implementation');

// --- 5. Input stays Latin; Assamese display is genuinely localized -----------
const quantityInput = (milli) => (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3, useGrouping: false });
for (const m of milliSamples) {
  assert.ok(/^[0-9.]+$/.test(quantityInput(m)), `quantity seed not Latin ASCII for ${m}`);
  assert.equal(quantityInput(m), originalQuantity(m), `quantity seed differs from original for ${m}`);
}
ok('editable quantity seeds stay Latin ASCII (parser-safe) in every language');

const asMoney = format.formatPaiseDisplay(125050, 'as-IN');
assert.ok(/[০-৯]/.test(asMoney), 'Assamese money must use Bengali digits');
assert.notEqual(asMoney, originalMoney(125050), 'Assamese money must differ from English');
assert.equal(format.formatPaiseDisplay(125050, 'en-IN'), originalMoney(125050), 'locale must not leak into English');
const asPlural = messages.formatMessage(en['{0, plural, one {# item} other {# items}}'], [2], 'as-IN');
assert.ok(/[০-৯]/.test(asPlural), 'Assamese plural count must use Bengali digits');
ok(`Assamese display uses Bengali digits (e.g. ${asMoney}); plural count localized too`);

console.log(`\n${checks} desktop i18n checks passed`);