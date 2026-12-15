import React from 'react';
import { buildGroupLedgerIndex, projectGroupBalancesFromIndex } from '@convex/splits/domain';
import { formatMinor } from '@convex/shared/money';
import {
  formatTransactionDate,
  type GroupOverviewActivity,
  type GroupOverviewItem,
  type GroupOverviewSummary,
} from '@finapp/ui/finance';
import { useGroupRecords, type GroupMemberSummary } from '@/hooks/useGroupRecords';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { recordId, recordIds } from '@/lib/ledger';
import {
  isRangeCovered,
  recordCoverage,
  upsertCloudPages,
  type LocalEntity,
  type LocalRecord,
} from '@/local/repository';
import { useLocalSync } from '@/providers/LocalSyncProvider';

type Member = LocalRecord & {
  groupId?: string;
  userId?: string;
  memberId?: string;
  deletedAt?: number;
  displayName?: string;
  name?: string;
  username?: string;
  avatarId?: string;
  avatarUrl?: string | null;
  role?: string;
};
type LedgerRecord = LocalRecord & {
  groupId?: string;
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
type RangeStatus = 'loading' | 'loaded' | 'unavailable';

const asMinor = (value: unknown) =>
  typeof value === 'bigint'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? BigInt(Math.trunc(value))
      : typeof value === 'string' && /^-?[0-9]+$/.test(value)
        ? BigInt(value)
        : 0n;

const downloads = new Map<string, Promise<void>>();

/**
 * The groups overview (each group's members and your complete balance, totals per currency,
 * recent activity) from the device store, mirroring the web hook. Balances wait for each
 * group's full history so they are never computed from a partial window.
 */
export function useGroupsOverview() {
  const { userId, isConnected, fetchGroupRange } = useLocalSync();
  const groupsState = useGroupRecords(userId, isConnected);
  const membersState = useLocalRecords<Member>(userId, 'groupMember');
  const transactionsState = useLocalRecords<LedgerRecord>(userId, 'transaction');
  const payersState = useLocalRecords<LedgerRecord>(userId, 'expensePayer');
  const participantsState = useLocalRecords<LedgerRecord>(userId, 'expenseParticipant');
  const settlementsState = useLocalRecords<LedgerRecord>(userId, 'settlement');
  const [rangeStates, setRangeStates] = React.useState<Record<string, RangeStatus>>({});
  const rangeEndAt = React.useMemo(() => Date.now() + 1, []);
  const activeGroups = groupsState.data;
  const targetKey = activeGroups
    .map((group) => `${recordId(group)}:${group.cloudId ?? group._id ?? ''}`)
    .join('|');

  React.useEffect(() => {
    if (!userId) {
      setRangeStates({});
      return;
    }
    let active = true;
    const targets = activeGroups.map((group) => ({
      id: recordId(group),
      synced: Boolean(group.cloudId || group._id),
    }));
    setRangeStates((current) =>
      Object.fromEntries(targets.map(({ id }) => [id, current[id] ?? 'loading'])),
    );
    const settle = (id: string, status: RangeStatus) => {
      if (active) setRangeStates((current) => ({ ...current, [id]: status }));
    };
    for (const { id, synced } of targets) {
      if (!id) continue;
      const scope = `group:${id}`;
      void (async () => {
        if (await isRangeCovered(userId, scope, 0, rangeEndAt)) return;
        // A group that never reached the server has its whole history on this device.
        if (!synced) return;
        if (!isConnected) throw new Error('OFFLINE_GROUP_RANGE_INCOMPLETE');
        const key = `${userId}:${scope}:${rangeEndAt}`;
        let download = downloads.get(key);
        if (!download) {
          download = (async () => {
            let transactionCursor: string | null = null;
            let settlementCursor: string | null = null;
            let transactionsDone = false;
            let settlementsDone = false;
            while (!transactionsDone || !settlementsDone) {
              const page = await fetchGroupRange({
                groupId: id,
                startAt: 0,
                endAt: rangeEndAt,
                transactionCursor,
                settlementCursor,
              });
              await upsertCloudPages(
                userId,
                (
                  Object.entries(page.records) as [
                    LocalEntity,
                    readonly LocalRecord[] | undefined,
                  ][]
                ).flatMap(([entityType, records]) =>
                  records?.length ? [{ entityType, records }] : [],
                ),
              );
              transactionsDone = page.transactionsDone;
              settlementsDone = page.settlementsDone;
              if (!transactionsDone) {
                if (!page.transactionCursor || page.transactionCursor === transactionCursor)
                  throw new Error('INVALID_SYNC_CURSOR');
                transactionCursor = page.transactionCursor;
              }
              if (!settlementsDone) {
                if (!page.settlementCursor || page.settlementCursor === settlementCursor)
                  throw new Error('INVALID_SYNC_CURSOR');
                settlementCursor = page.settlementCursor;
              }
            }
            await recordCoverage(userId, scope, 0, rangeEndAt);
          })().finally(() => downloads.delete(key));
          downloads.set(key, download);
        }
        await download;
      })().then(
        () => settle(id, 'loaded'),
        () => settle(id, 'unavailable'),
      );
    }
    return () => {
      active = false;
    };
    // targetKey stands for activeGroups.
  }, [targetKey, fetchGroupRange, isConnected, rangeEndAt, userId]);

  const recordsLoading =
    groupsState.loading ||
    !membersState.data ||
    !transactionsState.data ||
    !payersState.data ||
    !participantsState.data ||
    !settlementsState.data;
  const recordsError =
    groupsState.error ??
    membersState.error ??
    transactionsState.error ??
    payersState.error ??
    participantsState.error ??
    settlementsState.error;
  const balancesLoading =
    Boolean(userId) &&
    (recordsLoading ||
      activeGroups.some((group) => (rangeStates[recordId(group)] ?? 'loading') === 'loading'));

  const { groups, summaries, activities } = React.useMemo(() => {
    const members = membersState.data ?? [];
    const transactions = transactionsState.data ?? [];
    const payers = payersState.data ?? [];
    const participants = participantsState.data ?? [];
    const settlements = settlementsState.data ?? [];
    const ledgerIndex =
      !recordsLoading && !recordsError
        ? buildGroupLedgerIndex(transactions, payers, participants, settlements)
        : null;
    const summaryByCurrency = new Map<string, { owed: bigint; owing: bigint }>();
    const overviewGroups: GroupOverviewItem[] = activeGroups.map((group) => {
      const id = recordId(group);
      const currency = typeof group.currency === 'string' ? group.currency : '';
      const groupIds = recordIds(group);
      const localMembers = members.filter(
        (member) =>
          member.deletedAt === undefined &&
          typeof member.groupId === 'string' &&
          groupIds.includes(member.groupId),
      );
      const cloudId =
        typeof group.cloudId === 'string' && group.cloudId
          ? group.cloudId
          : typeof group._id === 'string'
            ? group._id
            : undefined;
      const cloudMembers = cloudId
        ? (groupsState.groupDetails[`detail:${cloudId}`] as
            { members?: GroupMemberSummary[] } | undefined)
        : undefined;
      const roster = cloudMembers?.members
        ? cloudMembers.members.map((member) => ({
            userId: member.id,
            name: member.displayName,
            avatarUrl: member.avatarUrl ?? undefined,
            avatarId: member.avatarId,
            role: member.role,
          }))
        : localMembers.map((member) => ({
            userId: member.userId ?? member.memberId,
            name:
              member.displayName ??
              member.name ??
              (member.username ? `@${member.username}` : 'Group member'),
            avatarUrl: member.avatarUrl ?? undefined,
            avatarId: member.avatarId,
            role: member.role,
          }));
      const current =
        localMembers.find((member) => (member.userId ?? member.memberId) === userId)?.role ??
        roster.find((member) => member.userId === userId)?.role;
      const status = rangeStates[id] ?? 'loading';
      let balance = status === 'loading' ? 'Loading…' : 'Unavailable';
      let balanceMeaning =
        status === 'loading' ? 'Loading complete balance' : 'Complete balance unavailable';
      if (status === 'loaded' && currency && ledgerIndex) {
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
      return {
        id,
        ...(cloudId ? { cloudId } : {}),
        name: typeof group.name === 'string' ? group.name : 'Unnamed group',
        currency,
        icon: typeof group.icon === 'string' ? group.icon : undefined,
        color: typeof group.color === 'string' ? group.color : undefined,
        description: typeof group.description === 'string' ? group.description : undefined,
        members: roster.map(({ name, avatarUrl, avatarId }) => ({ name, avatarUrl, avatarId })),
        role: typeof current === 'string' ? current : undefined,
        memberCount: roster.length,
        balance,
        balanceMeaning,
      };
    });
    const overviewComplete =
      overviewGroups.length > 0 &&
      overviewGroups.every((item) =>
        ['Owed to you', 'You owe', 'Settled up'].includes(item.balanceMeaning),
      );
    const activityRows = (overviewComplete ? activeGroups : [])
      .flatMap((group) => {
        const groupIds = recordIds(group);
        const currency = typeof group.currency === 'string' ? group.currency : '';
        if (!currency) return [];
        const memberName = (memberId?: string) => {
          if (memberId === userId) return 'You';
          const member = members.find(
            (candidate) =>
              (candidate.userId ?? candidate.memberId) === memberId &&
              typeof candidate.groupId === 'string' &&
              groupIds.includes(candidate.groupId),
          );
          return member?.displayName ?? (member?.username ? `@${member.username}` : 'Group member');
        };
        const inGroup = (record: LedgerRecord) =>
          typeof record.groupId === 'string' &&
          groupIds.includes(record.groupId) &&
          record.currency === currency &&
          record.deletedAt === undefined;
        const row = (record: LedgerRecord, kind: GroupOverviewActivity['kind'], title: string) => ({
          id: `${kind}:${recordId(record)}`,
          title,
          groupName: String(group.name ?? 'Group'),
          kind,
          amount: formatMinor(asMinor(record.amountMinor), currency),
          occurredAt: Number(record.occurredAt ?? 0),
          date: formatTransactionDate(Number(record.occurredAt ?? 0), Boolean(record.hasTime)),
        });
        return [
          ...transactions
            .filter(
              (record) =>
                inGroup(record) && record.type === 'expense' && record.status === 'posted',
            )
            .map((record) => row(record, 'expense', String(record.title ?? 'Group expense'))),
          ...settlements
            .filter(inGroup)
            .map((record) =>
              row(
                record,
                'settlement',
                `${memberName(record.fromUserId)} paid ${memberName(record.toUserId)}`,
              ),
            ),
        ];
      })
      .sort((left, right) => right.occurredAt - left.occurredAt)
      .slice(0, 8)
      .map(({ occurredAt: _occurredAt, ...activity }): GroupOverviewActivity => activity);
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
    groupsState.groupDetails,
    membersState.data,
    transactionsState.data,
    payersState.data,
    participantsState.data,
    settlementsState.data,
    rangeStates,
    recordsLoading,
    recordsError,
    userId,
  ]);

  return {
    userId,
    isConnected,
    groups,
    summaries,
    activities,
    balancesLoading,
    loading: Boolean(userId) && groupsState.loading,
    error: recordsError?.message,
  };
}
