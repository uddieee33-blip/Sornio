/**
 * Desktop localization provider.
 *
 * One foundation, reused by every language: the registry holds all 22 scheduled
 * languages plus English; a bundled catalogue makes a language selectable. The
 * selected language is persisted natively (a non-financial sidecar file written
 * by `set_ui_language`), never in browser storage, and is read back through the
 * existing `workspace_access_status` response so the access gate localizes on
 * restart without making an extra native call.
 *
 * Catalogues are imported statically (bundled, offline). No runtime fetch, no
 * network, no console logging — the desktop contract forbids all three in the
 * renderer.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { invoke } from './native';
import { availableLanguages, languageEntry, isLanguageCode, DEFAULT_LANGUAGE, type LanguageCode } from './i18n/registry';
import { setActiveLanguage, translateStatic, tStatic, hasCatalogue, type DesktopKey } from './i18n/state';
import type { MessageParam } from './i18n/messages';

type I18nValue = {
  lang: LanguageCode;
  locale: string;
  dir: 'ltr' | 'rtl';
  languageName: string;
  t: (key: DesktopKey, params?: ReadonlyArray<MessageParam>) => string;
  translate: (source: string) => string;
  /** Change language and persist it natively. Resolves false if persistence failed. */
  setLang: (code: LanguageCode) => Promise<boolean>;
  /** Adopt a language read from native state without writing (gate startup). */
  applyLanguage: (code: string | null | undefined) => void;
};

const I18nContext = createContext<I18nValue | null>(null);

// A component mounted without the provider (standalone review harnesses, isolated
// previews) renders in English instead of crashing. The application itself always
// wraps the tree in I18nProvider, so normal desktop use is unaffected.
const noop = (): void => {};
const ENGLISH_FALLBACK: I18nValue = {
  lang: DEFAULT_LANGUAGE,
  locale: languageEntry(DEFAULT_LANGUAGE).locale,
  dir: 'ltr',
  languageName: languageEntry(DEFAULT_LANGUAGE).nativeName,
  t: (key, params = []) => tStatic(key, params),
  translate: source => translateStatic(source),
  setLang: async () => false,
  applyLanguage: noop,
};

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const entry = languageEntry(lang);

  // Keep non-React helpers (formatting, error localizer) in step before children
  // render, mirroring the web provider's ordering.
  setActiveLanguage(lang);

  useEffect(() => {
    const root = document.documentElement;
    const previousFont = root.style.fontFamily;
    root.lang = entry.locale;
    root.dir = entry.direction;
    root.dataset.script = entry.defaultScript.toLowerCase();
    root.style.fontFamily = entry.fontStack.join(', ');
    return () => { root.style.fontFamily = previousFont; };
  }, [entry]);

  const applyLanguage = useCallback((code: string | null | undefined) => {
    if (isLanguageCode(code) && hasCatalogue(code)) setLangState(code);
  }, []);

  const setLang = useCallback(async (code: LanguageCode): Promise<boolean> => {
    if (!isLanguageCode(code) || !hasCatalogue(code)) return false;
    setLangState(code);
    if (!isTauri()) return true;
    try {
      await invoke('set_ui_language', { language: code });
      return true;
    } catch {
      // The in-session change still applies; persistence is best-effort and the
      // picker surfaces the failure. Business data is never involved.
      return false;
    }
  }, []);

  const t = useCallback((key: DesktopKey, params: ReadonlyArray<MessageParam> = []) => tStatic(key, params), []);
  const translate = useCallback((source: string) => translateStatic(source), []);

  const value = useMemo<I18nValue>(() => ({
    lang,
    locale: entry.locale,
    dir: entry.direction,
    languageName: entry.nativeName,
    t,
    translate,
    setLang,
    applyLanguage,
  }), [lang, entry, t, translate, setLang, applyLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  return context ?? ENGLISH_FALLBACK;
}

/** In-app language selector. Only languages with a bundled catalogue are offered. */
export function LanguagePicker({ disabled }: { disabled?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const [notice, setNotice] = useState('');
  const options = availableLanguages();
  return <div className="language-picker">
    <label htmlFor="ui-language">{t('Language')}</label>
    <select id="ui-language" aria-label={t('Language')} disabled={disabled} value={lang} onChange={event => {
      const code = event.target.value as LanguageCode;
      void setLang(code).then(saved => {
        setNotice(saved ? t('Language saved on this PC.') : t('The language could not be saved. It stays changed until you close Sornio.'));
      });
    }}>
      {options.map(option => <option key={option.code} value={option.code}>{option.nativeName}</option>)}
    </select>
    <p className="muted" role="status">{notice || t('Choose the language Sornio uses on this PC.')}</p>
  </div>;
}
