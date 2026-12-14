'use client';

import { useConvexAuth } from 'convex/react';
import React from 'react';
import { useRouter } from 'next/navigation';
import {
  HomeDashboard,
  buildHomeDashboard,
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
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { SpendingPeriodSheet } from '@/components/finance/dashboard/SpendingPeriodSheet';

type HomeNotification = HomeRecord & { type?: string; readAt?: number };

export default function DashboardPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const { identityReady, userId } = useBrowserSync();
  const { records: accounts } = useLocalRecords<HomeRecord>('account');
  const { records: transactions } = useLocalRecords<HomeRecord>('transaction');
  const { records: categories } = useLocalRecords<HomeRecord>('category');
  const { records: groups } = useLocalRecords<HomeRecord>('group');
  const { records: groupMembers } = useLocalRecords<HomeRecord>('groupMember');
  const { records: profiles } = useLocalRecords<HomeRecord>('profile');
  const { records: recurringRules } = useLocalRecords<HomeRecord>('recurringRule');
  const { records: goals } = useLocalRecords<HomeRecord>('goal');
  const { records: goalContributions } = useLocalRecords<HomeRecord>('goalContribution');
  const { records: notifications } = useLocalRecords<HomeNotification>('notification');
  const { records: userSettings } = useLocalRecords<HomeRecord>('settings');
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
  const data = React.useMemo(
    () =>
      buildHomeDashboard({
        now,
        startAt: range.startAt,
        endAt: range.endAt,
        currency,
        timeZone,
        accountId: activeAccountId,
        search,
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
      search,
      activeAccountId,
      transactions,
    ],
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

  return (
    <div className="finance-home-page">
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
