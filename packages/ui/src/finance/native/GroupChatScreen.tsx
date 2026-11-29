import React from 'react';
import { View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { IconButton, Typography, useTheme } from '@finapp/ui/native';
import { Plus, UsersThree } from 'phosphor-react-native';
import { Money } from './Money';
import { GroupTile, type GroupMetadata } from './GroupPrimitives';
import { ChatThread } from '../../chat/native/ChatThread';
import { ChatHeader, ChatScreenFrame } from '../../chat/native/ChatScreenFrame';
import { FinaiSurface } from '../../ai/native/FinaiSurface';
import {
  FINAI_MENTION,
  finaiChatOverrides,
  finaiTypingNames,
  type ServerFinaiChatFields,
} from '../../ai/finai';
import {
  chatHeaderSubtitle,
  type ChatMessage,
  type ChatPerson,
  type ChatPin,
  type ChatReactionEmoji,
} from '../../chat/model';
import type { NativeVoiceClip } from '../../chat/native/voice';
export type GroupChatItem = {
  id: string;
  kind: 'message' | 'expense' | 'settlement';
  date: string;
  accessibleLabel: string;
  sender?: string;
  senderAvatarId?: string;
  senderAvatarUrl?: string | null;
  ownMessage?: boolean;
  text?: string;
  attachmentUrl?: string | null;
  title?: string;
  amount?: string;
  amountMinor?: bigint;
  currency?: string;
  icon?: string;
  color?: string;
  readBy?: readonly string[];
  onPress?: () => void;
  /** Thread fields (full chat screen). */
  createdAt?: number;
  senderId?: string;
  status?: 'sent' | 'pending' | 'failed';
  reactions?: readonly { emoji: string; count: number }[];
  myReaction?: string | null;
  pinned?: boolean;
  canPin?: boolean;
  seenByPeople?: readonly ChatPerson[];
  /** FinAI reply state when this message is an @finai answer. */
  ai?: ServerFinaiChatFields;
  /** Voice message: clip URL and length. */
  audioUrl?: string | null;
  durationMs?: number;
};
export type GroupChatScreenProps = {
  items: readonly GroupChatItem[];
  loading: boolean;
  canSend: boolean;
  connected: boolean;
  draft: string;
  pending: boolean;
  error?: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onChooseBillImage: () => void;
  /** Sends a recorded voice clip (an empty composer shows a mic). */
  onSendVoice?: (clip: NativeVoiceClip) => void;
  /** Members currently online (presence), for the header line. */
  onlineCount?: number;
  onBack?: () => void;
  group?: GroupMetadata & { name: string; currency: string; icon?: string; color?: string };
  members?: readonly {
    id: string;
    name: string;
    username?: string;
    avatarId?: string;
    avatarUrl?: string;
  }[];
  typingNames?: readonly string[];
  onTypingChange?: (typing: boolean) => void;
  onOpenGroup?: () => void;
  onAddExpense?: () => void;
  onOpenSettings?: () => void;
  canLoadOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
  firstUnreadId?: string;
  pinned?: readonly (ChatPin & { canUnpin?: boolean })[];
  onTogglePin?: (id: string, pinned: boolean) => void;
  onReact?: (id: string, emoji: ChatReactionEmoji) => void;
  onRetry?: (id: string) => void;
  onDiscard?: (id: string) => void;
  onSeenLatest?: (createdAt: number) => void;
  /** Confirms or cancels a FinAI card. */
  onFinaiDecide?: (actionId: string, decision: 'confirm' | 'cancel') => Promise<unknown>;
};

/** Maps timeline items onto the shared chat thread model; ledger items become event cards. */
export function groupChatMessages(items: readonly GroupChatItem[]): ChatMessage[] {
  return items.map((item) => {
    const base = {
      id: item.id,
      createdAt: item.createdAt ?? 0,
      mine: !!item.ownMessage,
      senderId: item.senderId,
      senderName: item.ownMessage ? 'You' : item.sender,
      senderAvatarUrl: item.senderAvatarUrl,
      senderAvatarId: item.senderAvatarId,
    };
    if (item.kind !== 'message')
      return {
        ...base,
        kind: 'event' as const,
        event: {
          label: item.kind === 'expense' ? 'Expense added' : 'Settlement recorded',
          title: item.title ?? '',
          amount: item.amount,
          amountMinor: item.amountMinor,
          currency: item.currency,
          icon: item.icon,
          color: item.color,
          onPress: item.onPress,
        },
      };
    return {
      ...base,
      kind:
        item.audioUrl !== undefined
          ? ('audio' as const)
          : item.text === undefined && item.attachmentUrl !== undefined
            ? ('image' as const)
            : ('text' as const),
      text: item.text,
      imageUrl: item.audioUrl !== undefined ? undefined : item.attachmentUrl,
      audioUrl: item.audioUrl,
      durationMs: item.durationMs,
      status: item.status,
      reactions: item.reactions,
      myReaction: item.myReaction,
      pinned: item.pinned,
      canPin: item.canPin,
      seenBy: item.seenByPeople,
      ...finaiChatOverrides(item.ai),
    };
  });
}

/**
 * The group chat as its own full screen: header with the group tile, live subtitle and actions,
 * the paged thread (ledger events, reactions, pins, read state, FinAI replies) and the composer
 * docked to the bottom. The group home only shows a preview that links here.
 */
export function GroupChatScreen(p: GroupChatScreenProps) {
  const { tokens } = useTheme();
  const threadMessages = React.useMemo(() => groupChatMessages(p.items), [p.items]);
  const offline = (
    <View style={{ gap: 5, borderTopWidth: 1, borderColor: tokens.borderSubtle, paddingTop: 12 }}>
      <Typography variant="label">
        {p.connected ? 'Chat is not synced yet' : 'Group chat is offline'}
      </Typography>
      <Typography variant="caption">
        {p.connected
          ? 'Sync the saved group to connect chat and bill sharing.'
          : 'Connect to load messages or send notes and bill images. Your ledger remains available offline.'}
      </Typography>
    </View>
  );
  const typing = [...(p.typingNames ?? []), ...finaiTypingNames(p.items)];
  const subtitle = chatHeaderSubtitle({
    mode: 'group',
    typingNames: typing,
    memberCount: p.members?.length,
    onlineCount: p.onlineCount,
  });
  const openDetails = p.onOpenSettings ?? p.onOpenGroup;
  const name = p.group?.name ?? 'Group chat';
  return (
    <ChatScreenFrame
      accessibilityLabel={`${name} chat`}
      header={
        <ChatHeader
          title={name}
          subtitle={subtitle || undefined}
          subtitleActive={typing.length > 0}
          leading={
            p.group ? <GroupTile icon={p.group.icon} color={p.group.color} size={40} /> : null
          }
          onBack={p.onBack}
          backLabel="Back"
          onPressTitle={openDetails}
          titleActionLabel={`${name}, open group settings`}
          actions={
            <>
              {!!p.onOpenGroup && p.onOpenGroup !== openDetails && (
                <IconButton label="Open group" variant="ghost" onPress={p.onOpenGroup}>
                  <UsersThree size={21} color={tokens.foreground} />
                </IconButton>
              )}
              {!!p.onAddExpense && (
                <IconButton label="Add expense" variant="ghost" onPress={p.onAddExpense}>
                  <Plus size={21} color={tokens.foreground} />
                </IconButton>
              )}
            </>
          }
        />
      }
    >
      <ChatThread
        mode="group"
        messages={threadMessages}
        loading={p.loading}
        canLoadOlder={p.canLoadOlder}
        loadingOlder={p.loadingOlder}
        onLoadOlder={p.onLoadOlder}
        firstUnreadId={p.firstUnreadId}
        typingNames={typing}
        renderAiContent={(message) => (
          <FinaiSurface
            a2ui={message.ai?.a2ui}
            actions={message.ai?.actions}
            onDecide={p.onFinaiDecide}
          />
        )}
        pinned={p.pinned}
        onTogglePin={p.onTogglePin}
        onReact={p.onReact}
        onRetry={p.onRetry}
        onDiscard={p.onDiscard}
        onSeenLatest={p.onSeenLatest}
        error={p.error}
        renderEvent={(message) => {
          const item = p.items.find((entry) => entry.id === message.id);
          return item ? <EventCard item={item} currency={p.group?.currency ?? ''} /> : null;
        }}
        emptyTitle="Start the conversation"
        emptyDescription="Share a note or a bill with the group."
        composer={
          p.canSend
            ? {
                draft: p.draft,
                onDraftChange: (value) => {
                  p.onDraftChange(value);
                  p.onTypingChange?.(Boolean(value.trim()));
                },
                onSend: p.onSend,
                onBlur: () => p.onTypingChange?.(false),
                onAttach: p.onChooseBillImage,
                onSendVoice: p.onSendVoice,
                attachLabel: 'Attach bill image',
                uploading: p.pending,
                placeholder: p.group ? `Message ${p.group.name}…` : 'Write a message…',
                mentions: [FINAI_MENTION],
              }
            : undefined
        }
        footer={offline}
      />
    </ChatScreenFrame>
  );
}

function EventCard({ item, currency }: { item: GroupChatItem; currency: string }) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole={item.onPress ? 'button' : undefined}
      accessibilityLabel={item.accessibleLabel}
      disabled={!item.onPress}
      onPress={item.onPress}
      style={({ pressed }) => ({
        opacity: pressed ? 0.75 : 1,
        gap: 8,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.surfaceRaised,
        flexDirection: 'row',
        alignItems: 'center',
      })}
    >
      <GroupTile
        icon={
          item.icon ?? (item.kind === 'expense' ? 'phosphor:Receipt' : 'phosphor:ArrowsLeftRight')
        }
        color={item.color ?? (item.kind === 'expense' ? tokens.warning : tokens.income)}
        size={40}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="caption">
          {item.kind === 'expense' ? 'Expense added' : 'Settlement recorded'} · {item.date}
        </Typography>
        <Typography variant="label">{item.title}</Typography>
        {item.amountMinor !== undefined ? (
          <Money amountMinor={item.amountMinor} currency={item.currency ?? currency} size="body" />
        ) : (
          <Typography variant="label">{item.amount ?? 'Amount unavailable'}</Typography>
        )}
      </View>
      {!!item.onPress && <Typography>›</Typography>}
    </Pressable>
  );
}
