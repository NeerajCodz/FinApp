import React, { useCallback, useMemo, useState } from 'react';
import { useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import * as ImagePicker from 'expo-image-picker';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { router, useLocalSearchParams } from 'expo-router';
import { formatTransactionDate, GroupChatScreen, type GroupChatItem } from '@finapp/ui/finance';
import {
  firstUnreadMessageId,
  readersOf,
  useLiveTypists,
  useLoadUnreadHistory,
  useOptimisticMessages,
  useReadMarker,
  useTypingSender,
  recordTime,
} from '@finapp/ui/chat';
import { toast } from '@/lib/toast';
import type { NativeVoiceClip } from '@finapp/ui/chat';
import { useFinaiDecide } from '@/hooks/useFinaiDecide';
import { useLocalRecord, useLocalRecords, useLocalScopedRecords } from '@/hooks/useLocalRecords';
import { recordId, recordIds } from '@/lib/ledger';
import {
  readGroupMembers,
  readRecentGroupTransactions,
  type LocalChangeScope,
  type LocalRecord,
} from '@/local/repository';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { ChatRouteOptions } from '@/components/ChatRouteOptions';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

const PAGE_SIZE = 30;
const RECENT_GROUP_EXPENSE_LIMIT = 20;
const GROUP_MEMBER_SCOPES: readonly LocalChangeScope[] = ['groupMember'];
const GROUP_TRANSACTION_SCOPES: readonly LocalChangeScope[] = ['transaction', 'rangeCoverage'];

type Group = LocalRecord & { name?: string; currency?: string; icon?: string; color?: string };

/** Uploads a recorded clip (local file URI) to a Convex upload URL; returns the storage id. */
async function uploadVoice(uploadUrl: string, clip: NativeVoiceClip): Promise<string> {
  const file = await (await fetch(clip.uri)).blob();
  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': clip.mimeType },
    body: file,
  });
  if (!response.ok) throw new Error('VOICE_UPLOAD_FAILED');
  const result = (await response.json()) as { storageId?: string };
  if (!result.storageId) throw new Error('VOICE_UPLOAD_FAILED');
  return result.storageId;
}

