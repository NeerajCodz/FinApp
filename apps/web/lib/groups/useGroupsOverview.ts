'use client';

import React from 'react';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { buildGroupLedgerIndex, projectGroupBalancesFromIndex } from '@convex/splits/domain';
import { formatMinor } from '@convex/shared/money';
import { formatTransactionDate, type GroupOverviewItem } from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { isGroupRangeCovered, readLocal, type LocalRecord } from '@/lib/offline/repository';

export type GroupOverviewSummary = { currency: string; owed: string; owing: string };
export type GroupOverviewActivity = {
  id: string;
  title: string;
  groupName: string;
  kind: 'expense' | 'settlement';
  amount: string;
  date: string;
};

type Group = LocalRecord & {
  name?: string;
  currency?: string;
  ownerId?: string;
  archivedAt?: number;
  icon?: string;
  color?: string;
  description?: string;
};
type Member = LocalRecord & {
  groupId?: string;
  userId?: string;
  deletedAt?: number;
  displayName?: string;
  username?: string;
  name?: string;
  memberId?: string;
  avatarId?: string;
  avatarUrl?: string | null;
  role?: string;
};
type LedgerRecord = LocalRecord & {
  groupId?: string;
  transactionId?: string;
  userId?: string;
  memberId?: string;
  fromUserId?: string;
  toUserId?: string;
  type?: string;
  status?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  occurredAt?: number;
  hasTime?: boolean;
  title?: string;
  deletedAt?: number;
};
type RangeState = {
  status: 'loading' | 'loaded' | 'unavailable';
  error?: string;
  userId?: string;
};
type LoadedLedgerSnapshot = {
  userId: string;
  version: number;
  transactions: LedgerRecord[];
  payers: LedgerRecord[];
  participants: LedgerRecord[];
  settlements: LedgerRecord[];
};
type RawActivityCandidate = {
  id: string;
  kind: GroupOverviewActivity['kind'];
  groupName: string;
  groupIds: Set<string>;
  currency: string;
  occurredAt: number;
  hasTime: boolean;
  amountMinor: unknown;
  title?: string;
  fromUserId?: string;
  toUserId?: string;
};

const aliases = (record: LocalRecord) =>
  [record.id, record._id, record.cloudId].filter(
    (value): value is string => typeof value === 'string',
  );
const idOf = (record: LocalRecord) => String(record.id ?? record._id ?? record.cloudId ?? '');
const asMinor = (value: unknown) =>
  typeof value === 'bigint'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? BigInt(Math.trunc(value))
      : typeof value === 'string' && /^-?[0-9]+$/.test(value)
        ? BigInt(value)
        : 0n;

/**
 * The groups overview (each group's members and your complete balance, totals per currency,
 * recent activity), from the browser's offline store. Balances wait for each group's full
 * history so they are never computed from a partial window.
 */
