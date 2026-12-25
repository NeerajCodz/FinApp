'use client';
import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  Info,
  Plus,
  Wallet,
} from 'lucide-react';
import {
  Button,
  Checkbox,
  CustomSelect,
  InteractiveTableRow,
  InteractiveTableRowAction,
  SearchField,
} from '@finapp/ui/web';
import { CategoryIcon } from './CategoryIcon';
import { Money } from './Money';
import type { TransactionTableItem } from '../types';
import styles from './Transactions.module.css';
import { compareTransactionAmounts } from '../transactionComparison';
import { FinanceEmptyState } from './FinanceEmptyState';

export type { TransactionTableItem };
export function TransactionTable({
  items,
  compact = false,
  onSelect,
  selectedIds,
  onToggleSelect,
  selectableIds,
}: {
  items: readonly TransactionTableItem[];
  compact?: boolean;
  onSelect?: (id: string) => void;
  selectedIds?: readonly string[];
  onToggleSelect?: (id: string) => void;
  selectableIds?: ReadonlySet<string>;
}) {
  const selected = new Set(selectedIds ?? []);
  return items.length ? (
    <table className={styles.table}>
      <thead>
        <tr>
          {onToggleSelect && (
            <th scope="col">
              <span className="finapp-sr-only">Select</span>
            </th>
          )}
          <th scope="col">#</th>
          <th scope="col">Description</th>
          {!compact && (
            <>
              <th scope="col">Category</th>
              <th scope="col">Account</th>
            </>
          )}
          <th scope="col">Date</th>
          <th scope="col" style={{ textAlign: 'right' }}>
            Amount
          </th>
          <th scope="col">
            <span className="finapp-sr-only">Details</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item, index) => (
          <InteractiveTableRow
            key={item.id}
            onActivate={onSelect ? () => onSelect(item.id) : undefined}
          >
            {onToggleSelect && (
              <td>
                <Checkbox
                  label={`Select ${item.title}`}
                  hideLabel
                  disabled={!selectableIds?.has(item.id)}
                  checked={selected.has(item.id)}
                  onChange={() => onToggleSelect(item.id)}
                />
              </td>
            )}
            <td>{index + 1}</td>
            <td>
              {onSelect ? (
                <InteractiveTableRowAction
                  aria-label={`Open ${item.title}`}
                  onClick={() => onSelect(item.id)}
                >
                  <span className={styles.identity}>
                    <CategoryIcon label={item.category} icon={item.categoryIcon} />
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.note || item.merchant}</small>
                    </span>
                  </span>
                </InteractiveTableRowAction>
              ) : (
                <div className={styles.identity}>
                  <CategoryIcon label={item.category} icon={item.categoryIcon} />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.note || item.merchant}</small>
                  </span>
                </div>
              )}
            </td>
            {!compact && (
              <>
                <td>
                  <span className={styles.chip}>
                    <CategoryIcon label={item.category} icon={item.categoryIcon} />
                    {item.category}
                  </span>
                </td>
                <td>
                  {item.account || 'Unassigned'}
                  {item.destination && ` → ${item.destination}`}
                </td>
              </>
            )}
            <td>{item.date}</td>
            <td
              className={`${styles.amount} ${item.type === 'income' || item.type === 'refund' ? styles.income : styles.expense}`}
            >
              <Money amountMinor={item.amountMinor} currency={item.currency} type={item.type} />
            </td>
            <td>{onSelect && <ChevronRight size={17} aria-hidden="true" />}</td>
          </InteractiveTableRow>
        ))}
      </tbody>
    </table>
  ) : (
    <FinanceEmptyState
      kind="transaction"
      compact
      title="No transactions to show"
      description="Transactions will appear here once recorded."
    />
  );
}
export type TransactionsScreenProps = {
  items: readonly TransactionTableItem[];
  query: string;
  month: string;
  typeFilter: string;
  currency: string;
  currencies?: readonly string[];
  currencyScope?: string;
  onCurrencyChange?: (value: string) => void;
  currencyNote?: string;
  totalExpense: bigint;
  totalIncome: bigint;
  transactionCount: number;
  expenseCount: number;
  incomeCount: number;
  previousTotalExpense?: bigint;
  previousTotalIncome?: bigint;
  previousExpenseCount?: number;
  loading?: boolean;
  error?: string | null;
  rangeError?: string;
  onQueryChange: (value: string) => void;
  onMonthChange: (value: string) => void;
  onTypeFilterChange: (value: string) => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  /** Native only: the back arrow on the pushed Transactions screen. */
  onBack?: () => void;
  selectableIds?: ReadonlySet<string>;
  selectedIds?: readonly string[];
  onToggleSelect?: (id: string) => void;
  onClearSelection?: () => void;
  onDeleteSelected?: () => void;
  deletePending?: boolean;
  actionError?: string | null;
  selectedCount?: number;
};
export function TransactionsScreen(p: TransactionsScreenProps) {
  const isAllCurrencies = p.currencyScope === 'ALL';
  const showCurrencySwitcher = Boolean(
    p.currencies && p.currencies.length > 1 && p.onCurrencyChange,
  );
  const selectedScope = p.currencyScope ?? p.currency;
  const average = p.expenseCount ? p.totalExpense / BigInt(p.expenseCount) : 0n;
  const previousAverage =
    p.previousExpenseCount && p.previousExpenseCount > 0
      ? p.previousTotalExpense! / BigInt(p.previousExpenseCount)
      : undefined;
  const metrics = [
    {
      label: 'Total spending',
      value: isAllCurrencies ? '—' : <Money amountMinor={p.totalExpense} currency={p.currency} />,
      note: isAllCurrencies
        ? null
        : compareTransactionAmounts(p.totalExpense, p.previousTotalExpense, true),
      fallback: isAllCurrencies ? 'Totals stay separate' : `${p.currency} · selected month`,
      icon: ArrowDownRight,
    },
    {
      label: 'Total income',
      value: isAllCurrencies ? '—' : <Money amountMinor={p.totalIncome} currency={p.currency} />,
      note: isAllCurrencies
        ? null
        : compareTransactionAmounts(p.totalIncome, p.previousTotalIncome, false),
      fallback: isAllCurrencies ? 'Totals stay separate' : `${p.currency} · selected month`,
      icon: ArrowUpRight,
    },
    {
      label: 'Transactions',
      value: p.transactionCount,
      note: null,
      fallback: `${p.expenseCount} expenses · ${p.incomeCount} income`,
      icon: Wallet,
    },
    {
      label: 'Average expense',
      value: isAllCurrencies ? '—' : <Money amountMinor={average} currency={p.currency} />,
      note: isAllCurrencies ? null : compareTransactionAmounts(average, previousAverage, true),
      fallback: isAllCurrencies ? 'Totals stay separate' : `${p.currency} expenses`,
      icon: BarChart3,
    },
  ];
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.heading}>Transactions</h1>
          <p className={styles.subtitle}>All your transactions in one place.</p>
        </div>
        <div className={styles.controls}>
          {showCurrencySwitcher ? (
            <div className={styles.currencySwitch} role="group" aria-label="Currency switcher">
              {[...p.currencies!, 'ALL'].map((option) => {
                const active = selectedScope === option;
                return (
                  <button
                    key={option}
                    type="button"
                    className={active ? styles.active : undefined}
                    aria-pressed={active}
                    onClick={() => p.onCurrencyChange!(option)}
                  >
                    {option === 'ALL' ? 'All' : option}
                  </button>
                );
              })}
            </div>
          ) : null}
          <SearchField
            className={styles.search}
            accessibilityLabel="Search transactions"
            placeholder="Search transactions…"
            value={p.query}
            onChangeText={p.onQueryChange}
            iconSize={19}
          />
          <CustomSelect
            aria-label="Filter transactions by type"
            value={p.typeFilter}
            onChange={(e) => p.onTypeFilterChange(e.target.value)}
          >
            <option value="all">Filters · All types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
            <option value="transfer">Transfers</option>
            <option value="refund">Refunds</option>
            <option value="adjustment">Adjustments</option>
          </CustomSelect>
          <input
            type="month"
            className={styles.input}
            aria-label="Transaction month"
            value={p.month}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value)) p.onMonthChange(e.target.value);
            }}
          />
        </div>
      </header>
      {p.currencyNote && (
        <p role="status" className={styles.currencyNotice}>
          <Info size={16} aria-hidden="true" />
          <span>{p.currencyNote}</span>
        </p>
      )}
      <section className={styles.metrics} aria-label="Transaction totals">
        {metrics.map(({ label, value, note, fallback, icon: Icon }) => (
          <div className={styles.metric} key={label}>
            <span className={styles.tile}>
              <Icon size={29} />
            </span>
            <div>
              <p>{label}</p>
              <strong>{value}</strong>
              <small data-tone={note?.tone}>{note?.label ?? fallback}</small>
            </div>
          </div>
        ))}
      </section>
      {p.error && (
        <p role="alert" className={styles.error}>
          {p.error}
        </p>
      )}
      {p.rangeError && (
        <p role="status" className={styles.help}>
          {p.rangeError}
        </p>
      )}
      {p.actionError && (
        <p role="alert" className={styles.error}>
          {p.actionError}
        </p>
      )}
      {p.onToggleSelect && (p.selectedCount ?? 0) > 0 && (
        <div className={styles.controls}>
          <button type="button" className={styles.back} onClick={p.onClearSelection}>
            Clear selection ({p.selectedCount})
          </button>
          <Button variant="outline" disabled={p.deletePending} onPress={p.onDeleteSelected}>
            {p.deletePending ? 'Deleting…' : `Delete selected (${p.selectedCount})`}
          </Button>
        </div>
      )}
      <section className={styles.tablePanel} aria-label="Transactions">
        {p.loading ? (
          <p className={styles.empty} role="status">
            Loading transactions…
          </p>
        ) : (
          <TransactionTable
            items={p.items}
            onSelect={p.onSelect}
            selectedIds={p.selectedIds}
            onToggleSelect={p.onToggleSelect}
            selectableIds={p.selectableIds}
          />
        )}
      </section>
      <button className={styles.fab} onClick={p.onCreate} aria-label="Add transaction">
        <Plus size={30} />
      </button>
    </div>
  );
}
