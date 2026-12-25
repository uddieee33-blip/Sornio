/**
 * Interface appearance preference (System / Light / Dark).
 *
 * The resolved mode is written to `document.documentElement.dataset.appearance`
 * before paint where possible; theme.css maps the attribute to the complete
 * semantic token set. `system` follows the Windows light/dark preference.
 *
 * The preference is persisted natively through the `set_ui_appearance` sidecar
 * command (ui-appearance.txt, mirroring the language preference) and read back
 * through `workspace_access_status` — never browser storage, keeping the
 * renderer free of localStorage/sessionStorage as the desktop contract requires.
 *
 * Must stay in sync with `UI_APPEARANCE_CODES` in
 * packages/local-store/src/ui_preferences.rs.
 */
export type AppearanceMode = 'system' | 'light' | 'dark';

export const APPEARANCE_MODES: readonly AppearanceMode[] = ['system', 'light', 'dark'];

let active: AppearanceMode = 'system';

export function getAppearance(): AppearanceMode {
  return active;
}

export function normalizeAppearance(value: string | null | undefined): AppearanceMode {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function applyAppearance(mode: AppearanceMode): void {
  active = mode;
  document.documentElement.dataset.appearance = mode;
}
