/**
 * Counter workspace — the counter's six real jobs, one at a time.
 *
 * Before R28 the counter was a single 1,300-line scroll: catalogue, cart,
 * payment, discounts, held bills, receipt lookup and returns all stacked in
 * one page. The founder's report was exact — overcrowded and website-like.
 *
 * This component does not change any of those workflows. It chooses which one
 * is visible, remembers the choice for the session, and hands the same props
 * to the same verified panels. Everything that touches money, stock, credit
 * or authorization stays inside CheckoutPanel / RetailPanel / CustomerPanel,
 * which are untouched.
 *
 * A count beside a tab is a *renderer-side display of a native count* the
 * panels already fetch, or a plain element count. No money is calculated here.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LocalPrinterInfo, WorkstationSettings } from './workstation-types';
import type { ShopProfile } from './shop-types';
import type { LocalSession } from './native';
import { CheckoutPanel } from './CheckoutPanel';
import { RetailPanel } from './RetailPanel';
import { CustomerPanel } from './CustomerPanel';
import { useI18n } from './i18n';
import { WorkspaceTabs, WorkspacePanel } from './workspaceTabs';

export type CounterTab = 'sell' | 'payments' | 'accounts' | 'items' | 'history' | 'activity';

/** The session's own memory of which counter job is open. */
const COUNTER_TAB_KEY = 'sornio.desktop.counter-tab';

function storedTab(): CounterTab {
  try {
    const raw = window.sessionStorage.getItem(COUNTER_TAB_KEY);
    return raw === 'payments' || raw === 'accounts' || raw === 'items' || raw === 'history' || raw === 'activity' ? raw : 'sell';
  } catch {
    return 'sell';
  }
}

