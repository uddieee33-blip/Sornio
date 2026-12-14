#!/usr/bin/env node
/*
 * Regenerates review/bridge.js from ../mock-review-bridge.cjs.
 *
 * The remote founder review page must exercise the same command surface as the
 * acceptance harness, so the browser bridge is derived from the Node stand-in
 * rather than written twice. Only three things differ, and they are the whole
 * point of the transform:
 *
 *   1. the stdio transport becomes an in-page `invoke`,
 *   2. the shared JSON state file becomes localStorage,
 *   3. node:crypto's SHA-256 becomes an embedded synchronous implementation.
 *
 * Run from apps/desktop:  node review/generate-bridge.mjs
 * The output is synthetic review state only. It is never native evidence.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, '../mock-review-bridge.cjs');
const lines = readFileSync(source, 'utf8').split('\n');

// 1-indexed regions of mock-review-bridge.cjs, verified by generate-bridge's own
// assertions below so a reformat of the source fails loudly instead of silently
// producing a truncated bridge.
// These are located by content, not by a hardcoded line number: any reformat
// of the stand-in shifts the line numbers and silently truncates the browser
// bridge.
const marker = (text, label) => {
  const index = lines.findIndex(line => line.includes(text));
  if (index === -1) throw new Error(`review bridge source marker not found: ${label}`);
  return index + 1; // 1-indexed
};
const BODY_START = marker("const fail = code =>", 'fail helper');
const PERSIST_START = marker('// The acceptance spawns two bridges', 'persist header');
const PERSIST_END = marker('function saveState()', 'saveState');
const TRANSPORT_START = marker('const OPEN_COMMANDS =', 'transport');

const body = lines.slice(BODY_START - 1, PERSIST_START - 1).join('\n');
// saveState() ends at the closing brace of its block: the first line at column
// zero after the function's opening line.
const saveEnd = lines.findIndex((line, index) => index > PERSIST_END - 1 && line === '}');
if (saveEnd === -1) throw new Error('review bridge source marker not found: saveState end');
const tail = lines.slice(saveEnd + 1, TRANSPORT_START - 1).join('\n');

for (const [label, text] of [['body', body], ['tail', tail]]) {
  if (text.length < 1000) throw new Error(`review bridge source region "${label}" looks truncated (${text.length} bytes)`);
}

const sha256 = readFileSync(resolve(here, 'sha256.js'), 'utf8');
const storage = readFileSync(resolve(here, 'storage.js'), 'utf8');
const transport = readFileSync(resolve(here, 'transport.js'), 'utf8');

// The stand-in's remaining environment-specific expressions. Each replacement
// must be total: any leftover `process.` / `require(` in the output is a defect
// this generator's own assertions below will catch.
const tailAdapted = tail
  .replaceAll('process.env.SORNIO_REVIEW_BACKUP_DIR', 'REVIEW_BACKUP_DIR')
  .replaceAll('process.env.MOCK_DEBUG', 'globalThis.__SORNIO_REVIEW_DEBUG__')
  .replace(/crypto\.createHash\('sha256'\)\.update\(([\s\S]*?)\)\.digest\('hex'\)/g, '__reviewSha256Hex($1)')
  .replaceAll('require(\'node:fs\')', 'null');
if (!tailAdapted.includes('__reviewSha256Hex(')) throw new Error('review bridge source region "tail" did not rewrite the digest call');
for (const [pattern, why] of [
  [/\bprocess\./, 'Node process reference'],
  [/\brequire\(/, 'CommonJS require'],
  [/\bcrypto\./, 'Node crypto reference'],
]) {
  if (pattern.test(tailAdapted)) throw new Error(`review bridge source region "tail" still contains a ${why}`);
}

const header = `/*
 * R29 browser review bridge -- GENERATED FILE.
 * Regenerate with: node review/generate-bridge.mjs   (from apps/desktop)
 *
 * The remote founder review page runs the same command handlers as the
 * acceptance harness. Only the transport and the durable store differ from
 * apps/desktop/mock-review-bridge.cjs: this runs inside the page and keeps its
 * synthetic bookkeeping in localStorage.
 *
 * WHAT THIS IS NOT: the native store. It proves nothing about SQLCipher,
 * encryption, native permissions, printers or durability. Every capture taken
 * through it is browser simulation and must be labelled as such.
 */
`;

const out = [
  header,
  sha256.trimStart(),
  '',
  body
    .replace("crypto.createHash('sha256')", '__reviewSha256Hex')
    .replace('process.env.SORNIO_REVIEW_BACKUP_DIR', 'REVIEW_BACKUP_DIR')
    .replaceAll('process.pid', '0'),
  storage.trimStart(),
  tailAdapted,
  transport.trimStart(),
  '',
].join('\n');

const target = resolve(here, 'bridge.js');
writeFileSync(target, out);
console.log(`review/bridge.js written (${out.length} bytes)`);
