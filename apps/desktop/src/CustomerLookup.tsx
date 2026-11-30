import { useEffect, useState } from 'react';
import { invoke } from './native';
import type { Customer } from './customer-types';
import { money } from './billing-types';
import { errorMessage } from './access';
import { useI18n } from './i18n';
export function CustomerLookup({ disabled, refreshToken, onSelect }: { disabled: boolean; refreshToken: number; onSelect: (id: string) => void }) {
  const { t } = useI18n();
  const [search, setSearch] = useState(''), [customers, setCustomers] = useState<Customer[]>([]), [message, setMessage] = useState('');
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => { void invoke<Customer[]>('find_local_customers', { search, overdueOnly: false }).then(rows => { if (current) { setCustomers(rows); setMessage(''); } }).catch(error => { if (current) setMessage(errorMessage(error, t('Customers could not be loaded.'))); }); }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [search, refreshToken, t]);
  return <div><label htmlFor="credit-customer-search">{t('Find credit customer')}</label><input id="credit-customer-search" type="search" disabled={disabled} placeholder={t('Name, phone or customer ID')} value={search} onChange={e => setSearch(e.target.value)}/>
    {message ? <p role="alert">{message}</p> : null}
    <ul aria-label={t('Matching credit customers')}>{customers.slice(0, 100).map(c => <li key={c.id}><span>{c.name} · {c.id} · {t('Outstanding {{0}}', [money(c.balancePaise)])}{c.creditLimitPaise === null ? ` · ${t('No credit limit')}` : ` · ${t('Available {{0}}', [money(c.availableCreditPaise ?? '0')])}`}</span><button type="button" disabled={disabled} aria-label={t('Use customer {{0}}', [c.id])} onClick={() => onSelect(c.id)}>{t('Select')}</button></li>)}</ul>
    {customers.length > 100 ? <p>{t('More matches available. Refine your search.')}</p> : null}
  </div>;
}
