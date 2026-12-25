import type { ExpenseLedger } from '@finapp/ui/finance/expense-impact';
import {
  readGroupExpenseParticipants,
  readGroupExpensePayers,
  readGroupMembers,
  readGroupSettlements,
  readGroupTransactions,
  type LocalChangeScope,
  type LocalRecord,
} from '@/local/repository';
import { useCallback, useMemo } from 'react';
import {
  useLocalGroupRange,
  useLocalRecords,
  useLocalScopedRecords,
} from '@/hooks/useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { recordId, recordIds } from '@/lib/ledger';

export type GroupPerson = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
  role?: string;
};

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const GROUP_MEMBER_SCOPES: readonly LocalChangeScope[] = ['groupMember'];
const GROUP_TRANSACTION_SCOPES: readonly LocalChangeScope[] = ['transaction', 'rangeCoverage'];
const EXPENSE_PAYER_SCOPES: readonly LocalChangeScope[] = [
  'expensePayer',
  'transaction',
  'rangeCoverage',
];
const EXPENSE_PARTICIPANT_SCOPES: readonly LocalChangeScope[] = [
  'expenseParticipant',
  'transaction',
  'rangeCoverage',
];
const GROUP_SETTLEMENT_SCOPES: readonly LocalChangeScope[] = ['settlement', 'rangeCoverage'];

/**
 * Everything the expense composer, detail and impact preview need for one group, read from
 * the local (offline-first) database.
 */
/** Upper bound for "all-time" group ranges (future-dated expenses included). */
const ALL_TIME_END = Date.UTC(9999, 0, 1);

