import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { isTauri } from '@tauri-apps/api/core';
import { invoke } from './native';
import type { PortalId } from '../../../packages/business-domain/src/business-types';
import { dailyWorkspace } from '../../../packages/business-domain/src/daily-workspace';
import { businessProfile, hasCapability } from '../../../packages/business-domain/src/business-profiles.ts';
import { RestaurantPanel } from './RestaurantPanel';
import { GroceryStockPanel } from './GroceryStockPanel';
import { SavedCopies } from './SavedCopies';
import { InventoryPanel } from './InventoryPanel';
import { RetailPanel } from './RetailPanel';
import { CustomerPanel } from './CustomerPanel';
import { SupplierPanel } from './SupplierPanel';
import { FinancePanel, type FinanceTab } from './FinancePanel';
import { StaffPanel } from './StaffPanel';
import { BackupPanel } from './BackupPanel';
import { CredentialsPanel } from './CredentialsPanel';
import { WorkstationSettingsPanel } from './WorkstationSettingsPanel';
import { ShopOnboardingPanel } from './ShopOnboardingPanel';
import { defaultWorkstationSettings } from './workstation-types';
import type { LocalPrinterInfo, WorkstationSettings } from './workstation-types';
import type { BackupConfig, ShopProfile } from './shop-types';
import type { Principal } from './native';
import type { Product } from './billing-types';
import type { LocalSession } from './native';
import { CheckoutPanel } from './CheckoutPanel';
import { WorkspaceOverview, type OverviewFinanceState } from './WorkspaceOverview';
import type { Overview as FinanceOverview } from './finance-types';
import { AccessGate } from './AccessGate';
import { errorCode, errorMessage } from './access';
import { I18nProvider, LanguagePicker, useI18n } from './i18n';
import { AppearancePicker } from './AppearancePicker';
import { getAppearance, type AppearanceMode } from './appearance';
import { SettingsCategoryHeader, SettingsHub, settingsCategoriesFor, type SettingsCategory } from './SettingsHub';
import {
  IconChevron, IconCounter, IconCustomers, IconFinance, IconPayments,
  IconOverview, IconSearch, IconSettings, IconStock, IconSuppliers, IconTables,
} from './icons';
import type { Draft, Snapshot } from './workspace-types';
import brandIcon from '../../../public/brand/icon-192.png';
import './theme.css';
import './style.css';
import './workspace.css';
import './quiet-precision.css';

type WorkArea = 'overview' | 'restaurant' | 'counter' | 'stock' | 'customers' | 'suppliers' | 'operations' | 'finance' | 'settings';
const empty: Draft = { businessName: '', businessType: 'kirana', note: '' };
function businessDateToday(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}
const types = [
  ['kirana', 'Grocery & kiryana'], ['general', 'General store'], ['cafe', 'Café & restaurant'],
  ['gym', 'Gym & fitness'], ['salon', 'Salon'], ['electronics', 'Electronics'],
  ['boutique', 'Boutique'], ['service', 'Services'],
] as const satisfies ReadonlyArray<readonly [PortalId, string]>;

