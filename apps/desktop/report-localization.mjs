// Catalogue coverage is a diagnostic, not a linguistic or screen-readiness test.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import ts from 'typescript';

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, 'src');
const read = path => readFileSync(join(root, path), 'utf8');
const english = JSON.parse(read('src/locales/en.json'));
const sourceKeys = Object.keys(english);
const registry = read('src/i18n/registry.ts');
const entries = [...registry.matchAll(/\{ code: '([^']+)', englishName: '([^']+)'[^\n]*?status: '([^']+)', available: (true|false)/g)];
const catalogueFiles = new Set(readdirSync(join(src, 'locales')).filter(name => name.endsWith('.json')));
const rows = entries.map(([, code, name, status, available]) => {
  const file = `${code}.json`;
  const catalogue = catalogueFiles.has(file) ? JSON.parse(read(`src/locales/${file}`)) : null;
  const missing = catalogue ? sourceKeys.filter(key => typeof catalogue[key] !== 'string' || !catalogue[key].trim()) : sourceKeys;
  return { code, name, status, selectable: available === 'true', catalogueKeys: catalogue ? Object.keys(catalogue).length : 0, sourceKeys: sourceKeys.length, missingKeys: missing.length, extraKeys: catalogue ? Object.keys(catalogue).filter(key => !(key in english)).length : 0 };
});

// Conservative static indicators, not a complete extraction of visible strings.
const hardcoded = [];
for (const file of readdirSync(src).filter(name => name.endsWith('.tsx'))) {
  const content = read(`src/${file}`);
  const tree = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function visit(node) {
    if (ts.isJsxText(node)) {
      const value = node.text.replace(/\s+/g, ' ').trim();
      if (/[A-Za-z]{2}/.test(value)) hardcoded.push({ file, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1, text: value });
    }
    if (ts.isJsxAttribute(node) && ['aria-label', 'placeholder', 'title'].includes(node.name.getText(tree)) && node.initializer && ts.isStringLiteral(node.initializer) && /[A-Za-z]{2}/.test(node.initializer.text)) {
      hardcoded.push({ file, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1, text: `${node.name.getText(tree)}: ${node.initializer.text}` });
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
console.log(JSON.stringify({ note: 'Key counts do not establish translation quality, rendering, receipt completeness or production readiness. Punjabi and Hindi have partial catalogues only (Punjabi selectable for receipts, neither selectable as a full desktop UI language). Hardcoded strings are conservative static candidates.', languages: rows, hardcodedCandidates: hardcoded }, null, 2));
