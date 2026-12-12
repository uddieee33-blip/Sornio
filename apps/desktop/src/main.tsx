import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { CounterWorkspace, type CounterTab } from './CounterWorkspace';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { WorkspaceOverview, type OverviewFinanceState } from './WorkspaceOverview';
import type { Overview as FinanceOverview } from './finance-types';
import { AccessGate } from './AccessGate';
import { errorCode, errorMessage } from './access';
import { I18nProvider, LanguagePicker, useI18n } from './i18n';
import { AppearancePicker } from './AppearancePicker';
import { getAppearance, type AppearanceMode } from './appearance';
import { SettingsCategoryHeader, SettingsHub, settingsCategoriesFor, hasVisibleSettingsCategory, type SettingsCategory, type SettingsReadiness } from './SettingsHub';
import {
  IconChevron, IconCounter, IconCustomers, IconFinance, IconPayments,
  IconOverview, IconSearch, IconSettings, IconStock, IconSuppliers, IconTables,
} from './icons';
import type { Draft, Snapshot } from './workspace-types';
import brandIcon from '../../../public/brand/icon-192.png';
import './theme.css';
import './style.css';
import './r28-workspace.css';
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
  // A staff session never reaches the owner-only categories, and the owner
  // returning must not find the last staff selection still active.
  const [settingsOwner, setSettingsOwner] = useState(owner);
  if (settingsOwner !== owner) {
    setSettingsOwner(owner);
    if (settingsCategory !== 'all') setSettingsCategory('all');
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
  // R28.5: only categories whose panel actually renders may be reachable. A
  // store that has not finished onboarding must not see an empty "Billing and
  // taxes" heading, and a category that becomes available later (first saved
  // draft, completed shop profile) must return to the landing without a reload.
  // The list is recomputed whenever readiness changes; `effectiveSettingsCategory`
  // below is what keeps a stale selection from pointing at a hidden category.
  const settingsReadiness: SettingsReadiness = {
    snapshot: Boolean(native && snapshot),
    shopProfile: Boolean(native && snapshot && shopProfile && (shopProfile.onboardingCompleted || !owner)),
  };
  const visibleSettingsCategories = settingsCategoriesFor(owner)
    .filter(category => hasVisibleSettingsCategory(category.id, settingsReadiness));
  // Derived during render rather than corrected in an effect: a selection that
  // is no longer reachable simply reads as the full list, so no cascading
  // setState is needed and the page can never show a hidden category.
  const effectiveSettingsCategory = settingsCategory !== 'all'
    && !visibleSettingsCategories.some(category => category.id === settingsCategory)
    ? 'all'
    : settingsCategory;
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
  /** The catalogue the stock screen is currently showing, for its own title. */
  const reportCounts = useCallback((count: number, outOfStock: number) => {
    setProductCount(count);
    setOutOfStockCount(outOfStock);
  }, []);
  /** Bills held at this counter, read natively; null when the read failed. */
  const [heldCount, setHeldCount] = useState<number | null>(null);
  /** Which counter job is open, so the page header names it honestly. */
  const [counterTab, setCounterTab] = useState<CounterTab>('sell');
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** Bumped to ask the counter to open its saved-receipt search. */
  const [receiptRequest, setReceiptRequest] = useState(0);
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

  // The number of bills waiting to be resumed. A refusal leaves the badge
  // blank rather than showing a made-up count.
  useEffect(() => {
    if (!native || !snapshot) return;
    let current = true;
    void invoke<unknown[]>('list_local_held_bills', {}).then(rows => {
      if (current) setHeldCount(rows.length);
    }).catch((error: unknown) => {
      if (!current) return;
      if (errorCode(error) === 'locked') { onLocked(); return; }
      setHeldCount(null);
    });
    return () => { current = false; };
  }, [native, snapshot, checkoutRefresh, inventoryRefresh, onLocked]);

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
  const counterTitle = counterTab === 'payments' ? t('Take payment')
    : counterTab === 'accounts' ? t('Find a customer')
      : counterTab === 'items' ? t('Correct an item')
        : counterTab === 'history' ? t('Saved copies')
          : counterTab === 'activity' ? t('Cashier activity')
            : t('Counter');
  const areaTitle = workArea === 'overview' ? t('Your day, at a glance.')
    : workArea === 'restaurant' ? t('Tables & kitchen')
      : workArea === 'counter' ? counterTitle
        : workArea === 'stock' ? translate(businessProfile(draft.businessType).stockLabel)
          : workArea === 'customers' ? translate(businessProfile(draft.businessType).customerLabel)
            : workArea === 'suppliers' ? t('Suppliers & purchases')
              : workArea === 'operations' ? t('Payments & closing')
                : workArea === 'finance' ? t('Finance')
                  : owner ? t('Business & settings') : t('My access');
  const counterDescription = counterTab === 'payments' ? t('Take money, match it, and close the day.')
    : counterTab === 'accounts' ? t('Look up a customer, their balance and statement.')
      : counterTab === 'items' ? t('Fix a wrong name, price or count without changing a sale.')
        : counterTab === 'history' ? t('Reopen a held bill, a saved receipt or an earlier saved copy.')
          : counterTab === 'activity' ? t('See what this counter recorded today.')
            : t('Choose the next task from a focused workspace.');
  const areaDescription = workArea === 'overview' ? t('Choose the next task from a focused workspace.')
    : workArea === 'counter' ? counterDescription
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

  /**
   * Locking is an imperative action: it may prompt for unsaved edits, then call
   * the native lock. It is a stable callback so both the top bar and the command
   * palette can offer it without rebuilding the menu on every keystroke.
   */
  const lock = useCallback(async (discard = false) => {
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
  }, [busy, dirty, native, onLocked]);

  const openCounterJob = useCallback((job: CounterTab, focusId?: string) => {
    if (busy) return;
    setCounterTab(job);
    navigateTo('counter', focusId ?? (job === 'sell' ? 'checkout-search' : `workspace-tab-${job}`));
  }, [busy, navigateTo]);

  /**
   * The palette lists exactly the destinations this role's rail already
   * renders. It is a faster way to press the same control, never a new
   * permission and never a second place a job can live.
   */
  const commands = useMemo<PaletteCommand[]>(() => {
    const list: PaletteCommand[] = [
      { id: 'nav-overview', label: t('Overview'), group: t('Go to'), keywords: 'home day dashboard start', run: () => navigateTo('overview') },
      { id: 'job-sell', label: t('Start a sale'), group: t('Counter'), keywords: 'bill checkout new sale scan f2 invoice', shortcut: 'F2', run: () => openCounterJob('sell', 'checkout-search') },
      { id: 'job-payments', label: t('Take payment'), group: t('Counter'), keywords: 'upi card split cash collect money tend', run: () => openCounterJob('payments') },
      { id: 'job-accounts', label: t('Find a customer'), group: t('Counter'), keywords: 'customer udhar udhaar khata credit balance statement', run: () => openCounterJob('accounts') },
      { id: 'job-items', label: t('Correct an item'), group: t('Counter'), keywords: 'price stock count product sku fix', run: () => openCounterJob('items') },
      { id: 'job-history', label: t('Find a saved receipt'), group: t('Counter'), keywords: 'reprint receipt held bill resume', run: () => { setReceiptRequest(value => value + 1); openCounterJob('history'); } },
      { id: 'job-activity', label: t('Cashier activity'), group: t('Counter'), keywords: 'closing drawer audit z report cash', run: () => openCounterJob('activity') },
      { id: 'nav-stock', label: translate(businessProfile(draft.businessType).stockLabel), group: t('Go to'), keywords: 'items products stock inventory price gst barcode', run: () => navigateTo('stock') },
      { id: 'nav-customers', label: translate(businessProfile(draft.businessType).customerLabel), group: t('Go to'), keywords: 'customer khata udhar udhaar credit ledger', run: () => navigateTo('customers') },
      { id: 'nav-suppliers', label: t('Suppliers & purchases'), group: t('Go to'), keywords: 'supplier purchase order receive vendor', run: () => navigateTo('suppliers') },
      { id: 'nav-operations', label: t('Payments & closing'), group: t('Go to'), keywords: 'day close drawer cash float z report', run: () => navigateTo('operations') },
    ];
    if (canSeeFinance) {
      list.push(
        { id: 'nav-finance', label: t('Finance'), group: t('Go to'), keywords: 'reports profit gst cashbook reconcile', run: () => navigateTo('finance') },
        { id: 'finance-expenses', label: t('Record an expense'), group: t('Finance'), keywords: 'expense spend purchase bill', run: () => openFinanceTab('expenses') },
        { id: 'finance-cashbook', label: t('Cashbook'), group: t('Finance'), keywords: 'cash entries movements', run: () => openFinanceTab('cashbook') },
      );
    }
    list.push({ id: 'nav-settings', label: owner ? t('Business & settings') : t('My access'), group: t('Go to'), keywords: 'setup gst profile printer backup language', run: () => navigateTo('settings') });
    return list;
  }, [canSeeFinance, draft.businessType, navigateTo, openCounterJob, openFinanceTab, owner, t, translate]);

  /**
   * The device actions are offered from the same menu but built at render, so
   * the imperative lock can stay a plain closure over the shell's own state.
   */
  const paletteCommands: PaletteCommand[] = [
    ...commands,
    { id: 'action-lock', label: t('Lock workspace'), group: t('This device'), keywords: 'sign out lock secure', run: () => void lock() },
  ];

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      const editable = event.target instanceof HTMLElement
        && (event.target.matches('input, textarea, select') || event.target.isContentEditable);
      // The palette is the one command surface that works from anywhere,
      // including from inside a field the cashier is already typing in.
      const paletteKey = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
        && (event.key.toLowerCase() === 'k' || event.key.toLowerCase() === 'p');
      if (paletteKey && !event.defaultPrevented) {
        event.preventDefault();
        if (!busy) setPaletteOpen(true);
        return;
      }
      if (event.defaultPrevented || busy || lockPrompt || reopenPrompt) return;
      const plainF2 = event.key === 'F2' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
      const commandFind = event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
      if (!plainF2 && !(commandFind && !editable)) return;
      // A cashier already looking at the sell stage is where F2 goes; keep
      // their focus exactly where it is instead of yanking it back to item
      // search. From any other work area F2 always returns to the till.
      if (workArea === 'counter' && counterTab === 'sell') return;
      event.preventDefault();
      openCounterJob('sell', 'checkout-search');
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [busy, lockPrompt, reopenPrompt, workArea, counterTab, openCounterJob]);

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
          aria-current={workArea === id ? 'page' : undefined} aria-describedby={`nav-${id}-hint`}
          aria-disabled={busy || undefined} onClick={event => {
            event.preventDefault();
            if (id === 'counter') openCounterJob(counterTab);
            else navigateTo(id);
          }}><Icon className="rail-icon"/><span className="rail-link-label">{label}</span>
          {id === 'counter' && heldCount ? <span className="rail-badge" aria-hidden="true">{heldCount}</span> : null}
          {id === 'counter' && heldCount ? <span id={`nav-${id}-hint`} className="sr-only">{t('{{0}} held bill(s) waiting', [heldCount])}</span> : null}
        </a>)}
      </div>)}</nav>
      <div className="rail-bottom"><span className="status-dot"/> {t('Built for your counter.')}<p>Local review · 0.4.0</p></div>
    </aside>
    <main id="main" aria-busy={busy}>
      <header className="topbar"><span className="operator-context"><strong>{session.businessName}</strong><span>{session.principal.displayName} · {translate(session.principal.role.replaceAll("_", " "))}</span></span><div className="topbar-actions">
        <button type="button" className="quiet-button topbar-search" disabled={busy} aria-keyshortcuts="Control+K Meta+K" onClick={() => setPaletteOpen(true)}><IconSearch/><span className="topbar-action-label">{t('Find a task')}</span><kbd aria-hidden="true">Ctrl K</kbd></button>
        <span className="chip"><span className="status-dot"/> {t('On this PC')}</span><button type="button" className="quiet-button" disabled={busy} onClick={() => void lock()}>{t('Lock workspace')}</button></div></header>
      <div className={workArea === 'counter' ? 'page counter-page' : 'page'}>
        <div className="heading"><div><h1 id="page-heading">{areaTitle}</h1><p className="intro">{areaDescription}</p></div><span className="review-label">{t('Use test data only')}</span></div>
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
            onOpenCounter={() => openCounterJob('sell', 'checkout-search')}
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
        {/* The counter stays mounted so a saved sale, a held bill and an
            in-progress cart survive a trip to another work area. `active` only
            decides whether the till may read the cashier state again. */}
        <section id="area-counter" tabIndex={-1} aria-label="Counter" aria-labelledby="page-heading" hidden={workArea !== 'counter'}>{native && snapshot ?
          <CounterWorkspace
            active={workArea === 'counter'}
            tab={counterTab}
            session={session}
            busy={busy}
            workstationSettings={workstationSettings}
            printers={printers}
            shopProfile={shopProfile}
            checkoutRefresh={checkoutRefresh}
            openReceipts={receiptRequest}
            customerRefresh={customerRefresh}
            retailRefresh={retailRefresh}
            heldCount={heldCount}
            onLocked={onLocked}
            onCheckoutDirty={setCheckoutDirty}
            onCheckoutBusy={setCheckoutBusy}
            onPosted={refreshInventory}
            onCustomerBusy={setCustomerBusy}
            onCustomerDirty={setCustomerDirty}
            onCustomerChanged={refreshCheckout}
            onRetailBusy={setRetailBusy}
            onRetailDirty={setRetailDirty}
            onRetailChanged={retailChanged}
            onFindReceipt={() => { setReceiptRequest(value => value + 1); openCounterJob('sell', 'receipt-lookup'); }}
            onOpenActivity={() => openCounterJob('payments')}
            onOpenSavedCopies={() => { setSettingsCategory('advanced'); navigateTo('settings'); }}
            onOpenStock={() => navigateTo('stock')}
            onOpenFinance={() => openFinanceTab('overview')}
            onCounterTab={setCounterTab}
          /> : null}</section>
        <section id="area-stock" tabIndex={-1} aria-label="Items and stock" aria-labelledby="page-heading" hidden={workArea !== 'stock'}>{native && snapshot ? <InventoryPanel canAdd={canAdd} canCorrect={canCorrect} canManageGst={owner} refreshToken={inventoryRefresh} onSaved={refreshCheckout} disabled={busy} onLocked={onLocked} onDirtyChange={setCatalogDirty} onBusyChange={setCatalogBusy} onCountChange={reportCounts}/> : null}{native && snapshot && hasCapability(draft.businessType, 'stockReview') ? <GroceryStockPanel refreshToken={inventoryRefresh} onLocked={onLocked}/> : null}</section>
        <section id="area-customers" tabIndex={-1} aria-label="Customers and udhaar" aria-labelledby="page-heading" hidden={workArea !== 'customers'}>{native && snapshot ? <CustomerPanel role={session.principal.role} disabled={busy} refreshToken={customerRefresh} onChanged={refreshCheckout} onBusyChange={setCustomerBusy} onDirtyChange={setCustomerDirty}/> : null}</section>
        <section id="area-suppliers" tabIndex={-1} aria-label="Suppliers and purchases" aria-labelledby="page-heading" hidden={workArea !== 'suppliers'}>{native && snapshot ? <SupplierPanel role={session.principal.role} disabled={busy} refreshToken={supplierRefresh} onChanged={refreshInventory} onBusyChange={setSupplierBusy} onDirtyChange={setSupplierDirty}/> : null}</section>
        <section id="area-operations" tabIndex={-1} aria-label="Payments and closing" aria-labelledby="page-heading" hidden={workArea !== 'operations'}>{native && snapshot ? <RetailPanel session={session} disabled={busy} refreshToken={retailRefresh} workstationSettings={workstationSettings} shopProfile={shopProfile} onChanged={retailChanged} onBusyChange={setRetailBusy} onDirtyChange={setRetailDirty}/> : null}</section>
        <section id="area-finance" tabIndex={-1} aria-label="Financial management" aria-labelledby="page-heading" hidden={workArea !== 'finance'}>{native && snapshot && canSeeFinance ? <FinancePanel activeTab={financeTab} onTabChange={setFinanceTab} session={session} disabled={busy} onLocked={onLocked} onBusyChange={setFinanceBusy} onDirtyChange={setFinanceDirty} onGstChanged={refreshCheckout}/> : null}</section>
        <section id="area-settings" tabIndex={-1} aria-label="Business and access" aria-labelledby="page-heading" hidden={workArea !== 'settings'}>
        <SettingsHub active={effectiveSettingsCategory} owner={owner} onSelect={setSettingsCategory} visibleCategories={visibleSettingsCategories.map(category => category.id)}/>
        <div className="settings-category" hidden={effectiveSettingsCategory !== 'all' && effectiveSettingsCategory !== 'my-business'}>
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
        <div className="settings-category" hidden={!(settingsReadiness.shopProfile && (effectiveSettingsCategory === 'all' || effectiveSettingsCategory === 'billing-taxes'))}>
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
        <div className="settings-category" hidden={effectiveSettingsCategory !== 'all' && effectiveSettingsCategory !== 'payments'}>
          <SettingsCategoryHeader category="payments"/>
          <div className="panel settings-shortcuts">
            <p className="muted">{t('Cash, UPI and card amounts are recorded at the counter and reviewed in Payments & closing.')}</p>
            <button type="button" className="quiet-button" disabled={busy} onClick={() => navigateTo('operations')}>{t('Open Payments & closing')}</button>
          </div>
        </div>
        <div className="settings-category" hidden={!(settingsReadiness.snapshot && (effectiveSettingsCategory === 'all' || effectiveSettingsCategory === 'language-appearance'))}>
          <SettingsCategoryHeader category="language-appearance"/>
        {native && snapshot ? <div className="panel"><LanguagePicker disabled={busy}/><AppearancePicker mode={appearance} disabled={busy} onSaved={setAppearance}/></div> : null}
        </div>
        <div className="settings-category" hidden={!(settingsReadiness.snapshot && (effectiveSettingsCategory === 'all' || effectiveSettingsCategory === 'printing-devices'))}>
          <SettingsCategoryHeader category="printing-devices"/>
        {native && snapshot ? <WorkstationSettingsPanel owner={owner} disabled={busy} settings={workstationSettings} printers={printers} onSaved={setWorkstationSettings} onPrintersChanged={setPrinters} onLocked={onLocked} onBusyChange={setWorkstationBusy} onDirtyChange={setWorkstationDirty}/> : null}
        </div>
        {owner ? <div className="settings-category" hidden={!(settingsReadiness.snapshot && (effectiveSettingsCategory === 'all' || effectiveSettingsCategory === 'staff-permissions'))}>
          <SettingsCategoryHeader category="staff-permissions"/>
        {native && snapshot ? <StaffPanel disabled={busy || credentialDirty} refreshToken={staffRefresh} onBusyChange={setStaffBusy} onDirtyChange={setStaffDirty} onStaffCountChange={setStaffCount}/> : null}
        </div> : null}
        <div className="settings-category" hidden={!(settingsReadiness.snapshot && (effectiveSettingsCategory === 'all' || effectiveSettingsCategory === 'backup-security'))}>
          <SettingsCategoryHeader category="backup-security"/>
        {native && snapshot ? <CredentialsPanel owner={owner} disabled={busy} blockedByDraft={otherDirty} onLocked={onLocked} onBusyChange={setCredentialBusy} onDirtyChange={setCredentialDirty} onStaffChanged={staffChanged}/> : null}
        {native && snapshot && owner ? <BackupPanel configured canConfigureSchedule={owner} backupConfig={backupConfig} onBackupConfigChange={setBackupConfig} disabled={busy || staffDirty || catalogDirty || draftDirty || checkoutDirty || customerDirty || retailDirty || supplierDirty || credentialDirty} onBusyChange={setBackupBusy} onDirtyChange={setBackupDirty} onRestored={onLocked} onLocked={onLocked}/> : null}
        </div>
        {owner ? <div className="settings-category" hidden={!(settingsReadiness.snapshot && (effectiveSettingsCategory === 'all' || effectiveSettingsCategory === 'advanced'))}>
          <SettingsCategoryHeader category="advanced"/>
        {native && snapshot ? <SavedCopies revision={snapshot.revision} disabled={busy} dirty={draftDirty} onLocked={onLocked} onRestore={(source) => void restore(source)}/> : null}
        </div> : null}</section>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={paletteCommands}
      />
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<I18nProvider><AccessGate>{(onLocked, session) => <App onLocked={onLocked} session={session}/>}</AccessGate></I18nProvider>);