function App({ onLocked, session }: { onLocked: (detail?: string) => void; session: LocalSession }) {
  const { t, translate } = useI18n();
  const [workArea, setWorkArea] = useState<WorkArea>('overview');
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceMode>(() => getAppearance());
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory>('all');
  const [financeTab, setFinanceTab] = useState<FinanceTab>('overview');
  const owner = session.principal.role === 'owner';
  const canAdd = session.principal.role !== 'cashier';
  const canCorrect = owner || session.principal.role === 'manager';
  const canSeeFinance = canCorrect;
  const native = isTauri();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const workspaceReady = snapshot !== null;
  const [draft, setDraft] = useState<Draft>(empty);
  const [status, setStatus] = useState<'opening' | 'ready' | 'saving' | 'error'>(native ? 'opening' : 'error');
  const [message, setMessage] = useState(native ? 'Opening your local workspace…' : 'Open the installed Windows app to use the local workspace.');
  const saving = useRef(false);
  const [reopenPrompt, setReopenPrompt] = useState(false);
  const [lockPrompt, setLockPrompt] = useState(false);
  const continueLockRef = useRef<HTMLButtonElement>(null);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (lockPrompt) continueLockRef.current?.focus(); }, [lockPrompt]);
  useEffect(() => { if (reopenPrompt) keepEditingRef.current?.focus(); }, [reopenPrompt]);
  const [settingsOwner, setSettingsOwner] = useState(owner);
  if (settingsOwner !== owner) {
    setSettingsOwner(owner);
    if (settingsCategory !== 'all' && !settingsCategoriesFor(owner).some(category => category.id === settingsCategory)) {
      setSettingsCategory('all');
    }
  }
  function dismissPrompt(kind: 'lock' | 'reopen') {
    if (kind === 'lock') setLockPrompt(false); else setReopenPrompt(false);
    const previous = restoreFocusRef.current;
    restoreFocusRef.current = null;
    queueMicrotask(() => {
      if (previous?.isConnected) previous.focus();
      else document.getElementById('checkout-search')?.focus();
    });
  }
  const [backupBusy, setBackupBusy] = useState(false), [backupDirty, setBackupDirty] = useState(false);
  const [catalogDirty, setCatalogDirty] = useState(false);
  const [credentialDirty, setCredentialDirty] = useState(false), [credentialBusy, setCredentialBusy] = useState(false), [staffRefresh, setStaffRefresh] = useState(0);
  const [staffDirty, setStaffDirty] = useState(false), [staffBusy, setStaffBusy] = useState(false);
  const staffChanged = useCallback(() => setStaffRefresh(value => value + 1), []);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [checkoutDirty, setCheckoutDirty] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [customerBusy, setCustomerBusy] = useState(false);
  const [customerDirty, setCustomerDirty] = useState(false);
  const [supplierBusy, setSupplierBusy] = useState(false);
  const [supplierDirty, setSupplierDirty] = useState(false);
  const [supplierRefresh, setSupplierRefresh] = useState(0);
  const [financeBusy, setFinanceBusy] = useState(false);
  const [financeDirty, setFinanceDirty] = useState(false);
  const [workstationBusy, setWorkstationBusy] = useState(false);
  const [workstationDirty, setWorkstationDirty] = useState(false);
  const [workstationSettings, setWorkstationSettings] = useState<WorkstationSettings>(defaultWorkstationSettings);
  const [printers, setPrinters] = useState<LocalPrinterInfo[]>([]);
  const [shopProfile, setShopProfile] = useState<ShopProfile | null>(null);
  const [backupConfig, setBackupConfig] = useState<BackupConfig | null>(null);
  const [staffCount, setStaffCount] = useState(1);
  const [productCount, setProductCount] = useState<number | null>(null);
  const [outOfStockCount, setOutOfStockCount] = useState<number | null>(null);
  const [overviewFinance, setOverviewFinance] = useState<FinanceOverview | null>(null);
  const [overviewFinanceState, setOverviewFinanceState] = useState<OverviewFinanceState>('loading');
  const [retailBusy, setRetailBusy] = useState(false), [retailDirty, setRetailDirty] = useState(false), [retailRefresh, setRetailRefresh] = useState(0);
  const [customerRefresh, setCustomerRefresh] = useState(0);
  const [inventoryRefresh, setInventoryRefresh] = useState(0);
  const [checkoutRefresh, setCheckoutRefresh] = useState(0);
  const refreshInventory = useCallback(() => { setInventoryRefresh(value => value + 1); setCustomerRefresh(value => value + 1); setRetailRefresh(value => value + 1); setSupplierRefresh(value => value + 1); }, []);
  const refreshCheckout = useCallback(() => { setCheckoutRefresh(value => value + 1); setRetailRefresh(value => value + 1); }, []);
  const retailChanged = useCallback(() => { setCheckoutRefresh(value => value + 1); setInventoryRefresh(value => value + 1); setCustomerRefresh(value => value + 1); }, []);
  const draftDirty = snapshot !== null && JSON.stringify(draft) !== JSON.stringify(snapshot.draft ?? empty);
  const otherDirty = backupDirty || staffDirty || catalogDirty || draftDirty || checkoutDirty || customerDirty || retailDirty || supplierDirty || workstationDirty || financeDirty;
  const dirty = otherDirty || credentialDirty;

  useEffect(() => {
    if (!native) return;
    let current = true;
    invoke<Snapshot>('load_workspace').then((saved) => {
      if (!current) return;
      setSnapshot(saved); setDraft(saved.draft ?? empty); setStatus('ready');
      setMessage(saved.draft ? 'Your saved draft is ready on this PC.' : 'Your local workspace is ready.');
      void invoke<WorkstationSettings>('read_workstation_settings').then((ws) => {
        if (current) setWorkstationSettings(ws);
      }).catch(() => undefined);
      void invoke<LocalPrinterInfo[]>('list_local_printers').then((detected) => {
        if (current) setPrinters(detected);
      }).catch(() => undefined);
      void invoke<ShopProfile>('read_shop_profile').then((profile) => {
        if (current) setShopProfile(profile);
      }).catch(() => undefined);
      void invoke<Product[]>('list_local_products').then((items) => {
        if (current) {
          setProductCount(items.length);
          setOutOfStockCount(items.filter(item => item.stockMilli <= 0).length);
        }
      }).catch(() => undefined);
      if (owner) {
        void invoke<BackupConfig>('read_backup_config').then((cfg) => {
          if (current) setBackupConfig(cfg);
        }).catch(() => undefined);
        void invoke<Principal[]>('list_local_staff').then((rows) => {
          if (current) setStaffCount(rows.length);
        }).catch(() => undefined);
      }
    }).catch((error: unknown) => {
      if (current) {
        if (errorCode(error) === 'locked') { onLocked(); return; }
        setStatus('error'); setMessage(errorMessage(error, 'The local workspace could not be opened.'));
      }
    });
    return () => { current = false; };
  }, [native, onLocked, owner]);

  useEffect(() => {
    if (!native) return;
    let current = true;
    void invoke<Product[]>('list_local_products').then((items) => {
      if (current) {
        setProductCount(items.length);
        setOutOfStockCount(items.filter(item => item.stockMilli <= 0).length);
      }
    }).catch(() => undefined);
    return () => { current = false; };
  }, [native, inventoryRefresh, checkoutRefresh]);

  useEffect(() => {
    if (!native || !workspaceReady || !canSeeFinance || workArea !== 'overview') return;
    let current = true;
    const today = businessDateToday();
    void Promise.resolve().then(() => {
      if (!current) return null;
      setOverviewFinanceState('loading');
      return invoke<FinanceOverview>('read_finance_overview', { from: today, to: today });
    }).then((report) => {
      if (!current || !report) return;
      setOverviewFinance(report);
      setOverviewFinanceState('ready');
    }).catch((error: unknown) => {
      if (!current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setOverviewFinance(null);
      setOverviewFinanceState('error');
    });
    return () => { current = false; };
  }, [native, workspaceReady, canSeeFinance, workArea, inventoryRefresh, checkoutRefresh, retailRefresh, onLocked]);

  const jumpToSection = useCallback((sectionId: string) => {
    const destinations: Record<string, { area: WorkArea; settings?: SettingsCategory }> = {
      'desktop-section-stock': { area: 'stock' },
      'desktop-section-admin': { area: 'settings', settings: 'all' },
      'desktop-section-backup': { area: 'settings', settings: 'backup-security' },
    };
    const destination = destinations[sectionId];
    if (!destination) return;
    setWorkArea(destination.area);
    if (destination.settings) setSettingsCategory(destination.settings);
    requestAnimationFrame(() => {
      const target = document.getElementById(`area-${destination.area}`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!native || !snapshot || saving.current || !draftDirty) return;
    saving.current = true; setStatus('saving'); setMessage('Saving to this PC…');
    try {
      const saved = await invoke<Snapshot>('save_workspace', { expectedRevision: snapshot.revision, draft });
      setSnapshot(saved); setDraft(saved.draft ?? empty); setStatus('ready'); setMessage('Saved to this PC. You can close and reopen Sornio.');
    } catch (error: unknown) {
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setStatus('error'); setMessage(errorMessage(error, 'The draft could not be saved. Keep this window open and try again.'));
    } finally { saving.current = false; }
  }

  async function reopen() {
    if (!native || saving.current) return;
    saving.current = true; setReopenPrompt(false); setStatus('opening'); setMessage('Reopening the saved draft…');
    try {
      const saved = await invoke<Snapshot>('load_workspace');
      setSnapshot(saved); setDraft(saved.draft ?? empty); setStatus('ready'); setMessage('Reopened the latest saved draft from this PC.');
    } catch (error: unknown) {
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setStatus('error'); setMessage(errorMessage(error, 'The saved draft could not be reopened. Your edits are still in this window.'));
    } finally { saving.current = false; }
  }

  async function restore(sourceRevision: number) {
    if (!native || !snapshot || saving.current || draftDirty) return;
    saving.current = true; setStatus('saving'); setMessage('Restoring your saved copy…');
    try {
      const saved = await invoke<Snapshot>('restore_workspace', { expectedRevision: snapshot.revision, sourceRevision });
      setSnapshot(saved); setDraft(saved.draft ?? empty); setStatus('ready');
      setMessage(`Restored saved copy ${sourceRevision} as revision ${saved.revision}.`);
    } catch (error: unknown) {
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setStatus('error'); setMessage(errorMessage(error, 'The saved copy could not be restored. Your current draft has been kept.'));
    } finally { saving.current = false; }
  }

  const busy = backupBusy || staffBusy || credentialBusy || retailBusy || customerBusy || checkoutBusy || catalogBusy || supplierBusy || workstationBusy || financeBusy || status === 'opening' || status === 'saving';
  const areaTitle = workArea === 'overview' ? t('Your day, at a glance.')
    : workArea === 'restaurant' ? t('Tables & kitchen')
      : workArea === 'counter' ? t('Counter')
        : workArea === 'stock' ? translate(businessProfile(draft.businessType).stockLabel)
          : workArea === 'customers' ? translate(businessProfile(draft.businessType).customerLabel)
            : workArea === 'suppliers' ? t('Suppliers & purchases')
              : workArea === 'operations' ? t('Payments & closing')
                : workArea === 'finance' ? t('Finance')
                  : owner ? t('Business & settings') : t('My access');
  const areaDescription = workArea === 'overview' ? t('Choose the next task from a focused workspace.')
    : workArea === 'counter' ? t('Find an item to sell')
      : workArea === 'stock' ? t('Add items, update prices, and record counted quantities.')
        : workArea === 'customers' ? t('Review customer balances and statements.')
          : workArea === 'suppliers' ? t('Create supplier orders, receive goods, and track invoices.')
            : workArea === 'operations' ? t('Review cash, digital payments, and close the day.')
              : workArea === 'finance' ? t('Review profit, GST, cashbook, and reconciliation.')
                : workArea === 'settings' ? t('Choose what to set up. Everything stays on this PC.')
                  : t('Tables, orders, and kitchen workflow.');
  const navigateTo = useCallback((area: WorkArea, focusId?: string) => {
    if (busy) return;
    setWorkArea(area);
    requestAnimationFrame(() => {
      const target = document.getElementById(focusId ?? `area-${area}`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  }, [busy]);
  const openFinanceTab = useCallback((tab: FinanceTab) => {
    setFinanceTab(tab);
    navigateTo('finance', `finance-tab-${tab}`);
  }, [navigateTo]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || busy || lockPrompt || reopenPrompt || workArea === 'counter') return;
      const plainF2 = event.key === 'F2' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
      const commandFind = event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
      const editable = event.target instanceof HTMLElement
        && (event.target.matches('input, textarea, select') || event.target.isContentEditable);
      if (!plainF2 && !(commandFind && !editable)) return;
      event.preventDefault();
      navigateTo('counter', 'checkout-search');
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [busy, lockPrompt, reopenPrompt, workArea, navigateTo]);

  async function lock(discard = false) {
    if (!native || saving.current || busy) return;
    if (dirty && !discard) {
      restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setLockPrompt(true);
      return;
    }
    saving.current = true; setStatus('saving'); setMessage('Locking this workspace…');
    try { await invoke('lock_workspace'); onLocked(); }
    catch (error: unknown) { setStatus('error'); setMessage(errorMessage(error, 'The workspace could not be locked. Keep this window open and retry.')); }
    finally { saving.current = false; }
  }

  return <div className={railCollapsed ? 'desktop-shell rail-collapsed' : 'desktop-shell'}>
    <a className="skip-link" href="#main">{t('Skip to workspace')}</a>
    <aside className="rail">
      <div className="rail-head">
        <a className="wordmark" href="#main" aria-label="Sornio workspace"><img className="brand-mark" src={brandIcon} alt="" width={38} height={38}/>Sornio</a>
        <button type="button" className="rail-collapse quiet-button" aria-label={railCollapsed ? t('Expand navigation') : t('Collapse navigation')} aria-expanded={!railCollapsed} disabled={busy} onClick={() => setRailCollapsed(value => !value)}>
          <IconChevron className={railCollapsed ? '' : 'rail-collapse-flip'}/>
        </button>
      </div>
      <div className="workspace-name"><span className="eyebrow">{t('THIS DEVICE')}</span><strong>{t('Local workspace')}</strong><span>{t('Windows foundation')}</span></div>
      <nav aria-label="Workspace">{([
        {
          id: 'workspace', label: t('Workspace'),
          items: [{ id: 'overview' as const, label: t('Overview'), Icon: IconOverview }],
        },
        {
          id: 'selling', label: t('Selling'),
          items: [
            ...(snapshot?.draft?.businessType === 'cafe' ? [{ id: 'restaurant' as const, label: t('Tables & kitchen'), Icon: IconTables }] : []),
            { id: 'counter' as const, label: t('Counter'), Icon: IconCounter },
          ],
        },
        {
          id: 'store', label: t('Store'),
          items: [
            { id: 'stock' as const, label: translate(businessProfile(draft.businessType).stockLabel), Icon: IconStock },
            { id: 'customers' as const, label: translate(businessProfile(draft.businessType).customerLabel), Icon: IconCustomers },
            { id: 'suppliers' as const, label: t('Suppliers & purchases'), Icon: IconSuppliers },
          ],
        },
        {
          id: 'money', label: t('Money'),
          items: [
            { id: 'operations' as const, label: t('Payments & closing'), Icon: IconPayments },
            ...(canSeeFinance ? [{ id: 'finance' as const, label: t('Finance'), Icon: IconFinance }] : []),
          ],
        },
        {
          id: 'admin', label: t('Admin'),
          items: [{ id: 'settings' as const, label: owner ? t('Business & settings') : t('My access'), Icon: IconSettings }],
        },
      ] as const).map(group => <div key={group.id} className="rail-group" role="group" aria-label={group.label}>
        <p className="rail-group-label" aria-hidden="true">{group.label}</p>
        {group.items.map(({ id, label, Icon }) => <a key={id} id={`nav-${id}`} href={`#area-${id}`} title={label} data-work-area={id}
          className={workArea === id ? 'selected' : ''} aria-controls={`area-${id}`}
          aria-current={workArea === id ? 'page' : undefined} aria-disabled={busy || undefined} onClick={event => {
            event.preventDefault();
            navigateTo(id, id === 'counter' ? 'checkout-search' : undefined);
          }}><Icon className="rail-icon"/><span className="rail-link-label">{label}</span></a>)}
      </div>)}</nav>
      <div className="rail-bottom"><span className="status-dot"/> {t('Built for your counter.')}<p>Local review · 0.4.0</p></div>
    </aside>
    <main id="main" aria-busy={busy}>
      <header className="topbar"><span className="operator-context">{session.businessName} · {session.principal.displayName} · {translate(session.principal.role.replaceAll("_", " "))}</span><div className="topbar-actions">
        <button type="button" className="quiet-button topbar-search" disabled={busy} onClick={() => navigateTo('counter', 'checkout-search')}><IconSearch/><span className="topbar-action-label">{t('Find an item to sell')}</span></button>
        <span className="chip"><span className="status-dot"/> {t('On this PC')}</span><button type="button" className="quiet-button" disabled={busy} onClick={() => void lock()}>{t('Lock workspace')}</button></div></header>
      <div className="page">
        <div className="heading"><div><p className="eyebrow">{t('SORNIO FOR WINDOWS')}</p><h1 id="page-heading">{areaTitle}</h1><p className="intro">{areaDescription}</p></div><span className="review-label">{t('Use test data only')}</span></div>
        <section className="status-panel" aria-label="Local storage status"><span className="status-icon" aria-hidden="true">↳</span><div><strong>{status === 'opening' ? t('Opening local storage') : snapshot ? t('Your draft stays on this device') : native ? t('Local storage needs attention') : t('Installed app required')}</strong><p role={status === 'error' ? 'alert' : 'status'} aria-live="polite">{translate(message)}</p></div><span className="revision">{snapshot ? t('Revision {{0}}', [snapshot.revision]) : t('Local only')}</span></section>
        {lockPrompt ? <section className="panel lock-prompt" role="group" aria-label="Lock unsaved workspace" onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); dismissPrompt('lock'); } }}><p>{t('Locking will discard your unsaved edits. Save them first, or discard them to lock.')}</p><button ref={continueLockRef} className="quiet-button" type="button" disabled={busy} onClick={() => dismissPrompt('lock')}>{t('Continue editing')}</button><button type="button" disabled={busy} onClick={() => void lock(true)}>{t('Discard edits and lock')}</button></section> : null}
        <section id="area-overview" tabIndex={-1} aria-label="Overview" aria-labelledby="page-heading" hidden={workArea !== 'overview'}>
          <WorkspaceOverview
            businessName={snapshot?.draft?.businessName || session.businessName}
            productCount={snapshot ? productCount : null}
            outOfStockCount={snapshot ? outOfStockCount : null}
            canSeeFinance={canSeeFinance}
            finance={overviewFinance}
            financeState={overviewFinanceState}
            disabled={busy || !native || !snapshot}
            onOpenCounter={() => navigateTo('counter', 'checkout-search')}
            onOpenStock={() => navigateTo('stock')}
            onOpenCustomers={() => navigateTo('customers')}
            onOpenSuppliers={() => navigateTo('suppliers')}
            onOpenPayments={() => navigateTo('operations')}
            onOpenExpenses={() => openFinanceTab('expenses')}
            onOpenReports={() => openFinanceTab('overview')}
          />
          {native && snapshot && shopProfile && !shopProfile.onboardingCompleted && owner ? (
            <ShopOnboardingPanel
              profile={shopProfile}
              canEdit={owner}
              disabled={busy}
              staffCount={staffCount}
              productCount={productCount}
              workstationSettings={workstationSettings}
              backupConfig={backupConfig}
              onSaved={setShopProfile}
              onJumpToSection={jumpToSection}
            />
          ) : null}
        </section>
        {native && snapshot?.draft?.businessType === 'cafe' ? <section id="area-restaurant" tabIndex={-1} aria-label="Restaurant" aria-labelledby="page-heading" hidden={workArea !== 'restaurant'}><RestaurantPanel username={session.principal.username} owner={owner} disabled={busy}/></section> : null}
        <section id="area-counter" tabIndex={-1} aria-label="Counter" aria-labelledby="page-heading" hidden={workArea !== 'counter'}>{native && snapshot ? <CheckoutPanel active={workArea === 'counter'} username={session.principal.username} customerRefreshToken={customerRefresh} disabled={busy} refreshToken={checkoutRefresh} workstationSettings={workstationSettings} printers={printers} shopProfile={shopProfile} onLocked={onLocked} onDirtyChange={setCheckoutDirty} onBusyChange={setCheckoutBusy} onPosted={refreshInventory}/> : null}</section>
        <section id="area-stock" tabIndex={-1} aria-label="Items and stock" aria-labelledby="page-heading" hidden={workArea !== 'stock'}>{native && snapshot && hasCapability(draft.businessType, 'stockReview') ? <GroceryStockPanel refreshToken={inventoryRefresh} onLocked={onLocked}/> : null}{native && snapshot ? <InventoryPanel canAdd={canAdd} canCorrect={canCorrect} canManageGst={owner} refreshToken={inventoryRefresh} onSaved={refreshCheckout} disabled={busy} onLocked={onLocked} onDirtyChange={setCatalogDirty} onBusyChange={setCatalogBusy}/> : null}</section>
        <section id="area-customers" tabIndex={-1} aria-label="Customers and udhaar" aria-labelledby="page-heading" hidden={workArea !== 'customers'}>{native && snapshot ? <CustomerPanel role={session.principal.role} disabled={busy} refreshToken={customerRefresh} onChanged={refreshCheckout} onBusyChange={setCustomerBusy} onDirtyChange={setCustomerDirty}/> : null}</section>
        <section id="area-suppliers" tabIndex={-1} aria-label="Suppliers and purchases" aria-labelledby="page-heading" hidden={workArea !== 'suppliers'}>{native && snapshot ? <SupplierPanel role={session.principal.role} disabled={busy} refreshToken={supplierRefresh} onChanged={refreshInventory} onBusyChange={setSupplierBusy} onDirtyChange={setSupplierDirty}/> : null}</section>
        <section id="area-operations" tabIndex={-1} aria-label="Payments and closing" aria-labelledby="page-heading" hidden={workArea !== 'operations'}>{native && snapshot ? <RetailPanel session={session} disabled={busy} refreshToken={retailRefresh} workstationSettings={workstationSettings} shopProfile={shopProfile} onChanged={retailChanged} onBusyChange={setRetailBusy} onDirtyChange={setRetailDirty}/> : null}</section>
        <section id="area-finance" tabIndex={-1} aria-label="Financial management" aria-labelledby="page-heading" hidden={workArea !== 'finance'}>{native && snapshot && canSeeFinance ? <FinancePanel activeTab={financeTab} onTabChange={setFinanceTab} session={session} disabled={busy} onLocked={onLocked} onBusyChange={setFinanceBusy} onDirtyChange={setFinanceDirty} onGstChanged={refreshCheckout}/> : null}</section>
        <section id="area-settings" tabIndex={-1} aria-label="Business and access" aria-labelledby="page-heading" hidden={workArea !== 'settings'}>
        <SettingsHub active={settingsCategory} owner={owner} onSelect={setSettingsCategory}/>
        <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'my-business'}>
          <SettingsCategoryHeader category="my-business"/>
        <div className="workspace-grid">
          {owner ? <form className="panel" onSubmit={(event) => void save(event)}>
            <div className="panel-heading"><div><p className="eyebrow">{t('FIRST WORKSPACE')}</p><h2>{t('Business preferences.')}</h2></div><span className="small-chip">{draftDirty ? t('Unsaved changes') : snapshot?.draft ? t('Saved') : t('New draft')}</span></div>
            <p className="muted">{t('Choose your business profile and keep a private workspace note on this device.')}</p>
            <fieldset disabled={!snapshot || busy}>
              <label htmlFor="business-name">{t('Business name')}</label><input id="business-name" autoComplete="organization" value={draft.businessName} maxLength={120} required placeholder={t('Your sample business')} onChange={(e) => setDraft({ ...draft, businessName: e.target.value })}/>
              <label htmlFor="business-type">{t('Business type')}</label><select aria-describedby="business-description" id="business-type" value={draft.businessType} onChange={(e) => setDraft({ ...draft, businessType: e.target.value as PortalId })}>{types.map(([id, label]) => <option key={id} value={id}>{translate(label)}</option>)}</select>
              <p id="business-description">{translate(dailyWorkspace(draft.businessType).description)} {translate(businessProfile(draft.businessType).onboarding)}</p>
              <label htmlFor="workspace-note">{t('Workspace note')}</label><textarea id="workspace-note" rows={5} maxLength={2000} placeholder={t('A note to find when you reopen Sornio…')} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })}/>
              <div className="form-footer"><p>{draftDirty ? t('Changes are not saved yet.') : t('Nothing leaves this PC in this build.')}</p><button type="submit" disabled={!draftDirty || !draft.businessName.trim()}>{status === 'saving' ? t('Saving…') : t('Save local draft')}<span aria-hidden="true">↗</span></button></div>
            </fieldset>
            {native ? <div className="reopen-actions">
              {reopenPrompt ? <div className="reopen-prompt" role="group" aria-label="Reopen saved draft" onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); dismissPrompt('reopen'); } }}>
                <p>{t('Your unsaved edits will be replaced by the latest saved draft.')}</p>
                <button ref={keepEditingRef} type="button" className="quiet-button" disabled={busy} onClick={() => dismissPrompt('reopen')}>{t('Keep editing')}</button>
                <button type="button" disabled={busy} onClick={() => void reopen()}>{t('Discard edits and reopen')}</button>
              </div> : <button className="quiet-button" type="button" disabled={busy} onClick={() => { if (draftDirty) { restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setReopenPrompt(true); } else void reopen(); }}>{t('Reopen saved draft')}</button>}
            </div> : null}
          </form> : null}
          <aside className="side-panel"><p className="eyebrow">{t("A STRONGER FOUNDATION")}</p><h2>{t("A home on")}<br/>{t("your desktop.")}</h2><p>{t("The app screens are included in the Windows package. Opening this workspace does not load the public website.")}</p><div className="divider"/><h3>{t("What this review includes")}</h3><ul><li>{t("Local draft save and reopen")}</li><li>{t("Encrypted device storage")}</li><li>{t("Password lock and unlock")}</li><li>{t("Local item and stock entry")}</li><li>{t("Cash and credit checkout")}</li></ul><p className="footnote">{t("Owner and staff access is enforced on this PC. LAN pairing and cloud backup are not enabled. This review does not replace your current business records.")}</p></aside>
        </div>
        </div>
        <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'billing-taxes'}>
          <SettingsCategoryHeader category="billing-taxes"/>
        {native && snapshot && shopProfile && (shopProfile.onboardingCompleted || !owner) ? (
          <ShopOnboardingPanel
            profile={shopProfile}
            canEdit={owner}
            disabled={busy}
            staffCount={staffCount}
            productCount={productCount}
            workstationSettings={workstationSettings}
            backupConfig={backupConfig}
            onSaved={setShopProfile}
            onJumpToSection={jumpToSection}
          />
        ) : null}
        </div>
        <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'payments'}>
          <SettingsCategoryHeader category="payments"/>
          <div className="panel settings-shortcuts">
            <p className="muted">{t('Cash, UPI and card amounts are recorded at the counter and reviewed in Payments & closing.')}</p>
            <button type="button" className="quiet-button" disabled={busy} onClick={() => navigateTo('operations')}>{t('Open Payments & closing')}</button>
          </div>
        </div>
        <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'language-appearance'}>
          <SettingsCategoryHeader category="language-appearance"/>
        {native && snapshot ? <div className="panel"><LanguagePicker disabled={busy}/><AppearancePicker mode={appearance} disabled={busy} onSaved={setAppearance}/></div> : null}
        </div>
        <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'printing-devices'}>
          <SettingsCategoryHeader category="printing-devices"/>
        {native && snapshot ? <WorkstationSettingsPanel owner={owner} disabled={busy} settings={workstationSettings} printers={printers} onSaved={setWorkstationSettings} onPrintersChanged={setPrinters} onLocked={onLocked} onBusyChange={setWorkstationBusy} onDirtyChange={setWorkstationDirty}/> : null}
        </div>
        {owner ? <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'staff-permissions'}>
          <SettingsCategoryHeader category="staff-permissions"/>
        {native && snapshot ? <StaffPanel disabled={busy || credentialDirty} refreshToken={staffRefresh} onBusyChange={setStaffBusy} onDirtyChange={setStaffDirty} onStaffCountChange={setStaffCount}/> : null}
        </div> : null}
        <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'backup-security'}>
          <SettingsCategoryHeader category="backup-security"/>
        {native && snapshot ? <CredentialsPanel owner={owner} disabled={busy} blockedByDraft={otherDirty} onLocked={onLocked} onBusyChange={setCredentialBusy} onDirtyChange={setCredentialDirty} onStaffChanged={staffChanged}/> : null}
        {native && snapshot && owner ? <BackupPanel configured canConfigureSchedule={owner} backupConfig={backupConfig} onBackupConfigChange={setBackupConfig} disabled={busy || staffDirty || catalogDirty || draftDirty || checkoutDirty || customerDirty || retailDirty || supplierDirty || credentialDirty} onBusyChange={setBackupBusy} onDirtyChange={setBackupDirty} onRestored={onLocked} onLocked={onLocked}/> : null}
        </div>
        {owner ? <div className="settings-category" hidden={settingsCategory !== 'all' && settingsCategory !== 'advanced'}>
          <SettingsCategoryHeader category="advanced"/>
        {native && snapshot ? <SavedCopies revision={snapshot.revision} disabled={busy} dirty={draftDirty} onLocked={onLocked} onRestore={(source) => void restore(source)}/> : null}
        </div> : null}</section>
      </div>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<I18nProvider><AccessGate>{(onLocked, session) => <App onLocked={onLocked} session={session}/>}</AccessGate></I18nProvider>);


