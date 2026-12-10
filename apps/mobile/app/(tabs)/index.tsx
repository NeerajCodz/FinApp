import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQueries, useQuery, type RequestForQueries } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  HomeDashboard,
  buildHomeDashboard,
  formatHomeDateLabel,
  homeCopy,
  homePeriodRange,
  parseHomeCustomDate,
  type HomePerson,
  type HomeRecord,
  type HomeListSummary,
} from '@finapp/ui/home';
import { resolveDefaultCurrency } from '@finapp/ui/finance';
import { Spinner, useTheme } from '@finapp/ui/native';
import { layoutTokens } from '@finapp/ui/tokens';
import { SpendingPeriodSheet } from '@/components/home/SpendingPeriodSheet';
import { useGroupRecords } from '@/hooks/useGroupRecords';
import { useLocalRecords, useLocalTransactionRange } from '@/hooks/useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';

const none: readonly HomeRecord[] = [];

function recordKey(record: HomeRecord): string {
  return String(record.id ?? record._id ?? record.cloudId ?? '');
}

/** Home tab: the same dashboard as the web Home, fed by this device's local records. */
export default function HomeScreen() {
  const { tokens } = useTheme();
  const { userId, isConnected, fetchTransactionRange } = useLocalSync();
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
  // Local groups plus the ones you joined on the cloud (same source as the People tab), so a
  // group someone else owns still shows up here.
  const groupsState = useGroupRecords(userId, isConnected);
  const groupMembersState = useLocalRecords<HomeRecord>(userId, 'groupMember');
  const profilesState = useLocalRecords<HomeRecord>(userId, 'profile');
  const recurringRulesState = useLocalRecords<HomeRecord>(userId, 'recurringRule');
  const goalsState = useLocalRecords<HomeRecord>(userId, 'goal');
  const goalContributionsState = useLocalRecords<HomeRecord>(userId, 'goalContribution');
  const settingsState = useLocalRecords<HomeRecord>(userId, 'settings');
  const listsQuery = useQuery(api.lists.queries.mine, userId && isConnected ? {} : 'skip');
  // Older periods may not be on this device yet: pull that window down when online.
  useLocalTransactionRange<HomeRecord>(
    userId,
    range.startAt,
    range.endAt,
    isConnected ? fetchTransactionRange : undefined,
  );

  const accounts = accountsState.data ?? none;
  const categories = categoriesState.data ?? none;
  const groups = groupsState.data as readonly HomeRecord[];
  const groupDetails = groupsState.groupDetails;
  const groupMembers = useMemo(() => {
    const local = groupMembersState.data ?? none;
    // Groups whose members aren't on this device take their roster from the cloud detail.
    const extra: HomeRecord[] = [];
    for (const group of groups) {
      const cloudId = typeof group.cloudId === 'string' ? group.cloudId : '';
      const members = cloudId ? groupDetails[`detail:${cloudId}`]?.members : undefined;
      if (!members?.length) continue;
      const ids = [group.id, group._id, group.cloudId].filter(Boolean).map(String);
      if (local.some((member) => ids.includes(String(member.groupId ?? '')))) continue;
      for (const member of members)
        extra.push({ id: `${cloudId}:${member.id}`, groupId: cloudId, memberId: member.id });
    }
    return extra.length ? [...local, ...extra] : local;
  }, [groupDetails, groupMembersState.data, groups]);
  const profiles = profilesState.data ?? none;
  const recurringRules = recurringRulesState.data ?? none;
  const goals = goalsState.data ?? none;
  const goalContributions = goalContributionsState.data ?? none;
  const settings = settingsState.data ?? none;
  // The range hook persists into the same store and notifies when coverage is recorded.
  // Reading one snapshot avoids an older range result overwriting a pending local edit.
  const transactions = transactionsState.data ?? none;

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

  const data = useMemo(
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
      timeZone,
      transactions,
    ],
  );
  const accountOptions = eligibleAccounts
    .map((account) => ({
      id: recordKey(account),
      name: typeof account.name === 'string' ? account.name : 'Account',
      currency: typeof account.currency === 'string' ? account.currency : currency,
    }))
    .filter((account) => account.id.length > 0);

  // Signed out, or the signed-in identity is still settling: nothing to show yet.
  if (!userId) return <View style={{ flex: 1, backgroundColor: tokens.background }} />;
  const firstLoad = accountsState.loading || transactionsState.loading;

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 20,
          paddingBottom: layoutTokens.sectionGap,
          gap: 18,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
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
            lists={(listsQuery ?? []) as HomeListSummary[]}
            listsLoading={isConnected && listsQuery === undefined}
            people={people}
            peopleLoading={peopleLoading}
            peopleError={peopleError}
            accounts={accountOptions}
            selectedAccountId={activeAccountId}
            search={search}
            dateLabel={formatHomeDateLabel(range.startAt, range.endAt)}
            currency={currency}
            onSearchChange={setSearch}
            onAccountChange={setSelectedAccountId}
            onChooseDate={() => setPeriodOpen(true)}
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
            onOpenList={(id) => router.push(`/lists/${encodeURIComponent(id)}` as never)}
            onSeeAllLists={() => router.push('/lists' as never)}
            onCreateList={() => router.push('/lists/new' as never)}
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
