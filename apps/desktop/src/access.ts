import { getActiveLanguage, translateStatic, tStatic } from './i18n/state';
import { ERROR_MESSAGE_KEYS } from './i18n/errors';

export type AccessStatus = { configured: boolean; unlocked: boolean; language?: string; appearance?: string };

export function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

/**
 * Resolve a display error message. In English the native text is returned
 * verbatim (unchanged behavior, so acceptance expectations hold). In other
 * languages a known native error code is mapped to a localized message;
 * otherwise the native text / fallback is run through the catalogue.
 */
export function errorMessage(error: unknown, fallback: string): string {
  const raw = typeof error === 'string'
    ? error
    : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message
      : fallback;
  if (getActiveLanguage() === 'en') return raw;
  const code = errorCode(error);
  const key = code ? ERROR_MESSAGE_KEYS[code] : undefined;
  if (key) return tStatic(key);
  return translateStatic(raw);
}
