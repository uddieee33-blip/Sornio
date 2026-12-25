/**
 * Stock workspace — the item list is the page, edits are the panel.
 *
 * R27 stacked three forms above one long list, so a shopkeeper who wanted to
 * change one price scrolled past everything else first. This lays the same
 * verified panels out as a real desktop screen: a filter bar, the item table,
 * and a contextual detail panel that shows one group of work at a time.
 *
 * Nothing financial moves. The panels still read `list_local_products`, still
 * write through `add_local_product` / `adjust_local_stock` / GST commands with
 * their own operation IDs, revisions and acknowledgement, and still refuse
 * role boundaries natively. This component only chooses what is visible.
 */
import { useMemo, type ReactNode } from 'react';
import { useI18n } from './i18n';
import { WorkspaceTabs } from './workspaceTabs';

export type StockTab = 'items' | 'receive' | 'gst' | 'import';

export function StockWorkspace({
  itemCount,
  outOfStockCount,
  search,
  onSearch,
  tabs,
  activeTab,
  onSelectTab,
  children,
}: {
  itemCount: number | null;
  outOfStockCount: number | null;
  search: string;
  onSearch: (value: string) => void;
  /** The operations this role may perform, already filtered by permission. */
  tabs: readonly { id: StockTab; label: string }[];
  activeTab: StockTab;
  onSelectTab: (id: StockTab) => void;
  /** The verified panel for the active tab. */
  children: ReactNode;
}) {
  const { t } = useI18n();
  const workspaceTabs = useMemo(() => tabs.map(tab => ({ id: tab.id, label: tab.label })), [tabs]);

  return <div className="stock-workspace">
    <div className="stock-filterbar">
      <label htmlFor="item-search" className="stock-search">
        <span>{t('Find an item')}</span>
        <input
          id="item-search"
          type="search"
          value={search}
          placeholder={t('Name, code or category')}
          onChange={event => onSearch(event.target.value)}
        />
      </label>
      <dl className="stock-counts">
        <div><dt>{t('Items')}</dt><dd>{itemCount === null ? '—' : itemCount}</dd></div>
        <div data-empty={outOfStockCount ? 'true' : undefined}><dt>{t('Out of stock')}</dt><dd>{outOfStockCount === null ? '—' : outOfStockCount}</dd></div>
      </dl>
    </div>
    {workspaceTabs.length ? <WorkspaceTabs
      idPrefix="stock"
      tabs={workspaceTabs}
      activeId={activeTab}
      label={t('Item actions')}
      onSelect={id => onSelectTab(id as StockTab)}
    /> : null}
    {workspaceTabs.length ? workspaceTabs.map(tab => <div key={tab.id} id={`stock-panel-${tab.id}`} role="tabpanel" aria-labelledby={`stock-tab-${tab.id}`} hidden={tab.id !== activeTab} className="stock-stage">{tab.id === activeTab ? children : null}</div>) : <div className="stock-stage">{children}</div>}
  </div>;
}
