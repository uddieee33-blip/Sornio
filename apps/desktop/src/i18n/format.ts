/**
 * Locale-aware DISPLAY formatting for the desktop.
 *
 * Hard invariants (mirrors the mission and verify-desktop-contract.mjs):
 *   - Money stays integer paise; quantity stays integer milli. Nothing here
 *     converts a financial value to a floating-point number.
 *   - Display formatting never changes the stored value. ₹1,250.50 is the same
 *     transaction in every language; only its glyphs/grouping change.
 *   - Editable input formatting (formatPaiseInput) stays Latin so the native
 *     fixed-decimal parser keeps accepting it. Localized display must never be
 *     fed back into a parser.
 *
 * The active locale is shared with non-React helpers exactly like the web app's
 * lib/locale.ts: the i18n provider sets it before consumers render.
 */

let activeLocale = 'en-IN';

export function setActiveFormattingLocale(locale: string): void {
  activeLocale = locale;
}

export function getActiveFormattingLocale(): string {
  return activeLocale;
}

const integerFormatters = new Map<string, Intl.NumberFormat>();
const fractionFormatters = new Map<string, Intl.NumberFormat>();
const separators = new Map<string, string>();

function integerFormatter(locale: string): Intl.NumberFormat {
  let formatter = integerFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: true });
    integerFormatters.set(locale, formatter);
  }
  return formatter;
}

function fractionFormatter(locale: string): Intl.NumberFormat {
  let formatter = fractionFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2, useGrouping: false });
    fractionFormatters.set(locale, formatter);
  }
  return formatter;
}

/** The locale's decimal separator glyph, discovered from formatting metadata (not from a financial value). */
export function decimalSeparator(locale: string): string {
  let separator = separators.get(locale);
  if (separator === undefined) {
    separator = new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.';
    separators.set(locale, separator);
  }
  return separator;
}

/** Format an integer amount of paise as a localized rupee display string, exactly (BigInt). */
export function formatPaiseDisplay(paise: number | string, locale = activeLocale): string {
  const value = BigInt(paise);
  const absolute = value < 0n ? -value : value;
  const rupees = integerFormatter(locale).format(absolute / 100n);
  const fraction = fractionFormatter(locale).format(absolute % 100n);
  return `${value < 0n ? '-' : ''}₹${rupees}${decimalSeparator(locale)}${fraction}`;
}

/** Format an integer milli quantity for display (max 3 fraction digits, no grouping). */
export function formatQuantityDisplay(milli: number, locale = activeLocale): string {
  return (milli / 1000).toLocaleString(locale, { maximumFractionDigits: 3, useGrouping: false });
}

/** Locale-aware date/time in IST, used by receipts and statements. */
export function formatDateTimeDisplay(iso: string, locale = activeLocale): string {
  return new Date(iso).toLocaleString(locale, { timeZone: 'Asia/Kolkata' });
}
