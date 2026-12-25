#!/usr/bin/env node
/**
 * Verify the Obsidian Precision appearance tokens (apps/desktop/src/theme.css).
 *
 * A theme ships broken silently: a grey-on-grey control builds cleanly and is
 * only found when someone squints at a screen. This script reads the semantic
 * token sets (light, dark-for-system, dark-explicit) straight from theme.css,
 * resolves every var() chain, and measures the WCAG contrast of the pairs the
 * interface actually renders:
 *
 *   1. Body and small text on canvas / surface / raised / subtle  — 4.5:1.
 *   2. Secondary and muted text on the same surfaces              — 4.5:1
 *      ("muted" is a tone, not a licence to be unreadable).
 *   3. Accent text on its surfaces, and the label on a filled
 *      accent button                                            — 4.5:1.
 *   4. Status text on its status background (success, warning,
 *      error, info) in both modes                              — 4.5:1.
 *   5. Focus ring and borders against the surfaces they sit on
 *      (3:1 focus indicator, 1.25:1 minimum hairline).
 *
 * The two dark token sets must resolve identically so the explicit Dark choice
 * can never drift from the system-dark appearance.
 *
 * Static analysis only: it proves the palette math, never the rendered app.
 *
 * Run: node scripts/verify-appearance.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('apps/desktop/src/theme.css', 'utf8');

function blockAfter(source, marker) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, `theme.css is missing the block after: ${marker}`);
  const open = source.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced block after: ${marker}`);
}

function tokens(block) {
  const map = new Map();
  for (const [, name, value] of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(name, value.trim());
  }
  return map;
}

const light = tokens(blockAfter(css, ':root {'));
const darkSystemOverrides = tokens(blockAfter(css, ":root:not([data-appearance='light']) {"));
const darkExplicitOverrides = tokens(blockAfter(css, ":root[data-appearance='dark'] {"));
assert.ok(light.size > 40 && darkSystemOverrides.size > 30 && darkExplicitOverrides.size > 30, 'token blocks look truncated');
// Dark blocks only override the tokens that change; everything else is
// inherited from :root, exactly as CSS custom-property inheritance does it.
const darkSystem = new Map([...light, ...darkSystemOverrides]);
const darkExplicit = new Map([...light, ...darkExplicitOverrides]);

function resolve(map, name, seen = new Set()) {
  assert.ok(!seen.has(name), `circular token reference: ${name}`);
  seen.add(name);
  const raw = map.get(name);
  assert.ok(raw !== undefined, `token not defined in this mode: ${name}`);
  const match = /^var\((--[a-z0-9-]+)\)$/.exec(raw);
  return match ? resolve(map, match[1], seen) : raw;
}

function rgb(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  assert.ok(hex, `token is not a plain hex colour: ${value}`);
  const n = parseInt(hex[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(value) {
  const [r, g, b] = rgb(value).map(channel => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

let checks = 0;
const failures = [];
function pair(mode, map, foreground, background, min, why) {
  const ratio = contrast(resolve(map, foreground), resolve(map, background));
  checks += 1;
  const label = `${mode} ${foreground} on ${background}: ${ratio.toFixed(2)}:1 (min ${min}) — ${why}`;
  if (ratio + 1e-9 < min) failures.push(label);
  else console.log(`ok   ${label}`);
}

for (const [modeName, map] of [['light', light], ['dark', darkSystem], ['dark-explicit', darkExplicit]]) {
  for (const surface of ['--canvas', '--surface', '--surface-raised', '--surface-subtle']) {
    pair(modeName, map, '--text-primary', surface, 4.5, 'body text');
    pair(modeName, map, '--text-secondary', surface, 4.5, 'secondary text');
    pair(modeName, map, '--text-muted', surface, 4.5, 'muted text');
    pair(modeName, map, '--accent-text', surface, 4.5, 'accent text');
  }
  pair(modeName, map, '--text-on-accent', '--accent', 4.5, 'filled accent button label');
  pair(modeName, map, '--status-success-text', '--status-success-bg', 4.5, 'success status');
  pair(modeName, map, '--status-warning-text', '--status-warning-bg', 4.5, 'warning status');
  pair(modeName, map, '--status-error-text', '--status-error-bg', 4.5, 'error status');
  pair(modeName, map, '--status-info-text', '--status-info-bg', 4.5, 'info status');
  pair(modeName, map, '--focus-ring', '--canvas', 3, 'focus indicator on canvas');
  pair(modeName, map, '--focus-ring', '--surface', 3, 'focus indicator on surface');
  pair(modeName, map, '--border', '--surface', 1.25, 'hairline on surface');
  pair(modeName, map, '--accent-soft-text', '--accent-soft', 4.5, 'selected navigation');
}

for (const name of darkSystemOverrides.keys()) {
  if (!darkExplicitOverrides.has(name)) continue;
  assert.equal(
    darkExplicitOverrides.get(name).replace(/\s+/g, ''),
    darkSystemOverrides.get(name).replace(/\s+/g, ''),
    `dark token drift between system and explicit sets: ${name}`,
  );
}
checks += 1;
console.log('ok   explicit Dark tokens match the system-dark set exactly');

if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  console.error(`\n${failures.length} of ${checks} appearance contrast checks failed`);
  process.exit(1);
}
console.log(`\n${checks} appearance contrast checks passed`);
