import { useEffect, useState } from 'react';
import { invoke } from './native';
import type { SavedCopy } from './workspace-types';
import { errorCode } from './access';
import { useI18n } from './i18n';

export function SavedCopies({ revision, disabled, dirty, onLocked, onRestore }: {
  revision: number;
  disabled: boolean;
  dirty: boolean;
  onLocked: () => void;
  onRestore: (source: number) => void;
}) {
  const { t } = useI18n();
  const [result, setResult] = useState<{
    revision: number; refresh: number; copies: SavedCopy[]; error: string;
  } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const loading = result?.revision !== revision || result.refresh !== refresh;
  const copies = loading ? [] : result.copies;
  const error = loading ? '' : result.error;

  useEffect(() => {
    let current = true;
    invoke<SavedCopy[]>('list_workspace_copies').then((saved) => {
      if (current) setResult({ revision, refresh, copies: saved, error: '' });
    }).catch((error: unknown) => {
      if (current && errorCode(error) === 'locked') { onLocked(); return; }
      if (current) setResult({ revision, refresh, copies: [], error: t('Saved copies could not be opened. Your current draft is still here.') });
    });
    return () => { current = false; };
  }, [revision, refresh, onLocked, t]);

  return <section className="panel recovery-panel" aria-labelledby="saved-copies-title" aria-busy={loading}>
    <div className="panel-heading"><div><p className="eyebrow">{t('ON THIS PC')}</p><h2 id="saved-copies-title">{t('Saved copies')}</h2></div>
      <button className="quiet-button" type="button" disabled={disabled || loading} onClick={() => setRefresh((n) => n + 1)}>{t('Refresh copies')}</button>
    </div>
    <p className="muted">{t('Your latest 20 saved drafts stay in encrypted storage. Restoring a copy creates a new revision.')}</p>
    <p className="history-notice">{dirty ? t('Save your changes or reopen the saved draft before restoring a copy.') : t('These copies are on this PC. They cannot recover a lost device or a damaged database.')}</p>
    {error ? <p role="alert">{error}</p> : loading ? <p role="status">{t('Opening saved copies…')}</p> : copies.length === 0 ? <p>{t('No saved copies yet. Save your first draft to begin.')}</p> : <ol className="saved-copies">
      {copies.map((copy) => <li key={copy.revision}>
        <div><strong>{copy.draft.businessName}</strong><p className="copy-note">{copy.draft.note || t('No workspace note')}</p><span className="muted">{t('Revision {{0}}', [copy.revision])}{copy.revision === revision ? ` ${t('· Current draft')}` : ''}</span></div>
        <button type="button" className="quiet-button" disabled={disabled || dirty || copy.revision === revision} aria-label={t('Restore saved copy {{0}}', [copy.revision])} onClick={() => onRestore(copy.revision)}>{t('Restore copy')}</button>
      </li>)}
    </ol>}
  </section>;
}
