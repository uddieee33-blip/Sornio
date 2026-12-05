import { useEffect, useRef, useState } from 'react';
import { invoke } from './native';
import { errorCode, errorMessage } from './access';
import type { BackupConfig, BackupReminderFrequency, SaveBackupConfig } from './shop-types';
export type BackupPreview = {
  backupId: string; businessId: string; businessName: string; createdAt: number; schemaVersion: number;
  invoices: number; ledgerEntries: number; auditRecords: number; outboxEvents: number; pendingCheckout: boolean;
  fileSha256: string; filePath: string; currentFingerprint: string; confirmation: string;
};

function describeBackupFreshness(config: BackupConfig | null): {
  tone: 'saved' | 'warning';
  label: string;
  detail: string;
} {
  if (!config || !config.lastBackupAt) {
    return {
      tone: 'warning',
      label: 'No verified backup exported yet',
      detail: config?.destinationDir
        ? `Default backup folder set to ${config.destinationDir}. Export your first encrypted .sorniobackup file to a USB drive or secondary folder.`
        : 'Choose a USB / backup folder and export an encrypted .sorniobackup snapshot before heavy counter use.',
    };
  }
  const stampMs = Date.parse(config.lastBackupAt);
  const ageHours = Number.isFinite(stampMs) ? Math.max(0, (Date.now() - stampMs) / (1000 * 60 * 60)) : 0;
  const thresholdHours =
    config.reminderFrequency === 'weekly'
      ? 24 * 7
      : config.reminderFrequency === 'manual'
        ? 24 * 30
        : 24;
  if (ageHours > thresholdHours) {
    return {
      tone: 'warning',
      label: `Backup overdue (${Math.floor(ageHours / 24)}d ago)`,
      detail: `Last verified backup ${config.lastBackupId} at ${config.lastBackupAt}${
        config.lastBackupPath ? ` (${config.lastBackupPath})` : ''
      }. Export a fresh snapshot after closing today's cash drawer.`,
    };
  }
  return {
    tone: 'saved',
    label: `Verified backup recorded (${config.lastBackupAt.slice(0, 10)})`,
    detail: `Backup ID ${config.lastBackupId}${
      config.lastBackupPath ? ` · ${config.lastBackupPath}` : ''
    }${config.lastBackupSha256 ? ` · SHA-256 ${config.lastBackupSha256.slice(0, 16)}…` : ''}`,
  };
}

