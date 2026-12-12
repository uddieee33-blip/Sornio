#!/usr/bin/env node
/**
 * R28.5 readability floor for the desktop interface.
 *
 * The founder's review said information was difficult to read. The legacy
 * stylesheet carried 9–11px chrome labels that a cashier had to lean in to
 * read. This contract keeps the working floor explicit:
 *
 *   - no interface text below 11px (micro-chrome only), and
 *   - the secondary/content token is at least 12px.
 *
 * It is a static guard on the stylesheets; the rendered audit
 * (apps/desktop/audit-rendered.mjs) measures the computed result in a browser.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const theme = read('apps/desktop/src/theme.css');
const quiet = read('apps/desktop/src/quiet-precision.css');

const token = name => {
  const match = theme.match(new RegExp(`--${name}:\\s*([0-9.]+)px`));
  assert.ok(match, `--${name} must be declared in theme.css`);
  return Number(match[1]);
};

assert.ok(token('text-3xs') >= 11, 'the micro-type token must be at least 11px');
assert.ok(token('text-2xs') >= 12, 'the secondary-type token must be at least 12px');
assert.match(quiet, /readability floor/, 'quiet-precision.css must carry the R28.5 floor block');

const cssDir = 'apps/desktop/src';
let declarations = 0;
const offenders = [];
for (const file of readdirSync(cssDir).filter(name => name.endsWith('.css'))) {
  const css = read(`${cssDir}/${file}`);
  for (const match of css.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    declarations += 1;
    const size = Number(match[1]);
    if (size < 11) offenders.push(`${file}: ${size}px`);
  }
}
assert.deepEqual(offenders, [], `interface text below the 11px floor: ${offenders.join(', ')}`);

console.log(`Type floor passed: ${declarations} font-size declarations across the desktop styles are at least 11px.`);
