/**
 * Non-React localization state. The provider keeps this in step before
 * consumers render, so formatting helpers and error localizers that run outside
 * React (access.ts, billing-types.ts) read the same active language.
 *
 * Fallback contract: a missing translation resolves to the English source
 * phrase — never to a key identifier. Missing keys in a non-English catalogue
 * are recorded for the development/testing surface (no console logging, which
 * the desktop contract forbids in the renderer).
 */
import en from '../locales/en.json';
import as from '../locales/as.json';
import { DEFAULT_LANGUAGE, languageEntry, type LanguageCode } from './registry';
import { formatMessage, type MessageParam } from './messages';
import { setActiveFormattingLocale } from './format';

export type Catalogue = Record<string, string>;
/** Strong key typing: only phrases present in the English source compile. */
export type DesktopKey = keyof typeof en;

const CATALOGUES: Partial<Record<LanguageCode, Catalogue>> = { en, as };

let currentLang: LanguageCode = DEFAULT_LANGUAGE;
let currentCatalogue: Catalogue = en;
const missing = new Set<string>();

export function normalizeSource(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function getActiveLanguage(): LanguageCode {
  return currentLang;
}

export function getMissingTranslations(): string[] {
  return [...missing];
}

export function clearMissingTranslations(): void {
  missing.clear();
}

export function setActiveLanguage(lang: LanguageCode): void {
  currentLang = lang;
  currentCatalogue = CATALOGUES[lang] ?? en;
  setActiveFormattingLocale(languageEntry(lang).locale);
}

/** Translate an English source phrase, falling back to English prose, never a key. */
export function translateStatic(source: string): string {
  const key = normalizeSource(source);
  if (!key) return source;
  if (currentLang !== 'en' && !(key in currentCatalogue)) missing.add(key);
  const value = currentCatalogue[key];
  if (typeof value === 'string' && value.length > 0) return value;
  const fallback = (en as Catalogue)[key];
  return typeof fallback === 'string' ? fallback : source;
}

/** Typed, parameterized translation for the active language. */
export function tStatic(key: DesktopKey, params: ReadonlyArray<MessageParam> = []): string {
  return formatMessage(translateStatic(key as string), params, languageEntry(currentLang).locale);
}

export function catalogueFor(lang: LanguageCode): Catalogue {
  return CATALOGUES[lang] ?? en;
}

export function hasCatalogue(lang: LanguageCode): boolean {
  return CATALOGUES[lang] !== undefined;
}

export const SOURCE_CATALOGUE: Catalogue = en;
