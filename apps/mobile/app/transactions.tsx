import React from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import {
  TransactionsScreen,
  collectAvailableCurrencies,
  resolveActiveCurrency,
  resolveRecordCurrency,
  resolveTransactionDateOptions,
  useActiveCurrency,
} from '@finapp/ui/finance';
import { Typography } from '@finapp/ui/native';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import {
  buildMobileRecordByIdMap,
  deriveMobileSelectableIds,
  filterActiveMobileTransactions,
  filterMobileTransactionRows,
  prepareMobileTransactionRows,
} from '@/lib/transactionsPipeline';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
export default function TransactionsRoute() {
  const { userId, fetchTransactionRange } = useLocalSync();
  const [query, setQuery] = React.useState(''),
    [typeFilter, setTypeFilter] = React.useState('all'),
    [showAllCurrencies, setShowAllCurrencies] = React.useState(false),
    [month, setMonth] = React.useState(() => {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    });
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [deletePending, setDeletePending] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [year, monthNumber] = month.split('-').map(Number),
    startAt = new Date(year!, monthNumber! - 1, 1).getTime(),
    endAt = new Date(year!, monthNumber!, 1).getTime(),
    previousStartAt = new Date(year!, monthNumber! - 2, 1).getTime();
  const transactions = useLocalTransactionRange<LocalRecord>(
      userId,
      startAt,
      endAt,
      fetchTransactionRange,
    ),
    previousRange = useLocalTransactionRange<LocalRecord>(
      userId,
      previousStartAt,
      startAt,
      fetchTransactionRange,
    ),
    accounts = useLocalRecords<LocalRecord>(userId, 'account'),
    categories = useLocalRecords<LocalRecord>(userId, 'category'),
    profiles = useLocalRecords<LocalRecord>(userId, 'profile');
  const records = React.useMemo(
    () => filterActiveMobileTransactions(transactions.data),
    [transactions.data],
  );
  const accountList = React.useMemo(() => accounts.data ?? [], [accounts.data]);
  const accountByAlias = React.useMemo(() => {
    const index = new Map<string, LocalRecord>();
    for (const candidate of accountList) {
      for (const value of [candidate.id, candidate._id, candidate.cloudId, candidate.clientId]) {
        if (typeof value === 'string' && value.length > 0 && !index.has(value)) {
          index.set(value, candidate);
        }
      }
    }
    return index;
  }, [accountList]);
  const defaultCurrency = String(
    profiles.data?.[0]?.defaultCurrency ?? records[0]?.currency ?? 'INR',
  );
  const profileTimeZone = profiles.data?.[0]?.timezone;
  const { locale, timeZone } = resolveTransactionDateOptions(
    typeof profileTimeZone === 'string' ? profileTimeZone : undefined,
  );
  const { activeCurrency, setActiveCurrency } = useActiveCurrency();
  const availableCurrencies = React.useMemo(
    () =>
      collectAvailableCurrencies({
        defaultCurrency,
        accounts: accountList,
        transactions: records,
      }),
    [accountList, defaultCurrency, records],
  );
  const currency = resolveActiveCurrency(activeCurrency, availableCurrencies, defaultCurrency);
  const isAllCurrencies = availableCurrencies.length > 1 && showAllCurrencies;
  const currencyScope = isAllCurrencies ? 'ALL' : currency;
  const scopedRecords = React.useMemo(
    () =>
      isAllCurrencies
        ? records
        : records.filter((record) => {
            const account =
              typeof record.accountId === 'string'
                ? accountByAlias.get(record.accountId)
                : undefined;
            return resolveRecordCurrency(record, account, defaultCurrency) === currency;
          }),
    [accountByAlias, currency, defaultCurrency, isAllCurrencies, records],
  );
  const currentSummary = React.useMemo(() => {
    let totalExpense = 0n;
    let totalIncome = 0n;
    let expenseCount = 0;
    let incomeCount = 0;
    for (const record of scopedRecords) {
      if (record.status !== 'posted') continue;
      if (record.type === 'expense') {
        if (!isAllCurrencies) totalExpense += BigInt(String(record.amountMinor ?? 0));
        expenseCount += 1;
      } else if (record.type === 'refund') {
        if (!isAllCurrencies) totalExpense -= BigInt(String(record.amountMinor ?? 0));
      } else if (record.type === 'income') {
        if (!isAllCurrencies) totalIncome += BigInt(String(record.amountMinor ?? 0));
        incomeCount += 1;
      }
    }
    return { totalExpense, totalIncome, expenseCount, incomeCount };
  }, [isAllCurrencies, scopedRecords]);
  const previousSummary = React.useMemo(() => {
    if (isAllCurrencies || !previousRange.covered) return undefined;
    let totalExpense = 0n;
    let totalIncome = 0n;
    let expenseCount = 0;
    for (const record of previousRange.data ?? []) {
      if (record.deletedAt !== undefined || record.status === 'voided') continue;
      if (record.status !== 'posted') continue;
      const account =
        typeof record.accountId === 'string' ? accountByAlias.get(record.accountId) : undefined;
      if (resolveRecordCurrency(record, account, defaultCurrency) !== currency) continue;
      if (record.type === 'expense') {
        totalExpense += BigInt(String(record.amountMinor ?? 0));
        expenseCount += 1;
      } else if (record.type === 'refund') {
        totalExpense -= BigInt(String(record.amountMinor ?? 0));
      } else if (record.type === 'income') {
        totalIncome += BigInt(String(record.amountMinor ?? 0));
      }
    }
    return { totalExpense, totalIncome, expenseCount };
  }, [
    accountByAlias,
    currency,
    defaultCurrency,
    isAllCurrencies,
    previousRange.covered,
    previousRange.data,
  ]);
  const memoizedRows = React.useMemo(
    () =>
      locale && timeZone
        ? prepareMobileTransactionRows(
            scopedRecords,
            accounts.data,
            categories.data,
            timeZone,
            locale,
          )
        : undefined,
    [scopedRecords, accounts.data, categories.data, timeZone, locale],
  );
  // If a default cannot be observed, don't retain labels across renders.
  const preparedRows =
    memoizedRows ??
    prepareMobileTransactionRows(scopedRecords, accounts.data, categories.data, timeZone, locale);
  const items = React.useMemo(
    () => filterMobileTransactionRows(preparedRows, query, typeFilter),
    [preparedRows, query, typeFilter],
  );
  const recordById = React.useMemo(() => buildMobileRecordByIdMap(records), [records]);
  const selectableIds = React.useMemo(
    () => deriveMobileSelectableIds(items, recordById, userId),
    [items, recordById, userId],
  );
  React.useEffect(() => {
    setSelectedIds((current) => {
      const visible = current.filter((id) => selectableIds.has(id));
      return visible.length === current.length ? current : visible;
    });
  }, [selectableIds]);
  const deleteSelected = () => {
    if (!userId || deletePending || selectedIds.length === 0) return;
    Alert.alert('Delete transactions?', `Delete ${selectedIds.length} selected transaction(s)?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setDeletePending(true);
          setActionError(null);
          void Promise.all(
            selectedIds.map(async (id) => {
              if (!selectableIds.has(id)) throw new Error('Transaction is not deletable.');
              const record = recordById.get(id);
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
          )
            .then(() => setSelectedIds((current) => current.filter((id) => !selectableIds.has(id))))
            .catch((cause: unknown) =>
              setActionError(describeSyncError(cause, 'Could not delete transactions.')),
            )
            .finally(() => setDeletePending(false));
        },
      },
    ]);
  };
  if (!userId)
    return (
      <View style={{ padding: 24 }}>
        <Typography variant="heading">Sign in to view your transactions</Typography>
      </View>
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
      transactionCount={scopedRecords.length}
      expenseCount={currentSummary.expenseCount}
      incomeCount={currentSummary.incomeCount}
      loading={transactions.loading || accounts.loading || categories.loading || profiles.loading}
      error={
        accounts.error || categories.error || profiles.error
          ? describeSyncError(
              accounts.error ?? categories.error ?? profiles.error,
              'Could not load your transactions.',
            )
          : undefined
      }
      rangeError={
        transactions.error
          ? describeSyncError(transactions.error, 'Could not load transactions for this range.')
          : undefined
      }
      onQueryChange={setQuery}
      onMonthChange={setMonth}
      onTypeFilterChange={setTypeFilter}
      onSelect={(id) => router.push(`/transaction/${encodeURIComponent(id)}` as never)}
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
      onDeleteSelected={deleteSelected}
      onCreate={() => router.push('/transaction/new')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/activity'))}
    />
  );
}
