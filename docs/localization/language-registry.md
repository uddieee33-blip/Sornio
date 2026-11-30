# Sornio language registry

Status: living document · Source of truth: `apps/desktop/src/i18n/registry.ts` · Last updated: 2026-11-29

The registry is the **single source of truth for language identity**. It separates
three things that are often conflated:

- **Identity** — who the language is (stable ISO 639 code, native name, English name).
- **Script** — how it is written (ISO 15924 codes, default script for this build,
  reading direction of that script, font stack).
- **Regional formatting** — how numbers and dates read (BCP-47 locale used by `Intl`).

One language can legitimately use more than one script, so an entry records every
supported script and the one this build ships, never assuming a single script.
Direction is a property of the **script in use**, not of the language name.

## Entry schema

```ts
type LanguageEntry = {
  code: LanguageCode;            // stable ISO identifier used in storage, catalogues, IPC
  englishName: string;
  nativeName: string;
  locale: string;                // BCP-47 locale for Intl formatting of the default script
  supportedScripts: ScriptCode[];// every script the language is written in, in principle
  defaultScript: ScriptCode;     // the script this build actually ships copy for
  direction: 'ltr' | 'rtl';      // direction of the default script
  fontStack: string[];           // bundled family first, system fallbacks after; print uses the same stack
  pluralCategories: PluralCategory[]; // CLDR cardinal categories the language distinguishes
  status: CompletionStatus;      // honest completeness claim, not a marketing label
  available: boolean;            // a full desktop catalogue is bundled and selectable now
  note?: string;                 // script/locale decisions or remaining blockers
};
```

`CompletionStatus` is one of `not-started`, `in-progress`, `translated-not-validated`,
`blocked`, `complete`. `LANGUAGE_CODES` is derived from the entries and **must stay in
sync, order included, with `UI_LANGUAGE_CODES` in `apps/desktop/src-tauri/src/main.rs`**;
`scripts/verify-desktop-i18n.mjs` asserts this. The picker only offers entries with
`available: true`.

## The 23 entries (English + 22 scheduled languages)

Order follows the mission's implementation sequence. Only `en` and `as` are available
in this build.

| Code | English name | Native name | Locale | Scripts (default first) | Dir | Status | Available |
| --- | --- | --- | --- | --- | --- | --- | --- |
| en | English | English | en-IN | Latn | ltr | complete | yes |
| as | Assamese | অসমীয়া | as-IN | Beng | ltr | translated-not-validated | yes |
| bn | Bengali | বাংলা | bn-IN | Beng | ltr | not-started | no |
| brx | Bodo | बड़ो | brx-IN | Deva | ltr | not-started | no |
| doi | Dogri | डोगरी | doi-IN | Deva | ltr | not-started | no |
| gu | Gujarati | ગુજરાતી | gu-IN | Gujr | ltr | not-started | no |
| hi | Hindi | हिन्दी | hi-IN | Deva | ltr | not-started | no |
| kn | Kannada | ಕನ್ನಡ | kn-IN | Knda | ltr | not-started | no |
| ks | Kashmiri | کٲشُر | ks-IN | Arab, Deva | **rtl** | not-started | no |
| kok | Konkani | कोंकणी | kok-IN | Deva, Knda, Mlym, Latn | ltr | not-started | no |
| mai | Maithili | मैथिली | mai-IN | Deva | ltr | not-started | no |
| ml | Malayalam | മലയാളം | ml-IN | Mlym | ltr | not-started | no |
| mni | Manipuri (Meitei) | ꯃꯩꯇꯩ ꯂꯣꯟ | mni-IN | Mtei, Beng | ltr | not-started | no |
| mr | Marathi | मराठी | mr-IN | Deva | ltr | not-started | no |
| ne | Nepali | नेपाली | ne-IN | Deva | ltr | not-started | no |
| or | Odia | ଓଡ଼ିଆ | or-IN | Orya | ltr | not-started | no |
| pa | Punjabi | ਪੰਜਾਬੀ | pa-IN | Guru, Arab | ltr | in-progress | no |
| sa | Sanskrit | संस्कृतम् | sa-IN | Deva | ltr | not-started | no |
| sat | Santali | ᱥᱟᱱᱛᱟᱲᱤ | sat-IN | Olck, Deva, Beng, Orya, Latn | ltr | not-started | no |
| sd | Sindhi | سنڌي | sd-IN | Arab, Deva | **rtl** | not-started | no |
| ta | Tamil | தமிழ் | ta-IN | Taml | ltr | not-started | no |
| te | Telugu | తెలుగు | te-IN | Telu | ltr | not-started | no |
| ur | Urdu | اردو | ur-IN | Arab | **rtl** | not-started | no |

