import { useCallback, useMemo } from 'react';
import { useLocalGroupRange, useLocalRecord, useLocalScopedRecords } from './useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import {
  readGroupExpenseParticipants,
  readGroupExpensePayers,
  readGroupMembers,
  type LocalChangeScope,
  type LocalRecord,
} from '@/local/repository';
import { recordId } from '@/lib/ledger';
import { projectGroupBalances } from '@/lib/groupBalances';

const GROUP_MEMBER_SCOPES: readonly LocalChangeScope[] = ['groupMember'];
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

export function useGroupLedger(id: string | undefined) {
  const { userId, fetchGroupRange } = useLocalSync();
  const groupState = useLocalRecord<LocalRecord>(userId, 'group', id ?? null);
  const group = groupState.data ?? undefined;
  const groupId = group ? recordId(group) : null;
  const targetGroupId = groupId ?? id ?? null;
  const loadMembers = useCallback(
    (uid: string) =>
      targetGroupId ? readGroupMembers<LocalRecord>(uid, targetGroupId) : Promise.resolve([]),
    [targetGroupId],
  );
  const loadPayers = useCallback(
    (uid: string) =>
      targetGroupId ? readGroupExpensePayers<LocalRecord>(uid, targetGroupId) : Promise.resolve([]),
    [targetGroupId],
  );
  const loadParticipants = useCallback(
    (uid: string) =>
      targetGroupId
        ? readGroupExpenseParticipants<LocalRecord>(uid, targetGroupId)
        : Promise.resolve([]),
    [targetGroupId],
  );
  const members = useLocalScopedRecords<LocalRecord>(
    userId,
    targetGroupId ? `groupMembers:${targetGroupId}` : null,
    GROUP_MEMBER_SCOPES,
    loadMembers,
  );
  const payers = useLocalScopedRecords<LocalRecord>(
    userId,
    targetGroupId ? `groupExpensePayers:${targetGroupId}` : null,
    EXPENSE_PAYER_SCOPES,
    loadPayers,
  );
  const participants = useLocalScopedRecords<LocalRecord>(
    userId,
    targetGroupId ? `groupExpenseParticipants:${targetGroupId}` : null,
    EXPENSE_PARTICIPANT_SCOPES,
    loadParticipants,
  );
  const endAt = useMemo(() => Date.now() + 1, []);
  const cloudIdentity = group?.cloudId ?? group?._id;
  const fetchCurrentGroupRange = useMemo(
    () => (cloudIdentity ? fetchGroupRange : undefined),
    [cloudIdentity, fetchGroupRange],
  );
  const range = useLocalGroupRange<LocalRecord>(userId, groupId, 0, endAt, fetchCurrentGroupRange);
  const projected = useMemo(() => {
    if (
      !group ||
      !members.data ||
      !payers.data ||
      !participants.data ||
      !range.covered ||
      !range.transactions ||
      !range.settlements
    )
      return null;
    try {
      return {
        value: projectGroupBalances(
          group,
          members.data,
          range.transactions,
          payers.data,
          participants.data,
          range.settlements,
        ),
      };
    } catch (error) {
      return { error: error instanceof Error ? error : new Error('GROUP_LEDGER_UNAVAILABLE') };
    }
  }, [
    group,
    members.data,
    payers.data,
    participants.data,
    range.covered,
    range.transactions,
    range.settlements,
  ]);
  const error =
    groupState.error ||
    members.error ||
    payers.error ||
    participants.error ||
    range.error ||
    projected?.error;
  return {
    group,
    members: members.data,
    participants: participants.data,
    ledger: projected?.value,
    error,
    loading:
      !!userId &&
      !!id &&
      (groupState.loading ||
        (!!group &&
          (members.loading ||
            payers.loading ||
            participants.loading ||
            !range.covered ||
            !range.transactions ||
            !range.settlements))) &&
      !error,
    refreshing: range.refreshing,
    retry: () => {
      groupState.retry();
      members.retry();
      payers.retry();
      participants.retry();
      range.retry();
    },
    userId,
  };
}
