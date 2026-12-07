import { useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from './access';
import { invoke } from './native';
import {
  GST_TAX_SLAB_OPTIONS,
  INDIAN_STATE_NAMES,
  RETAIL_CATEGORY_OPTIONS,
} from './shop-types';
import type {
  BackupConfig,
  OnboardingStep,
  RetailCategory,
  SaveShopProfile,
  ShopProfile,
} from './shop-types';
import type { WorkstationSettings } from './workstation-types';

const STEP_LABELS: ReadonlyArray<{ id: OnboardingStep; number: number; title: string }> = [
  { id: 'shop_profile', number: 1, title: 'Shop, GST & address' },
  { id: 'staff_setup', number: 2, title: 'Counter staff & roles' },
  { id: 'workstation_printer', number: 3, title: 'Printer & cash drawer' },
  { id: 'backup_safety', number: 4, title: 'Encrypted backup safety' },
  { id: 'catalog_ready', number: 5, title: 'Starter catalog & CSV' },
];

type ShopFormFields = {
  businessName: string;
  retailCategory: RetailCategory;
  ownerPhone: string;
  ownerEmail: string;
  addressLine: string;
  city: string;
  stateName: string;
  postalCode: string;
  gstRegistered: boolean;
  gstin: string;
  defaultTaxBps: number;
  onboardingStep: OnboardingStep;
};

function fieldsFromProfile(profile: ShopProfile): ShopFormFields {
  return {
    businessName: profile.businessName,
    retailCategory: profile.retailCategory,
    ownerPhone: profile.ownerPhone,
    ownerEmail: profile.ownerEmail,
    addressLine: profile.addressLine,
    city: profile.city,
    stateName: profile.stateName,
    postalCode: profile.postalCode,
    gstRegistered: profile.gstRegistered,
    gstin: profile.gstin,
    defaultTaxBps: profile.defaultTaxBps,
    onboardingStep: profile.onboardingStep,
  };
}

export function ShopOnboardingPanel({
  profile,
  canEdit,
  disabled,
  staffCount,
  productCount,
  workstationSettings,
  backupConfig,
  onSaved,
  onJumpToSection,
}: {
  profile: ShopProfile;
  canEdit: boolean;
  disabled: boolean;
  staffCount: number;
  productCount: number | null;
  workstationSettings: WorkstationSettings;
  backupConfig: BackupConfig | null;
  onSaved: (next: ShopProfile) => void;
  onJumpToSection: (sectionId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<{ baseRevision: number; fields: ShopFormFields } | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const fields =
    draft && draft.baseRevision === profile.revision
      ? draft.fields
      : fieldsFromProfile(profile);

  function updateField<K extends keyof ShopFormFields>(key: K, value: ShopFormFields[K]) {
    setDraft({ baseRevision: profile.revision, fields: { ...fields, [key]: value } });
  }

  const categoryMeta =
    RETAIL_CATEGORY_OPTIONS.find(option => option.value === fields.retailCategory) ??
    RETAIL_CATEGORY_OPTIONS[0];

  const shopConfigured = Boolean(
    profile.businessName.trim() &&
      (profile.city.trim() || profile.addressLine.trim() || profile.ownerPhone.trim()),
  );
  const staffReady = staffCount > 1;
  const printerReviewed = Boolean(
    workstationSettings.printerName.trim() || workstationSettings.updatedAt,
  );
  const backupReady = Boolean(
    backupConfig?.destinationDir.trim() || backupConfig?.lastBackupAt,
  );
  const catalogReady = productCount !== null && productCount > 0;

  const readinessChecks = [
    {
      id: 'shop_profile' as OnboardingStep,
      label: 'Shop identity, address & GST settings',
      ready: shopConfigured,
      detail: profile.gstRegistered
        ? `GSTIN ${profile.gstin} · Default GST ${(profile.defaultTaxBps / 100).toFixed(0)}%`
        : `Unregistered / composition · INR · IST`,
      actionLabel: 'Edit shop profile',
      onAction: () => setExpanded(true),
    },
    {
      id: 'staff_setup' as OnboardingStep,
      label: 'Staff accounts & role boundaries',
      ready: staffReady,
      detail: staffReady
        ? `${staffCount} accounts configured (Owner + counter staff)`
        : 'Only Owner exists — add Cashier or Manager accounts for shift accountability',
      actionLabel: 'Open Staff & roles',
      onAction: () => onJumpToSection('desktop-section-admin'),
    },
    {
      id: 'workstation_printer' as OnboardingStep,
      label: 'Receipt paper width, printer & cash drawer',
      ready: printerReviewed,
      detail: `${workstationSettings.receiptLayout.toUpperCase()} paper · ${
        workstationSettings.printerName || 'Windows default printer'
      } · Drawer: ${workstationSettings.cashDrawerMode}`,
      actionLabel: 'Configure printer',
      onAction: () => onJumpToSection('desktop-section-admin'),
    },
    {
      id: 'backup_safety' as OnboardingStep,
      label: 'Encrypted local backup destination',
      ready: backupReady,
      detail: backupConfig?.lastBackupAt
        ? `Last verified backup: ${backupConfig.lastBackupAt.slice(0, 10)}`
        : backupConfig?.destinationDir
          ? `Folder: ${backupConfig.destinationDir}`
          : 'No backup folder or snapshot exported yet',
      actionLabel: 'Configure backup',
      onAction: () => onJumpToSection('desktop-section-backup'),
    },
    {
      id: 'catalog_ready' as OnboardingStep,
      label: 'Inventory catalog populated',
      ready: catalogReady,
      detail: catalogReady
        ? `${productCount} active items ready for counter billing`
        : productCount === null
          ? 'Catalog count will appear when available.'
          : '0 items — import CSV or add starter items',
      actionLabel: 'Import CSV / items',
      onAction: () => onJumpToSection('desktop-section-stock'),
    },
  ];

  const completedCount = readinessChecks.filter(item => item.ready).length;

  async function persistProfile(nextStep: OnboardingStep, markCompleted: boolean) {
    if (!canEdit || saving || disabled) return;
    setError('');
    setStatus('');
    if (!fields.businessName.trim()) {
      setError('Enter your shop or business name.');
      return;
    }
    const cleanGstin = fields.gstin.trim().toUpperCase();
    if (
      fields.gstRegistered &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)
    ) {
      setError('Enter a valid 15-character Indian GSTIN (for example 06AABCU9603R1ZM), or turn off GST registration.');
      return;
    }
    if (fields.postalCode.trim() && !/^[1-9][0-9]{5}$/.test(fields.postalCode.trim())) {
      setError('Enter a valid 6-digit Indian PIN code (for example 132103), or leave it blank.');
      return;
    }
    setSaving(true);
    try {
      const payload: SaveShopProfile = {
        expectedRevision: profile.revision,
        businessName: fields.businessName.trim(),
        retailCategory: fields.retailCategory,
        ownerPhone: fields.ownerPhone.trim(),
        ownerEmail: fields.ownerEmail.trim(),
        addressLine: fields.addressLine.trim(),
        city: fields.city.trim(),
        stateName: fields.stateName.trim(),
        postalCode: fields.postalCode.trim(),
        gstRegistered: fields.gstRegistered,
        gstin: fields.gstRegistered ? cleanGstin : '',
        defaultTaxBps: fields.defaultTaxBps,
        onboardingStep: markCompleted ? 'completed' : nextStep,
        onboardingCompleted: markCompleted,
      };
      const saved = await invoke<ShopProfile>('save_shop_profile', { r: payload });
      setDraft(null);
      onSaved(saved);
      setStatus(
        markCompleted
          ? 'Shop onboarding completed and saved to this encrypted PC.'
          : `Saved shop profile & checkpoint (${saved.onboardingStep.replace(/_/g, ' ')}) on this PC.`,
      );
      if (markCompleted) setExpanded(false);
    } catch (err: unknown) {
      setError(errorMessage(err, 'Could not save shop profile. Check the fields and retry.'));
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void persistProfile(fields.onboardingStep, profile.onboardingCompleted);
  }

  if (!canEdit) {
    return (
      <section className="panel shop-profile-summary-panel" aria-label="Shop profile summary">
        <div className="panel-head">
          <div>
            <p className="eyebrow">SHOP PROFILE · INR · IST</p>
            <h2>{profile.businessName}</h2>
          </div>
          <span className="status-pill saved">{categoryMeta.label}</span>
        </div>
        <p className="panel-note">
          {[profile.addressLine, profile.city, profile.stateName, profile.postalCode]
            .filter(Boolean)
            .join(', ') || 'Counter workstation configured locally'}
          {profile.gstRegistered && profile.gstin ? ` · GSTIN ${profile.gstin}` : ' · Unregistered / non-GST'}
          {` · Default tax ${(profile.defaultTaxBps / 100).toFixed(0)}%`}
        </p>
      </section>
    );
  }

  return (
    <section className="panel onboarding-panel" aria-labelledby="shop-onboarding-heading">
      <div className="panel-head">
        <div>
          <p className="eyebrow">
            {profile.onboardingCompleted
              ? 'SHOP PROFILE & OPERATIONAL READINESS'
              : `FIRST-TIME SHOP ONBOARDING · ${completedCount}/5 READY · RESUMABLE`}
          </p>
          <h2 id="shop-onboarding-heading">
            {profile.onboardingCompleted
              ? `${profile.businessName} — Shop setup & GST profile`
              : 'Set up your Indian retail shop on this PC'}
          </h2>
        </div>
        <button
          type="button"
          className="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(current => !current)}
        >
          {expanded ? 'Collapse shop setup' : 'Edit shop & GST profile'}
        </button>
      </div>

      <p className="panel-note">
        Every step saves directly to your encrypted SQLCipher database (`INR`, `Asia/Kolkata` IST). If power or setup is interrupted, Sornio resumes from your last saved checkpoint without losing progress.
      </p>

      <div className="onboarding-checklist" role="list" aria-label="Shop readiness checklist">
        {readinessChecks.map(item => (
          <div key={item.id} role="listitem" className={`onboarding-check-card${item.ready ? ' is-ready' : ''}`}>
            <div className="onboarding-check-top">
              <span className={`onboarding-badge${item.ready ? ' ready' : ' pending'}`}>
                {item.ready ? 'Ready' : 'Setup'}
              </span>
              <strong>{item.label}</strong>
            </div>
            <p className="field-hint">{item.detail}</p>
            <button type="button" className="ghost onboarding-jump-btn" onClick={item.onAction}>
              {item.actionLabel}
            </button>
          </div>
        ))}
      </div>

      {status ? (
        <p className="saved-banner" role="status">
          {status}
        </p>
      ) : null}
      {error ? (
        <p className="error-banner" role="alert">
          {error}
        </p>
      ) : null}

      {expanded ? (
        <form onSubmit={onSubmit} className="onboarding-form">
          <fieldset disabled={disabled || saving}>
            <div className="onboarding-grid">
              <div>
                <label htmlFor="shop-onboard-name">Registered / counter shop name</label>
                <input
                  id="shop-onboard-name"
                  maxLength={120}
                  required
                  value={fields.businessName}
                  onChange={e => updateField('businessName', e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="shop-onboard-category">Retail store category</label>
                <select
                  id="shop-onboard-category"
                  value={fields.retailCategory}
                  onChange={e => updateField('retailCategory', e.target.value as RetailCategory)}
                >
                  {RETAIL_CATEGORY_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="field-hint">{categoryMeta.hint}</p>
              </div>

              <div>
                <label htmlFor="shop-onboard-phone">Shop / Owner phone (India)</label>
                <input
                  id="shop-onboard-phone"
                  maxLength={20}
                  placeholder="+91 98120 00000"
                  value={fields.ownerPhone}
                  onChange={e => updateField('ownerPhone', e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="shop-onboard-email">Business email (optional)</label>
                <input
                  id="shop-onboard-email"
                  type="email"
                  maxLength={120}
                  placeholder="shop@example.in"
                  value={fields.ownerEmail}
                  onChange={e => updateField('ownerEmail', e.target.value)}
                />
              </div>

              <div className="onboarding-span-2">
                <label htmlFor="shop-onboard-address">Shop street / market address</label>
                <input
                  id="shop-onboard-address"
                  maxLength={200}
                  placeholder="Shop No. 14, Main Bazar, Near Clock Tower"
                  value={fields.addressLine}
                  onChange={e => updateField('addressLine', e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="shop-onboard-city">City / town</label>
                <input
                  id="shop-onboard-city"
                  maxLength={80}
                  placeholder="Panipat"
                  value={fields.city}
                  onChange={e => updateField('city', e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="shop-onboard-state">State / UT</label>
                <input
                  id="shop-onboard-state"
                  list="indian-states-list"
                  maxLength={80}
                  placeholder="Haryana"
                  value={fields.stateName}
                  onChange={e => updateField('stateName', e.target.value)}
                />
                <datalist id="indian-states-list">
                  {INDIAN_STATE_NAMES.map(name => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="shop-onboard-pincode">PIN code (6 digits)</label>
                <input
                  id="shop-onboard-pincode"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="132103"
                  value={fields.postalCode}
                  onChange={e => updateField('postalCode', e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="shop-onboard-tax-slab">Default invoice GST slab</label>
                <select
                  id="shop-onboard-tax-slab"
                  value={String(fields.defaultTaxBps)}
                  onChange={e => updateField('defaultTaxBps', Number(e.target.value))}
                >
                  {GST_TAX_SLAB_OPTIONS.map(slab => (
                    <option key={slab.bps} value={String(slab.bps)}>
                      {slab.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="onboarding-span-2 gst-toggle-box">
                <label className="checkbox-inline" htmlFor="shop-onboard-gst-registered">
                  <input
                    id="shop-onboard-gst-registered"
                    type="checkbox"
                    checked={fields.gstRegistered}
                    onChange={e => {
                      const checked = e.target.checked;
                      setDraft({
                        baseRevision: profile.revision,
                        fields: {
                          ...fields,
                          gstRegistered: checked,
                          gstin: checked ? fields.gstin : '',
                        },
                      });
                    }}
                  />
                  <span>Shop is GST-registered (print GSTIN on tax invoices)</span>
                </label>

                {fields.gstRegistered ? (
                  <div className="gst-input-wrap">
                    <label htmlFor="shop-onboard-gstin">15-character GSTIN</label>
                    <input
                      id="shop-onboard-gstin"
                      maxLength={15}
                      placeholder="06AABCU9603R1ZM"
                      value={fields.gstin}
                      onChange={e => updateField('gstin', e.target.value.toUpperCase())}
                    />
                    <p className="field-hint">
                      Validated natively: 2-digit state code + 10-character PAN + entity code + Z + check digit.
                    </p>
                  </div>
                ) : (
                  <p className="field-hint">
                    Leave unchecked for unregistered / composition retail counters; bills print without a GSTIN claim.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="shop-onboard-step">Current onboarding checkpoint</label>
                <select
                  id="shop-onboard-step"
                  value={fields.onboardingStep}
                  onChange={e => updateField('onboardingStep', e.target.value as OnboardingStep)}
                >
                  {STEP_LABELS.map(step => (
                    <option key={step.id} value={step.id}>
                      Step {step.number}: {step.title}
                    </option>
                  ))}
                  <option value="completed">Completed — Counter ready</option>
                </select>
              </div>

              <div>
                <label>Regional &amp; currency standard</label>
                <p className="readonly-chip">
                  INR (₹ integer paise) · Asia/Kolkata (IST +05:30)
                </p>
              </div>
            </div>

            <div className="actions">
              <button type="submit">
                {saving ? 'Saving shop profile…' : 'Save shop profile'}
              </button>
              {!profile.onboardingCompleted ? (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void persistProfile('completed', true)}
                >
                  Mark shop setup complete
                </button>
              ) : (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void persistProfile('shop_profile', false)}
                >
                  Reopen onboarding checklist
                </button>
              )}
            </div>
          </fieldset>
        </form>
      ) : null}
    </section>
  );
}
