import React from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import {
  TransactionsScreen,
  collectAvailableCurrencies,
  resolveActiveCurrency,
  resolveRecordCurrency,
  transactionViews,
  useActiveCurrency,
} from '@finapp/ui/finance';
import { Typography } from '@finapp/ui/native';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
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
  const records = (transactions.data ?? []).filter(
    (record) => record.deletedAt === undefined && record.status !== 'voided',
  );
  const accountList = accounts.data ?? [];
  const defaultCurrency = String(
    profiles.data?.[0]?.defaultCurrency ?? records[0]?.currency ?? 'INR',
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
  const accountForRecord = React.useCallback(
    (record: LocalRecord) =>
      accountList.find((candidate) => {
        const accountId = typeof record.accountId === 'string' ? record.accountId : '';
        return (
          accountId.length > 0 &&
          [candidate.id, candidate._id, candidate.cloudId, candidate.clientId]
            .filter((value): value is string => typeof value === 'string' && value.length > 0)
            .includes(accountId)
        );
      }),
    [accountList],
  );
  const scopedRecords = isAllCurrencies
    ? records
    : records.filter(
        (record) =>
          resolveRecordCurrency(record, accountForRecord(record), defaultCurrency) === currency,
      );
  const expenses = scopedRecords.filter((r) => r.type === 'expense' && r.status === 'posted'),
    income = scopedRecords.filter((r) => r.type === 'income' && r.status === 'posted');
  const refunds = scopedRecords.filter((r) => r.type === 'refund' && r.status === 'posted');
  const previousRecords =
    !isAllCurrencies && previousRange.covered
      ? (previousRange.data ?? []).filter(
          (record) =>
            record.deletedAt === undefined &&
            record.status !== 'voided' &&
            resolveRecordCurrency(record, accountForRecord(record), defaultCurrency) === currency,
        )
      : undefined;
  const previousExpenses = previousRecords?.filter(
    (record) => record.type === 'expense' && record.status === 'posted',
  );
  const previousTotalExpense = previousRecords
    ?.filter(
      (record) =>
        (record.type === 'expense' || record.type === 'refund') && record.status === 'posted',
    )
    .reduce(
      (sum, record) =>
        sum + (record.type === 'refund' ? -1n : 1n) * BigInt(String(record.amountMinor ?? 0)),
      0n,
    );
  const previousTotalIncome = previousRecords
    ?.filter((record) => record.type === 'income' && record.status === 'posted')
    .reduce((sum, record) => sum + BigInt(String(record.amountMinor ?? 0)), 0n);
  const items = transactionViews(
    scopedRecords.slice().sort((a, b) => Number(b.occurredAt) - Number(a.occurredAt)),
    accountList,
    categories.data ?? [],
    typeof profiles.data?.[0]?.timezone === 'string' ? profiles.data[0].timezone : undefined,
  ).filter(
    (item) =>
      (typeFilter === 'all' || item.type === typeFilter) &&
      `${item.title} ${item.note ?? ''} ${item.merchant ?? ''} ${item.category} ${item.account ?? ''}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const selectableIds = new Set(
    items.flatMap((item) => {
      const record = records.find(
        (candidate) => String(candidate.id ?? candidate._id ?? candidate.cloudId ?? '') === item.id,
      );
      return record?.ownerId === userId && record.groupId === undefined ? [item.id] : [];
    }),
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
              const record = records.find(
                (candidate) =>
                  String(candidate.id ?? candidate._id ?? candidate.cloudId ?? '') === id,
              );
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
      totalExpense={
        isAllCurrencies
          ? 0n
          : expenses.reduce((sum, r) => sum + BigInt(String(r.amountMinor ?? 0)), 0n) -
            refunds.reduce((sum, r) => sum + BigInt(String(r.amountMinor ?? 0)), 0n)
      }
      totalIncome={
        isAllCurrencies
          ? 0n
          : income.reduce((sum, r) => sum + BigInt(String(r.amountMinor ?? 0)), 0n)
      }
      previousTotalExpense={previousTotalExpense}
      previousTotalIncome={previousTotalIncome}
      previousExpenseCount={previousExpenses?.length}
      transactionCount={scopedRecords.length}
      expenseCount={expenses.length}
      incomeCount={income.length}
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
