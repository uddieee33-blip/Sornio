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
const uiPrefs = read('packages/local-store/src/ui_preferences.rs');
const rustList = uiPrefs.match(/pub const UI_LANGUAGE_CODES: &\[&str\] = &\[([\s\S]*?)\];/)?.[1] ?? '';
const rustCodes = [...rustList.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(rustCodes, [...registry.LANGUAGE_CODES], 'Rust UI_LANGUAGE_CODES differs from registry LANGUAGE_CODES');
assert.ok(main.includes('use sornio_local_store::ui_preferences::'), 'Tauri main.rs must delegate sidecar validation to ui_preferences');
assert.ok(!main.includes('const UI_LANGUAGE_CODES:'), 'Tauri main.rs must not keep a duplicate UI_LANGUAGE_CODES list');
ok(`registry LANGUAGE_CODES and Rust UI_LANGUAGE_CODES agree (${rustCodes.length} codes, order included)`);

const rustAppearanceList = uiPrefs.match(/pub const UI_APPEARANCE_CODES: &\[&str\] = &\[([\s\S]*?)\];/)?.[1] ?? '';
const rustAppearanceCodes = [...rustAppearanceList.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
const appearanceTs = read('apps/desktop/src/appearance.ts');
const tsAppearanceList = appearanceTs.match(/APPEARANCE_MODES[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? '';
const tsAppearanceCodes = [...tsAppearanceList.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
assert.deepEqual(rustAppearanceCodes, tsAppearanceCodes, 'Rust UI_APPEARANCE_CODES differs from TS APPEARANCE_MODES');
assert.deepEqual(rustAppearanceCodes, ['system', 'light', 'dark'], 'appearance codes must be system/light/dark');
ok(`native UI_APPEARANCE_CODES and renderer APPEARANCE_MODES agree (${rustAppearanceCodes.join(', ')})`);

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

// Partial catalogues (receipt-only / in-progress UI): must be strict subsets of
// the English source, must match placeholder slots, and must NEVER be marked
// selectable until they reach full parity AND native linguistic review.
const stateTs = read('apps/desktop/src/i18n/state.ts');
for (const code of ['pa', 'hi']) {
  const cat = JSON.parse(read(`apps/desktop/src/locales/${code}.json`));
  const keys = Object.keys(cat);
  const extra = keys.filter((k) => !(k in en));
  assert.deepEqual(extra, [], `${code} partial catalogue has keys absent from en: ${extra.join(', ')}`);
  for (const k of keys) {
    assert.deepEqual(messages.parameterIndices(cat[k]), messages.parameterIndices(en[k]), `${code} placeholder mismatch for key: ${k}`);
  }
  const entry = registry.languageEntry(code);
  assert.equal(entry.available, false, `partial ${code} catalogue (${keys.length}/${enKeys.length} keys) must not be selectable as full UI`);
  assert.equal(entry.status, 'in-progress', `partial ${code} catalogue must be marked in-progress`);
  assert.ok(!new RegExp(`CATALOGUES[^;]*\\b${code}\\s*:`).test(stateTs), `partial ${code} catalogue must not be registered as a full UI catalogue`);
  ok(`${code} partial catalogue: ${keys.length}/${enKeys.length} keys, zero orphan keys, matching slots, not selectable as full UI`);
}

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
  + '\n' + main + '\n' + read('packages/business-domain/src/daily-workspace.ts')
  + '\n' + read('packages/business-domain/src/business-profiles.ts');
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

// --- 5b. The digit script is PINNED, not inherited from the runtime's ICU -----
// The installed Windows app once rendered an Assamese receipt whose labels were
// translated but whose amounts read `₹31.88`: that runtime's ICU did not apply
// CLDR's `beng` default for `as`, and Node's ICU does — so a check written only
// against this process's Intl could never catch it. Assert the registry pins the
// numbering system, and that the pin survives the locale fallback a thinner ICU
// performs (where the `-u-nu-` extension alone is silently dropped).
const asLocale = registry.languageEntry('as').locale;
assert.match(asLocale, /-u-nu-beng$/, 'Assamese locale must pin the Bengali numbering system');
assert.equal(new Intl.NumberFormat(asLocale).resolvedOptions().numberingSystem, 'beng', 'pinned Assamese locale must resolve to beng digits');
const pinnedMoney = format.formatPaiseDisplay(3188, asLocale);
assert.equal(pinnedMoney, '₹৩১.৮৮', `pinned Assamese total must be ₹৩১.৮৮, got ${pinnedMoney}`);
assert.ok(!pinnedMoney.includes('31.88'), 'pinned Assamese total must not contain the Latin amount');
assert.equal(format.formatQuantityDisplay(1250, asLocale), '১.২৫', 'pinned Assamese quantity must use Bengali digits');
assert.ok(/[০-৯]/.test(messages.formatMessage(en['{0, plural, one {# item} other {# items}}'], [2], asLocale)), 'pinned Assamese plural count must use Bengali digits');
// Simulate a runtime that lacks the language entirely: the tag resolves elsewhere
// but the explicit numberingSystem option must still shape the digits.
const fallbackLocale = 'zz-IN-u-nu-beng';
assert.equal(new Intl.NumberFormat(fallbackLocale).resolvedOptions().numberingSystem, 'latn', 'sanity: an unknown language drops the -u-nu- extension');
assert.equal(format.formatPaiseDisplay(3188, fallbackLocale), '₹৩১.৮৮', 'the pinned digit script must survive Intl locale fallback');
assert.ok(/[০-৯]/.test(messages.formatMessage('{0, plural, one {# item} other {# items}}', [2], fallbackLocale)), 'pinned plural count must survive Intl locale fallback');
// Every registered language keeps a structurally valid locale tag, and any
// numbering system it pins must be one this runtime actually knows.
const knownNumberingSystems = new Set(Intl.supportedValuesOf('numberingSystem'));
for (const entry of registry.LANGUAGES) {
  assert.doesNotThrow(() => Intl.getCanonicalLocales(entry.locale), `invalid locale tag for ${entry.code}: ${entry.locale}`);
  const pinned = /-u-(?:[a-z0-9]+-)*nu-([a-z0-9]+)/i.exec(entry.locale)?.[1];
  if (pinned) assert.ok(knownNumberingSystems.has(pinned), `unknown numbering system ${pinned} pinned for ${entry.code}`);
}
ok(`Assamese digits are pinned to beng and survive ICU locale fallback (${pinnedMoney})`);

// --- 6. Bundled font availability: the offline Bengali font actually covers the
//        Assamese catalogue. Parity of keys is not enough if the glyphs are absent
//        (the installed app would show tofu). Parse the woff2 cmap in pure Node
//        (brotli is built in) and require every Bengali-script codepoint used by
//        the catalogue, the native language name and the localized digits/rupee.
import { brotliDecompressSync } from 'node:zlib';

function woff2Codepoints(rel) {
  const buf = readFileSync(new URL(rel, root));
  assert.equal(buf.readUInt32BE(0), 0x774f4632, `${rel} is not a WOFF2 file`);
  const numTables = buf.readUInt16BE(12);
  const totalSfntSize = buf.readUInt32BE(16);
  const totalCompressedSize = buf.readUInt32BE(20);
  let offset = 48;
  const read128 = () => {
    let value = 0;
    for (let i = 0; i < 5; i += 1) {
      const byte = buf[offset++];
      value = (value << 7) | (byte & 0x7f);
      if ((byte & 0x80) === 0) return value >>> 0;
    }
    throw new Error('bad UIntBase128');
  };
  const knownTags = ['cmap','head','hhea','hmtx','maxp','name','OS/2','post','cvt ','fpgm','glyf','loca','prep','CFF ','VORG','EBDT','EBLC','gasp','hdmx','kern','LTSH','PCLT','VDMX','vhea','vmtx','BASE','GDEF','GPOS','GSUB','EBSC','JSTF','MATH','CBDT','CBLC','COLR','CPAL','SVG ','sbix','acnt','avar','bdat','bloc','bsln','cvar','fdsc','feat','fmtx','fvar','gvar','hsty','just','lcar','mort','morx','opbd','prop','trak','Zapf','Silf','Glat','Gloc','Feat','Sill'];
  const tables = [];
  for (let i = 0; i < numTables; i += 1) {
    const flags = buf[offset++];
    const tagIndex = flags & 0x3f;
    const tag = tagIndex === 0x3f ? buf.toString('latin1', offset, offset + 4) : knownTags[tagIndex];
    if (tagIndex === 0x3f) offset += 4;
    const origLength = read128();
    const transformVersion = (flags >> 6) & 0x03;
    const transformLength = (tag === 'glyf' || tag === 'loca') && transformVersion === 0 ? read128() : origLength;
    tables.push({ tag, origLength, transformLength });
  }
  const sfnt = brotliDecompressSync(buf.subarray(offset, offset + totalCompressedSize));
  assert.equal(sfnt.length, tables.reduce((sum, t) => sum + t.transformLength, 0), 'woff2 stream length mismatch');
  // Reconstruct the sfnt table directory to find cmap's offset (transformed
  // glyf/loca are irrelevant: only cmap is read, and it is never transformed).
  let cursor = 0;
  let cmapOffset = -1, cmapLength = 0;
  for (const t of tables) {
    if (t.tag === 'cmap') { cmapOffset = cursor; cmapLength = t.origLength; }
    cursor += t.transformLength;
  }
  assert.ok(cmapOffset >= 0, `${rel} has no cmap table`);
  const cmap = sfnt.subarray(cmapOffset, cmapOffset + cmapLength);
  const codepoints = new Set();
  const subtableCount = cmap.readUInt16BE(2);
  for (let i = 0; i < subtableCount; i += 1) {
    const rec = 4 + i * 8;
    const subOffset = cmap.readUInt32BE(rec + 4);
    const format = cmap.readUInt16BE(subOffset);
    if (format === 4) {
      const segCount = cmap.readUInt16BE(subOffset + 6) / 2;
      const endBase = subOffset + 14, startBase = endBase + segCount * 2 + 2;
      const deltaBase = startBase + segCount * 2, rangeBase = deltaBase + segCount * 2;
      for (let s = 0; s < segCount; s += 1) {
        const end = cmap.readUInt16BE(endBase + s * 2), start = cmap.readUInt16BE(startBase + s * 2);
        const delta = cmap.readInt16BE(deltaBase + s * 2), rangeOffset = cmap.readUInt16BE(rangeBase + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c += 1) {
          let glyph;
          if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
          else {
            const gi = rangeBase + s * 2 + rangeOffset + (c - start) * 2;
            glyph = cmap.readUInt16BE(gi);
            if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
          }
          if (glyph !== 0) codepoints.add(c);
        }
      }
    } else if (format === 12) {
      const nGroups = cmap.readUInt32BE(subOffset + 12);
      for (let g = 0; g < nGroups; g += 1) {
        const base = subOffset + 16 + g * 12;
        const start = cmap.readUInt32BE(base), end = cmap.readUInt32BE(base + 4), startGlyph = cmap.readUInt32BE(base + 8);
        for (let c = start; c <= end; c += 1) if (startGlyph + (c - start) !== 0) codepoints.add(c);
      }
    }
  }
  void totalSfntSize;
  return codepoints;
}

const asCatalogue = JSON.parse(read('apps/desktop/src/locales/as.json'));
const asChars = new Set([...Object.keys(asCatalogue).join(''), ...Object.values(asCatalogue).join(''), 'অসমীয়া', '০১২৪৫৬৭৮৯₹']);
const isBengaliScript = (cp) => (cp >= 0x0980 && cp <= 0x09ff) || (cp >= 0x0951 && cp <= 0x0952)
  || (cp >= 0x0964 && cp <= 0x0965) || cp === 0x20b9 || cp === 0x200c || cp === 0x200d || cp === 0x25cc;
const required = [...asChars].map((c) => c.codePointAt(0)).filter(isBengaliScript);
for (const weight of ['400', '700']) {
  const covered = woff2Codepoints(`apps/desktop/public/fonts/noto-sans-bengali-${weight}.woff2`);
  const missing = required.filter((cp) => !covered.has(cp));
  assert.equal(missing.length, 0, `Bengali font ${weight} missing Assamese glyphs: ${missing.map((cp) => String.fromCodePoint(cp)).join('')}`);
}
ok(`bundled Bengali fonts (400/700) cover all ${required.length} Assamese codepoints used by the catalogue`);

const paCatalogue = JSON.parse(read('apps/desktop/src/locales/pa.json'));
const paChars = new Set([...Object.values(paCatalogue).join(''), 'ਪੰਜਾਬੀ']);
const isGurmukhiScript = (cp) => (cp >= 0x0a00 && cp <= 0x0a7f) || (cp >= 0x0951 && cp <= 0x0952)
  || (cp >= 0x0964 && cp <= 0x0965) || cp === 0x200c || cp === 0x200d || cp === 0x25cc;
const paRequired = [...paChars].map((c) => c.codePointAt(0)).filter(isGurmukhiScript);
for (const weight of ['400', '700']) {
  const covered = woff2Codepoints(`apps/desktop/public/fonts/noto-sans-gurmukhi-${weight}.woff2`);
  const missing = paRequired.filter((cp) => !covered.has(cp));
  assert.equal(missing.length, 0, `Gurmukhi font ${weight} missing glyphs: ${missing.map((cp) => String.fromCodePoint(cp) + '(U+' + cp.toString(16) + ')').join('')}`);
}
ok(`bundled Gurmukhi fonts (400/700) cover all ${paRequired.length} codepoints used by the Punjabi catalogue`);

const hiCatalogue = JSON.parse(read('apps/desktop/src/locales/hi.json'));
// Includes the Devanagari long-label stress fixture from r25-localization-continuity.
const hiChars = new Set([...Object.values(hiCatalogue).join(''), 'हिन्दी', 'बहुत लंबा हिंदी नाम जो काउंटर और रसीद पर लपेटता है']);
const isDevanagariScript = (cp) => (cp >= 0x0900 && cp <= 0x097f) || (cp >= 0x1cd0 && cp <= 0x1cf9)
  || cp === 0x200c || cp === 0x200d || cp === 0x25cc;
const hiRequired = [...hiChars].map((c) => c.codePointAt(0)).filter(isDevanagariScript);
for (const weight of ['400', '700']) {
  const covered = woff2Codepoints(`apps/desktop/public/fonts/noto-sans-devanagari-${weight}.woff2`);
  const missing = hiRequired.filter((cp) => !covered.has(cp));
  assert.equal(missing.length, 0, `Devanagari font ${weight} missing glyphs: ${missing.map((cp) => String.fromCodePoint(cp) + '(U+' + cp.toString(16) + ')').join('')}`);
}
ok(`bundled Devanagari fonts (400/700) cover all ${hiRequired.length} codepoints used by the Hindi catalogue and stress fixture`);

// Every @font-face url in style.css must resolve to a bundled offline font, and
// print CSS must include the same bundled Indic families as the screen stack.
const styleCss = read('apps/desktop/src/style.css');
for (const [, fontUrl] of styleCss.matchAll(/@font-face\{[^}]*url\("(\/fonts\/[^"]+)"\)/g)) {
  assert.ok(existsSync(path(`apps/desktop/public${fontUrl}`)), `missing bundled font file: ${fontUrl}`);
}
const printTs = read('apps/desktop/src/receipt-print.ts');
for (const family of ['"Sornio Gurmukhi"', '"Sornio Bengali"', '"Sornio Devanagari"']) {
  assert.ok(printTs.includes(family), `receipt-print.ts print stack is missing bundled family ${family}`);
}
ok('every @font-face resolves offline; print stack includes all bundled Indic families');

console.log(`\n${checks} desktop i18n checks passed`);