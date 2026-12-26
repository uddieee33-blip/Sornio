'use client';

/**
 * Shared data table.
 *
 * Five console surfaces built a `<table>` from scratch — the header background,
 * the uppercase tracking on the column labels, the `border-t` row separators,
 * the `overflow-x-auto` wrapper — each with slightly different padding. The
 * columns differ, but the frame should not. `DataTable` owns the frame
 * (header treatment, row separators, overflow, density-aware cell padding) and
 * lets callers supply the columns and rows, so a catalogue and a transaction
 * ledger read as the same kind of surface.
 *
 * Density is handled by the global `[data-density]` rules already in
 * `globals.css` (which tighten `td`/`th` padding in compact mode), so this
 * component needs no density branch of its own.
 */

import type { ReactNode } from 'react';

export type DataTableColumn<T> = {
  /** Header label. */
  header: ReactNode;
  /** Render the cell. Receives the row and its index. */
  cell: (row: T, index: number) => ReactNode;
  /** Align numeric, status, or icon columns. */
  align?: 'left' | 'center' | 'right';
  /** Class applied to the cell. */
  className?: string;
};

export type DataTableProps<T> = {
  columns: DataTableColumn<T>[];
  rows: T[];
  /** Optional row key for React. Falls back to index. */
  rowKey?: (row: T, index: number) => string | number;
  /** Accessible caption, announced as the table's purpose. */
  caption?: ReactNode;
  /** Extra classes for the table element. */
  className?: string;
  /** Minimum table width in pixels; the surrounding region scrolls on small screens. */
  minWidth?: number;
  /** Accessible name for a keyboard-focusable horizontal scroll region. */
  scrollLabel?: string;
  /** Optional empty-state shown when there are no rows. */
  empty?: ReactNode;
  /** Optional row classes, for selection and hover treatment. */
  rowClassName?: (row: T, index: number) => string;
  /** Optional row activation, matching existing clickable catalogue rows. */
  onRowClick?: (row: T, index: number) => void;
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  className = '',
  minWidth,
  scrollLabel,
  empty,
  rowClassName,
  onRowClick,
}: DataTableProps<T>) {
  return (
    <div
      className="overflow-x-auto rounded-xl border border-stone-200 bg-white"
      role={scrollLabel ? 'region' : undefined}
      aria-label={scrollLabel}
      tabIndex={scrollLabel ? 0 : undefined}
    >
      <table className={`min-w-full border-collapse text-left text-[13px] ${className}`} style={minWidth ? { minWidth } : undefined}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="bg-stone-50 text-xs normal-case tracking-normal text-stone-600">
          <tr>
            {columns.map((column, index) => (
              <th
                key={index}
                scope="col"
                className={`px-4 py-2.5 font-semibold ${column.align === 'right' ? 'text-right' : column.align === 'center' ? 'text-center' : ''}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && empty ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-10 text-center text-sm text-stone-600">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr
                key={rowKey ? rowKey(row, index) : index}
                className={`border-t border-stone-100 ${rowClassName ? rowClassName(row, index) : ''}`}
                onClick={onRowClick ? () => onRowClick(row, index) : undefined}
              >
                {columns.map((column, columnIndex) => (
                  <td
                    key={columnIndex}
                    className={`px-4 py-3 align-top ${column.align === 'right' ? 'text-right' : column.align === 'center' ? 'text-center' : ''} ${column.className ?? ''}`}
                  >
                    {column.cell(row, index)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