export function BackupPanel({
  configured,
  allowExport = true,
  canConfigureSchedule = false,
  disabled = false,
  backupConfig = null,
  onBackupConfigChange,
  onBusyChange,
  onDirtyChange,
  onRestored,
  onLocked,
}: {
  configured: boolean;
  allowExport?: boolean;
  canConfigureSchedule?: boolean;
  disabled?: boolean;
  backupConfig?: BackupConfig | null;
  onBackupConfigChange?: (config: BackupConfig) => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onRestored: () => void;
  onLocked: (message: string) => void;
}) {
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
  const [fetchedConfig, setFetchedConfig] = useState<BackupConfig | null>(null);
  const [scheduleDraft, setScheduleDraft] = useState<{
    baseRevision: number;
    destinationDir: string;
    reminderFrequency: BackupReminderFrequency;
  } | null>(null);

  const effectiveConfig = backupConfig ?? fetchedConfig;
  const destinationDir =
    scheduleDraft && effectiveConfig && scheduleDraft.baseRevision === effectiveConfig.revision
      ? scheduleDraft.destinationDir
      : effectiveConfig?.destinationDir ?? '';
  const reminderFrequency: BackupReminderFrequency =
    scheduleDraft && effectiveConfig && scheduleDraft.baseRevision === effectiveConfig.revision
      ? scheduleDraft.reminderFrequency
      : effectiveConfig?.reminderFrequency ?? 'daily';

  const dirty = Boolean(currentPassword || recoveryPassword || originalPassword || confirmRecovery || confirmation);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
  useEffect(() => {
    let current = true;
    invoke<{ backupId: string; createdAt: number } | null>('read_last_restore').then(receipt => {
      if (current && receipt) setMessage(previous => previous || `Last completed restore: ${receipt.backupId} at ${new Date(receipt.createdAt * 1000).toISOString()}. The pre-restore safety backup is in this PC’s recovery-safety folder.`);
    }).catch(() => { /* Locked/new workspaces expose no recovery history. */ });
    if (configured && canConfigureSchedule && !backupConfig) {
      invoke<BackupConfig>('read_backup_config').then(cfg => {
        if (current) {
          setFetchedConfig(cfg);
          onBackupConfigChange?.(cfg);
        }
      }).catch(() => { /* Non-settings roles cannot read backup config. */ });
    }
    return () => { current = false; };
  }, [configured, canConfigureSchedule, backupConfig, onBackupConfigChange]);

  const clear = () => { setCurrent(''); setRecovery(''); setOriginal(''); setConfirmRecovery(''); setConfirmation(''); };

  async function refreshBackupConfig() {
    if (!configured || !canConfigureSchedule) return;
    try {
      const cfg = await invoke<BackupConfig>('read_backup_config');
      setFetchedConfig(cfg);
      setScheduleDraft(null);
      onBackupConfigChange?.(cfg);
    } catch {
      /* Keep current UI state if non-owner or unavailable. */
    }
  }

  async function chooseDestinationFolder() {
    if (submitting.current || disabled || !canConfigureSchedule || !effectiveConfig) return;
    submitting.current = true; setBusy(true); setFailed(false);
    try {
      const picked = await invoke<BackupConfig | null>('choose_backup_destination');
      if (picked) {
        setFetchedConfig(picked);
        setScheduleDraft(null);
        onBackupConfigChange?.(picked);
        setMessage(`Backup destination folder saved: ${picked.destinationDir}.`);
      }
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error, 'Could not choose backup destination folder.'));
    } finally {
      submitting.current = false; setBusy(false);
    }
  }

  async function saveSchedule() {
    if (submitting.current || disabled || !canConfigureSchedule || !effectiveConfig) return;
    submitting.current = true; setBusy(true); setFailed(false); setMessage('');
    try {
      const payload: SaveBackupConfig = {
        expectedRevision: effectiveConfig.revision,
        destinationDir: destinationDir.trim(),
        reminderFrequency,
      };
      const saved = await invoke<BackupConfig>('save_backup_config', { r: payload });
      setFetchedConfig(saved);
      setScheduleDraft(null);
      onBackupConfigChange?.(saved);
      setMessage(
        saved.destinationDir
          ? `Backup preferences saved: ${saved.reminderFrequency.replace('_', ' ')} reminder · folder ${saved.destinationDir}.`
          : `Backup preferences saved: ${saved.reminderFrequency.replace('_', ' ')} reminder.`,
      );
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error, 'Could not save backup destination and schedule.'));
    } finally {
      submitting.current = false; setBusy(false);
    }
  }

  async function run(action: 'choose' | 'export' | 'preview' | 'restore') {
    if (submitting.current || disabled) return;
    if (action === 'export' && recoveryPassword !== confirmRecovery) { setFailed(true); setMessage('Recovery passphrases do not match.'); return; }
    submitting.current = true; setBusy(true); setFailed(false); setMessage('');
    try {
      const credentials = { currentPassword, recoveryPassword, originalPassword };
      if (action === 'choose') {
        setPreview(null); setFile('');
        setFile(await invoke<string | null>('choose_local_backup') ?? '');
      } else if (action === 'export') {
        const saved = await invoke<BackupPreview | null>('export_local_backup', credentials);
        if (saved) {
          setMessage(`Encrypted backup saved and verified. Saved to: ${saved.filePath}. Backup ID ${saved.backupId}. SHA-256 ${saved.fileSha256}. Keep the separate recovery passphrase safe.`);
          await refreshBackupConfig();
        } else {
          setMessage('Backup export cancelled.');
        }
      } else if (action === 'preview') {
        setPreview(null);
        setPreview(await invoke<BackupPreview>('preview_local_backup', credentials));
        setMessage('Backup verified. Re-enter the passwords before confirming restore.');
      } else {
        const safety = await invoke<string>('restore_local_backup', { ...credentials, confirmation });
        setPreview(null); setMessage(`Restore committed. Safety backup: ${safety}. Unlock with the original Owner password.`);
        onRestored();
      }
    } catch (error) {
      const detail = errorMessage(error, 'Recovery stopped. Keep the original files. Preview again before retrying.');
      setFailed(true); setMessage(detail);
      if (action === 'restore' || ['locked', 'incorrect_password', 'rate_limited'].includes(errorCode(error) ?? '')) {
        try { await invoke('lock_workspace'); } catch { /* Native failure still clears the private screen. */ }
        onLocked(detail);
      }
      if (action === 'restore') setPreview(null);
    } finally { clear(); submitting.current = false; setBusy(false); }
  }

  const freshness = describeBackupFreshness(effectiveConfig);

  return <section className="panel" aria-labelledby="backup-heading">
    <h2 id="backup-heading">Encrypted backup &amp; recovery</h2>
    <p>Save a verified backup to a USB drive or another folder. Only committed data is included. Unsaved screen edits and external files are excluded.</p>
    <p>Keep the recovery passphrase separate from the backup. Restoring needs that passphrase and the original Owner password. Forgotten credentials cannot be bypassed. A lost PC can be recovered on a new, unconfigured Windows workspace using both credentials.</p>
    {configured && effectiveConfig ? (
      <div className="backup-freshness-card" aria-label="Backup status summary">
        <div className="backup-freshness-head">
          <span className={`status-pill ${freshness.tone}`}>{freshness.label}</span>
          <span className="field-hint">Schedule: {effectiveConfig.reminderFrequency.replace('_', ' ')}</span>
        </div>
        <p className="field-hint">{freshness.detail}</p>
      </div>
    ) : null}
    <button type="button" className="quiet-button" disabled={busy || disabled} onClick={() => { clear(); setOpen(v => !v); }}>{open ? 'Close backup controls' : 'Open backup controls'}</button>
    {open ? <fieldset disabled={disabled || busy}>
      {configured && canConfigureSchedule && effectiveConfig ? (
        <details className="closing-history-details">
          <summary>Backup destination &amp; reminder schedule</summary>
          <div className="backup-schedule-box" role="group" aria-label="Backup folder and reminder schedule">
            <label htmlFor="backup-destination-dir">Preferred USB / backup folder path</label>
            <div className="inline-input-row">
              <input
                id="backup-destination-dir"
                maxLength={400}
                placeholder="D:\SornioBackups or C:\Backups\Shop"
                value={destinationDir}
                onChange={e =>
                  setScheduleDraft({
                    baseRevision: effectiveConfig.revision,
                    destinationDir: e.target.value,
                    reminderFrequency,
                  })
                }
              />
              <button type="button" className="quiet-button" onClick={() => void chooseDestinationFolder()}>
                Browse backup folder…
              </button>
            </div>
            <label htmlFor="backup-reminder-frequency">Backup reminder cadence</label>
            <select
              id="backup-reminder-frequency"
              value={reminderFrequency}
              onChange={e =>
                setScheduleDraft({
                  baseRevision: effectiveConfig.revision,
                  destinationDir,
                  reminderFrequency: e.target.value as BackupReminderFrequency,
                })
              }
            >
              <option value="daily">Daily (recommended after EOD cash close)</option>
              <option value="shift_close">Every shift / EOD close</option>
              <option value="weekly">Weekly</option>
              <option value="manual">Manual only</option>
            </select>
            <button type="button" className="quiet-button" onClick={() => void saveSchedule()}>
              Save backup folder &amp; reminder
            </button>
          </div>
        </details>
      ) : null}
      {configured ? <><label htmlFor="backup-current">Current Owner password</label><input id="backup-current" type="password" autoComplete="current-password" maxLength={128} value={currentPassword} onChange={e => setCurrent(e.target.value)}/></> : null}
      <label htmlFor="backup-recovery">Recovery passphrase</label><input id="backup-recovery" type="password" autoComplete="off" minLength={14} maxLength={128} value={recoveryPassword} onChange={e => setRecovery(e.target.value)}/>
      {configured && allowExport ? <><label htmlFor="backup-confirm">Confirm recovery passphrase for export</label><input id="backup-confirm" type="password" autoComplete="off" maxLength={128} value={confirmRecovery} onChange={e => setConfirmRecovery(e.target.value)}/><p>Use a separate passphrase of 14–128 characters. Choose a new filename; existing backups are never overwritten.</p><button type="button" disabled={!currentPassword || Array.from(recoveryPassword).length < 14 || !confirmRecovery} onClick={() => void run('export')}>Export encrypted backup…</button></> : null}
      <p><button type="button" className="quiet-button" onClick={() => void run('choose')}>Choose encrypted backup…</button> <span>{file}</span></p>
      <label htmlFor="backup-original">Original Owner password from backup</label><input id="backup-original" type="password" autoComplete="off" maxLength={128} value={originalPassword} onChange={e => setOriginal(e.target.value)}/>
      <button type="button" disabled={!file || !recoveryPassword || !originalPassword || (configured && !currentPassword)} onClick={() => void run('preview')}>Verify and preview backup</button>
      {preview ? <div role="group" aria-label="Verified backup preview">
        <h3>{preview.businessName}</h3>
        <p>Business ID: {preview.businessId}</p><p>Backup ID: {preview.backupId}</p>
        <p>Saved {new Date(preview.createdAt * 1000).toISOString()} · Schema {preview.schemaVersion}</p>
        <p>Invoices: {preview.invoices} · Ledger entries: {preview.ledgerEntries} · Audit records: {preview.auditRecords} · Outbox events: {preview.outboxEvents}</p>
        <p>{preview.pendingCheckout ? 'A saved checkout is included and will need review after recovery.' : 'No saved checkout at snapshot time.'}</p>
        <p>SHA-256: {preview.fileSha256}</p>
        <p>Restore replaces this workspace with the saved point in time. Later sales disappear from the active workspace and remain only in the mandatory encrypted safety backup. This is not a merge. Do not resume selling on both restored and original PCs. All restored staff accounts are disabled until the Owner reviews and re-enables them.</p>
        <label htmlFor="backup-phrase">Type {preview.confirmation} to restore</label><input id="backup-phrase" autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)}/>
        <button type="button" disabled={confirmation !== preview.confirmation || !recoveryPassword || !originalPassword || (configured && !currentPassword)} onClick={() => void run('restore')}>Create safety backup and restore</button>
      </div> : null}
    </fieldset> : null}
    {message ? <p role={failed ? 'alert' : 'status'} aria-live="polite">{message}</p> : null}
    {busy ? <p role="status">Working with the encrypted backup. Keep this window open…</p> : null}
  </section>;
}
