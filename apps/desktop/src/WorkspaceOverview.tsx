import { useI18n } from './i18n';
import {
  IconCounter,
  IconCustomers,
  IconFinance,
  IconPayments,
  IconStock,
  IconSuppliers,
} from './icons';

export function WorkspaceOverview({
  businessName,
  productCount,
  canSeeFinance,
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
  canSeeFinance: boolean;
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
  const catalogNote = productCount === null
    ? t('Catalog count will appear when available.')
    : productCount === 0
      ? t('No items in the catalog yet.')
      : t('Items are read from the local workspace on this PC.');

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
    <div className="overview-summary">
      <div className="overview-business">
        <span className="overview-brand-mark" aria-hidden="true">S</span>
        <div className="overview-business-copy">
          <p className="eyebrow">{t('Local workspace')}</p>
          <h2>{businessName || t('Local workspace')}</h2>
          <p>{t('Your business data stays on this PC in this review build.')}</p>
        </div>
      </div>
      <div className="overview-catalog" aria-live="polite">
        <span className="overview-catalog-label">{t('Items in your local catalog')}</span>
        <strong>{countLabel}</strong>
        <span className="overview-catalog-note">{catalogNote}</span>
        <button type="button" className="quiet-button" disabled={disabled} onClick={onOpenStock}>
          {t('Open items & stock')}
        </button>
      </div>
    </div>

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
