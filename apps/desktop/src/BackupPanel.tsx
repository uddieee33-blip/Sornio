import { useEffect, useRef, useState } from 'react';
import { invoke } from './native';
import { errorCode, errorMessage } from './access';
import { useI18n } from './i18n';
export type BackupPreview = {
  backupId: string; businessId: string; businessName: string; createdAt: number; schemaVersion: number;
  invoices: number; ledgerEntries: number; auditRecords: number; outboxEvents: number; pendingCheckout: boolean;
  fileSha256: string; filePath: string; currentFingerprint: string; confirmation: string;
};
export function BackupPanel({ configured, allowExport = true, disabled = false, onBusyChange, onDirtyChange, onRestored, onLocked }: {
  configured: boolean; allowExport?: boolean; disabled?: boolean; onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void; onRestored: () => void; onLocked: (message: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [currentPassword, setCurrent] = useState('');
  const [recoveryPassword, setRecovery] = useState('');
  const [originalPassword, setOriginal] = useState('');
  const [confirmRecovery, setConfirmRecovery] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [file, setFile] = useState('');
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const dirty = Boolean(currentPassword || recoveryPassword || originalPassword || confirmRecovery || confirmation);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
  useEffect(() => {
    let current = true;
    invoke<{ backupId: string; createdAt: number } | null>('read_last_restore').then(receipt => {
      if (current && receipt) setMessage(previous => previous || t('Last completed restore: {{0}} at {{1}}. The pre-restore safety backup is in this PC’s recovery-safety folder.', [receipt.backupId, new Date(receipt.createdAt * 1000).toISOString()]));
    }).catch(() => { /* Locked/new workspaces expose no recovery history. */ });
    return () => { current = false; };
  }, [t]);
  const clear = () => { setCurrent(''); setRecovery(''); setOriginal(''); setConfirmRecovery(''); setConfirmation(''); };
  async function run(action: 'choose' | 'export' | 'preview' | 'restore') {
    if (submitting.current || disabled) return;
    if (action === 'export' && recoveryPassword !== confirmRecovery) { setFailed(true); setMessage(t('Recovery passphrases do not match.')); return; }
    submitting.current = true; setBusy(true); setFailed(false); setMessage('');
    try {
      const credentials = { currentPassword, recoveryPassword, originalPassword };
      if (action === 'choose') {
        setPreview(null); setFile('');
        setFile(await invoke<string | null>('choose_local_backup') ?? '');
      } else if (action === 'export') {
        const saved = await invoke<BackupPreview | null>('export_local_backup', credentials);
        if (saved) setMessage(t('Encrypted backup saved and verified. Saved to: {{0}}. Backup ID {{1}}. SHA-256 {{2}}. Keep the separate recovery passphrase safe.', [saved.filePath, saved.backupId, saved.fileSha256]));
        else setMessage(t('Backup export cancelled.'));
      } else if (action === 'preview') {
        setPreview(null);
        setPreview(await invoke<BackupPreview>('preview_local_backup', credentials));
        setMessage(t('Backup verified. Re-enter the passwords before confirming restore.'));
      } else {
        const safety = await invoke<string>('restore_local_backup', { ...credentials, confirmation });
        setPreview(null); setMessage(t('Restore committed. Safety backup: {{0}}. Unlock with the original Owner password.', [safety]));
        onRestored();
      }
    } catch (error) {
      const detail = errorMessage(error, t('Recovery stopped. Keep the original files. Preview again before retrying.'));
      setFailed(true); setMessage(detail);
      if (action === 'restore' || ['locked', 'incorrect_password', 'rate_limited'].includes(errorCode(error) ?? '')) {
        try { await invoke('lock_workspace'); } catch { /* Native failure still clears the private screen. */ }
        onLocked(detail);
      }
      if (action === 'restore') setPreview(null);
    } finally { clear(); submitting.current = false; setBusy(false); }
  }
  return <section className="panel" aria-labelledby="backup-heading">
    <h2 id="backup-heading">{t('Encrypted backup & recovery')}</h2>
    <p>{t('Save a verified backup to a USB drive or another folder. Only committed data is included. Unsaved screen edits and external files are excluded.')}</p>
    <p>{t('Keep the recovery passphrase separate from the backup. Restoring needs that passphrase and the original Owner password. Forgotten credentials cannot be bypassed. A lost PC can be recovered on a new, unconfigured Windows workspace using both credentials.')}</p>
    <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => { clear(); setOpen(v => !v); }}>{open ? t('Close backup controls') : t('Open backup controls')}</button>
    {open ? <fieldset disabled={disabled || busy}>
      {configured ? <><label htmlFor="backup-current">{t('Current Owner password')}</label><input id="backup-current" type="password" autoComplete="current-password" maxLength={128} value={currentPassword} onChange={e => setCurrent(e.target.value)}/></> : null}
      <label htmlFor="backup-recovery">{t('Recovery passphrase')}</label><input id="backup-recovery" type="password" autoComplete="off" minLength={14} maxLength={128} value={recoveryPassword} onChange={e => setRecovery(e.target.value)}/>
      {configured && allowExport ? <><label htmlFor="backup-confirm">{t('Confirm recovery passphrase for export')}</label><input id="backup-confirm" type="password" autoComplete="off" maxLength={128} value={confirmRecovery} onChange={e => setConfirmRecovery(e.target.value)}/><p>{t('Use a separate passphrase of 14–128 characters. Choose a new filename; existing backups are never overwritten.')}</p><button type="button" disabled={!currentPassword || Array.from(recoveryPassword).length < 14 || !confirmRecovery} onClick={() => void run('export')}>{t('Export encrypted backup…')}</button></> : null}
      <p><button type="button" className="quiet-button" onClick={() => void run('choose')}>{t('Choose encrypted backup…')}</button> <span>{file}</span></p>
      <label htmlFor="backup-original">{t('Original Owner password from backup')}</label><input id="backup-original" type="password" autoComplete="off" maxLength={128} value={originalPassword} onChange={e => setOriginal(e.target.value)}/>
      <button type="button" disabled={!file || !recoveryPassword || !originalPassword || (configured && !currentPassword)} onClick={() => void run('preview')}>{t('Verify and preview backup')}</button>
      {preview ? <div role="group" aria-label={t('Verified backup preview')}>
        <h3>{preview.businessName}</h3>
        <p>{t('Business ID: {{0}}', [preview.businessId])}</p><p>{t('Backup ID: {{0}}', [preview.backupId])}</p>
        <p>{t('Saved {{0}} · Schema {{1}}', [new Date(preview.createdAt * 1000).toISOString(), preview.schemaVersion])}</p>
        <p>{t('Invoices: {{0}} · Ledger entries: {{1}} · Audit records: {{2}} · Outbox events: {{3}}', [preview.invoices, preview.ledgerEntries, preview.auditRecords, preview.outboxEvents])}</p>
        <p>{preview.pendingCheckout ? t('A saved checkout is included and will need review after recovery.') : t('No saved checkout at snapshot time.')}</p>
        <p>{t('SHA-256: {{0}}', [preview.fileSha256])}</p>
        <p>{t('Restore replaces this workspace with the saved point in time. Later sales disappear from the active workspace and remain only in the mandatory encrypted safety backup. This is not a merge. Do not resume selling on both restored and original PCs. All restored staff accounts are disabled until the Owner reviews and re-enables them.')}</p>
        <label htmlFor="backup-phrase">{t('Type {{0}} to restore', [preview.confirmation])}</label><input id="backup-phrase" autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)}/>
        <button type="button" disabled={confirmation !== preview.confirmation || !recoveryPassword || !originalPassword || (configured && !currentPassword)} onClick={() => void run('restore')}>{t('Create safety backup and restore')}</button>
      </div> : null}
    </fieldset> : null}
    {message ? <p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p> : null}
    {busy ? <p role="status">{t('Working with the encrypted backup. Keep this window open…')}</p> : null}
  </section>;
}
