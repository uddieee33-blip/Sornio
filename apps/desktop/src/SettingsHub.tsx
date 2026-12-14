import { useI18n } from './i18n';
import type { DesktopKey } from './i18n/state';
import {
  IconAdvanced, IconBilling, IconBusiness, IconDevices, IconLanguage,
  IconPayments, IconShield, IconCustomers,
} from './icons';

export type SettingsCategory = 'all' | 'my-business' | 'billing-taxes' | 'payments' | 'language-appearance' | 'printing-devices' | 'staff-permissions' | 'backup-security' | 'advanced';

export const SETTINGS_CATEGORIES: ReadonlyArray<{
  id: Exclude<SettingsCategory, 'all'>;
  titleKey: DesktopKey;
  hintKey: DesktopKey;
  Icon: (props: { className?: string }) => React.ReactElement;
  /** True when every panel in this category requires the owner role. */
  ownerOnly?: boolean;
}> = [
  { id: 'my-business', titleKey: 'My business', hintKey: 'Your shop name, business type and the note kept on this PC.', Icon: IconBusiness },
  { id: 'billing-taxes', titleKey: 'Billing and taxes', hintKey: 'GST rates, tax invoices and how prices are taxed.', Icon: IconBilling },
  { id: 'payments', titleKey: 'Payments', hintKey: 'Cash, UPI, card recording and day closing.', Icon: IconPayments },
  { id: 'language-appearance', titleKey: 'Language and appearance', hintKey: 'Interface language and light or dark looks.', Icon: IconLanguage },
  { id: 'printing-devices', titleKey: 'Printing and devices', hintKey: 'Receipt paper, printer, barcode scanner and cash drawer.', Icon: IconDevices },
  { id: 'staff-permissions', titleKey: 'Staff and permissions', hintKey: 'Staff accounts, roles and what each role may do.', Icon: IconCustomers, ownerOnly: true },
  { id: 'backup-security', titleKey: 'Backup and security', hintKey: 'Encrypted backups, recovery and account passwords.', Icon: IconShield },
  { id: 'advanced', titleKey: 'Advanced settings', hintKey: 'Saved copies, restore and this PC’s review tools.', Icon: IconAdvanced, ownerOnly: true },
];

/**
 * Settings landing: plain-language categories for ordinary business needs.
 *
 * The landing always renders; choosing a category reveals just that group of
 * existing panels (progressive disclosure) and "All settings" brings them all
 * back. No control here performs configuration on its own — every card opens
 * the existing, fully functional panels below.
 */
export function settingsCategoriesFor(owner: boolean) {
  return SETTINGS_CATEGORIES.filter(category => owner || !category.ownerOnly);
}

/**
 * R28.5: a category that renders no panel must not render a heading either.
 *
 * Settings previously opened on every category at once, so a store that had
 * finished onboarding still had to scroll past four empty sections ("Billing
 * and taxes" collapsed to a 46px heading because its panel only appears once a
 * shop profile exists). Empty categories are hidden here — at the source — so
 * the page cannot advertise work that is not there, and the visible heading
 * count matches the visible work. A category reappears the moment its panel is
 * available; nothing is deleted and no panel is moved.
 */
export function hasVisibleSettingsCategory(category: SettingsCategory, ready: SettingsReadiness): boolean {
  if (category === 'my-business') return true;
  if (category === 'payments') return true;
  if (category === 'billing-taxes') return ready.shopProfile;
  if (category === 'language-appearance') return ready.snapshot;
  if (category === 'printing-devices') return ready.snapshot;
  if (category === 'staff-permissions') return ready.snapshot;
  if (category === 'backup-security') return ready.snapshot;
  if (category === 'advanced') return ready.snapshot;
  return false;
}

export type SettingsReadiness = {
  /** A saved draft exists, so language, devices, staff and backup panels render. */
  snapshot: boolean;
  /** The shop profile has been completed (or this is not the owner), so onboarding renders. */
  shopProfile: boolean;
};

export function SettingsHub({ active, owner = true, onSelect, visibleCategories }: {
  active: SettingsCategory;
  /** Non-owners never see categories whose panels are all owner-only. */
  owner?: boolean;
  onSelect: (category: SettingsCategory) => void;
  /**
   * Categories whose panel actually renders right now. The owner filter still
   * applies inside, so a caller may pass the full list for an owner.
   */
  visibleCategories?: readonly SettingsCategory[];
}) {
  const { t } = useI18n();
  const categories = settingsCategoriesFor(owner).filter(category => !visibleCategories || visibleCategories.includes(category.id));
  return <section className="panel settings-landing" aria-label={t('Settings')}>
    <div className="panel-heading">
      <div><p className="eyebrow">{t('SETTINGS')}</p><h2>{t('Settings for your business.')}</h2></div>
      <div className="settings-landing-actions">
        {active !== 'all' ? <button type="button" className="quiet-button" onClick={() => onSelect('all')}>{t('All settings')}</button> : null}
      </div>
    </div>
    <p className="muted">{t('Choose what to set up. Everything stays on this PC.')}</p>
    <div className="settings-grid">
      {categories.map(category => <button
        key={category.id}
        type="button"
        aria-label={t(category.titleKey)}
        aria-pressed={active === category.id}
        className={active === category.id ? 'settings-card is-selected' : 'settings-card'}
        onClick={() => onSelect(active === category.id ? 'all' : category.id)}
      >
        <category.Icon className="settings-card-icon"/>
        <strong>{t(category.titleKey)}</strong>
        <span className="settings-card-hint">{t(category.hintKey)}</span>
      </button>)}
    </div>
  </section>;
}

/** Category group heading shown above the panels it reveals. */
export function SettingsCategoryHeader({ category }: { category: Exclude<SettingsCategory, 'all'> }) {
  const { t } = useI18n();
  const entry = SETTINGS_CATEGORIES.find(item => item.id === category);
  if (!entry) return null;
  return <div className="settings-category-header">
    <entry.Icon className="settings-category-icon"/>
    <div><h3>{t(entry.titleKey)}</h3><p className="panel-note">{t(entry.hintKey)}</p></div>
  </div>;
}
