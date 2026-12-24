'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import {
  TransactionsScreen,
  collectAvailableCurrencies,
  resolveActiveCurrency,
  resolveRecordCurrency,
  resolveTransactionDateOptions,
  resolveTrashRetentionDays,
  trashMoveDescription,
  useActiveCurrency,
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
  type WebEntityRecord,
  type WebTransactionRecord,
} from '@/lib/transactionsPipeline';
import { asMinor, belongsToUser, SignInGate } from '../_personal';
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
  const trashRetentionDays = resolveTrashRetentionDays(settingsState);
  const [query, setQuery] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('all');
  const [showAllCurrencies, setShowAllCurrencies] = React.useState(false);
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
  const defaultCurrency = String(profile?.defaultCurrency ?? transactions[0]?.currency ?? 'INR');
  const { locale, timeZone } = resolveTransactionDateOptions(profile?.timezone);
  const { activeCurrency, setActiveCurrency } = useActiveCurrency();
  const userTransactions = React.useMemo(
    () =>
      transactionState.records.filter(
        (record) => userId && belongsToUser(record, userId) && record.deletedAt === undefined,
      ),
    [transactionState.records, userId],
  );
  const availableCurrencies = React.useMemo(
    () =>
      collectAvailableCurrencies({
        defaultCurrency,
        accounts,
        transactions: userTransactions,
      }),
    [accounts, defaultCurrency, userTransactions],
  );
  const currency = resolveActiveCurrency(activeCurrency, availableCurrencies, defaultCurrency);
  const isAllCurrencies = availableCurrencies.length > 1 && showAllCurrencies;
  const currencyScope = isAllCurrencies ? 'ALL' : currency;
  const scopedTransactions = React.useMemo(
    () =>
      isAllCurrencies
        ? transactions
        : transactions.filter((record) => {
            const account =
              typeof record.accountId === 'string'
                ? accountByAlias.get(record.accountId)
                : undefined;
            return resolveRecordCurrency(record, account, defaultCurrency) === currency;
          }),
    [accountByAlias, currency, defaultCurrency, isAllCurrencies, transactions],
  );
  const memoizedRows = React.useMemo(
    () =>
      locale && timeZone
        ? prepareWebTransactionRows(
            scopedTransactions,
            accountByAlias,
            categoryByAlias,
            defaultCurrency,
            timeZone,
            locale,
          )
        : undefined,
    [scopedTransactions, accountByAlias, categoryByAlias, defaultCurrency, timeZone, locale],
  );
  // If a default cannot be observed, don't retain labels across renders.
  const preparedRows =
    memoizedRows ??
    prepareWebTransactionRows(
      scopedTransactions,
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
  const currentSummary = React.useMemo(() => {
    let totalExpense = 0n;
    let totalIncome = 0n;
    let expenseCount = 0;
    let incomeCount = 0;
    for (const record of scopedTransactions) {
      if (record.status !== 'posted') continue;
      if (record.type === 'expense') {
        if (!isAllCurrencies) totalExpense += asMinor(record.amountMinor);
        expenseCount += 1;
      } else if (record.type === 'refund') {
        if (!isAllCurrencies) totalExpense -= asMinor(record.amountMinor);
      } else if (record.type === 'income') {
        if (!isAllCurrencies) totalIncome += asMinor(record.amountMinor);
        incomeCount += 1;
      }
    }
    return { totalExpense, totalIncome, expenseCount, incomeCount };
  }, [isAllCurrencies, scopedTransactions]);
  const previousSummary = React.useMemo(() => {
    if (isAllCurrencies || !previousRecords) return undefined;
    let totalExpense = 0n;
    let totalIncome = 0n;
    let expenseCount = 0;
    for (const record of previousRecords) {
      if (
        !userId ||
        !belongsToUser(record, userId) ||
        record.deletedAt !== undefined ||
        record.status === 'voided' ||
        !Number.isFinite(Number(record.occurredAt)) ||
        Number(record.occurredAt) < previousStartAt ||
        Number(record.occurredAt) >= startAt
      ) {
        continue;
      }
      if (record.status !== 'posted') continue;
      const account =
        typeof record.accountId === 'string' ? accountByAlias.get(record.accountId) : undefined;
      if (resolveRecordCurrency(record, account, defaultCurrency) !== currency) continue;
      if (record.type === 'expense') {
        totalExpense += asMinor(record.amountMinor);
        expenseCount += 1;
      } else if (record.type === 'refund') {
        totalExpense -= asMinor(record.amountMinor);
      } else if (record.type === 'income') {
        totalIncome += asMinor(record.amountMinor);
      }
    }
    return { totalExpense, totalIncome, expenseCount };
  }, [
    accountByAlias,
    currency,
    defaultCurrency,
    isAllCurrencies,
    previousRecords,
    previousStartAt,
    startAt,
    userId,
  ]);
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
      currencies={availableCurrencies}
      currencyScope={currencyScope}
      currencyNote={
        isAllCurrencies
          ? 'Totals stay separate across currencies. Select a currency to view monthly totals.'
          : undefined
      }
      onCurrencyChange={(next) => {
        if (next === 'ALL') {
          setShowAllCurrencies(true);
        } else {
          setShowAllCurrencies(false);
          setActiveCurrency(next);
        }
      }}
      totalExpense={currentSummary.totalExpense}
      totalIncome={currentSummary.totalIncome}
      previousTotalExpense={previousSummary?.totalExpense}
      previousTotalIncome={previousSummary?.totalIncome}
      previousExpenseCount={previousSummary?.expenseCount}
      transactionCount={scopedTransactions.length}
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
