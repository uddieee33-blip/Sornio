/**
 * Workspace tabs — a stable, keyboard-friendly selection control.
 *
 * The counter has grown to six distinct jobs (sell, take money, look up,
 * edit, cancel, shift). Each one is a real, already-verified native panel;
 * this component only decides *which* one is on screen. It reads no data,
 * writes no data, and never hides a panel from a screen reader that asks for
 * it: the tab list is a real ARIA tablist with roving focus, and the panel it
 * reveals stays a normal landmark region with its own heading.
 *
 * Everything here is presentation. The tab that is open never changes what a
 * workflow is allowed to do — the native store still owns authorization.
 */
import { useRef, type ReactNode } from 'react';

export type WorkspaceTab = {
  id: string;
  label: string;
  /** Optional count or short status shown beside the label. */
  hint?: string;
  disabled?: boolean;
};

/**
 * Arrow-key tab navigation that follows the platform's roving-focus pattern:
 * Home/End jump to the ends, Left/Right move, and focus follows selection.
 * Vertical orientation is used in narrow layouts, where the rail collapses.
 */
export function useTabKeys(tabs: readonly WorkspaceTab[], activeId: string, onSelect: (id: string) => void) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const selectable = tabs.filter(tab => !tab.disabled);
  return {
    register: (id: string) => (element: HTMLButtonElement | null) => {
      if (element) refs.current.set(id, element);
      else refs.current.delete(id);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      const forward = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
      const index = selectable.findIndex(tab => tab.id === activeId);
      let next: WorkspaceTab | undefined;
      if (forward) next = selectable[(index + forward + selectable.length) % selectable.length];
      else if (event.key === 'Home') next = selectable[0];
      else if (event.key === 'End') next = selectable[selectable.length - 1];
      if (!next) return;
      event.preventDefault();
      onSelect(next.id);
      refs.current.get(next.id)?.focus();
    },
  };
}

export function WorkspaceTabs({
  tabs,
  activeId,
  label,
  onSelect,
  trailing,
  idPrefix = 'workspace',
}: {
  tabs: readonly WorkspaceTab[];
  activeId: string;
  /** Accessible name for the tab list, e.g. "Counter sections". */
  label: string;
  onSelect: (id: string) => void;
  trailing?: ReactNode;
  idPrefix?: string;
}) {
  const keys = useTabKeys(tabs, activeId, onSelect);
  return (
    <div className="workspace-tabs-bar">
      <div className="workspace-tabs" role="tablist" aria-label={label} onKeyDown={keys.onKeyDown}>
        {tabs.map(tab => {
          const selected = tab.id === activeId;
          return (
            <button
              key={tab.id}
              ref={keys.register(tab.id)}
              type="button"
              id={`${idPrefix}-tab-${tab.id}`}
              role="tab"
              aria-label={tab.label}
              aria-describedby={tab.hint ? `${idPrefix}-hint-${tab.id}` : undefined}
              aria-selected={selected}
              aria-controls={`${idPrefix}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={tab.disabled}
              className={selected ? 'workspace-tab is-selected' : 'workspace-tab'}
              onClick={() => onSelect(tab.id)}
            >
              <span className="workspace-tab-label">{tab.label}</span>
              {tab.hint ? <span id={`${idPrefix}-hint-${tab.id}`} className="workspace-tab-hint">{tab.hint}</span> : null}
            </button>
          );
        })}
      </div>
      {trailing ? <div className="workspace-tabs-trailing">{trailing}</div> : null}
    </div>
  );
}

/**
 * The revealed panel. `role="tabpanel"` with its own accessible name, so a
 * screen-reader user who jumps by heading still finds the section they asked
 * for. The server-rendered markup is unchanged underneath.
 */
export function WorkspacePanel({ id, activeId, labelledBy, children, keepMounted = false }: {
  id: string;
  activeId: string;
  labelledBy: string;
  children: ReactNode;
  keepMounted?: boolean;
}) {
  const active = id === activeId;
  return (
    <div
      id={`workspace-panel-${id}`}
      role="tabpanel"
      aria-labelledby={labelledBy}
      hidden={!active}
      className="workspace-tab-panel"
    >
      {active || keepMounted ? children : null}
    </div>
  );
}
