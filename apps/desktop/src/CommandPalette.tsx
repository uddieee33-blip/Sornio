/**
 * Command palette — the keyboard way to reach any counter job.
 *
 * The desktop rail has nine destinations and the counter has six jobs. A
 * cashier on a keyboard should not have to Tab through a rail to find the one
 * they want. This palette lists exactly the destinations the shell already
 * renders for this role — it can never offer a job the rail hides, and it
 * performs no work of its own: choosing an entry calls the same navigation
 * function the rail link calls.
 *
 * It reads no business data and shows no figures. Everything it can do, a
 * visible control already does.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useI18n } from './i18n';

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  /** Extra words a shopkeeper is likely to type. */
  keywords?: string;
  /** The shortcut that does the same thing, shown as a reminder. */
  shortcut?: string;
  run: () => void;
};

/** Case- and accent-insensitive matching, so "udhar" finds "Udhaar khata". */
function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * The dialog is mounted only while it is open, so every opening starts from a
 * clean query without a reset effect — and a shopkeeper who presses Ctrl-K
 * twice never sees the previous search still sitting in the field.
 */
function PaletteDialog({ commands, onClose }: { commands: readonly PaletteCommand[]; onClose: () => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => {
    const needle = normalize(query.trim());
    if (!needle) return commands;
    const words = needle.split(/\s+/).filter(Boolean);
    return commands.filter(command => {
      const haystack = normalize(`${command.label} ${command.group} ${command.keywords ?? ''}`);
      return words.every(word => haystack.includes(word));
    });
  }, [commands, query]);

  /** Group headers are computed once, so rendering stays a pure mapping. */
  const rows = useMemo(() => matches.map((command, position) => ({
    command,
    header: matches[position - 1]?.group === command.group ? null : command.group,
  })), [matches]);

  // Focus the field after paint. The element that opened the palette is
  // captured at that moment; the dialog closes back onto it.
  useEffect(() => {
    const previous = document.activeElement;
    input.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  });

  function choose(command: PaletteCommand | undefined) {
    if (!command) return;
    onClose();
    command.run();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key === 'Tab') {
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)'));
      if (!focusable.length) { event.preventDefault(); return; }
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      return;
    }
    // Native button activation must choose the focused button, not the last
    // result highlighted while typing. Arrow navigation belongs to the search.
    if (event.target !== input.current) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step && matches.length) {
      event.preventDefault();
      setIndex(current => (current + step + matches.length) % matches.length);
      return;
    }
    if (event.key === 'Home' && matches.length) { event.preventDefault(); setIndex(0); return; }
    if (event.key === 'End' && matches.length) { event.preventDefault(); setIndex(matches.length - 1); return; }
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); choose(matches[index]); }
  }

  return <div className="palette-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div
      className="palette"
      role="dialog"
      aria-modal="true"
      aria-label={t('Find a task')}
      onKeyDown={onKeyDown}
    >
      <div className="palette-search">
        <label htmlFor="palette-query" className="palette-label">{t('Find a task')}</label>
        <input
          ref={input}
          id="palette-query"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('Type a job — a sale, a customer, a report…')}
          value={query}
          onChange={event => { setQuery(event.target.value); setIndex(0); }}
        />
        <span className="palette-count" aria-live="polite">{t('{{0}} results', [matches.length])}</span>
      </div>
      <ul className="palette-list" ref={list} aria-label={t('Matching tasks')}>
        {rows.map(({ command, header }, position) => {
          const active = position === index;
          return <li key={command.id} data-active={active ? 'true' : undefined}>
            {header ? <p className="palette-group" aria-hidden="true">{header}</p> : null}
            <button
              type="button"
              className={active ? 'palette-item is-active' : 'palette-item'}
              aria-current={active ? 'true' : undefined}
              onMouseMove={() => setIndex(position)}
              onFocus={() => setIndex(position)}
              onClick={() => choose(command)}
            >
              <span className="palette-item-label">{command.label}</span>
              {command.shortcut ? <kbd className="palette-shortcut">{command.shortcut}</kbd> : null}
            </button>
          </li>;
        })}
        {matches.length === 0 ? <li><p className="palette-empty">{t('No task matches that word. Press Esc to go back.')}</p></li> : null}
      </ul>
      <p className="palette-footer">{t('↑ ↓ to move · Enter to open · Esc to close')}</p>
    </div>
  </div>;
}

export function CommandPalette({ open, onClose, commands }: {
  open: boolean;
  onClose: () => void;
  commands: readonly PaletteCommand[];
}) {
  if (!open) return null;
  return <PaletteDialog commands={commands} onClose={onClose}/>;
}