export function useGroupsOverview() {
  const { userId, isConnected, fetchGroupRange } = useBrowserSync();
  const cloudGroups = useQuery(api.groups.queries.list, userId && isConnected ? {} : 'skip');
  const groupsState = useLocalRecords<Group>('group');
  const membersState = useLocalRecords<Member>('groupMember');
  const transactionsState = useLocalRecords<LedgerRecord>('transaction');
  const payersState = useLocalRecords<LedgerRecord>('expensePayer');
  const participantsState = useLocalRecords<LedgerRecord>('expenseParticipant');
  const settlementsState = useLocalRecords<LedgerRecord>('settlement');
  const [rangeStates, setRangeStates] = React.useState<Record<string, RangeState>>({});
  const [loadedLedger, setLoadedLedger] = React.useState<LoadedLedgerSnapshot>();
  const ledgerReadVersionRef = React.useRef(0);
  const rangeEndAt = React.useMemo(() => Date.now() + 1, []);
  const activeGroups = React.useMemo(() => {
    const mergedGroups = [...groupsState.records];
    if (userId && isConnected && cloudGroups !== undefined) {
      for (const cloudGroup of cloudGroups as unknown as Group[]) {
        const cloudAliases = aliases(cloudGroup);
        const localIndex = mergedGroups.findIndex((group) =>
          aliases(group).some((alias) => cloudAliases.includes(alias)),
        );
        if (localIndex === -1) {
          mergedGroups.push(cloudGroup);
        } else {
          const localGroup = mergedGroups[localIndex]!;
          mergedGroups[localIndex] = {
            ...localGroup,
            ...cloudGroup,
            id: localGroup.id ?? cloudGroup._id,
            cloudId: cloudGroup._id,
          };
        }
      }
    }
    return mergedGroups.filter((group) => group.archivedAt === undefined);
  }, [cloudGroups, groupsState.records, isConnected, userId]);
  React.useEffect(() => {
    if (!userId || groupsState.loading) {
      setRangeStates({});
      setLoadedLedger(undefined);
      return;
    }
    let active = true;
    const targets = activeGroups
      .map((group) => ({ group, id: idOf(group) }))
      .filter((target) => target.id);
    setRangeStates((current) =>
      Object.fromEntries(targets.map(({ id }) => [id, current[id] ?? { status: 'loading' }])),
    );
    if (targets.length === 0) return;
    void (async () => {
      const settled = await Promise.allSettled(
        targets.map(async ({ id }) => {
          const covered = await isGroupRangeCovered(userId, id, 0, rangeEndAt);
          if (!covered) {
            if (!isConnected) throw new Error('OFFLINE_GROUP_RANGE_INCOMPLETE');
            await fetchGroupRange(id, 0, rangeEndAt);
          }
          return id;
        }),
      );
      if (!active) return;
      const nextRangeStates: Record<string, RangeState> = {};
      let hasLoadedGroup = false;
      for (let index = 0; index < targets.length; index += 1) {
        const { id } = targets[index]!;
        const outcome = settled[index]!;
        if (outcome.status === 'fulfilled') {
          hasLoadedGroup = true;
          nextRangeStates[id] = { status: 'loaded', userId };
        } else {
          const cause = outcome.reason;
          nextRangeStates[id] = {
            status: 'unavailable',
            error: cause instanceof Error ? cause.message : 'GROUP_RANGE_UNAVAILABLE',
          };
        }
      }
      if (hasLoadedGroup) {
        try {
          const version = ++ledgerReadVersionRef.current;
          const [transactions, payers, participants, settlements] = await Promise.all([
            readLocal<LedgerRecord>(userId, 'transaction'),
            readLocal<LedgerRecord>(userId, 'expensePayer'),
            readLocal<LedgerRecord>(userId, 'expenseParticipant'),
            readLocal<LedgerRecord>(userId, 'settlement'),
          ]);
          if (!active) return;
          setLoadedLedger((current) =>
            current && current.userId === userId && current.version > version
              ? current
              : { userId, version, transactions, payers, participants, settlements },
          );
        } catch (cause) {
          if (!active) return;
          const error = cause instanceof Error ? cause.message : 'GROUP_RANGE_UNAVAILABLE';
          for (const [id, state] of Object.entries(nextRangeStates)) {
            if (state.status === 'loaded') {
              nextRangeStates[id] = { status: 'unavailable', error };
            }
          }
        }
      }
      setRangeStates(nextRangeStates);
    })();
    return () => {
      active = false;
    };
  }, [activeGroups, fetchGroupRange, groupsState.loading, isConnected, rangeEndAt, userId]);

  const recordsLoading =
    groupsState.loading ||
    membersState.loading ||
    transactionsState.loading ||
    payersState.loading ||
    participantsState.loading ||
    settlementsState.loading ||
    Boolean(userId && isConnected && cloudGroups === undefined);
  const recordsError =
    groupsState.error ??
    membersState.error ??
    transactionsState.error ??
    payersState.error ??
    participantsState.error ??
    settlementsState.error;
  const balancesLoading =
    recordsLoading ||
    activeGroups.some(
      (group) => rangeStates[idOf(group)]?.status === 'loading' || !rangeStates[idOf(group)],
    );

  const completeRecords = loadedLedger?.userId === userId ? loadedLedger : undefined;
  const ledgerIndex = React.useMemo(
    () =>
      completeRecords &&
      !transactionsState.error &&
      !payersState.error &&
      !participantsState.error &&
      !settlementsState.error &&
      !recordsLoading
        ? buildGroupLedgerIndex(
            completeRecords.transactions,
            completeRecords.payers,
            completeRecords.participants,
            completeRecords.settlements,
          )
        : null,
    [
      completeRecords,
      transactionsState.error,
      payersState.error,
      participantsState.error,
      settlementsState.error,
      recordsLoading,
    ],
  );

  const { activeMembersByGroupId, memberLabelByGroupAndUser } = React.useMemo(() => {
    const activeByGroup = new Map<string, Member[]>();
    const labelsByGroup = new Map<string, Map<string, string>>();
    for (const member of membersState.records) {
      if (typeof member.groupId !== 'string') continue;
      if (member.deletedAt === undefined) {
        let bucket = activeByGroup.get(member.groupId);
        if (!bucket) {
          bucket = [];
          activeByGroup.set(member.groupId, bucket);
        }
        bucket.push(member);
      }
      if (typeof member.userId === 'string') {
        let groupLabels = labelsByGroup.get(member.groupId);
        if (!groupLabels) {
          groupLabels = new Map<string, string>();
          labelsByGroup.set(member.groupId, groupLabels);
        }
        if (!groupLabels.has(member.userId)) {
          groupLabels.set(
            member.userId,
            member.displayName ?? (member.username ? `@${member.username}` : 'Group member'),
          );
        }
      }
    }
    return { activeMembersByGroupId: activeByGroup, memberLabelByGroupAndUser: labelsByGroup };
  }, [membersState.records]);

  const { groups, summaries, activities } = React.useMemo(() => {
    const summaryByCurrency = new Map<string, { owed: bigint; owing: bigint }>();
    const overviewGroups: GroupOverviewItem[] = activeGroups.map((group) => {
      const id = idOf(group);
      const currency = typeof group.currency === 'string' ? group.currency : '';
      const groupIds = new Set(aliases(group));
      const groupMembers: Member[] = [];
      for (const groupId of groupIds) {
        const bucket = activeMembersByGroupId.get(groupId);
        if (bucket) groupMembers.push(...bucket);
      }
      const currentMember = groupMembers.find(
        (member) => (member.userId ?? member.memberId) === userId,
      );
      const status = rangeStates[id]?.status;
      let balance = status === 'loading' || !status ? 'Loading…' : 'Unavailable';
      let balanceMeaning =
        status === 'loading' || !status
          ? 'Loading complete balance'
          : 'Complete balance unavailable';
      if (status === 'loaded' && rangeStates[id]?.userId === userId && ledgerIndex && currency) {
        try {
          const projected = projectGroupBalancesFromIndex(group, ledgerIndex);
          const net = userId ? (projected.balances[userId] ?? 0n) : 0n;
          balance = formatMinor(net < 0n ? -net : net, currency);
          balanceMeaning = net > 0n ? 'Owed to you' : net < 0n ? 'You owe' : 'Settled up';
          const totals = summaryByCurrency.get(currency) ?? { owed: 0n, owing: 0n };
          if (net > 0n) totals.owed += net;
          else if (net < 0n) totals.owing -= net;
          summaryByCurrency.set(currency, totals);
        } catch {
          balanceMeaning = 'Complete balance unavailable';
        }
      }
      const cloudId = group.cloudId ?? group._id;
      return {
        id,
        ...(typeof cloudId === 'string' ? { cloudId } : {}),
        name: typeof group.name === 'string' ? group.name : 'Unnamed group',
        currency,
        icon: typeof group.icon === 'string' ? group.icon : undefined,
        color: typeof group.color === 'string' ? group.color : undefined,
        description: group.description,
        members: groupMembers.map((member) => ({
          name:
            member.displayName ??
            member.name ??
            (member.username ? `@${member.username}` : 'Group member'),
          avatarUrl: member.avatarUrl ?? undefined,
          avatarId: member.avatarId,
        })),
        role: currentMember?.role,
        memberCount: groupMembers.length,
        balance,
        balanceMeaning,
      };
    });
    const overviewComplete =
      overviewGroups.length > 0 &&
      overviewGroups.every((item) =>
        ['Owed to you', 'You owe', 'Settled up'].includes(item.balanceMeaning),
      );
    const candidates: RawActivityCandidate[] = [];
    if (overviewComplete) {
      const completeGroupByAlias = new Map<
        string,
        { groupName: string; currency: string; groupIds: Set<string> }
      >();
      for (const group of activeGroups) {
        const currency = typeof group.currency === 'string' ? group.currency : '';
        if (!currency) continue;
        const groupIds = new Set(aliases(group));
        const meta = { groupName: String(group.name ?? 'Group'), currency, groupIds };
        for (const groupId of groupIds) {
          completeGroupByAlias.set(groupId, meta);
        }
      }
      for (const record of transactionsState.records) {
        if (
          record.type !== 'expense' ||
          record.status !== 'posted' ||
          record.deletedAt !== undefined ||
          typeof record.groupId !== 'string'
        ) {
          continue;
        }
        const meta = completeGroupByAlias.get(record.groupId);
        if (!meta || record.currency !== meta.currency) continue;
        candidates.push({
          id: `expense:${idOf(record)}`,
          kind: 'expense',
          groupName: meta.groupName,
          groupIds: meta.groupIds,
          currency: meta.currency,
          occurredAt: Number(record.occurredAt ?? 0),
          hasTime: Boolean(record.hasTime),
          amountMinor: record.amountMinor,
          title: String(record.title ?? 'Group expense'),
        });
      }
      for (const record of settlementsState.records) {
        if (record.deletedAt !== undefined || typeof record.groupId !== 'string') {
          continue;
        }
        const meta = completeGroupByAlias.get(record.groupId);
        if (!meta || record.currency !== meta.currency) continue;
        candidates.push({
          id: `settlement:${idOf(record)}`,
          kind: 'settlement',
          groupName: meta.groupName,
          groupIds: meta.groupIds,
          currency: meta.currency,
          occurredAt: Number(record.occurredAt ?? 0),
          hasTime: Boolean(record.hasTime),
          amountMinor: record.amountMinor,
          fromUserId: record.fromUserId,
          toUserId: record.toUserId,
        });
      }
    }
    const resolveMemberName = (groupIds: Set<string>, memberId?: string) => {
      if (memberId === userId) return 'You';
      if (typeof memberId === 'string') {
        for (const groupId of groupIds) {
          const label = memberLabelByGroupAndUser.get(groupId)?.get(memberId);
          if (label !== undefined) return label;
        }
      }
      return 'Group member';
    };
    const activityRows: GroupOverviewActivity[] = candidates
      .sort((left, right) => right.occurredAt - left.occurredAt)
      .slice(0, 8)
      .map((candidate) => ({
        id: candidate.id,
        title:
          candidate.kind === 'expense'
            ? candidate.title!
            : `${resolveMemberName(candidate.groupIds, candidate.fromUserId)} paid ${resolveMemberName(candidate.groupIds, candidate.toUserId)}`,
        groupName: candidate.groupName,
        kind: candidate.kind,
        amount: formatMinor(asMinor(candidate.amountMinor), candidate.currency),
        date: formatTransactionDate(candidate.occurredAt, candidate.hasTime),
      }));
    return {
      groups: overviewGroups,
      summaries: overviewComplete
        ? [...summaryByCurrency].map(([currency, value]): GroupOverviewSummary => ({
            currency,
            owed: formatMinor(value.owed, currency),
            owing: formatMinor(value.owing, currency),
          }))
        : [],
      activities: activityRows,
    };
  }, [
    activeGroups,
    activeMembersByGroupId,
    memberLabelByGroupAndUser,
    ledgerIndex,
    transactionsState.records,
    settlementsState.records,
    rangeStates,
    userId,
  ]);

  return {
    userId,
    isConnected,
    groups,
    summaries,
    activities,
    balancesLoading,
    loading: recordsLoading,
    error: recordsError ?? undefined,
  };
}