export function useExpenseLedger(userId: string | null, groupId: string | undefined) {
  const groups = useLocalRecords<LocalRecord>(userId, 'group');
  const profiles = useLocalRecords<LocalRecord>(userId, 'profile');
  const accounts = useLocalRecords<LocalRecord>(userId, 'account');
  const categories = useLocalRecords<LocalRecord>(userId, 'category');
  const group = groupId
    ? groups.data?.find((item) => recordIds(item).includes(groupId))
    : undefined;
  const groupIds = group ? recordIds(group) : [];
  const activeGroupId = group ? recordId(group) : (groupId ?? null);
  const loadMemberships = useCallback(
    (uid: string) =>
      activeGroupId ? readGroupMembers<LocalRecord>(uid, activeGroupId) : Promise.resolve([]),
    [activeGroupId],
  );
  const loadTransactions = useCallback(
    (uid: string) =>
      activeGroupId ? readGroupTransactions<LocalRecord>(uid, activeGroupId) : Promise.resolve([]),
    [activeGroupId],
  );
  const loadPayers = useCallback(
    (uid: string) =>
      activeGroupId ? readGroupExpensePayers<LocalRecord>(uid, activeGroupId) : Promise.resolve([]),
    [activeGroupId],
  );
  const loadParticipants = useCallback(
    (uid: string) =>
      activeGroupId
        ? readGroupExpenseParticipants<LocalRecord>(uid, activeGroupId)
        : Promise.resolve([]),
    [activeGroupId],
  );
  const loadSettlements = useCallback(
    (uid: string) =>
      activeGroupId ? readGroupSettlements<LocalRecord>(uid, activeGroupId) : Promise.resolve([]),
    [activeGroupId],
  );
  const memberships = useLocalScopedRecords<LocalRecord>(
    userId,
    activeGroupId ? `groupMembers:${activeGroupId}` : null,
    GROUP_MEMBER_SCOPES,
    loadMemberships,
  );
  const transactions = useLocalScopedRecords<LocalRecord>(
    userId,
    activeGroupId ? `groupTransactions:${activeGroupId}` : null,
    GROUP_TRANSACTION_SCOPES,
    loadTransactions,
  );
  const payers = useLocalScopedRecords<LocalRecord>(
    userId,
    activeGroupId ? `groupExpensePayers:${activeGroupId}` : null,
    EXPENSE_PAYER_SCOPES,
    loadPayers,
  );
  const participants = useLocalScopedRecords<LocalRecord>(
    userId,
    activeGroupId ? `groupExpenseParticipants:${activeGroupId}` : null,
    EXPENSE_PARTICIPANT_SCOPES,
    loadParticipants,
  );
  const settlements = useLocalScopedRecords<LocalRecord>(
    userId,
    activeGroupId ? `groupSettlements:${activeGroupId}` : null,
    GROUP_SETTLEMENT_SCOPES,
    loadSettlements,
  );
  const states = [
    groups,
    memberships,
    profiles,
    transactions,
    payers,
    participants,
    settlements,
    accounts,
    categories,
  ];
  // The whole group history (not just the device sync window), so balances are complete.
  const { fetchGroupRange } = useLocalSync();
  // Expenses may be dated in the future, so "all time" has no end.
  const endAt = ALL_TIME_END;
  const cloudIdentity = group?.cloudId ?? group?._id;
  // A group created on this device has no server history to wait for.
  const localOnly = !!group && !cloudIdentity;
  const fetchPage = useMemo(
    () => (cloudIdentity ? fetchGroupRange : undefined),
    [cloudIdentity, fetchGroupRange],
  );
  const range = useLocalGroupRange<LocalRecord>(
    userId,
    group ? recordId(group) : null,
    0,
    endAt,
    fetchPage,
  );
  const profile = profiles.data?.[0];
  const members: GroupPerson[] = [];
  for (const item of memberships.data ?? []) {
    const memberId = text(item.userId) ?? text(item.memberId);
    if (
      !memberId ||
      item.deletedAt !== undefined ||
      typeof item.groupId !== 'string' ||
      !groupIds.includes(item.groupId) ||
      members.some((member) => member.userId === memberId)
    )
      continue;
    const isMe = memberId === userId;
    members.push({
      userId: memberId,
      name:
        text(item.displayName) ??
        text(item.name) ??
        (isMe ? (text(profile?.displayName) ?? text(profile?.name)) : undefined) ??
        (text(item.username) ? `@${String(item.username)}` : `Member ${memberId.slice(-4)}`),
      avatarId: text(item.avatarId) ?? (isMe ? text(profile?.avatarId) : undefined),
      avatarUrl: text(item.avatarUrl) ?? (isMe ? (text(profile?.avatarUrl) ?? null) : null),
      role: text(item.role),
    });
  }
  if (userId && group && !members.some((member) => member.userId === userId))
    members.unshift({
      userId,
      name: text(profile?.displayName) ?? text(profile?.name) ?? 'You',
      avatarId: text(profile?.avatarId),
      avatarUrl: text(profile?.avatarUrl) ?? null,
      role: group.ownerId === userId ? 'owner' : undefined,
    });
  // Balances need the group's all-time history: until that range is covered (downloading, or
  // offline without it cached) there is no ledger rather than a wrong one from a partial window.
  const ledger: ExpenseLedger | null =
    group && localOnly
      ? {
          group,
          transactions: transactions.data ?? [],
          payers: payers.data ?? [],
          participants: participants.data ?? [],
          settlements: settlements.data ?? [],
        }
      : group && range.covered && range.transactions && range.settlements
        ? {
            group,
            transactions: range.transactions,
            payers: payers.data ?? [],
            participants: participants.data ?? [],
            settlements: range.settlements,
          }
        : null;
  return {
    loading:
      states.some((state) => state.loading) ||
      (!!group && !localOnly && !range.covered && !range.error),
    error: states.find((state) => state.error)?.error ?? range.error ?? undefined,
    refreshing: range.refreshing,
    retry: () => {
      states.forEach((state) => state.retry());
      range.retry();
    },
    groups: groups.data ?? [],
    group,
    members,
    roleOf: (id: string | null) => members.find((member) => member.userId === id)?.role,
    profile,
    transactions: transactions.data ?? [],
    payers: payers.data ?? [],
    participants: participants.data ?? [],
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    ledger,
  };
}

/** Split rows (payers or participants) stored for one expense. */
export function rowsForExpense(rows: readonly LocalRecord[], expense: LocalRecord | undefined) {
  if (!expense) return [];
  const ids = recordIds(expense);
  return rows.filter(
    (row) =>
      typeof row.transactionId === 'string' &&
      ids.includes(row.transactionId) &&
      row.deletedAt === undefined,
  );
}
