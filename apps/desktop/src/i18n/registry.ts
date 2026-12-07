/**
 * Sornio language registry — the single source of truth for language identity.
 *
 * Identity (who the language is), script (how it is written) and regional
 * formatting (how numbers/dates read) are deliberately separated, because one
 * language can legitimately use more than one script (Konkani, Sindhi,
 * Manipuri, Santali, Kashmiri, Punjabi). A registry entry never assumes a
 * single script; it records the supported scripts and the default this build
 * ships, and the direction is a property of the *script in use*, not of the
 * language name.
 *
 * `status` is an honest completeness claim, not a marketing label. A language
 * is only `complete` when the mission's evidence standard is met; until then it
 * is `translated-not-validated`, `in-progress`, `blocked` or `not-started`.
 * The UI only offers languages whose desktop catalogue is actually loaded.
 */

export type LanguageCode =
  | 'en' | 'as' | 'bn' | 'brx' | 'doi' | 'gu' | 'hi' | 'kn' | 'kok' | 'ks'
  | 'mai' | 'ml' | 'mni' | 'mr' | 'ne' | 'or' | 'pa' | 'sa' | 'sat' | 'sd'
  | 'ta' | 'te' | 'ur';

/** ISO 15924 script codes used by the scheduled languages. */
export type ScriptCode =
  | 'Latn' | 'Beng' | 'Deva' | 'Gujr' | 'Knda' | 'Mlym' | 'Orya' | 'Guru'
  | 'Taml' | 'Telu' | 'Arab' | 'Olck' | 'Mtei';

export type Direction = 'ltr' | 'rtl';

export type CompletionStatus =
  | 'not-started'
  | 'in-progress'
  | 'translated-not-validated'
  | 'blocked'
  | 'complete';

/** CLDR cardinal plural categories a language can distinguish. */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export type LanguageEntry = {
  /** Stable ISO 639 identifier used everywhere (storage, catalogues, IPC). */
  code: LanguageCode;
  englishName: string;
  nativeName: string;
  /**
   * BCP-47 locale used for Intl formatting of this build's default script.
   *
   * A selectable language whose digits are not Latin pins the numbering system
   * with a `-u-nu-` extension (e.g. `as-IN-u-nu-beng`). CLDR's *default* numbering
   * system for a language is not applied consistently across ICU builds: Node's
   * ICU renders `as-IN` with Bengali digits, while the Windows WebView2 runtime
   * rendered the same tag with Latin digits — an Assamese receipt whose labels
   * were translated but whose amounts read `₹31.88`. Pinning makes the digit
   * script an explicit property of the build instead of a runtime accident.
   */
  locale: string;
  /** Every script this language is written in, in principle. */
  supportedScripts: ScriptCode[];
  /** The script this build actually ships copy for. */
  defaultScript: ScriptCode;
  /** Reading direction of the default script. */
  direction: Direction;
  /**
   * Font families the renderer should try, in order, for this script. The
   * bundled family comes first; system fallbacks follow. Receipt/PDF printing
   * uses the same stack so screen and paper agree.
   */
  fontStack: string[];
  /** Plural categories the language distinguishes (CLDR cardinal rules). */
  pluralCategories: PluralCategory[];
  /** Honest desktop completion claim. */
  status: CompletionStatus;
  /** Whether a full desktop catalogue is bundled and selectable right now. */
  available: boolean;
  /** Free-text note on script/locale decisions or remaining blockers. */
  note?: string;
};

const BENGALI_STACK = ['"Sornio Bengali"', '"Noto Sans Bengali"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'];
const DEVANAGARI_STACK = ['"Sornio Devanagari"', '"Noto Sans Devanagari"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'];
const LATIN_STACK = ['Inter', '"Segoe UI"', 'system-ui', 'sans-serif'];

/**
 * English plus the 22 languages of the Eighth Schedule. Order follows the
 * mission's implementation sequence. Only `en` and `as` are `available` in this
 * build; `hi` and `pa` have verified partial catalogues and bundled fonts but
 * stay unselectable until full UI translation and linguistic review finish.
 * Registering a language here does NOT claim it is implemented.
 */
