import { useState } from 'react';
import { invoke } from './native';
import { errorCode } from './access';
import { useI18n } from './i18n';
import type { DesktopKey } from './i18n/state';
import { applyAppearance, normalizeAppearance, type AppearanceMode } from './appearance';

const OPTIONS: ReadonlyArray<{ id: AppearanceMode; labelKey: DesktopKey; hintKey: DesktopKey }> = [
  { id: 'system', labelKey: 'System', hintKey: 'Follow the Windows light or dark setting.' },
  { id: 'light', labelKey: 'Light', hintKey: 'Always use the light appearance.' },
  { id: 'dark', labelKey: 'Dark', hintKey: 'Always use the dark appearance.' },
];

/**
 * Appearance selector: System / Light / Dark. Changes apply immediately and are
 * persisted natively when an unlocked session exists; on persistence failure the
 * choice still applies until the app closes, and the notice says so plainly.
 */
export function AppearancePicker({ mode, disabled, onSaved }: {
  mode: string | null | undefined;
  disabled?: boolean;
  onSaved?: (mode: AppearanceMode) => void;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<AppearanceMode>(normalizeAppearance(mode));
  const [notice, setNotice] = useState('');

  function choose(next: AppearanceMode) {
    if (disabled) return;
    setSelected(next);
    applyAppearance(next);
    setNotice('');
    void invoke('set_ui_appearance', { appearance: next }).then(
      () => {
        setNotice(t('Appearance saved on this PC.'));
        onSaved?.(next);
      },
      (error: unknown) => {
        if (errorCode(error) === 'locked') {
          setNotice(t('The appearance could not be saved. It stays changed until you close Sornio.'));
          return;
        }
        setNotice(t('The appearance could not be saved. It stays changed until you close Sornio.'));
      },
    );
  }

  return <fieldset className="appearance-picker" disabled={disabled}>
    <legend>{t('Appearance')}</legend>
    <div className="appearance-options">
      {OPTIONS.map(option => <label key={option.id} htmlFor={`appearance-${option.id}`} className={selected === option.id ? 'appearance-option is-selected' : 'appearance-option'}>
        <input id={`appearance-${option.id}`} type="radio" name="appearance-mode" value={option.id} checked={selected === option.id} onChange={() => choose(option.id)}/>
        <span><strong>{t(option.labelKey)}</strong><small>{t(option.hintKey)}</small></span>
      </label>)}
    </div>
    <p className="muted" role="status">{notice || t('Choose how Sornio looks on this PC.')}</p>
  </fieldset>;
}
