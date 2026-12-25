import React from 'react';
import {
  findLateJoiners,
  groupErrorMessage,
  includablePastExpenses,
  isPastExpenseEditable,
  type InclusionParticipant,
  type PastExpenseCandidate,
  type TimelineJoin,
} from './groupSettle';

export type JoinMember = { userId: string; name: string; joinedAt?: number };
export type LateJoinerRecord = Record<string, unknown> & { id?: string; _id?: string };

export type AddMembersToExpensesArgs = {
  groupId: string;
  expenseIds: string[];
  userIds: string[];
};

export type UseLateJoinersOptions<TRecord extends LateJoinerRecord = LateJoinerRecord> = {
  cloudGroupId: string;
  currency: string;
  expenses: readonly TRecord[];
  participants: readonly TRecord[] | undefined;
  members: readonly JoinMember[];
  meId: string | null | undefined;
  isAdmin: boolean;
  isConnected: boolean;
  enabled?: boolean;
  recordId: (record: TRecord) => string;
  recordIds: (record: TRecord) => readonly string[];
  addMembers: (args: AddMembersToExpensesArgs) => Promise<number>;
  onSuccess: (message: string, options: { description: string }) => void;
};

const minor = (value: unknown) =>
  typeof value === 'bigint'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? BigInt(Math.trunc(value))
      : typeof value === 'string' && /^-?\d+$/.test(value)
        ? BigInt(value)
        : 0n;

/**
 * Late-joiner state for a group: "joined" markers for the expense timeline, admin banners and
 * the include-in-past-expenses sheet (online only; calls groups.addMembersToExpenses).
 */
