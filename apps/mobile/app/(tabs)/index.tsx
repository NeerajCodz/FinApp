import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQueries, type RequestForQueries } from 'convex/react';
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react-native';
import { api } from '@convex/_generated/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  HomeDashboard,
  buildHomeDashboard,
  formatHomeDateLabel,
  homeCopy,
  homePeriodRange,
  parseHomeCustomDate,
  type HomePerson,
  type HomeRecord,
} from '@finapp/ui/home';
import { FinanceBrand, resolveDefaultCurrency } from '@finapp/ui/finance';
import { Spinner, useTheme } from '@finapp/ui/native';
import { layoutTokens } from '@finapp/ui/tokens';
import { SpendingPeriodSheet } from '@/components/home/SpendingPeriodSheet';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import { useUnreadNotificationCount } from '@/hooks/useNotifications';
import { useLocalSync } from '@/providers/LocalSyncProvider';

const none: readonly HomeRecord[] = [];

function recordKey(record: HomeRecord): string {
  return String(record.id ?? record._id ?? record.cloudId ?? '');
}

/** Home tab: the same dashboard as the web Home, fed by this device's local records. */
export default function HomeScreen() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    userId,
    isConnected,
    isSyncing,
    failedEntries,
    conflicts,
    syncError,
    fetchTransactionRange,
  } = useLocalSync();
  const [now] = useState(() => Date.now());
  const [period, setPeriod] = useState('This month');
  const [periodOpen, setPeriodOpen] = useState(false);
  const [customDate, setCustomDate] = useState('');
  const [appliedDate, setAppliedDate] = useState<Date | null>(null);
  const [dateError, setDateError] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [search, setSearch] = useState('');
  const range = useMemo(
    () => homePeriodRange(period, now, appliedDate),
    [appliedDate, now, period],
  );

  const accountsState = useLocalRecords<HomeRecord>(userId, 'account');
  const transactionsState = useLocalRecords<HomeRecord>(userId, 'transaction');
  const categoriesState = useLocalRecords<HomeRecord>(userId, 'category');
  const groupsState = useLocalRecords<HomeRecord>(userId, 'group');
  const groupMembersState = useLocalRecords<HomeRecord>(userId, 'groupMember');
  const profilesState = useLocalRecords<HomeRecord>(userId, 'profile');
  const recurringRulesState = useLocalRecords<HomeRecord>(userId, 'recurringRule');
  const goalsState = useLocalRecords<HomeRecord>(userId, 'goal');
  const goalContributionsState = useLocalRecords<HomeRecord>(userId, 'goalContribution');
  const settingsState = useLocalRecords<HomeRecord>(userId, 'settings');
  // Older periods may not be on this device yet: pull that window down when online.
  const rangeState = useLocalTransactionRange<HomeRecord>(
    userId,
    range.startAt,
    range.endAt,
    isConnected ? fetchTransactionRange : undefined,
  );
  const notificationCount = useUnreadNotificationCount(userId);

  const accounts = accountsState.data ?? none;
  const categories = categoriesState.data ?? none;
  const groups = groupsState.data ?? none;
  const groupMembers = groupMembersState.data ?? none;
  const profiles = profilesState.data ?? none;
  const recurringRules = recurringRulesState.data ?? none;
  const goals = goalsState.data ?? none;
  const goalContributions = goalContributionsState.data ?? none;
  const settings = settingsState.data ?? none;
  const transactions = useMemo(() => {
    const byId = new Map<string, HomeRecord>();
    for (const transaction of [...(transactionsState.data ?? []), ...(rangeState.data ?? [])]) {
      const id = recordKey(transaction);
      if (id) byId.set(id, transaction);
    }
    return [...byId.values()];
  }, [transactionsState.data, rangeState.data]);

  const currency = resolveDefaultCurrency(profiles, settings) ?? 'INR';
  const timeZone = typeof profiles[0]?.timezone === 'string' ? profiles[0].timezone : undefined;

  const peopleQueries = useMemo<RequestForQueries>(() => {
    const queries: RequestForQueries = {};
    if (userId && isConnected)
      queries.frequentPeople = { query: api.dashboard.queries.frequentPeople, args: {} };
    return queries;
  }, [isConnected, userId]);
  const peopleQuery: unknown = useQueries(peopleQueries).frequentPeople;
  const peopleError = peopleQuery instanceof Error;
  const people = Array.isArray(peopleQuery)
    ? (peopleQuery as (HomePerson | null)[]).filter((person): person is HomePerson => !!person)
    : [];
  const peopleLoading = Boolean(userId && isConnected) && peopleQuery === undefined;

  const data = useMemo(
    () =>
      buildHomeDashboard({
        now,
        startAt: range.startAt,
        endAt: range.endAt,
        currency,
        timeZone,
        accountId: selectedAccountId,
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
      goalContributions,
      goals,
      groupMembers,
      groups,
      now,
      range.endAt,
      range.startAt,
      recurringRules,
      search,
      selectedAccountId,
      timeZone,
      transactions,
    ],
  );
  const accountOptions = accounts
    .filter((account) => account.currency === currency && account.archivedAt === undefined)
    .map((account) => ({
      id: recordKey(account),
      name: typeof account.name === 'string' ? account.name : 'Account',
      currency: typeof account.currency === 'string' ? account.currency : currency,
    }))
    .filter((account) => account.id.length > 0);

  const syncAttention = Boolean(syncError) || failedEntries.length > 0 || conflicts.length > 0;
  const SyncIcon = !isConnected
    ? CloudOff
    : syncAttention
      ? CloudAlert
      : isSyncing
        ? RefreshCw
        : Cloud;
  const syncLabel = !isConnected
    ? 'Offline, open sync status'
    : syncAttention
      ? 'Sync needs attention'
      : isSyncing
        ? 'Syncing'
        : 'Synced, open sync status';
  const syncColor = !isConnected
    ? tokens.warning
    : syncAttention
      ? tokens.destructive
      : tokens.foregroundMuted;

  // Signed out, or the signed-in identity is still settling: nothing to show yet.
  if (!userId) return <View style={{ flex: 1, backgroundColor: tokens.background }} />;
  const firstLoad = accountsState.loading || transactionsState.loading;

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: insets.top + 16,
          paddingBottom: layoutTokens.sectionGap,
          gap: 18,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FinanceBrand />
        {firstLoad ? (
          <View
            accessibilityLabel="Loading your dashboard"
            style={{ paddingVertical: 64, alignItems: 'center' }}
          >
            <Spinner />
          </View>
        ) : (
          <HomeDashboard
            data={data}
            people={people}
            peopleLoading={peopleLoading}
            peopleError={peopleError}
            accounts={accountOptions}
            selectedAccountId={selectedAccountId}
            search={search}
            dateLabel={formatHomeDateLabel(range.startAt, range.endAt)}
            currency={currency}
            notificationCount={notificationCount}
            onSearchChange={setSearch}
            onAccountChange={setSelectedAccountId}
            onChooseDate={() => setPeriodOpen(true)}
            onOpenSync={() => router.push('/settings/sync' as never)}
            syncLabel={syncLabel}
            syncIcon={<SyncIcon size={18} color={syncColor} />}
            onOpenNotifications={() => router.push('/notifications' as never)}
            onOpenAnalytics={() => router.push('/analytics' as never)}
            onOpenTransaction={(id) =>
              router.push(`/transaction/${encodeURIComponent(id)}` as never)
            }
            onSeeAllTransactions={() => router.push('/(tabs)/activity' as never)}
            onOpenGoal={(id) => router.push(`/goals/${encodeURIComponent(id)}` as never)}
            onSeeAllGoals={() => router.push('/goals' as never)}
            onOpenCategory={(id) => router.push(`/category/${encodeURIComponent(id)}` as never)}
            onSeeAllCategories={() => router.push('/categories' as never)}
            onOpenGroup={(id) => router.push(`/group/${encodeURIComponent(id)}` as never)}
            onSeeAllGroups={() => router.push('/(tabs)/groups' as never)}
            onOpenPerson={(username) =>
              router.push(`/@${encodeURIComponent(username.replace(/^@+/, ''))}` as never)
            }
            onSeeAllBills={() => router.push('/recurring' as never)}
          />
        )}
      </ScrollView>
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
    </>
  );
}
