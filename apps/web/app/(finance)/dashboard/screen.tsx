'use client';

import { useConvexAuth } from 'convex/react';
import React from 'react';
import { useRouter } from 'next/navigation';
import {
  HomeDashboard,
  buildHomeDashboard,
  filterHomeRecentTransactions,
  formatHomeDateLabel,
  homeCopy,
  homePeriodRange,
  parseHomeCustomDate,
  type HomeRecord,
} from '@finapp/ui/home';
import {
  normalizeNotificationPreferences,
  notificationTypes,
  type NotificationType,
} from '@convex/notifications/domain';
import {
  buildOtherCurrencyAccountGroups,
  collectAvailableCurrencies,
  resolveActiveCurrency,
  resolveDefaultCurrency,
  useActiveCurrency,
} from '@finapp/ui/finance';
import { Alert, Button, DashboardSkeleton, Spinner } from '@finapp/ui/web';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords, useWebTransactionRange } from '@/lib/offline/hooks';
import { SpendingPeriodSheet } from '@/components/finance/dashboard/SpendingPeriodSheet';

type HomeNotification = HomeRecord & { type?: string; readAt?: number };

export default function DashboardPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const { identityReady, userId, syncWindow } = useBrowserSync();
  const accountsState = useLocalRecords<HomeRecord>('account');
  const transactionsState = useLocalRecords<HomeRecord>('transaction');
  const categoriesState = useLocalRecords<HomeRecord>('category');
  const groupsState = useLocalRecords<HomeRecord>('group');
  const groupMembersState = useLocalRecords<HomeRecord>('groupMember');
  const profilesState = useLocalRecords<HomeRecord>('profile');
  const recurringRulesState = useLocalRecords<HomeRecord>('recurringRule');
  const goalsState = useLocalRecords<HomeRecord>('goal');
  const goalContributionsState = useLocalRecords<HomeRecord>('goalContribution');
  const notificationsState = useLocalRecords<HomeNotification>('notification');
  const userSettingsState = useLocalRecords<HomeRecord>('settings');
  const accounts = accountsState.records;
  const transactions = transactionsState.records;
  const categories = categoriesState.records;
  const groups = groupsState.records;
  const groupMembers = groupMembersState.records;
  const profiles = profilesState.records;
  const recurringRules = recurringRulesState.records;
  const goals = goalsState.records;
  const goalContributions = goalContributionsState.records;
  const notifications = notificationsState.records;
  const userSettings = userSettingsState.records;
  const localLoading =
    accountsState.loading ||
    transactionsState.loading ||
    categoriesState.loading ||
    groupsState.loading ||
    groupMembersState.loading ||
    profilesState.loading ||
    recurringRulesState.loading ||
    goalsState.loading ||
    goalContributionsState.loading ||
    notificationsState.loading ||
    userSettingsState.loading;
  const localError =
    accountsState.error ??
    transactionsState.error ??
    categoriesState.error ??
    groupsState.error ??
    groupMembersState.error ??
    profilesState.error ??
    recurringRulesState.error ??
    goalsState.error ??
    goalContributionsState.error ??
    notificationsState.error ??
    userSettingsState.error;
  const retryLocalReads = React.useCallback(() => {
    accountsState.retry();
    transactionsState.retry();
    categoriesState.retry();
    groupsState.retry();
    groupMembersState.retry();
    profilesState.retry();
    recurringRulesState.retry();
    goalsState.retry();
    goalContributionsState.retry();
    notificationsState.retry();
    userSettingsState.retry();
  }, [
    accountsState,
    categoriesState,
    goalContributionsState,
    goalsState,
    groupMembersState,
    groupsState,
    notificationsState,
    profilesState,
    recurringRulesState,
    transactionsState,
    userSettingsState,
  ]);
  const [now] = React.useState(() => Date.now());
  const [period, setPeriod] = React.useState('This month');
  const [periodOpen, setPeriodOpen] = React.useState(false);
  const [customDate, setCustomDate] = React.useState('');
  const [appliedDate, setAppliedDate] = React.useState<Date | null>(null);
  const [dateError, setDateError] = React.useState('');
  const [selectedAccountId, setSelectedAccountId] = React.useState('');
  const [search, setSearch] = React.useState('');
  const range = React.useMemo(
    () => homePeriodRange(period, now, appliedDate),
    [appliedDate, now, period],
  );
  const rangeSync = useWebTransactionRange(range.startAt, range.endAt, { now });
  React.useEffect(() => {
    if (identityReady && !userId && !authLoading && !isAuthenticated) router.replace('/welcome');
  }, [authLoading, identityReady, isAuthenticated, router, userId]);
  const defaultCurrency = resolveDefaultCurrency(profiles, userSettings) ?? 'INR';
  const { activeCurrency, setActiveCurrency } = useActiveCurrency();
  const availableCurrencies = React.useMemo(
    () =>
      collectAvailableCurrencies({
        defaultCurrency,
        accounts,
        transactions,
      }),
    [accounts, defaultCurrency, transactions],
  );
  const currency = resolveActiveCurrency(activeCurrency, availableCurrencies, defaultCurrency);
  const otherCurrencyAccounts = React.useMemo(
    () => buildOtherCurrencyAccountGroups(accounts, currency, availableCurrencies),
    [accounts, availableCurrencies, currency],
  );
  const timeZone = typeof profiles[0]?.timezone === 'string' ? profiles[0].timezone : undefined;
  const notificationPreferences = normalizeNotificationPreferences(
    userSettings[0]?.notificationPreferences,
  );
  const unreadNotificationCount = notifications.reduce((count, event) => {
    const type = event.type as NotificationType;
    return event.readAt === undefined &&
      notificationTypes.includes(type) &&
      notificationPreferences[type]
      ? count + 1
      : count;
  }, 0);
  const eligibleAccounts = accounts.filter(
    (account) =>
      account.currency === currency &&
      account.archivedAt === undefined &&
      account.trashedAt === undefined &&
      account.purgingAt === undefined &&
      (account.includeInAnalytics === undefined || account.includeInAnalytics === true) &&
      account.isIncludedInTotal === true,
  );
  const activeAccountId = eligibleAccounts.some((account) =>
    [account.id, account._id, account.cloudId, account.clientId].includes(selectedAccountId),
  )
    ? selectedAccountId
    : '';
  const baseData = React.useMemo(
    () =>
      buildHomeDashboard({
        now,
        startAt: range.startAt,
        endAt: range.endAt,
        currency,
        timeZone,
        accountId: activeAccountId,
        accounts,
        transactions,
        categories,
        groups,
        groupMembers,
        recurringRules,
        goals,
        goalContributions,
      }),
    [
      accounts,
      categories,
      currency,
      timeZone,
      goalContributions,
      goals,
      groupMembers,
      groups,
      now,
      range.endAt,
      range.startAt,
      recurringRules,
      activeAccountId,
      transactions,
    ],
  );
  const filteredTransactions = React.useMemo(
    () =>
      search.trim()
        ? filterHomeRecentTransactions({
            currency,
            timeZone,
            accountId: activeAccountId,
            search,
            accounts,
            transactions,
            categories,
          })
        : baseData.transactions,
    [
      accounts,
      activeAccountId,
      baseData.transactions,
      categories,
      currency,
      search,
      timeZone,
      transactions,
    ],
  );
  const data = React.useMemo(
    () =>
      filteredTransactions === baseData.transactions
        ? baseData
        : { ...baseData, transactions: filteredTransactions },
    [baseData, filteredTransactions],
  );
  const accountOptions = eligibleAccounts
    .map((account) => ({
      id: String(account.id ?? account._id ?? account.cloudId ?? ''),
      name: typeof account.name === 'string' ? account.name : 'Account',
      currency: typeof account.currency === 'string' ? account.currency : currency,
    }))
    .filter((account) => account.id.length > 0);
  const dateLabel = formatHomeDateLabel(range.startAt, range.endAt);
  if (!userId) return null;

  const syncStatusPill = rangeSync.refreshing ? (
    <div className="finance-home-status-strip" role="status" aria-live="polite">
      <Spinner size={14} label={`Syncing transactions for ${dateLabel}`} />
      <span>Syncing transactions for {dateLabel}…</span>
    </div>
  ) : null;

  if (localLoading) {
    return (
      <div className="finance-home-page">
        <DashboardSkeleton status={syncStatusPill} />
      </div>
    );
  }

  return (
    <div className="finance-home-page">
      {(localError || syncStatusPill || rangeSync.offlineTruncated || rangeSync.error) && (
        <div className="finance-home-banners">
          {localError && (
            <Alert
              variant="destructive"
              title="Some local finance data could not be loaded"
              description={localError}
              action={
                <Button size="sm" variant="outline" onPress={retryLocalReads}>
                  Retry
                </Button>
              }
            />
          )}
          {syncStatusPill}
          {rangeSync.offlineTruncated && (
            <Alert
              variant="warning"
              title="Showing cached transactions"
              description={
                syncWindow === 'all'
                  ? `You are offline. Results for ${dateLabel} reflect your local cache.`
                  : `You are offline. Results reflect your local ${syncWindow}-day cache and may be incomplete for ${dateLabel}.`
              }
              action={
                <Button size="sm" variant="outline" onPress={rangeSync.retry}>
                  Retry
                </Button>
              }
            />
          )}
          {rangeSync.error && (
            <Alert
              variant="destructive"
              title={`Could not sync transactions for ${dateLabel}`}
              description={rangeSync.error}
              action={
                <Button size="sm" variant="outline" onPress={rangeSync.retry}>
                  Retry
                </Button>
              }
            />
          )}
        </div>
      )}
      <HomeDashboard
        data={data}
        accounts={accountOptions}
        selectedAccountId={activeAccountId}
        search={search}
        dateLabel={dateLabel}
        currency={currency}
        currencies={availableCurrencies}
        onCurrencyChange={setActiveCurrency}
        otherCurrencyAccounts={otherCurrencyAccounts}
        notificationCount={unreadNotificationCount}
        onSearchChange={setSearch}
        onAccountChange={setSelectedAccountId}
        onChooseDate={() => setPeriodOpen(true)}
        onOpenTransaction={(id) => router.push(`/transaction/${encodeURIComponent(id)}`)}
        onSeeAllTransactions={() => router.push('/activity')}
        onOpenCategory={(id) => router.push(`/category/${encodeURIComponent(id)}`)}
        onSeeAllCategories={() => router.push('/categories')}
        onSeeAllBills={() => router.push('/recurring')}
      />
      <SpendingPeriodSheet
        visible={periodOpen}
        period={period}
        customDate={customDate}
        dateError={dateError}
        onClose={() => setPeriodOpen(false)}
        onSelectPeriod={(option) => {
          setPeriod(option);
          if (option !== 'Custom date') setPeriodOpen(false);
        }}
        onDateChange={setCustomDate}
        onApplyDate={() => {
          const selected = parseHomeCustomDate(customDate);
          if (!selected) {
            setDateError(homeCopy.period.invalid);
            return;
          }
          setAppliedDate(selected);
          setDateError('');
          setPeriodOpen(false);
        }}
      />
    </div>
  );
}
