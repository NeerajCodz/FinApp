'use client';

import React, { useId } from 'react';

export type TableColumn<Row> = {
  key: keyof Row;
  header: React.ReactNode;
  headerHidden?: boolean;
  render?: (row: Row) => React.ReactNode;
};

export type TableProps<Row> = {
  caption: string;
  captionHidden?: boolean;
  columns: TableColumn<Row>[];
  rows: Row[];
  emptyState?: React.ReactNode;
  rowKey?: keyof Row | ((row: Row, index: number) => React.Key);
  className?: string;
  style?: React.CSSProperties;
};

const VISIBLE_CAPTION_STYLE: React.CSSProperties = {
  captionSide: 'top',
  padding: '0.75rem 1rem',
  textAlign: 'left',
  fontSize: '0.9rem',
  fontWeight: 650,
  color: 'var(--finapp-foreground)',
  borderBottom: '1px solid var(--finapp-border-subtle)',
};

export function Table<Row extends Record<string, unknown>>({
  caption,
  captionHidden = false,
  columns,
  rows,
  emptyState = 'No records found.',
  rowKey,
  className,
  style,
}: TableProps<Row>) {
  const captionId = useId();

  return (
    <div
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
      className={className}
      style={{
        maxWidth: '100%',
        overflowX: 'auto',
        border: '1px solid var(--finapp-border)',
        borderRadius: 12,
        ...style,
      }}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
        <caption
          id={captionId}
          className={captionHidden ? 'finapp-sr-only' : undefined}
          style={captionHidden ? undefined : VISIBLE_CAPTION_STYLE}
        >
          {caption}
        </caption>
        <thead style={{ background: 'var(--finapp-surface-subtle)' }}>
          <tr>
            {columns.map((column) => (
              <th
                key={String(column.key)}
                scope="col"
                style={{
                  padding: '0.8rem 1rem',
                  borderBottom: '1px solid var(--finapp-border-subtle)',
                  color: 'var(--finapp-foreground-muted)',
                  fontSize: '0.8rem',
                  fontWeight: 650,
                }}
              >
                {column.headerHidden ? (
                  <span className="finapp-sr-only">{column.header}</span>
                ) : (
                  column.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={Math.max(columns.length, 1)}
                style={{
                  padding: '1.25rem 1rem',
                  color: 'var(--finapp-foreground-muted)',
                  textAlign: 'center',
                }}
              >
                {emptyState}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr
                key={
                  rowKey
                    ? typeof rowKey === 'function'
                      ? rowKey(row, index)
                      : String(row[rowKey])
                    : index
                }
              >
                {columns.map((column) => {
                  const value = row[column.key];
                  return (
                    <td
                      key={String(column.key)}
                      style={{
                        padding: '0.8rem 1rem',
                        borderBottom: '1px solid var(--finapp-border-subtle)',
                        color: 'var(--finapp-foreground)',
                      }}
                    >
                      {column.render ? column.render(row) : String(value ?? '')}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