## Script and locale decisions recorded

- **Assamese (`as`)** — Bengali script with the Assamese letters ৰ (U+09F0) and ৱ
  (U+09F1), which differ from Bengali র/ব. Locale `as-IN` defaults to Bengali digits
  (`beng` numbering). Bundled font: Noto Sans Bengali 400/700 (SIL OFL 1.1), glyph
  coverage verified for the Assamese codepoints and ₹ (U+20B9). Awaiting native
  linguistic review; the digit policy may move to `as-IN-u-nu-latn` after review.
- **Punjabi (`pa`)** — Gurmukhi (India) default; Shahmukhi (Arabic, Pakistan) is a
  variant. A 33-phrase receipt-only catalogue (`locales/pa.json`) already exists and is
  preserved; the full UI is not yet done, so `pa` is `in-progress`, not available.
- **Konkani (`kok`)** — official Devanagari; Kannada, Malayalam and Roman variants are
  in regional use. Script decision required before translation. The web pipeline maps
  it to `gom`; the desktop registry keeps `kok` and records the alternatives.
- **Manipuri (`mni`)** — Meitei Mayek default; Bengali script also used. Script/locale
  decision and shaping investigation required.
- **Santali (`sat`)** — Ol Chiki default; also Devanagari/Bengali/Odia/Roman. Ol Chiki
  shaping investigation required. CLDR cardinal is one/other; classical grammar notes
  a dual, recorded for terminology.
- **Sanskrit (`sa`)** — Devanagari; classical grammar distinguishes a dual. CLDR
  cardinal categories remain one/other; the dual is a terminology concern, not a
  plural-rule change.
- **Kashmiri (`ks`), Sindhi (`sd`), Urdu (`ur`)** — Perso-Arabic default in India,
  **RTL**. Require full Unicode bidi/layout investigation; Devanagari variants exist
  for Kashmiri and Sindhi. Never manually reverse strings. Not started here.
- **Bodo (`brx`), Dogri (`doi`), Maithili (`mai`), Marathi (`mr`), Nepali (`ne`),
  Hindi (`hi`)** — Devanagari. Bodo is low-resource (the web pipeline uses IndicTrans2);
  desktop copy still requires native review.

## Font stacks

Bundled families come first so screen and paper agree; system fallbacks follow. The
desktop currently bundles:

- `"Sornio Gurmukhi"` (Noto Sans Gurmukhi, OFL 1.1) — Punjabi receipts.
- `"Sornio Bengali"` (Noto Sans Bengali 400/700, OFL 1.1) — Assamese UI and receipts.

Both are declared with `unicode-range` in `apps/desktop/src/style.css` and referenced
in the receipt/statement print stacks (`style.css` and `receipt-print.ts`) so a printed
Assamese receipt uses the same glyphs as the screen. The Tauri CSP is `font-src 'self'`;
fonts are bundled, never fetched. No font is bundled without a verified licence.

## Adding a language (checklist)

1. Research script/direction/numbering/plurals/font; record decisions in the entry note.
2. Add the full catalogue `locales/<code>.json` with exact key parity to `en.json`.
3. Verify the font licence + glyph coverage; bundle and wire `@font-face` + print stack.
4. Flip `available: true` and set the honest `status` only when the completion standard
   is met; until native review, use `translated-not-validated`.
5. Keep `UI_LANGUAGE_CODES` in `main.rs` identical to `LANGUAGE_CODES` (the verifier
   enforces this; the full 23-code list is already present so no Rust change is needed
   to enable a language whose catalogue ships).
6. Run `verify-desktop-i18n.mjs`, `verify-desktop-contract.mjs`, the schema replay, the
   desktop build, and the mocked + native acceptance suites.
7. Record results and native-review status in `22-language-progress.md`.
