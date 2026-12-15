import { finaiChatOverrides, type ServerFinaiChatFields } from '../ai/finai';
import type { ChatMessage, ChatPerson } from '../chat/model';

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
