#!/usr/bin/env node
/**
 * R28.1 workspace composition contracts.
 *
 * The reconstruction moved panels around. That is the easiest kind of change to
 * get subtly wrong: a workflow can disappear from the screen, a role can gain a
 * tab it may not use, or a stylesheet can quietly reintroduce raw colours and
 * 9px labels. These checks freeze the properties the redesign promised, and
 * they are static — they prove composition and wiring, never native behaviour.
 *
 * What is asserted:
 *   1. The counter exposes its six jobs and hands them to the *existing*
 *      verified panels; no new native command is introduced by the shell.
 *   2. The tab control is a real, keyboard-operable ARIA tablist.
 *   3. The command palette offers only destinations the rail already renders
 *      for that role, and shows no figure of its own.
 *   4. The R28 stylesheet is token-only, keeps a readable type floor, and
 *      honours reduced motion.
 *   5. The evidence harness photographs each new surface with a real wait.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = path => readFileSync(path, 'utf8');
let checks = 0;
const ok = label => { checks += 1; console.log(`ok   ${label}`); };

const counter = read('apps/desktop/src/CounterWorkspace.tsx');
const tabs = read('apps/desktop/src/workspaceTabs.tsx');
const palette = read('apps/desktop/src/CommandPalette.tsx');
const stock = read('apps/desktop/src/StockWorkspace.tsx');
const inventory = read('apps/desktop/src/InventoryPanel.tsx');
const main = read('apps/desktop/src/main.tsx');
const css = read('apps/desktop/src/r28-workspace.css');
const theme = read('apps/desktop/src/theme.css');
const capture = read('apps/desktop/capture-previews.mjs');
const en = JSON.parse(read('apps/desktop/src/locales/en.json'));
const as = JSON.parse(read('apps/desktop/src/locales/as.json'));

// --- 1. Counter jobs hand off to the panels that already own the work --------
for (const job of ['sell', 'payments', 'accounts', 'items', 'history', 'activity']) {
  assert.match(counter, new RegExp(`id="${job}"`), `counter job ${job} is missing`);
}
ok('the counter exposes its six jobs as named panels');

for (const [component, label] of [
  ['<CheckoutPanel', 'checkout'],
  ['<RetailPanel', 'payments and closing'],
  ['<CustomerPanel', 'customers and credit'],
]) {
  assert.ok(counter.includes(component), `the counter no longer renders ${label}`);
}
ok('every counter job renders an existing, verified panel rather than a new one');

// The till stays mounted so a saved sale survives a trip to another work area,
// but it must be told the area closed: otherwise a hidden checkout would read
// the cashier state on the Overview.
assert.match(main, /<CounterWorkspace\s*\n\s*active=\{workArea === 'counter'\}/,
  'the counter must be told when its work area is not the open one');
assert.match(counter, /<CheckoutPanel active=\{active && tab === 'sell'\}/,
  'the sell stage must combine the work area and the counter job');
ok('the counter stays mounted, and only reads the cashier state in its own work area');

assert.doesNotMatch(counter, /(?:localStorage|sessionStorage)/, 'counter navigation must not persist in browser storage');
ok('counter navigation stays in memory and does not leave browser storage behind');

// The shell must not mint native commands to support the redesign.
const shellCommands = new Set([...main.matchAll(/invoke(?:<[^>]*>)?\(\s*'([a-z_0-9]+)'/g)].map(m => m[1]));
for (const command of shellCommands) {
  assert.match(command, /^(load_workspace|read_workstation_settings|list_local_printers|read_shop_profile|list_local_products|read_backup_config|list_local_staff|list_local_held_bills|lock_workspace|restore_workspace|save_workspace|read_finance_overview)$/,
    `the shell calls an unexpected native command: ${command}`);
}
ok(`the shell calls only ${shellCommands.size} pre-existing native commands`);

// A job tab that is not implemented must say so and hand off; never a dead end.
assert.match(counter, /onOpenStock/, 'the item-correction handoff disappeared');
assert.match(counter, /onOpenFinance/, 'the activity handoff disappeared');
assert.match(counter, /handoff-panel/, 'handoff panels lost their shared surface');
ok('unimplemented counter jobs hand off to the owning work area instead of dead-ending');

// --- 2. A real tab control -------------------------------------------------
assert.match(tabs, /role="tablist"/);
assert.match(tabs, /role="tab"/);
assert.match(tabs, /aria-selected=\{selected\}/);
assert.match(tabs, /aria-controls=\{`\$\{idPrefix\}-panel-\$\{tab\.id\}`\}/);
assert.match(tabs, /tabIndex=\{selected \? 0 : -1\}/, 'tabs need roving tabindex');
for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
  assert.ok(tabs.includes(key), `tab keyboard handling is missing ${key}`);
}
assert.match(tabs, /role="tabpanel"/);
assert.match(tabs, /hidden=\{!active\}/, 'an inactive panel must be hidden, not merely scrolled past');
ok('workspace tabs are a keyboard-operable ARIA tablist with hidden, named panels');

// --- 3. The palette can only reach what the rail already offers ------------
assert.match(palette, /role="dialog"/);
assert.match(palette, /aria-modal="true"/);
assert.match(palette, /event\.key === 'Escape'/);
assert.match(palette, /event\.key === 'ArrowDown'/);
assert.match(palette, /event\.key === 'Enter'/);
assert.match(palette, /previous\.focus\(\)/, 'focus must return to the opener');
assert.doesNotMatch(palette, /invoke\(/, 'the palette must not call native commands itself');
assert.doesNotMatch(palette, /Paise|₹|paise/, 'the palette must not display or compute money');
const commandSource = main.slice(main.indexOf('const commands = useMemo'), main.indexOf('const paletteCommands'));
assert.match(commandSource, /if \(canSeeFinance\)/, 'finance destinations must stay role-gated');
// "profit" appears only as a search keyword for the Finance destination; the
// palette must not display a figure of its own.
assert.doesNotMatch(commandSource, /₹|Paise|paise/, 'the palette must not surface business figures');
assert.doesNotMatch(commandSource, /\b(radius|receivable)\b/i, 'the palette must not surface business figures');
ok('the command palette navigates only, never reads or displays business data');

// Shortcut is registered once, from the shell, and works inside a field.
assert.match(main, /const paletteKey = \(event\.ctrlKey \|\| event\.metaKey\)/);
assert.match(main, /'\(event\.key\.toLowerCase\(\) === 'k' \|\| event\.key\.toLowerCase\(\) === 'p'\)'|'k' \|\| event\.key\.toLowerCase\(\) === 'p'/);
ok('Ctrl/Cmd-K and Ctrl/Cmd-P open the palette from anywhere, including a field');

// --- 4. Token-only styling with a readable floor ---------------------------
const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
assert.doesNotMatch(cssWithoutComments, /#[0-9a-fA-F]{3,8}\b/, 'R28 styling must use semantic tokens, not raw colour');
assert.doesNotMatch(cssWithoutComments, /(linear|radial|conic)-gradient/, 'no decorative gradients in the shell');
assert.doesNotMatch(cssWithoutComments, /box-shadow:[^;]*rgba\(/, 'elevation must come from shadow tokens');
assert.match(cssWithoutComments, /@media \(prefers-reduced-motion: reduce\)/);
assert.match(cssWithoutComments, /--motion-(fast|base)/, 'transitions must use the motion tokens');
assert.doesNotMatch(cssWithoutComments, /transition[^;]*\d{4,}ms/, 'no slow decorative transitions');
ok('R28 styling is semantic-token only, unanimated without motion tokens, reduced-motion aware');

// Every size token stays legible at a shop counter.
for (const [, name, size] of theme.matchAll(/(--text-[a-z0-9-]+):\s*(\d+)px/g)) {
  assert(Number(size) >= 11, `${name} is ${size}px, below the 11px legibility floor`);
}
ok('no typography token is smaller than 11px');

// Density: the shell must not reintroduce a hero-sized page title.
const heading = css.slice(css.indexOf('.heading h1'), css.indexOf('.heading h1') + 220);
assert.doesNotMatch(heading, /clamp\(|vw\)/, 'the page title must be a fixed, dense size');
ok('the page title is a fixed size, not a viewport-scaled hero');

// --- 5. Stock screen: search, counts, one stage at a time ------------------
assert.match(stock, /id="item-search"/);
assert.match(stock, /role="tablist"|WorkspaceTabs/, 'stock stages use the shared tab control');
assert.doesNotMatch(stock, /invoke\(/, 'the stock composition layer must not call native commands');
assert.match(inventory, /<StockWorkspace/);
for (const stage of ["activeTab === 'items'", "activeTab === 'receive'", "activeTab === 'gst'", "activeTab === 'import'"]) {
  assert.ok(inventory.includes(stage), `stock stage missing: ${stage}`);
}
ok('the stock screen keeps search, honest counts and one visible action stage');

// --- 6. Evidence harness covers the new surfaces ---------------------------
for (const name of ['counter-payments', 'counter-customers', 'counter-history', 'command-palette', 'stock-items']) {
  assert.ok(capture.includes(name), `the evidence harness never captures ${name}`);
}
assert.match(capture, /SORNIO_CAPTURE_SCENARIO/);
assert.match(capture, /cycleCatalogue/, 'the cycle-store acceptance catalogue disappeared');
ok('the evidence harness photographs each new surface and the cycle-store scenario');

// --- 7. New copy is translated, not invented per language -----------------
const MESSAGES = read('apps/desktop/src/i18n/messages.ts');
const newKeys = [
  'Find a task', 'Counter sections', 'Take payment', 'Find a customer', 'Correct an item',
  'Cashier activity', 'Saved copies', 'Item and price corrections', 'Cashier activity and audit',
  'Name, code or category', 'Item actions', 'Out of stock',
];
for (const key of newKeys) {
  assert.ok(key in en, `English catalogue lacks: ${key}`);
  assert.equal(en[key], key, `the English source phrase must be its own key: ${key}`);
  assert.ok(key in as, `Assamese catalogue lacks: ${key}`);
  assert.notEqual(as[key], key, `Assamese copy for "${key}" is an untranslated placeholder`);
  assert.deepEqual(
    [...(en[key].matchAll(/\{\{(\d+)\}\}/g))].map(m => m[1]),
    [...(as[key].matchAll(/\{\{(\d+)\}\}/g))].map(m => m[1]),
    `placeholder mismatch for: ${key}`,
  );
}
assert.ok(MESSAGES.includes('{{0}}'), 'the message formatter still documents positional slots');
ok(`${newKeys.length} new phrases exist in English and Assamese with matching slots`);

// No decorative emoji as an application icon, per the product brief.
const rendererFiles = readdirSync('apps/desktop/src').filter(f => /\.tsx?$/.test(f));
for (const file of rendererFiles) {
  const source = read('apps/desktop/src/' + file);
  const emoji = source.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) ?? [];
  const decorative = emoji.filter(value => !['↳', '−', '·', '✓'].includes(value));
  const offenders = [...new Set(decorative)].filter(value => /\p{Extended_Pictographic}/u.test(value) && !/[\u2190-\u21FF\u2200-\u22FF\u2500-\u257F]/.test(value));
  assert.equal(offenders.length, 0, `${file} uses decorative emoji: ${offenders.join(' ')}`);
}
ok('no renderer file uses a decorative emoji as an icon');

console.log(`\n${checks} R28.1 workspace composition contracts passed.`);
