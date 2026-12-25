import React from 'react';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { formatMinor } from '@convex/shared/money';
import { router, useLocalSearchParams } from 'expo-router';
import { recordTime } from '@finapp/ui/chat';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useNudge } from '@/hooks/useNudge';
import { useGroupLedger } from '@/hooks/useGroupLedger';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import {
  formatTransactionDate,
  type GroupChatItem,
  GroupDetailScreen,
  type GroupDetailActivity,
  type GroupDetailMember,
  type GroupDetailSettlement,
  IncludePastExpensesSheet,
} from '@finapp/ui/finance';
import { useLateJoiners } from '@/hooks/useLateJoiners';
import { recordId, recordIds } from '@/lib/ledger';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';

const EMPTY_EXPENSES: readonly LocalRecord[] = [];

export default function GroupHomeScreen() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { group, members, participants, ledger, error, loading, retry, userId } =
    useGroupLedger(id);
  const { isConnected } = useLocalSync();
  const localSettlements = useLocalRecords(userId, 'settlement');
  const categories = useLocalRecords(userId, 'category');
  const accounts = useLocalRecords(userId, 'account');
  const groupMembers = React.useMemo(() => {
    const groupIds = recordIds(group ?? {});
    return (
      members?.filter(
        (record) =>
          record.deletedAt === undefined &&
          typeof record.groupId === 'string' &&
          groupIds.includes(record.groupId),
      ) ?? []
    );
  }, [group, members]);
  const recent = [...(ledger?.expenses ?? [])]
    .sort((a, b) => Number(b.occurredAt) - Number(a.occurredAt))
    .slice(0, 8);
  const balance = userId ? (ledger?.balances[userId] ?? 0n) : 0n;
  const groupIdentity = String(
    (group as { cloudId?: string; _id?: string } | undefined)?.cloudId ??
      (group as { _id?: string } | undefined)?._id ??
      '',
  );
  const cloudGroupId = groupIdentity;
  const canUseGroupChat = isConnected && Boolean(cloudGroupId);
  const remoteGroup = useQuery(
    api.groups.queries.metadata,
    canUseGroupChat ? { groupId: cloudGroupId as Id<'groups'> } : 'skip',
  );
  const chatMessages = useQuery(
    api.groups.queries.chatMessages,
    canUseGroupChat ? { groupId: cloudGroupId as Id<'groups'>, limit: 6 } : 'skip',
  );
  const { nudge } = useNudge();
  const expenseMetadata = (expense: LocalRecord) => {
    const category = categories.data?.find(
      (record) =>
        typeof expense.categoryId === 'string' && recordIds(record).includes(expense.categoryId),
    );
    const account = accounts.data?.find(
      (record) =>
        typeof expense.accountId === 'string' && recordIds(record).includes(expense.accountId),
    );
    return {
      category: typeof category?.name === 'string' ? category.name : undefined,
      account: typeof account?.name === 'string' ? account.name : undefined,
      icon: typeof category?.icon === 'string' ? category.icon : undefined,
      color: typeof category?.color === 'string' ? category.color : undefined,
    };
  };

  const groupSettlementIds = recordIds(group ?? {});
  const recentSettlements = (localSettlements.data ?? [])
    .filter(
      (record) =>
        typeof record.groupId === 'string' &&
        groupSettlementIds.includes(record.groupId) &&
        typeof record.currency === 'string' &&
        record.currency === ledger?.currency &&
        record.deletedAt === undefined &&
        typeof record.fromUserId === 'string' &&
        typeof record.toUserId === 'string' &&
        typeof record.amountMinor === 'bigint',
    )
    .sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0))
    .slice(0, 5);
  const settlementMemberName = (memberId: string) => {
    if (memberId === userId) return 'You';
    const member = groupMembers.find((record) => (record.userId ?? record.memberId) === memberId);
    const former = remoteGroup?.formerMembers.find((entry) => entry.id === memberId);
    return String(
      member?.displayName ??
        member?.name ??
        member?.username ??
        former?.displayName ??
        `Member ${memberId.slice(-6)}`,
    );
  };
  // The group home previews the latest messages; the chat route is the full conversation.
  const groupChatItems: GroupChatItem[] = (chatMessages ?? []).map((message) => {
    const date = new Date(message.createdAt).toLocaleString();
    const ownMessage = message.senderId === userId;
    return {
      id: `message:${message.id}`,
      kind: 'message',
      createdAt: message.createdAt,
      date,
      accessibleLabel: `${ownMessage ? 'You' : message.senderName}, ${date}`,
      sender: message.senderName,
      senderAvatarUrl: message.senderAvatarUrl,
      senderAvatarId: message.senderAvatarId,
      ownMessage,
      text: message.kind === 'text' || message.kind === 'ai' ? message.text : undefined,
      attachmentUrl: message.kind === 'bill' ? message.attachmentUrl : undefined,
      ...(message.kind === 'audio' ? { audioUrl: message.attachmentUrl } : {}),
      ai: message.ai,
    };
  });
  const detailMembers: GroupDetailMember[] = React.useMemo(
    () =>
      remoteGroup?.members
        ? remoteGroup.members.map((member) => ({
            id: member.id,
            name: member.id === userId ? 'You' : member.displayName,
            username: member.username,
            avatarId: member.avatarId,
            avatarUrl: member.avatarUrl,
            role: member.role,
            joinedAt: member.joinedAt,
          }))
        : groupMembers.map((member) => ({
            id: String(member.userId ?? member.memberId ?? recordId(member)),
            name:
              member.userId === userId
                ? 'You'
                : String(member.displayName ?? member.name ?? member.username ?? 'Member'),
            username: typeof member.username === 'string' ? member.username : undefined,
            avatarUrl: typeof member.avatarUrl === 'string' ? member.avatarUrl : null,
            avatarId: typeof member.avatarId === 'string' ? member.avatarId : undefined,
            role: typeof member.role === 'string' ? member.role : undefined,
            joinedAt: typeof member.joinedAt === 'number' ? member.joinedAt : undefined,
          })),
    [groupMembers, remoteGroup?.members, userId],
  );
  const joinMembers = React.useMemo(
    () =>
      detailMembers.map((member) => ({
        userId: member.id,
        name: member.name,
        joinedAt: member.joinedAt,
      })),
    [detailMembers],
  );
  const myRole = detailMembers.find((member) => member.id === userId)?.role;
  const isAdmin =
    (remoteGroup ? remoteGroup.ownerId === userId : group?.ownerId === userId) ||
    myRole === 'owner' ||
    myRole === 'admin';
  const lateJoiners = useLateJoiners({
    cloudGroupId,
    currency: ledger?.currency ?? String(group?.currency ?? ''),
    expenses: ledger?.expenses ?? EMPTY_EXPENSES,
    participants,
    members: joinMembers,
    meId: userId,
    isAdmin,
    isConnected,
  });
  const detailActivities: GroupDetailActivity[] = recent.map((expense) => ({
    id: recordId(expense),
    title: String(expense.title ?? 'Group expense'),
    amountMinor: expense.amountMinor as bigint,
    currency: String(group?.currency ?? ledger?.currency ?? ''),
    date: formatTransactionDate(recordTime(expense), Boolean(expense.hasTime)),
    occurredAt: Number(expense.occurredAt ?? 0),
    ...expenseMetadata(expense),
  }));
  const detailSettlements: GroupDetailSettlement[] = recentSettlements.map((settlement) => ({
    id: recordId(settlement),
    description: `${settlementMemberName(String(settlement.fromUserId))} paid ${settlementMemberName(String(settlement.toUserId))}`,
    amountMinor: settlement.amountMinor as bigint,
    currency: String(group?.currency ?? ledger?.currency ?? ''),
    date:
      typeof settlement.occurredAt === 'number'
        ? formatTransactionDate(settlement.occurredAt, true)
        : undefined,
    note: typeof settlement.note === 'string' ? settlement.note : undefined,
  }));
  const ledgerComplete = Boolean(ledger) && !loading && !error;
  const currency = ledger?.currency ?? '';
  return (
    <>
      <GroupDetailScreen
        group={
          group
            ? {
                name: String(group.name ?? 'Group'),
                currency: String(group.currency ?? ledger?.currency ?? ''),
                icon:
                  typeof remoteGroup?.icon === 'string'
                    ? remoteGroup.icon
                    : typeof group.icon === 'string'
                      ? group.icon
                      : undefined,
                color:
                  typeof remoteGroup?.color === 'string'
                    ? remoteGroup.color
                    : typeof group.color === 'string'
                      ? group.color
                      : undefined,
              }
            : undefined
        }
        loading={loading}
        balanceStatus={error ? 'unavailable' : loading || !ledger ? 'loading' : 'ready'}
        balanceMinor={balance}
        balanceCurrency={ledger?.currency ?? ''}
        balanceMeaning={balance > 0n ? 'Owed to you' : balance < 0n ? 'You owe' : 'You are settled'}
        balanceError={
          error ? describeSyncError(error, 'Could not load the group balance.') : undefined
        }
        canSettle={ledgerComplete && balance !== 0n}
        totalSpend={
          ledgerComplete && ledger
            ? formatMinor(
                ledger.expenses.reduce((sum, expense) => sum + (expense.amountMinor as bigint), 0n),
                currency,
              )
            : undefined
        }
        owed={ledgerComplete ? formatMinor(balance > 0n ? balance : 0n, currency) : undefined}
        owing={ledgerComplete ? formatMinor(balance < 0n ? -balance : 0n, currency) : undefined}
        balances={ledgerComplete ? ledger?.balances : undefined}
        meId={userId}
        formerMembers={remoteGroup?.formerMembers.map((former) => ({
          id: former.id,
          name: former.displayName,
          avatarId: former.avatarId,
          leftAt: former.leftAt,
        }))}
        joins={lateJoiners.joins}
        lateJoiners={lateJoiners.banners}
        onIncludeLateJoiner={lateJoiners.open}
        onDismissLateJoiner={lateJoiners.dismiss}
        members={detailMembers}
        activities={detailActivities}
        settlements={detailSettlements}
        settlementsLoading={localSettlements.loading}
        settlementsError={
          localSettlements.error
            ? describeSyncError(localSettlements.error, 'Could not load settlements.')
            : undefined
        }
        chat={{
          items: groupChatItems,
          loading: canUseGroupChat && chatMessages === undefined,
          canSend: canUseGroupChat,
          connected: isConnected,
        }}
        onBack={() => router.back()}
        onOpenChat={() => router.push({ pathname: '/group/[id]/chat', params: { id: id ?? '' } })}
        onOpenAnalytics={() =>
          router.push({ pathname: '/group/[id]/analytics', params: { id: id ?? '' } })
        }
        onOpenSettings={() =>
          router.push({ pathname: '/group/[id]/edit', params: { id: id ?? '' } })
        }
        onOpenBalances={() =>
          router.push({ pathname: '/group/[id]/balances', params: { id: id ?? '' } })
        }
        onSettle={() => router.push({ pathname: '/settle/new', params: { groupId: id ?? '' } })}
        onRemind={
          cloudGroupId && isConnected
            ? (memberId) =>
                void nudge(
                  String(cloudGroupId),
                  memberId,
                  detailMembers.find((member) => member.id === memberId)?.name,
                )
            : undefined
        }
        onSettleWith={(memberId) =>
          router.push({ pathname: '/settle/new', params: { groupId: id ?? '', member: memberId } })
        }
        onOpenExpenses={() =>
          router.push({ pathname: '/group/[id]/expenses', params: { id: id ?? '' } })
        }
        onAddExpense={() => router.push({ pathname: '/group/[id]/new', params: { id: id ?? '' } })}
        onOpenActivity={(activityId) =>
          router.push({ pathname: '/transaction/[id]', params: { id: activityId } })
        }
        onOpenPerson={(username) =>
          router.push(`/@${encodeURIComponent(username.replace(/^@+/, ''))}` as never)
        }
        onRetry={retry}
      />
      <IncludePastExpensesSheet {...lateJoiners.sheet} />
    </>
  );
}
