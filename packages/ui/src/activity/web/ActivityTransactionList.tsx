'use client';

import React from 'react';
import { Button, Card, Typography } from '@finapp/ui/web';
import { TransactionRow, type TransactionType } from '@finapp/ui/finance';
import { FinanceEmptyState } from '../../finance/web/FinanceEmptyState';
import styles from './ActivityTransactionList.module.css';

export type ActivityTransactionItem = {
  id: string;
  title: string;
  category: string;
  categoryIcon?: string;
  account?: string;
  merchant?: string;
  date: string;
  amountMinor: bigint;
  currency: string;
  type: TransactionType;
};

export function ActivityTransactionList({
  items,
  loading,
  query,
  onSelect,
  selectableIds,
  selectedIds,
  onToggleSelect,
  onClearSelection,
  onDeleteSelected,
  deletePending = false,
  actionError,
}: {
  items: readonly ActivityTransactionItem[];
  loading: boolean;
  query: string;
  onSelect: (id: string) => void;
  selectableIds?: ReadonlySet<string>;
  selectedIds?: readonly string[];
  onToggleSelect?: (id: string) => void;
  onClearSelection?: () => void;
  onDeleteSelected?: () => void;
  deletePending?: boolean;
  actionError?: string | null;
}) {
  const selected = new Set(selectedIds ?? []);
  const selectedCount = selected.size;
  return (
    <Card className="activity-transactions">
      <div className={`activity-section-heading ${styles.heading}`}>
        <div>
          <Typography variant="bodyLarge">Transactions</Typography>
          <Typography variant="caption">Your latest activity</Typography>
        </div>
        {onToggleSelect && selectedCount > 0 ? (
          <div
            className={`activity-selection-bar ${styles.selectionBar}`}
            role="region"
            aria-label="Selected transactions"
          >
            <span className={`activity-selection-count ${styles.selectionCount}`}>
              {selectedCount} selected
            </span>
            <button
              type="button"
              className={`activity-selection-clear ${styles.selectionClear}`}
              onClick={onClearSelection}
              disabled={deletePending}
            >
              Clear selection
            </button>
            <Button
              variant="outline"
              size="sm"
              disabled={deletePending}
              onPress={onDeleteSelected}
              className={`activity-selection-delete ${styles.selectionDelete}`}
            >
              {deletePending ? 'Deleting…' : `Delete selected (${selectedCount})`}
            </Button>
          </div>
        ) : (
          <Typography variant="caption">{items.length} records</Typography>
        )}
      </div>
      {actionError && (
        <p role="alert" className={`activity-action-error ${styles.actionError}`}>
          {actionError}
        </p>
      )}
      {loading ? (
        <Typography variant="small">Loading activity…</Typography>
      ) : items.length === 0 ? (
        <FinanceEmptyState
          kind={query ? 'search' : 'activity'}
          compact
          title={query ? 'No search matches' : 'No activity in this period'}
          description={
            query
              ? 'Try another merchant, title, category, account, or amount.'
              : 'Transactions matching this date range and filters will appear here.'
          }
        />
      ) : (
        items.map((item) => {
          const selectable = selectableIds?.has(item.id) ?? false;
          const checked = selected.has(item.id);
          return (
            <div
              className={`activity-transaction-row ${item.type}${onToggleSelect ? ` activity-transaction-row--selectable ${styles.rowSelectable}` : ''}${checked ? ` activity-transaction-row--selected ${styles.rowSelected}` : ''}`}
              key={item.id}
            >
              {onToggleSelect && (
                <input
                  type="checkbox"
                  className={`activity-row-checkbox ${styles.checkbox}`}
                  aria-label={
                    selectable ? `Select ${item.title}` : `${item.title} cannot be selected`
                  }
                  disabled={!selectable}
                  checked={checked}
                  onClick={(event) => event.stopPropagation()}
                  onChange={() => onToggleSelect(item.id)}
                />
              )}
              <div className={`activity-transaction-row__body ${styles.rowBody}`}>
                <TransactionRow
                  title={item.title}
                  category={item.category}
                  categoryIcon={item.categoryIcon}
                  merchant={item.merchant}
                  account={item.account}
                  date={item.date}
                  amountMinor={item.amountMinor}
                  currency={item.currency}
                  type={item.type}
                  onPress={() => onSelect(item.id)}
                />
              </div>
            </div>
          );
        })
      )}
    </Card>
  );
}
