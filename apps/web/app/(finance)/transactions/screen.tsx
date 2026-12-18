'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import {
  resolveTransactionDateOptions,
  resolveTrashRetentionDays,
  TransactionsScreen,
  trashMoveDescription,
} from '@finapp/ui/finance';
import { useConfirm } from '@finapp/ui/web';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, readLocal, type LocalRecord } from '@/lib/offline/repository';
import {
  buildAliasMap,
  buildWebTransactionByIdMap,
  deriveWebSelectableIds,
  filterAndSortWebTransactions,
  filterWebTransactionRows,
  prepareWebTransactionRows,
  summarizePreviousWebTransactions,
  summarizeWebTransactions,
  type WebEntityRecord,
  type WebTransactionRecord,
} from '@/lib/transactionsPipeline';
import { belongsToUser, SignInGate } from '../_personal';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Transaction = WebTransactionRecord;
type Entity = WebEntityRecord;
type Profile = LocalRecord & { timezone?: string; defaultCurrency?: string };

export default function TransactionsPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const { userId, isConnected, fetchTransactionRange } = useBrowserSync();
  const transactionState = useLocalRecords<Transaction>('transaction');
  const accountState = useLocalRecords<Entity>('account');
  const categoryState = useLocalRecords<Entity>('category');
  const profileState = useLocalRecords<Profile>('profile');
  const settingsState = useLocalRecords('settings');
  const trashRetentionDays = resolveTrashRetentionDays(settingsState.records);
  const [query, setQuery] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('all');
  const [rangeError, setRangeError] = React.useState('');
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [deletePending, setDeletePending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [month, setMonth] = React.useState(() => {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
  const [year, monthNumber] = month.split('-').map(Number);
  const startAt = new Date(year!, monthNumber! - 1, 1).getTime();
  const endAt = new Date(year!, monthNumber!, 1).getTime();
  const previousStartAt = new Date(year!, monthNumber! - 2, 1).getTime();

  const [previousRecords, setPreviousRecords] = React.useState<Transaction[]>();
  React.useEffect(() => {
    if (!userId || !isConnected) {
      setPreviousRecords(undefined);
      return;
    }
    let active = true;
    setPreviousRecords(undefined);
    void fetchTransactionRange(previousStartAt, startAt)
      .then(() => readLocal<Transaction>(userId, 'transaction'))
      .then((records) => {
        if (active) setPreviousRecords(records);
      })
      .catch(() => {
        if (active) setPreviousRecords(undefined);
      });
    return () => {
      active = false;
    };
  }, [fetchTransactionRange, isConnected, previousStartAt, startAt, userId]);
  React.useEffect(() => {
    if (!userId) return;
    let active = true;
    setRangeError('');
    void fetchTransactionRange(startAt, endAt).catch((cause: unknown) => {
      if (active)
        setRangeError(
          !isConnected
            ? 'Offline: showing transactions already saved in this browser.'
            : describeSyncError(cause, 'Could not refresh this date range.'),
        );
    });
    return () => {
      active = false;
    };
  }, [endAt, fetchTransactionRange, isConnected, startAt, userId]);

  const accounts = React.useMemo(
    () => (userId ? accountState.records.filter((record) => belongsToUser(record, userId)) : []),
    [accountState.records, userId],
  );
  const categories = React.useMemo(
    () => (userId ? categoryState.records.filter((record) => belongsToUser(record, userId)) : []),
    [categoryState.records, userId],
  );
  const accountByAlias = React.useMemo(() => buildAliasMap(accounts), [accounts]);
  const categoryByAlias = React.useMemo(() => buildAliasMap(categories), [categories]);
  const transactions = React.useMemo(
    () => filterAndSortWebTransactions(transactionState.records, userId, startAt, endAt),
    [transactionState.records, userId, startAt, endAt],
  );
  const profile = profileState.records[0];
  const defaultCurrency = profile?.defaultCurrency;
  const { locale, timeZone } = resolveTransactionDateOptions(profile?.timezone);
  const memoizedRows = React.useMemo(
    () =>
      locale && timeZone
        ? prepareWebTransactionRows(
            transactions,
            accountByAlias,
            categoryByAlias,
            defaultCurrency,
            timeZone,
            locale,
          )
        : undefined,
    [transactions, accountByAlias, categoryByAlias, defaultCurrency, timeZone, locale],
  );
  // If a default cannot be observed, don't retain labels across renders.
  const preparedRows =
    memoizedRows ??
    prepareWebTransactionRows(
      transactions,
      accountByAlias,
      categoryByAlias,
      defaultCurrency,
      timeZone,
      locale,
    );
  const items = React.useMemo(
    () => filterWebTransactionRows(preparedRows, query, typeFilter),
    [preparedRows, query, typeFilter],
  );
  const transactionById = React.useMemo(
    () => buildWebTransactionByIdMap(transactions),
    [transactions],
  );
  const selectableIds = React.useMemo(
    () => deriveWebSelectableIds(items, transactionById, userId),
    [items, transactionById, userId],
  );
  React.useEffect(() => {
    setSelectedIds((current) => {
      const visible = current.filter((id) => selectableIds.has(id));
      return visible.length === current.length ? current : visible;
    });
  }, [selectableIds]);
  async function deleteSelected() {
    if (!userId || deletePending || selectedIds.length === 0) return;
    const count = selectedIds.length;
    const confirmed = await confirm({
      title: `Move ${count} selected ${count === 1 ? 'transaction' : 'transactions'} to Trash?`,
      description: trashMoveDescription('transactions', trashRetentionDays),
      confirmLabel: 'Move to Trash',
      destructive: true,
    });
    if (!confirmed) return;
    setDeletePending(true);
    setActionError(null);
    try {
      await Promise.all(
        selectedIds.map(async (id) => {
          if (!selectableIds.has(id)) throw new Error('Transaction is not deletable.');
          const record = transactionById.get(id);
          if (!record) throw new Error('Transaction is unavailable.');
          await commitLocalWrite(
            userId,
            'transaction',
            'transaction.delete',
            { ...record, deletedAt: Date.now() },
            { transactionId: id },
            { recordId: id },
          );
        }),
      );
      setSelectedIds([]);
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not delete transactions.'));
    } finally {
      setDeletePending(false);
    }
  }
  const currency = String(defaultCurrency ?? transactions[0]?.currency ?? 'INR');
  const currentSummary = React.useMemo(
    () => summarizeWebTransactions(transactions, currency, defaultCurrency),
    [transactions, currency, defaultCurrency],
  );
  const previousSummary = React.useMemo(
    () =>
      summarizePreviousWebTransactions(
        previousRecords,
        userId,
        previousStartAt,
        startAt,
        currency,
        defaultCurrency,
      ),
    [previousRecords, userId, previousStartAt, startAt, currency, defaultCurrency],
  );
  const loading =
    transactionState.loading ||
    accountState.loading ||
    categoryState.loading ||
    profileState.loading;
  const error =
    transactionState.error ?? accountState.error ?? categoryState.error ?? profileState.error;
  if (!userId)
    return (
      <SignInGate eyebrow="TRANSACTIONS" title="Your ledger stays private.">
        Sign in to view personal transactions saved in your finance data.
      </SignInGate>
    );

  return (
    <TransactionsScreen
      items={items}
      query={query}
      month={month}
      typeFilter={typeFilter}
      currency={currency}
      totalExpense={currentSummary.totalExpense}
      totalIncome={currentSummary.totalIncome}
      previousTotalExpense={previousSummary?.totalExpense}
      previousTotalIncome={previousSummary?.totalIncome}
      previousExpenseCount={previousSummary?.expenseCount}
      transactionCount={transactions.length}
      expenseCount={currentSummary.expenseCount}
      incomeCount={currentSummary.incomeCount}
      loading={loading}
      error={error}
      rangeError={rangeError}
      onQueryChange={setQuery}
      onMonthChange={setMonth}
      onTypeFilterChange={setTypeFilter}
      onSelect={(id) => router.push(`/transaction/${encodeURIComponent(id)}`)}
      selectableIds={selectableIds}
      selectedIds={selectedIds}
      selectedCount={selectedIds.length}
      deletePending={deletePending}
      actionError={actionError}
      onToggleSelect={(id) =>
        setSelectedIds((current) =>
          current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id],
        )
      }
      onClearSelection={() => setSelectedIds([])}
      onDeleteSelected={() => void deleteSelected()}
      onCreate={() => router.push('/transaction/new')}
    />
  );
}