export function useLateJoiners<TRecord extends LateJoinerRecord = LateJoinerRecord>({
  cloudGroupId,
  currency,
  expenses,
  participants,
  members,
  meId,
  isAdmin,
  isConnected,
  enabled = true,
  recordId,
  recordIds,
  addMembers,
  onSuccess,
}: UseLateJoinersOptions<TRecord>) {
  const [openUserId, setOpenUserId] = React.useState<string>();
  const [dismissed, setDismissed] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const participantsByTx = React.useMemo(() => {
    const map = new Map<string, TRecord[]>();
    if (!enabled || !participants?.length) return map;
    for (const row of participants) {
      if (typeof row.transactionId !== 'string') continue;
      const list = map.get(row.transactionId);
      if (list) list.push(row);
      else map.set(row.transactionId, [row]);
    }
    return map;
  }, [enabled, participants]);

  const { candidates, expenseById } = React.useMemo(() => {
    const nextCandidates: PastExpenseCandidate[] = [];
    const nextById = new Map<string, PastExpenseCandidate>();
    if (!enabled || !expenses.length) {
      return { candidates: nextCandidates, expenseById: nextById };
    }
    for (const expense of expenses) {
      const ids = recordIds(expense);
      const matchedParticipants: InclusionParticipant[] = [];
      const seenAliases = ids.length > 1 ? new Set<string>() : undefined;
      for (const alias of ids) {
        if (seenAliases) {
          if (seenAliases.has(alias)) continue;
          seenAliases.add(alias);
        }
        const rows = participantsByTx.get(alias);
        if (!rows) continue;
        for (const row of rows) {
          matchedParticipants.push({
            userId: String(row.userId ?? row.memberId ?? ''),
            amountMinor: minor(row.amountMinor),
            method: typeof row.method === 'string' ? row.method : undefined,
            basisValue: typeof row.basisValue === 'string' ? row.basisValue : undefined,
          });
        }
      }
      const candidate: PastExpenseCandidate = {
        id: recordId(expense),
        cloudId:
          typeof expense.cloudId === 'string'
            ? expense.cloudId
            : typeof expense._id === 'string'
              ? expense._id
              : undefined,
        title: String(expense.title ?? 'Group expense'),
        amountMinor: minor(expense.amountMinor),
        occurredAt: Number(expense.occurredAt ?? 0),
        ownerId: typeof expense.ownerId === 'string' ? expense.ownerId : undefined,
        participants: matchedParticipants,
      };
      nextCandidates.push(candidate);
      if (!nextById.has(candidate.id)) {
        nextById.set(candidate.id, candidate);
      }
    }
    return { candidates: nextCandidates, expenseById: nextById };
  }, [enabled, expenses, participantsByTx, recordId, recordIds]);

  const lateJoiners = React.useMemo(() => {
    if (!enabled || !candidates.length || !members.length) return [];
    return findLateJoiners(
      members,
      candidates.map((expense) => ({
        id: expense.id,
        occurredAt: expense.occurredAt,
        participantIds: expense.participants.map((participant) => participant.userId),
      })),
    );
  }, [candidates, enabled, members]);

  const joins: TimelineJoin[] = React.useMemo(() => {
    if (!enabled || !members.length) return [];
    return members.flatMap((member) =>
      member.joinedAt === undefined
        ? []
        : [{ userId: member.userId, name: member.name, joinedAt: member.joinedAt }],
    );
  }, [enabled, members]);

  const manageableJoiners = React.useMemo(() => {
    if (!enabled || !lateJoiners.length) return [];
    const editOptions = { meId: meId ?? '', isAdmin };
    return lateJoiners.filter((joiner) => {
      if (dismissed.includes(joiner.userId) || joiner.userId === meId) return false;
      return joiner.missedExpenseIds.some((expenseId) => {
        const expense = expenseById.get(expenseId);
        return Boolean(expense && isPastExpenseEditable(expense, editOptions));
      });
    });
  }, [dismissed, enabled, expenseById, isAdmin, lateJoiners, meId]);

  const banners = React.useMemo(
    () =>
      manageableJoiners.map((joiner) => ({
        userId: joiner.userId,
        name: joiner.name,
        missedCount: joiner.missedExpenseIds.length,
      })),
    [manageableJoiners],
  );

  const openJoiner = React.useMemo(
    () =>
      openUserId ? manageableJoiners.find((joiner) => joiner.userId === openUserId) : undefined,
    [manageableJoiners, openUserId],
  );

  const openExpenses = React.useMemo(
    () =>
      openJoiner
        ? includablePastExpenses(openJoiner, expenseById, {
            meId: meId ?? '',
            isAdmin,
            currency,
          })
        : [],
    [currency, expenseById, isAdmin, meId, openJoiner],
  );

  async function confirm(expenseIds: string[]) {
    if (!openJoiner || busy) return;
    if (!isConnected || !cloudGroupId) {
      setError('You are offline. Reconnect to update past expenses.');
      return;
    }
    const cloudIds = openExpenses
      .filter((expense) => expenseIds.includes(expense.id) && expense.cloudId)
      .map((expense) => expense.cloudId as string);
    if (!cloudIds.length) return;
    setBusy(true);
    setError('');
    try {
      const changed = await addMembers({
        groupId: cloudGroupId,
        expenseIds: cloudIds,
        userIds: [openJoiner.userId],
      });
      onSuccess(`${openJoiner.name} added to ${changed} expense${changed === 1 ? '' : 's'}`, {
        description: 'Shares were recomputed for everyone on those expenses.',
      });
      setOpenUserId(undefined);
    } catch (cause) {
      setError(groupErrorMessage(cause, 'Could not update those expenses.'));
    } finally {
      setBusy(false);
    }
  }

  return {
    joins,
    banners,
    open: (userId: string) => {
      setError('');
      setOpenUserId(userId);
    },
    dismiss: (userId: string) => setDismissed((current) => [...current, userId]),
    sheet: {
      visible: Boolean(openJoiner),
      memberName: openJoiner?.name ?? '',
      expenses: openExpenses,
      busy,
      error: error || undefined,
      onClose: () => setOpenUserId(undefined),
      onConfirm: (ids: string[]) => void confirm(ids),
    },
  };
}