export const LANGUAGES: readonly LanguageEntry[] = [
  { code: 'en', englishName: 'English', nativeName: 'English', locale: 'en-IN', supportedScripts: ['Latn'], defaultScript: 'Latn', direction: 'ltr', fontStack: LATIN_STACK, pluralCategories: ['one', 'other'], status: 'complete', available: true },
  { code: 'as', englishName: 'Assamese', nativeName: 'অসমীয়া', locale: 'as-IN-u-nu-beng', supportedScripts: ['Beng'], defaultScript: 'Beng', direction: 'ltr', fontStack: BENGALI_STACK, pluralCategories: ['one', 'other'], status: 'translated-not-validated', available: true, note: 'Bengali script with Assamese ৰ (U+09F0) and ৱ (U+09F1). Digits pinned to `beng`: the Windows WebView2 ICU formatted plain `as-IN` with Latin digits. Awaiting native linguistic review.' },
  { code: 'bn', englishName: 'Bengali', nativeName: 'বাংলা', locale: 'bn-IN', supportedScripts: ['Beng'], defaultScript: 'Beng', direction: 'ltr', fontStack: BENGALI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'brx', englishName: 'Bodo', nativeName: 'बड़ो', locale: 'brx-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'Devanagari. Low-resource; web catalogue uses IndicTrans2.' },
  { code: 'doi', englishName: 'Dogri', nativeName: 'डोगरी', locale: 'doi-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'Devanagari; historically also Takri/Arabic.' },
  { code: 'gu', englishName: 'Gujarati', nativeName: 'ગુજરાતી', locale: 'gu-IN', supportedScripts: ['Gujr'], defaultScript: 'Gujr', direction: 'ltr', fontStack: ['"Noto Sans Gujarati"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'hi', englishName: 'Hindi', nativeName: 'हिन्दी', locale: 'hi-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'in-progress', available: false, note: 'Devanagari; Sornio Devanagari 400/700 bundled offline. Partial catalogue covers R25 shell, settings, appearance, checkout totals and core receipt strings; full desktop catalogue and native linguistic review pending, so not selectable.' },
  { code: 'kn', englishName: 'Kannada', nativeName: 'ಕನ್ನಡ', locale: 'kn-IN', supportedScripts: ['Knda'], defaultScript: 'Knda', direction: 'ltr', fontStack: ['"Noto Sans Kannada"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'ks', englishName: 'Kashmiri', nativeName: 'کٲشُر', locale: 'ks-IN', supportedScripts: ['Arab', 'Deva'], defaultScript: 'Arab', direction: 'rtl', fontStack: ['"Noto Nastaliq Urdu"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'RTL Perso-Arabic default; Devanagari variant exists. Requires bidi investigation.' },
  { code: 'kok', englishName: 'Konkani', nativeName: 'कोंकणी', locale: 'kok-IN', supportedScripts: ['Deva', 'Knda', 'Mlym', 'Latn'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'Official Devanagari; Kannada/Malayalam/Roman variants in regional use. Script decision required.' },
  { code: 'mai', englishName: 'Maithili', nativeName: 'मैथिली', locale: 'mai-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'Devanagari; historically Tirhuta/Maithili script.' },
  { code: 'ml', englishName: 'Malayalam', nativeName: 'മലയാളം', locale: 'ml-IN', supportedScripts: ['Mlym'], defaultScript: 'Mlym', direction: 'ltr', fontStack: ['"Noto Sans Malayalam"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'mni', englishName: 'Manipuri (Meitei)', nativeName: 'ꯃꯩꯇꯩ ꯂꯣꯟ', locale: 'mni-IN', supportedScripts: ['Mtei', 'Beng'], defaultScript: 'Mtei', direction: 'ltr', fontStack: ['"Noto Sans Meetei Mayek"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'Meitei Mayek default; Bengali script also used. Script/locale decision required.' },
  { code: 'mr', englishName: 'Marathi', nativeName: 'मराठी', locale: 'mr-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'Devanagari; historically Modi script.' },
  { code: 'ne', englishName: 'Nepali', nativeName: 'नेपाली', locale: 'ne-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'or', englishName: 'Odia', nativeName: 'ଓଡ଼ିଆ', locale: 'or-IN', supportedScripts: ['Orya'], defaultScript: 'Orya', direction: 'ltr', fontStack: ['"Noto Sans Oriya"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'pa', englishName: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', locale: 'pa-IN', supportedScripts: ['Guru', 'Arab'], defaultScript: 'Guru', direction: 'ltr', fontStack: ['"Sornio Gurmukhi"', '"Noto Sans Gurmukhi"', '"Nirmala UI"', '"Raavi"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'in-progress', available: false, note: 'Gurmukhi (India) default; Shahmukhi (Arab, Pakistan) variant. Sornio Gurmukhi 400/700 bundled offline. Partial catalogue covers receipts, returns, GST checkout and R25 shell/settings/appearance strings; full desktop UI catalogue and native linguistic review pending, so not selectable in the UI picker (selectable for receipts).' },
  { code: 'sa', englishName: 'Sanskrit', nativeName: 'संस्कृतम्', locale: 'sa-IN', supportedScripts: ['Deva'], defaultScript: 'Deva', direction: 'ltr', fontStack: DEVANAGARI_STACK, pluralCategories: ['one', 'two', 'other'], status: 'not-started', available: false, note: 'Sanskrit distinguishes dual in classical grammar; CLDR cardinal is one/other.' },
  { code: 'sat', englishName: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', locale: 'sat-IN', supportedScripts: ['Olck', 'Deva', 'Beng', 'Orya', 'Latn'], defaultScript: 'Olck', direction: 'ltr', fontStack: ['"Noto Sans Ol Chiki"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'two', 'other'], status: 'not-started', available: false, note: 'Ol Chiki default; also written in Devanagari/Bengali/Odia/Roman. Ol Chiki shaping investigation required.' },
  { code: 'sd', englishName: 'Sindhi', nativeName: 'سنڌي', locale: 'sd-IN', supportedScripts: ['Arab', 'Deva'], defaultScript: 'Arab', direction: 'rtl', fontStack: ['"Noto Nastaliq Urdu"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'RTL Perso-Arabic default in India; Devanagari variant also used. Script decision + bidi required.' },
  { code: 'ta', englishName: 'Tamil', nativeName: 'தமிழ்', locale: 'ta-IN', supportedScripts: ['Taml'], defaultScript: 'Taml', direction: 'ltr', fontStack: ['"Noto Sans Tamil"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'te', englishName: 'Telugu', nativeName: 'తెలుగు', locale: 'te-IN', supportedScripts: ['Telu'], defaultScript: 'Telu', direction: 'ltr', fontStack: ['"Noto Sans Telugu"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false },
  { code: 'ur', englishName: 'Urdu', nativeName: 'اردو', locale: 'ur-IN', supportedScripts: ['Arab'], defaultScript: 'Arab', direction: 'rtl', fontStack: ['"Noto Nastaliq Urdu"', '"Nirmala UI"', '"Segoe UI"', 'sans-serif'], pluralCategories: ['one', 'other'], status: 'not-started', available: false, note: 'RTL Nastaliq. Requires full bidi layout investigation.' },
];

export const DEFAULT_LANGUAGE: LanguageCode = 'en';

const BY_CODE = new Map<LanguageCode, LanguageEntry>(LANGUAGES.map((entry) => [entry.code, entry]));

export function languageEntry(code: string | null | undefined): LanguageEntry {
  return (code && BY_CODE.get(code as LanguageCode)) || BY_CODE.get(DEFAULT_LANGUAGE)!;
}

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && BY_CODE.has(value as LanguageCode);
}

/** Languages the desktop can actually render right now (bundled catalogue). */
export function availableLanguages(): LanguageEntry[] {
  return LANGUAGES.filter((entry) => entry.available);
}

/**
 * The native side validates against this exact list before persisting. Kept in
 * sync with `UI_LANGUAGE_CODES` in packages/local-store/src/ui_preferences.rs by
 * the desktop i18n verification script.
 */
export const LANGUAGE_CODES: readonly LanguageCode[] = LANGUAGES.map((entry) => entry.code);