export default function GroupChatRoute() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { userId, isConnected } = useLocalSync();
  const groupState = useLocalRecord<Group>(userId, 'group', id ?? null);
  const group = groupState.data ?? undefined;
  const targetGroupId = group ? recordId(group) : (id ?? null);
  const loadMemberships = useCallback(
    (uid: string) =>
      targetGroupId ? readGroupMembers<LocalRecord>(uid, targetGroupId) : Promise.resolve([]),
    [targetGroupId],
  );
  const loadTransactions = useCallback(
    (uid: string) =>
      targetGroupId
        ? readRecentGroupTransactions<LocalRecord>(uid, targetGroupId, RECENT_GROUP_EXPENSE_LIMIT, {
            status: 'posted',
            excludeDeleted: true,
          })
        : Promise.resolve([]),
    [targetGroupId],
  );
  const memberships = useLocalScopedRecords<LocalRecord>(
    userId,
    targetGroupId ? `groupMembers:${targetGroupId}` : null,
    GROUP_MEMBER_SCOPES,
    loadMemberships,
  );
  const transactions = useLocalScopedRecords<LocalRecord>(
    userId,
    targetGroupId ? `groupRecentTransactions:${targetGroupId}` : null,
    GROUP_TRANSACTION_SCOPES,
    loadTransactions,
  );
  const categories = useLocalRecords(userId, 'category');
  const groupIdentity = group ? String(group.cloudId ?? group._id ?? '') : '';
  const cloudGroupId = groupIdentity;
  const canUseChat = Boolean(userId && isConnected && cloudGroupId);
  const remoteGroup = useQuery(
    api.groups.queries.metadata,
    canUseChat ? { groupId: cloudGroupId as Id<'groups'> } : 'skip',
  );
  const history = usePaginatedQuery(
    api.groups.queries.chatMessagesPage,
    canUseChat ? { groupId: cloudGroupId } : 'skip',
    { initialNumItems: PAGE_SIZE },
  );
  const chatMeta = useQuery(
    api.groups.queries.chatMeta,
    canUseChat ? { groupId: cloudGroupId } : 'skip',
  );
  const scopeState = useQuery(
    api.presence.queries.scopeState,
    canUseChat ? { scopeType: 'group', scopeId: cloudGroupId } : 'skip',
  );
  const setTypingMutation = useMutation(api.presence.mutations.setTyping);
  const markRead = useMutation(api.presence.mutations.markRead);
  const setPinned = useMutation(api.groups.mutations.setChatMessagePinned);
  const decideFinai = useFinaiDecide();
  const toggleReaction = useMutation(api.groups.mutations.toggleChatReaction);
  const typing = useTypingSender(
    canUseChat
      ? (active) =>
          setTypingMutation({
            scopeType: 'group',
            scopeId: cloudGroupId as Id<'groups'>,
            typing: active,
          })
      : undefined,
  );
  const onSeenLatest = useReadMarker(
    canUseChat
      ? (readAt) => markRead({ scopeType: 'group', scopeId: cloudGroupId, readAt })
      : undefined,
    chatMeta?.myLastReadAt,
  );
  const optimistic = useOptimisticMessages((cause) =>
    toast.error(describeSyncError(cause, 'Could not send this message.')),
  );
  const typistIds = useLiveTypists(scopeState?.typing);
  const createChatUploadUrl = useMutation(api.groups.mutations.createChatUploadUrl);
  const sendChatText = useMutation(api.groups.mutations.sendChatText);
  const sendBillAttachment = useMutation(api.groups.mutations.sendBillAttachment);
  const sendVoiceMessage = useMutation(api.groups.mutations.sendVoiceMessage);
  const [draft, setDraft] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const members = remoteGroup?.members
    ? remoteGroup.members.map((member) => ({
        id: member.id,
        name: member.id === userId ? 'You' : member.displayName,
        username: member.username,
        avatarId: member.avatarId,
        avatarUrl: member.avatarUrl ?? undefined,
      }))
    : (memberships.data ?? [])
        .filter(
          (member) =>
            member.deletedAt === undefined &&
            typeof member.groupId === 'string' &&
            recordIds(group ?? {}).includes(member.groupId),
        )
        .map((member) => ({
          id: String(member.userId ?? member.memberId ?? recordId(member)),
          name:
            member.userId === userId
              ? 'You'
              : String(member.displayName ?? member.name ?? member.username ?? 'Member'),
          username: typeof member.username === 'string' ? member.username : undefined,
          avatarId: typeof member.avatarId === 'string' ? member.avatarId : undefined,
          avatarUrl: typeof member.avatarUrl === 'string' ? member.avatarUrl : undefined,
        }));
  const memberName = (memberId: string) =>
    memberId === userId
      ? 'You'
      : (members.find((member) => member.id === memberId)?.name ?? 'Group member');
  const typingNames = typistIds
    .filter(
      (typingUserId) =>
        typingUserId !== userId && members.some((member) => member.id === typingUserId),
    )
    .map(memberName);
  const people = members.map((member) => ({
    id: member.id,
    name: member.name,
    avatarUrl: member.avatarUrl,
    avatarId: member.avatarId,
  }));
  const pointers = useMemo(
    () => (chatMeta?.readPointers ?? []).map((row) => ({ ...row, userId: String(row.userId) })),
    [chatMeta?.readPointers],
  );
  const pinnedIds = new Set((chatMeta?.pinned ?? []).map((pin) => String(pin.id)));
  const canPinAny = chatMeta?.canPinAny ?? false;
  const expenseEvents = (transactions.data ?? [])
    .filter(
      (expense) =>
        typeof expense.groupId === 'string' &&
        recordIds(group ?? {}).includes(expense.groupId) &&
        expense.type === 'expense' &&
        expense.status === 'posted' &&
        expense.deletedAt === undefined &&
        expense.currency === group?.currency &&
        typeof expense.amountMinor === 'bigint',
    )
    .sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0))
    .slice(0, 20)
    .map((expense) => {
      const category = categories.data?.find(
        (record) =>
          typeof expense.categoryId === 'string' && recordIds(record).includes(expense.categoryId),
      );
      return {
        id: `expense:${recordId(expense)}`,
        kind: 'expense' as const,
        timestamp: recordTime(expense),
        date: formatTransactionDate(recordTime(expense), Boolean(expense.hasTime)),
        accessibleLabel: `Shared expense: ${String(expense.title ?? 'Group expense')}`,
        title: String(expense.title ?? 'Group expense'),
        amountMinor: expense.amountMinor as bigint,
        currency: group?.currency ?? '',
        icon: typeof category?.icon === 'string' ? category.icon : undefined,
        color: typeof category?.color === 'string' ? category.color : undefined,
        onPress: () =>
          router.push({ pathname: '/transaction/[id]', params: { id: recordId(expense) } }),
      };
    });
  const items: GroupChatItem[] = [
    ...expenseEvents,
    ...[...history.results].reverse().map((message) => {
      const ownMessage = String(message.senderId) === String(userId);
      return {
        id: String(message.id),
        kind: 'message' as const,
        timestamp: message.createdAt,
        createdAt: message.createdAt,
        date: new Date(message.createdAt).toLocaleString(),
        accessibleLabel: `${ownMessage ? 'You' : message.senderName}, ${new Date(message.createdAt).toLocaleString()}`,
        senderId: String(message.senderId),
        sender: message.senderName,
        senderAvatarUrl: message.senderAvatarUrl,
        senderAvatarId: message.senderAvatarId,
        ownMessage,
        text: message.kind === 'text' || message.kind === 'ai' ? message.text : undefined,
        ai: message.ai,
        attachmentUrl: message.kind === 'bill' ? message.attachmentUrl : undefined,
        ...(message.kind === 'audio'
          ? { audioUrl: message.attachmentUrl, durationMs: message.durationMs }
          : {}),
        reactions: message.reactions,
        myReaction: message.myReaction,
        pinned: message.pinnedAt !== null || pinnedIds.has(String(message.id)),
        canPin: canPinAny || ownMessage,
        seenByPeople: ownMessage
          ? readersOf(message.createdAt, String(message.senderId), pointers, people).filter(
              (person) => person.id !== userId,
            )
          : undefined,
      };
    }),
    ...optimistic.messages.map((message) => ({
      id: message.id,
      kind: 'message' as const,
      timestamp: message.createdAt,
      createdAt: message.createdAt,
      date: new Date(message.createdAt).toLocaleString(),
      accessibleLabel: `You, ${message.status === 'failed' ? 'not sent' : 'sending'}`,
      senderId: userId ? String(userId) : undefined,
      ownMessage: true,
      text: message.text,
      attachmentUrl: message.imageUrl,
      ...(message.kind === 'audio'
        ? { audioUrl: message.audioUrl, durationMs: message.durationMs }
        : {}),
      status: message.status,
    })),
  ]
    .sort((left, right) => left.timestamp - right.timestamp)
    .map(({ timestamp: _timestamp, ...item }) => ({ ...item, createdAt: _timestamp }));

  const [firstUnreadId, setFirstUnreadId] = useState<string | undefined | null>(null);
  const loadingUnread = useLoadUnreadHistory({
    active: firstUnreadId === null,
    createdAtOldestFirst: [...history.results].reverse().map((message) => message.createdAt),
    lastReadAt: chatMeta?.myLastReadAt,
    unreadCount: chatMeta?.unreadCount,
    status: history.status,
    loadMore: () => history.loadMore(PAGE_SIZE),
  });
  if (firstUnreadId === null && chatMeta && history.status !== 'LoadingFirstPage' && !loadingUnread)
    setFirstUnreadId(
      firstUnreadMessageId(
        items
          .filter((item) => item.kind === 'message')
          .map((item) => ({
            id: item.id,
            kind: 'text' as const,
            createdAt: item.createdAt ?? 0,
            mine: !!item.ownMessage,
            status: item.status,
          })),
        chatMeta.myLastReadAt,
      ) ?? undefined,
    );

  function sendMessage() {
    if (!canUseChat) {
      setError(
        isConnected
          ? 'Sync this group before sending messages.'
          : 'You are offline. Reconnect to send group messages.',
      );
      return;
    }
    const text = draft.trim();
    if (!text) return;
    setError('');
    setDraft('');
    typing.stop();
    optimistic.send({ kind: 'text', text, senderName: 'You' }, () =>
      sendChatText({ groupId: cloudGroupId as Id<'groups'>, text }),
    );
  }
  async function chooseBillImage() {
    if (!canUseChat) {
      setError(
        isConnected
          ? 'Sync this group before uploading attachments.'
          : 'You are offline. Reconnect to upload a group attachment.',
      );
      return;
    }
    if (uploading) return;
    setError('');
    let selection: ImagePicker.ImagePickerResult;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('MEDIA_LIBRARY_PERMISSION_REQUIRED');
      selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not open the image library.'));
      return;
    }
    if (selection.canceled || !selection.assets[0]) return;
    const asset = selection.assets[0];
    const mimeType =
      asset.mimeType ?? (asset.uri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      setError('Choose a JPEG, PNG, or WebP bill image up to 5 MB.');
      return;
    }
    setUploading(true);
    let image: Blob;
    try {
      image = await (await fetch(asset.uri)).blob();
    } catch {
      setUploading(false);
      setError('Could not read this image.');
      return;
    }
    if (!image.size || image.size > 5 * 1024 * 1024) {
      setUploading(false);
      setError('Choose a JPEG, PNG, or WebP bill image up to 5 MB.');
      return;
    }
    // Stay busy until the upload and message have settled, so one tap is one upload.
    await optimistic.send({ kind: 'image', imageUrl: asset.uri, senderName: 'You' }, async () => {
      const uploadUrl = await createChatUploadUrl({ groupId: cloudGroupId as Id<'groups'> });
      const response = await fetch(uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': mimeType },
        body: image,
      });
      if (!response.ok) throw new Error('BILL_UPLOAD_FAILED');
      const result = (await response.json()) as { storageId?: string };
      if (!result.storageId) throw new Error('BILL_UPLOAD_FAILED');
      const messageId = await sendBillAttachment({
        groupId: cloudGroupId as Id<'groups'>,
        storageId: result.storageId as Id<'_storage'>,
      });
      if (!messageId) throw new Error('INVALID_BILL_IMAGE');
    });
    setUploading(false);
  }

  return (
    <>
      <ChatRouteOptions />
      <GroupChatScreen
        group={
          group
            ? {
                name: group.name ?? 'Group',
                currency: group.currency ?? '',
                icon: remoteGroup?.icon ?? group.icon,
                color: remoteGroup?.color ?? group.color,
              }
            : undefined
        }
        members={members}
        typingNames={typingNames}
        onFinaiDecide={decideFinai}
        onTypingChange={(active) => (active ? typing.onDraftChange('typing') : typing.stop())}
        // Back to the group home when the chat was opened from it, instead of stacking another.
        onOpenGroup={() => router.dismissTo({ pathname: '/group/[id]', params: { id: id ?? '' } })}
        onAddExpense={() => router.push({ pathname: '/group/[id]/new', params: { id: id ?? '' } })}
        onOpenSettings={() =>
          router.push({ pathname: '/group/[id]/edit', params: { id: id ?? '' } })
        }
        items={items}
        loading={
          groupState.loading ||
          transactions.loading ||
          (canUseChat && (history.status === 'LoadingFirstPage' || loadingUnread))
        }
        canLoadOlder={history.status === 'CanLoadMore'}
        loadingOlder={history.status === 'LoadingMore'}
        onLoadOlder={() => history.loadMore(PAGE_SIZE)}
        firstUnreadId={firstUnreadId ?? undefined}
        pinned={(chatMeta?.pinned ?? []).map((pin) => ({
          id: String(pin.id),
          text: pin.text,
          senderName: String(pin.senderId) === String(userId) ? 'You' : pin.senderName,
          canUnpin: canPinAny || String(pin.senderId) === String(userId),
        }))}
        onTogglePin={(messageId, pinned) =>
          void setPinned({ messageId: messageId as Id<'groupMessages'>, pinned }).catch((cause) =>
            toast.error(describeSyncError(cause, 'Could not update the pin.')),
          )
        }
        onReact={(messageId, emoji) =>
          void toggleReaction({ messageId: messageId as Id<'groupMessages'>, emoji }).catch(
            (cause) => toast.error(describeSyncError(cause, 'Could not update this reaction.')),
          )
        }
        onRetry={optimistic.retry}
        onDiscard={optimistic.discard}
        onSeenLatest={onSeenLatest}
        canSend={canUseChat}
        connected={isConnected}
        draft={draft}
        pending={uploading}
        error={
          error ||
          (groupState.error || memberships.error || transactions.error
            ? describeSyncError(
                groupState.error ?? memberships.error ?? transactions.error,
                'Could not load group chat data.',
              )
            : undefined)
        }
        onDraftChange={setDraft}
        onSend={sendMessage}
        onChooseBillImage={() => void chooseBillImage()}
        onSendVoice={(clip) => {
          if (!canUseChat) {
            setError('Connect to send a voice message.');
            return;
          }
          void optimistic.send(
            { kind: 'audio', audioUrl: clip.uri, durationMs: clip.durationMs, senderName: 'You' },
            async () => {
              const uploadUrl = await createChatUploadUrl({
                groupId: cloudGroupId as Id<'groups'>,
              });
              const storageId = await uploadVoice(uploadUrl, clip);
              await sendVoiceMessage({
                groupId: cloudGroupId as Id<'groups'>,
                storageId: storageId as Id<'_storage'>,
                durationMs: clip.durationMs,
              });
            },
          );
        }}
        onlineCount={scopeState?.participants.filter((person) => person.active).length}
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace({ pathname: '/group/[id]', params: { id: id ?? '' } })
        }
      />
    </>
  );
}
