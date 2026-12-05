/**
 * Message formatting for the desktop localization foundation.
 *
 * Supported MessageFormat subset (documented in
 * docs/localization/localization-testing-standard.md):
 *   - Positional slots:  {{0}}, {{1}} …           → params[n]
 *   - Cardinal plurals:  {0, plural, one {…} other {…}}
 *       * `#` inside a branch is the count formatted for the active locale.
 *       * Exact-match branches `=0 {…}`, `=1 {…}` are honoured first.
 *       * Branch selection uses Intl.PluralRules (CLDR) for the locale.
 *   - Single-level plurals only; branches may contain positional slots.
 *
 * Formatting NEVER mutates a financial value: parameters are inserted as
 * display strings; the caller keeps integer paise / milli quantities intact.
 */
import type { PluralCategory } from './registry';

export type MessageParam = string | number;

/** CLDR cardinal category for a count in a locale. */
export function pluralCategory(count: number, locale: string): PluralCategory {
  try {
    return new Intl.PluralRules(locale).select(count) as PluralCategory;
  } catch {
    return count === 1 ? 'one' : 'other';
  }
}

/** Read a `{ … }` group starting at `open` (an index of '{'); returns inner text and the index after its matching '}'. */
function readBraced(source: string, open: number): [string, number] {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return [source.slice(open + 1, i), i + 1];
    }
  }
  // Unbalanced: treat the remainder as literal so we never throw on bad copy.
  return [source.slice(open + 1), source.length];
}

const PLURAL_HEAD = /^\{(\d+)\s*,\s*plural\s*,/;

function resolvePlurals(template: string, params: ReadonlyArray<MessageParam>, locale: string): string {
  let out = '';
  let i = 0;
  while (i < template.length) {
    if (template[i] === '{') {
      const head = PLURAL_HEAD.exec(template.slice(i));
      if (head) {
        const count = Number(params[Number(head[1])]);
        let j = i + head[0].length;
        const branches: { key: string; text: string }[] = [];
        while (j < template.length) {
          while (j < template.length && /\s/.test(template[j])) j += 1;
          if (template[j] === '}') { j += 1; break; }
          const keyword = /^[^\s{}]+/.exec(template.slice(j));
          if (!keyword) break;
          j += keyword[0].length;
          while (j < template.length && /\s/.test(template[j])) j += 1;
          if (template[j] !== '{') break;
          const [text, end] = readBraced(template, j);
          branches.push({ key: keyword[0], text });
          j = end;
        }
        const safeCount = Number.isFinite(count) ? count : 0;
        const category = pluralCategory(safeCount, locale);
        const chosen =
          branches.find((b) => b.key === `=${safeCount}`) ??
          branches.find((b) => b.key === category) ??
          branches.find((b) => b.key === 'other') ??
          branches[0];
        // Honour a `-u-nu-` pin as an explicit option so the count keeps its
        // digit script even when Intl falls back to a different locale (the
        // extension alone is dropped on fallback). Mirrors i18n/format.ts.
        const numberingSystem = /-u-(?:[a-z0-9]+-)*nu-([a-z0-9]+)/i.exec(locale)?.[1];
        const formatted = new Intl.NumberFormat(locale, numberingSystem ? { numberingSystem } : {}).format(safeCount);
        const text = (chosen?.text ?? '').replace(/#/g, formatted);
        out += resolvePlurals(text, params, locale);
        i = j;
        continue;
      }
    }
    out += template[i];
    i += 1;
  }
  return out;
}

/** Format a catalogue message with positional parameters for a locale. */
export function formatMessage(template: string, params: ReadonlyArray<MessageParam>, locale: string): string {
  const resolved = resolvePlurals(template, params, locale);
  return resolved.replace(/\{\{(\d+)\}\}/g, (_match, index: string) => {
    const value = params[Number(index)];
    return value === undefined || value === null ? '' : String(value);
  });
}

/** Every positional slot index referenced by `{{n}}`. */
export function slotIndices(template: string): number[] {
  return [...template.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
}

/** Every plural argument index referenced by `{n, plural, …}`. */
export function pluralIndices(template: string): number[] {
  const indices: number[] = [];
  const re = /\{(\d+)\s*,\s*plural\s*,/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template))) indices.push(Number(match[1]));
  return indices;
}

/** Sorted, de-duplicated parameter indices a message depends on (slots + plurals). */
export function parameterIndices(template: string): number[] {
  return [...new Set([...slotIndices(template), ...pluralIndices(template)])].sort((a, b) => a - b);
}

/** True when the string still contains an unresolved slot or plural head. */
export function hasUnresolvedPlaceholder(value: string): boolean {
  return /\{\{\d+\}\}/.test(value) || /\{\d+\s*,\s*plural\s*,/.test(value);
}