export function CounterWorkspace({
  active = true,
  session,
  busy,
  workstationSettings,
  printers,
  shopProfile,
  checkoutRefresh,
  openReceipts,
  customerRefresh,
  retailRefresh,
  heldCount,
  onLocked,
  onCheckoutDirty,
  onCheckoutBusy,
  onPosted,
  onCustomerBusy,
  onCustomerDirty,
  onCustomerChanged,
  onRetailBusy,
  onRetailDirty,
  onRetailChanged,
  onFindReceipt,
  onOpenActivity,
  onOpenSavedCopies,
  onOpenStock,
  onOpenFinance,
  onCounterTab,
}: {
  /** False while another work area is open: the till may not read again. */
  active?: boolean;
  session: LocalSession;
  busy: boolean;
  workstationSettings: WorkstationSettings;
  printers: LocalPrinterInfo[];
  shopProfile: ShopProfile | null;
  checkoutRefresh: number;
  /** Increments when the saved-receipt panel is asked for from outside. */
  openReceipts: number;
  customerRefresh: number;
  retailRefresh: number;
  heldCount: number | null;
  onLocked: (detail?: string) => void;
  onCheckoutDirty: (dirty: boolean) => void;
  onCheckoutBusy: (busy: boolean) => void;
  onPosted: () => void;
  onCustomerBusy: (busy: boolean) => void;
  onCustomerDirty: (dirty: boolean) => void;
  onCustomerChanged: () => void;
  onRetailBusy: (busy: boolean) => void;
  onRetailDirty: (dirty: boolean) => void;
  onRetailChanged: () => void;
  /** Opens a saved receipt by exact ID in the sell stage. */
  onFindReceipt: () => void;
  /** Sends the operator to the day's cash and posting activity. */
  onOpenActivity: () => void;
  /** Sends the operator to Settings → Advanced for earlier saved copies. */
  onOpenSavedCopies: () => void;
  /** Sends the operator to Items & stock, where item edits belong. */
  onOpenStock: () => void;
  /** Sends the operator to Finance for reports and audit. */
  onOpenFinance: () => void;
  /** Reports the open counter job so the shell can label the page. */
  onCounterTab?: (tab: CounterTab) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<CounterTab>(storedTab);

  useEffect(() => {
    try { window.sessionStorage.setItem(COUNTER_TAB_KEY, tab); } catch { /* session memory only */ }
    onCounterTab?.(tab);
  }, [tab, onCounterTab]);

  const tabs = useMemo(() => [
    { id: 'sell', label: t('Sell') },
    { id: 'payments', label: t('Take payment') },
    { id: 'accounts', label: t('Find a customer') },
    { id: 'items', label: t('Correct an item') },
    { id: 'history', label: t('Saved copies'), hint: heldCount === null ? undefined : String(heldCount) },
    { id: 'activity', label: t('Cashier activity') },
  ], [t, heldCount]);

  const select = useCallback((id: string) => setTab(id as CounterTab), []);

  return <div className="counter-workspace">
    <WorkspaceTabs tabs={tabs} activeId={tab} label={t('Counter sections')} onSelect={select}/>
    <WorkspacePanel id="sell" activeId={tab} labelledBy="workspace-tab-sell">
      <CheckoutPanel active={active && tab === 'sell'} openReceipts={openReceipts} username={session.principal.username} customerRefreshToken={customerRefresh} disabled={busy} refreshToken={checkoutRefresh} workstationSettings={workstationSettings} printers={printers} shopProfile={shopProfile} onLocked={onLocked} onDirtyChange={onCheckoutDirty} onBusyChange={onCheckoutBusy} onPosted={onPosted}/>
    </WorkspacePanel>
    <WorkspacePanel id="payments" activeId={tab} labelledBy="workspace-tab-payments">
      <RetailPanel session={session} disabled={busy} refreshToken={retailRefresh} workstationSettings={workstationSettings} shopProfile={shopProfile} onChanged={onRetailChanged} onBusyChange={onRetailBusy} onDirtyChange={onRetailDirty}/>
    </WorkspacePanel>
    <WorkspacePanel id="accounts" activeId={tab} labelledBy="workspace-tab-accounts">
      <CustomerPanel role={session.principal.role} disabled={busy} refreshToken={customerRefresh} onChanged={onCustomerChanged} onBusyChange={onCustomerBusy} onDirtyChange={onCustomerDirty}/>
    </WorkspacePanel>
    <WorkspacePanel id="items" activeId={tab} labelledBy="workspace-tab-items">
      <section className="panel handoff-panel" aria-labelledby="counter-items-heading">
        <h2 id="counter-items-heading">{t('Item and price corrections')}</h2>
        <p className="muted">{t('Names, prices, stock counts and GST details are edited in one place, so a price is never updated twice or in two ways.')}</p>
        <button type="button" className="quiet-button" onClick={onOpenStock} data-open-stock>{t('Open Items & stock')}</button>
      </section>
    </WorkspacePanel>
    <WorkspacePanel id="history" activeId={tab} labelledBy="workspace-tab-history">
      <section className="panel handoff-panel" aria-labelledby="counter-history-heading">
        <h2 id="counter-history-heading">{t('Saved receipts and resumes')}</h2>
        <p className="muted">{heldCount === null
          ? t('Bills held at this counter and receipts saved on this PC appear here.')
          : t('{{0}} bill(s) are held at this counter. Reopen a saved receipt by its exact ID, or restore an earlier saved copy of this workspace.', [heldCount])}</p>
        <div className="handoff-actions">
          {/* Reopening a receipt is checkout work, so this opens the till's own
              saved-receipt panel instead of a second, thinner copy of it. */}
          <button type="button" className="quiet-button" onClick={onFindReceipt} data-open-receipt>{t('Find saved receipt')}</button>
          <button type="button" className="quiet-button" onClick={onOpenSavedCopies} data-open-copies>{t('Open earlier saved copies')}</button>
        </div>
      </section>
    </WorkspacePanel>
    <WorkspacePanel id="activity" activeId={tab} labelledBy="workspace-tab-activity">
      <section className="panel handoff-panel" aria-labelledby="counter-activity-heading">
        <h2 id="counter-activity-heading">{t('Cashier activity and audit')}</h2>
        <p className="muted">{t('Opened drawers, collections, corrections and the closing count are recorded by the native store in Payments & closing. Financial reports and the audit trail live in Finance.')}</p>
        <div className="handoff-actions">
          <button type="button" className="quiet-button" onClick={onOpenActivity} data-open-payments>{t('Open Payments & closing')}</button>
          <button type="button" className="quiet-button" onClick={onOpenFinance} data-open-finance>{t('Open Finance')}</button>
        </div>
      </section>
    </WorkspacePanel>
  </div>;
}
