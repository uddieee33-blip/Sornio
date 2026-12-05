# R25 localization continuity — roster verification and label stress evidence

Scope: R25 “Premium Design System & Functional Experience”, branch
`arena/291feb3e-sornio`. This report extends — and does not replace — the
existing localization report inside
[docs/reviews/r25-experience-foundation.md](r25-experience-foundation.md)
(“R25 Localization report”). Machine translation validation and production
language rollout remain a separate, later milestone. Nothing in this document
claims linguistic validation.

## 23-language roster — verified

The registry (`apps/desktop/src/i18n/registry.ts`, `LANGUAGE_CODES`) and the
Rust sidecar (`UI_LANGUAGE_CODES`, `apps/desktop/src-tauri/src/main.rs`) hold
the same 23 codes in the same order — English plus 22 Indian languages — and
`scripts/verify-desktop-i18n.mjs` enforces this parity (11 checks, passing).
`node apps/desktop/report-localization.mjs` regenerates the catalogue facts
below.

## Catalogue availability vs UI selectability (kept separate)

| Fact | Current state |
| --- | --- |
| Languages in the roster | 23 (English + 22 Indian) |
| Selectable in the desktop language picker | all 23 codes are offered in `#ui-language` |
| Catalogues actually available | `en.json` (713 keys), `as.json` (713 keys), `pa.json` (150 keys) |
| Complete for UI text | `en` (complete); `as` (713/713 keys present; values mostly Assamese, with English fallbacks — see below); all other codes have **no** UI catalogue and fall back to English |
| Complete for receipts | `pa` is a receipt-side catalogue (150 keys, Punjabi translations); `en`/`as` cover receipt strings within their 713 keys |
| Full-UI selectable catalogues | `en`, `as` (report status: complete / translated-not-validated) |
| Receipt-only catalogue | `pa` — documented as NOT a selectable desktop UI catalogue |

Report tool statuses: `en` complete · `as` translated-not-validated · `pa`
in-progress (receipt-only) · all other 20 codes not-started. Key counts do not
establish translation quality, rendering, receipt completeness or production
readiness (the report tool states this itself).

## New R25 strings — added through the localization architecture

R25 added 40 new keys (10 appearance, 7 shell, 23 settings-hub):

- every key exists in `en.json` and `as.json` (parity rule enforced by
  `verify-desktop-i18n`, passing);
- the `as.json` values for these 40 keys are **English fallbacks pending
  translation review**, matching the design-system rule (“New marketing
  phrases use explicit English fallbacks in regional catalogues, pending
  translation review”);
- 47 of 713 `as.json` values equal their English keys (the 40 new keys plus 7
  older literals); the remaining 666 are Assamese values;
- `pa.json` (receipt-side) needed no new keys and was not modified.

No translations were fabricated. Source catalogue facts:
`node apps/desktop/report-localization.mjs` (JSON).

## Label stress tests — text expansion and Indian scripts (evidence)

Real-interface captures of the running desktop app (mock review bridge),
saved under `docs/reviews/screens/`:

| Evidence | What it tests | Result |
| --- | --- | --- |
| `i18n-stress-checkout-light.png` | German-style long compound label (`Geschäftsausstattungsschubladenorganisationssystem für Ladentheken`) in search results, cart rows, quantity labels and the discount picker; Devanagari (`बहुत लंबा हिंदी नाम…`) and Gurmukhi (`ਕਿਰਾਨਾ ਸਟੋਰ ਲਈ ਲੰਬਾ ਪੰਜਾਬੀ ਨਾਮ…`) product names through the same surfaces; new totals breakdown | Long compound wraps cleanly in cart labels and truncates only inside the native `<select>`; both scripts render without clipping; layout holds |
| `i18n-stress-products.png` | The same three names in the stock list | Rows grow vertically; no overlap or clipping |
| `i18n-stress-settings-assamese.png` | UI switched to Assamese (`as`, a real translated catalogue) on the settings surface | Established strings render in Assamese script; the new settings-hub strings show their documented English fallbacks — exactly the recorded state |

Report names and report conventions from the previous localization report are
preserved; this report adds no new language claims.

## Standing localization constraints (unchanged)

- Full multilingual implementation is a later milestone.
- Machine translation validation is a separate future milestone.
- Product-surface copy must pass through the localization architecture
  (`check-desktop-copy` = 24 816 templates, passing).
- Receipt language remains a workstation setting (`receiptLanguage` codes:
  en/as/pa) separate from the UI language.
