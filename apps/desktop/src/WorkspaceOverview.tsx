import { useI18n } from './i18n';
import { formatPaiseDisplay } from './i18n/format';
import type { Overview as FinanceOverview } from './finance-types';
import {
  IconCounter,
  IconCustomers,
  IconFinance,
  IconPayments,
  IconStock,
  IconSuppliers,
} from './icons';

export type OverviewFinanceState = 'loading' | 'ready' | 'error';

export function WorkspaceOverview({
  businessName,
  productCount,
  outOfStockCount,
  canSeeFinance,
  finance,
  financeState,
  disabled,
  onOpenCounter,
  onOpenStock,
  onOpenCustomers,
  onOpenSuppliers,
  onOpenPayments,
  onOpenExpenses,
  onOpenReports,
}: {
  businessName: string;
  productCount: number | null;
  outOfStockCount: number | null;
  canSeeFinance: boolean;
  finance: FinanceOverview | null;
  financeState: OverviewFinanceState;
  disabled: boolean;
  onOpenCounter: () => void;
  onOpenStock: () => void;
  onOpenCustomers: () => void;
  onOpenSuppliers: () => void;
  onOpenPayments: () => void;
  onOpenExpenses: () => void;
  onOpenReports: () => void;
}) {
  const { t, locale } = useI18n();
  const countLabel = productCount === null ? '—' : new Intl.NumberFormat(locale).format(productCount);
  const stockLabel = outOfStockCount === null ? '—' : new Intl.NumberFormat(locale).format(outOfStockCount);
  const catalogNote = productCount === null
    ? t('Catalog count will appear when available.')
    : productCount === 0
      ? t('No items in the catalog yet.')
      : t('Items are read from the local workspace on this PC.');
  const reportStatus = finance?.profit.status;
  const statusLabel = reportStatus === 'actual' ? t('Actual')
    : reportStatus === 'estimated' ? t('Estimated')
      : reportStatus === 'incomplete' ? t('Incomplete') : null;

  const actions = [
    {
      id: 'counter',
      title: t('Start a sale'),
      description: t('Find an item and prepare a bill.'),
      Icon: IconCounter,
      onClick: onOpenCounter,
    },
    {
      id: 'stock',
      title: t('Add or count stock'),
      description: t('Add items, update prices, and record counted quantities.'),
      Icon: IconStock,
      onClick: onOpenStock,
    },
    {
      id: 'customers',
      title: t('Customers and credit'),
      description: t('Review customer balances and statements.'),
      Icon: IconCustomers,
      onClick: onOpenCustomers,
    },
    {
      id: 'suppliers',
      title: t('Suppliers & purchases'),
      description: t('Create supplier orders, receive goods, and track invoices.'),
      Icon: IconSuppliers,
      onClick: onOpenSuppliers,
    },
    {
      id: 'payments',
      title: t('Payments & closing'),
      description: t('Review cash, digital payments, and close the day.'),
      Icon: IconPayments,
      onClick: onOpenPayments,
    },
    ...(canSeeFinance ? [
      {
        id: 'expenses',
        title: t('Record an expense'),
        description: t('Enter and review an expense before posting.'),
        Icon: IconFinance,
        onClick: onOpenExpenses,
      },
      {
        id: 'reports',
        title: t('Financial reports'),
        description: t('Review profit, GST, cashbook, and reconciliation.'),
        Icon: IconFinance,
        onClick: onOpenReports,
      },
    ] : []),
  ];

  return <section className="overview-workspace" aria-label={t('Overview')}>
    <div className="overview-hero">
      <div className="overview-business">
        <span className="overview-brand-mark" aria-hidden="true">S</span>
        <div className="overview-business-copy">
          <p className="eyebrow">{t('Local workspace')}</p>
          <h2>{businessName || t('Local workspace')}</h2>
          <p>{t('Your business data stays on this PC in this review build.')}</p>
        </div>
      </div>
      <div className="overview-next-action">
        <p className="eyebrow">{t('Ready for the next bill?')}</p>
        <p>{t('Start with an item. Sornio keeps the totals and stock together.')}</p>
        <button type="button" disabled={disabled} onClick={onOpenCounter}>
          {t('Start a sale')}<span aria-hidden="true">→</span>
        </button>
      </div>
    </div>

    <section className="overview-metrics" aria-label={t('Today at a glance')}>
      <article className="overview-metric" data-overview-metric="catalog">
        <div className="overview-metric-heading"><span>{t('Catalog')}</span><IconStock/></div>
        <strong data-overview-value="catalog">{countLabel}</strong>
        <p>{catalogNote}</p>
        <button type="button" className="quiet-button" disabled={disabled} onClick={onOpenStock}>
          {t('Open items & stock')}
        </button>
      </article>
      <article className="overview-metric" data-overview-metric="stock">
        <div className="overview-metric-heading"><span>{t('Out of stock')}</span><IconStock/></div>
        <strong data-overview-value="out-of-stock">{stockLabel}</strong>
        <p>{outOfStockCount === 0 ? t('Every catalog item has stock recorded.') : t('Review these items before the next sale.')}</p>
        <button type="button" className="quiet-button" disabled={disabled} onClick={onOpenStock}>
          {t('Review stock')}
        </button>
      </article>
      {canSeeFinance ? <>
        <article className="overview-metric" data-overview-metric="sales" aria-busy={financeState === 'loading'}>
          <div className="overview-metric-heading"><span>{t('Net sales today')}</span><IconFinance/></div>
          {financeState === 'loading' ? <strong className="overview-metric-loading" data-overview-value="sales">{t('Loading…')}</strong>
            : financeState === 'error' || !finance ? <strong className="overview-metric-unavailable" data-overview-value="sales">{t('Unavailable')}</strong>
              : <strong data-overview-value="sales">{formatPaiseDisplay(finance.profit.netSalesPaise, locale)}</strong>}
          {financeState === 'error' ? <p role="status">{t('The financial summary could not be read. Open Finance to review the source reports.')}</p>
            : <p>{t('Sales less returns, from native journals.')}</p>}
          <div className="overview-metric-footer">
            {statusLabel ? <span className={`status-pill ${reportStatus === 'actual' ? 'saved' : 'warning'}`}>{statusLabel}</span> : null}
            <button type="button" className="text-button" disabled={disabled} onClick={onOpenReports}>{t('Open Finance')}</button>
          </div>
        </article>
        <article className="overview-metric" data-overview-metric="receivables" aria-busy={financeState === 'loading'}>
          <div className="overview-metric-heading"><span>{t('Customer receivables')}</span><IconCustomers/></div>
          {financeState === 'loading' ? <strong className="overview-metric-loading" data-overview-value="receivables">{t('Loading…')}</strong>
            : financeState === 'error' || !finance ? <strong className="overview-metric-unavailable" data-overview-value="receivables">{t('Unavailable')}</strong>
              : <strong data-overview-value="receivables">{formatPaiseDisplay(finance.position.receivablesPaise, locale)}</strong>}
          <p>{t('Outstanding customer credit recorded on this PC.')}</p>
          <button type="button" className="quiet-button" disabled={disabled} onClick={onOpenCustomers}>
            {t('Review customers')}
          </button>
        </article>
      </> : null}
    </section>

    <div className="overview-section-heading">
      <div>
        <p className="eyebrow">{t('Workspace')}</p>
        <h2>{t('Quick actions')}</h2>
      </div>
      <p>{t('Choose the next task from a focused workspace.')}</p>
    </div>
    <div className="overview-action-grid">
      {actions.map(({ id, title, description, Icon, onClick }) => <button
        key={id}
        type="button"
        className={`overview-action-card${id === 'counter' ? ' overview-action-primary' : ''}`}
        disabled={disabled}
        onClick={onClick}
      >
        <span className="overview-action-icon"><Icon/></span>
        <span className="overview-action-copy">
          <strong>{title}</strong>
          <span>{description}</span>
        </span>
        <span className="overview-action-arrow" aria-hidden="true">↗</span>
      </button>)}
    </div>
  </section>;
}
