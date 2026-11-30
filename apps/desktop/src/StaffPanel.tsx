import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { invoke } from './native';
import type { Principal, Role } from './native';
import { errorMessage } from './access';
import { useI18n } from './i18n';
const roles: { value: Role; label: 'Manager' | 'Assistant Manager' | 'Cashier' }[] = [{ value: 'manager', label: 'Manager' }, { value: 'assistant_manager', label: 'Assistant Manager' }, { value: 'cashier', label: 'Cashier' }];
export function StaffPanel({ disabled, refreshToken = 0, onBusyChange, onDirtyChange }: { disabled: boolean; refreshToken?: number; onBusyChange?: (value: boolean) => void; onDirtyChange?: (value: boolean) => void }) {
  const { t } = useI18n();
  const [staff, setStaff] = useState<Principal[]>([]);
  const [name, setName] = useState(''), [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('cashier'), [edits, setEdits] = useState<Record<string, Role>>({});
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(t('Loading staff…')), [failed, setFailed] = useState(false);
  const mounted = useRef(false), submitting = useRef(false);
  const dirty = Boolean(name || username || password || Object.entries(edits).some(([id, edited]) => staff.find(person => person.id === id)?.role !== edited));
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { mounted.current = true; let active = true; void invoke<Principal[]>('list_local_staff').then(people => { if (active) setStaff(people); }).catch(error => { if (active) { setFailed(true); setMessage(errorMessage(error, t('Staff could not be loaded.'))); } }); return () => { active = false; mounted.current = false; }; }, [refreshToken, t]);
  async function run(operation: () => Promise<unknown>, success: string) {
    if (submitting.current || disabled) return;
    submitting.current = true; setBusy(true); onBusyChange?.(true); setFailed(false);
    try {
      await operation();
      if (!mounted.current) return;
      setMessage(success); setPassword('');
      const people = await invoke<Principal[]>('list_local_staff');
      if (mounted.current) setStaff(people);
    } catch (error: unknown) { if (mounted.current) { setFailed(true); setMessage(errorMessage(error, t('Staff changes could not be confirmed. Reload staff before retrying.'))); } }
    finally { submitting.current = false; if (mounted.current) { setBusy(false); onBusyChange?.(false); setPassword(''); } }
  }
  function create(event: FormEvent) {
    event.preventDefault();
    void run(async () => { await invoke('create_local_staff', { details: { displayName: name, username, role }, password }); if (mounted.current) { setName(''); setUsername(''); } }, t('Staff account created. Share its password privately.'));
  }
  function change(person: Principal, enabled: boolean) {
    void run(async () => { await invoke('change_local_staff', { change: { id: person.id, expectedRevision: person.revision, role: edits[person.id] ?? person.role, enabled } }); if (mounted.current) setEdits(values => { const updated = { ...values }; delete updated[person.id]; return updated; }); }, t('Staff updated. Existing sessions for that account must sign in again.'));
  }
  return <section className="panel" aria-labelledby="staff-heading" aria-busy={busy}>
    <h2 id="staff-heading">{t('Staff access')}</h2><p>{t('Only the owner can create accounts or change access. Each person signs in with their own password.')}</p>
    <p role={failed ? 'alert' : 'status'}>{message}</p>
    <button type="button" disabled={busy || disabled} onClick={() => void run(async () => {}, t('Staff refreshed.'))}>{t('Reload staff')}</button>
    <form onSubmit={create}><fieldset disabled={busy || disabled}><legend>{t('Create staff account')}</legend>
      <label htmlFor="staff-name">{t('Staff name')}</label><input id="staff-name" maxLength={80} required value={name} onChange={e => setName(e.target.value)}/>
      <label htmlFor="staff-username">{t('Staff account name')}</label><input id="staff-username" maxLength={80} pattern="[A-Za-z0-9_-]+" autoComplete="off" required value={username} onChange={e => setUsername(e.target.value)}/>
      <label htmlFor="staff-role">{t('Staff role')}</label><select id="staff-role" value={role} onChange={e => setRole(e.target.value as Role)}>{roles.map(item => <option key={item.value} value={item.value}>{t(item.label)}</option>)}</select>
      <label htmlFor="staff-password">{t('Staff password')}</label><input id="staff-password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)}/>
      <button type="submit">{t('Create staff account')}</button>
    </fieldset></form>
    <ul aria-label={t('Local staff accounts')}>{staff.map(person => <li key={person.id}><p>{person.displayName} · {person.username} · {person.enabled ? t('Enabled') : t('Disabled')}</p>{person.role === 'owner' ? <p>{t('Owner · Protected account')}</p> : <>
      <label htmlFor={`role-${person.id}`}>{t('Role for {{0}}', [person.username])}</label><select id={`role-${person.id}`} disabled={busy || disabled} value={edits[person.id] ?? person.role} onChange={e => setEdits(values => ({ ...values, [person.id]: e.target.value as Role }))}>{roles.map(item => <option key={item.value} value={item.value}>{t(item.label)}</option>)}</select>
      <button type="button" disabled={busy || disabled} onClick={() => change(person, person.enabled)}>{t('Save role for {{0}}', [person.username])}</button>
      <button type="button" disabled={busy || disabled} onClick={() => change(person, !person.enabled)}>{person.enabled ? t('Disable {{0}}', [person.username]) : t('Enable {{0}}', [person.username])}</button>
    </>}</li>)}</ul>
  </section>;
}
