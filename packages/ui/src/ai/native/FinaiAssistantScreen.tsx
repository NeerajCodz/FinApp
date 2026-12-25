/**
 * The FinAI assistant on mobile, a full screen like the web page: header with the logo (the
 * Thinking Orb while working), chat history as its own view, an inverted thread (user bubbles,
 * streamed FinAI replies with orb progress and A2UI cards) and a composer docked to the bottom.
 * Data and actions come from the app through props.
 */
import React from 'react';
import {
  Alert,
  BackHandler,
  FlatList,
  Image,
  Linking,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { Pressable } from '../../native/Pressable';
import {
  ArrowDown,
  ArrowUp,
  CalendarDots,
  ChartPieSlice,
  ChatsCircle,
  Gauge,
  Camera,
  ClockCounterClockwise,
  File as FileIcon,
  FilePdf,
  FileText,
  Images,
  ImageSquare,
  NotePencil,
  Paperclip,
  Plus,
  PlusCircle,
  Table,
  Target,
  Trash,
  Users,
  WarningCircle,
  X,
} from 'phosphor-react-native';
import { IconButton, ThinkingOrb, Typography, useTheme } from '@finapp/ui/native';
import { Sheet } from '../../native/overlays';
import { ChatHeader, ChatScreenFrame } from '../../chat/native/ChatScreenFrame';
import {
  FINAI_NAME,
  FINAI_STARTERS,
  type FinaiStarterIcon,
  finaiErrorMessage,
  formatFileSize,
  type FinaiAttachmentKind,
  type FinaiAttachmentView,
  type FinaiComposerAttachment,
  isFinaiBusy,
  orbStateFor,
  type FinaiAssistantMessage,
} from '../finai';
import { FinaiSurface, type FinaiDecision } from './FinaiSurface';
import { FinaiLogo } from './FinaiLogo';
import { withAlpha } from '../../tokens';

const starterIcons: Record<FinaiStarterIcon, typeof Target> = {
  spending: ChartPieSlice,
  limits: Gauge,
  balances: Users,
  bills: CalendarDots,
  goals: Target,
  add: PlusCircle,
};
import { FinaiMarkdown } from './FinaiMarkdown';
import { FinaiSteps } from './FinaiSteps';

export type FinaiConversationSummary = {
  id: string;
  title: string;
  preview: string;
  updatedAt: number;
  /** A reply finished that hasn't been seen yet. */
  unread?: boolean;
  /** A reply is being written (it keeps going after the chat is closed). */
  working?: boolean;
};

export type FinaiAssistantScreenProps = {
  available: boolean;
  /** Show the tool steps under replies (FinAI setting; default on). */
  showSteps?: boolean;
  conversations: readonly FinaiConversationSummary[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onDelete?: (id: string) => void;
  /** Oldest first. */
  messages: readonly FinaiAssistantMessage[];
  loading: boolean;
  canLoadOlder?: boolean;
  onLoadOlder?: () => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text?: string) => void;
  sending: boolean;
  error?: string | null;
  onDecide: (actionId: string, decision: FinaiDecision) => Promise<unknown>;
  onBack?: () => void;
  /** Files waiting in the composer (attachments on when `onAttach` is set). */
  attachments?: readonly FinaiComposerAttachment[];
  /** Opens the app's picker for photos, the camera or files. */
  onAttach?: (source: 'library' | 'camera' | 'files') => void;
  onRemoveAttachment?: (key: string) => void;
};

function KindIcon({
  kind,
  color,
  size = 16,
}: {
  kind: FinaiAttachmentKind;
  color: string;
  size?: number;
}) {
  if (kind === 'image') return <ImageSquare size={size} color={color} />;
  if (kind === 'pdf') return <FilePdf size={size} color={color} />;
  if (kind === 'spreadsheet') return <Table size={size} color={color} />;
  if (kind === 'text') return <FileText size={size} color={color} />;
  return <FileIcon size={size} color={color} />;
}

/** A file chip (composer or sent message). */
function FileChip({
  name,
  kind,
  detail,
  tone = 'normal',
  leading,
  onRemove,
}: {
  name: string;
  kind: FinaiAttachmentKind;
  detail: string;
  tone?: 'normal' | 'error' | 'gone';
  leading?: React.ReactNode;
  onRemove?: () => void;
}) {
  const { tokens } = useTheme();
  const color = tone === 'error' ? tokens.destructive : tokens.foreground;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        maxWidth: 240,
        paddingVertical: 5,
        paddingLeft: 8,
        paddingRight: onRemove ? 4 : 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tone === 'error' ? tokens.destructive : tokens.borderSubtle,
        backgroundColor: tokens.card,
        opacity: tone === 'gone' ? 0.6 : 1,
      }}
    >
      {leading ?? <KindIcon kind={kind} color={color} />}
      <Typography
        variant="caption"
        numberOfLines={1}
        style={{
          flexShrink: 1,
          color,
          textDecorationLine: tone === 'gone' ? 'line-through' : 'none',
        }}
      >
        {name}
      </Typography>
      <Typography
        variant="caption"
        numberOfLines={1}
        style={{
          color: tone === 'error' ? tokens.destructive : tokens.foregroundSubtle,
          fontSize: 11,
        }}
      >
        {detail}
      </Typography>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${name}`}
          hitSlop={8}
          onPress={onRemove}
          style={{
            width: 20,
            height: 20,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: tokens.surfaceSubtle,
          }}
        >
          <X size={11} weight="bold" color={tokens.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function SentAttachments({ files }: { files: readonly FinaiAttachmentView[] }) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
      {files.map((file) =>
        file.kind === 'image' && file.available && file.url ? (
          <Pressable
            key={file.id}
            accessibilityRole="imagebutton"
            accessibilityLabel={file.name}
            onPress={() => void Linking.openURL(file.url!)}
            style={{
              width: 132,
              height: 132,
              borderRadius: 14,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceSubtle,
            }}
          >
            <Image source={{ uri: file.url }} style={{ width: '100%', height: '100%' }} />
          </Pressable>
        ) : (
          <FileChip
            key={file.id}
            name={file.name}
            kind={file.kind}
            detail={file.available ? formatFileSize(file.size) : 'Deleted'}
            tone={file.available ? 'normal' : 'gone'}
          />
        ),
      )}
    </View>
  );
}

function Reply({
  message,
  onDecide,
  showSteps = true,
}: {
  message: FinaiAssistantMessage;
  onDecide: FinaiAssistantScreenProps['onDecide'];
  showSteps?: boolean;
}) {
  const { tokens } = useTheme();
  const busy = isFinaiBusy(message);
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.surfaceSubtle,
        }}
      >
        {busy ? <ThinkingOrb state={orbStateFor(message)} size={18} /> : <FinaiLogo size={20} />}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        {showSteps && message.steps?.length ? (
          <FinaiSteps steps={message.steps} busy={busy} />
        ) : null}
        {message.status === 'error' ? (
          <View style={{ padding: 10, borderRadius: 14, backgroundColor: tokens.surfaceSubtle }}>
            <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
              {finaiErrorMessage(message.errorCode)}
            </Typography>
          </View>
        ) : !message.text && busy ? (
          message.steps?.some((step) => step.status === 'running') ? null : (
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6 }}
              accessibilityLiveRegion="polite"
            >
              <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                {message.stageLabel ?? 'Thinking…'}
              </Typography>
            </View>
          )
        ) : (
          <View style={{ paddingTop: 4 }}>
            <FinaiMarkdown text={message.text} streaming={message.status === 'streaming'} />
          </View>
        )}
        {message.status === 'done' && message.a2ui ? (
          <FinaiSurface a2ui={message.a2ui} actions={message.actions} onDecide={onDecide} />
        ) : null}
      </View>
    </View>
  );
}

function relativeTime(timestamp: number, now = Date.now()) {
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.round((now - timestamp) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return new Date(timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Past chats as a full view (like the web history): open, start new, or delete. */
function ChatHistory({
  conversations,
  activeId,
  onSelect,
  onDelete,
}: {
  conversations: readonly FinaiConversationSummary[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onDelete?: (id: string) => void;
}) {
  const { tokens } = useTheme();
  const confirmDelete = (conversation: FinaiConversationSummary) =>
    Alert.alert('Delete this chat?', `“${conversation.title}” will be removed from your chats.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDelete?.(conversation.id) },
    ]);
  return (
    <FlatList
      data={conversations}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ paddingVertical: 8, gap: 4, flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel="Your chats"
      ListHeaderComponent={
        <Pressable
          accessibilityRole="button"
          onPress={() => onSelect(null)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 12,
            paddingHorizontal: 10,
            marginBottom: 4,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: pressed ? tokens.surfaceSubtle : 'transparent',
          })}
        >
          <Plus size={18} color={tokens.primary} />
          <Typography variant="label" style={{ color: tokens.primary }}>
            New chat
          </Typography>
        </Pressable>
      }
      ListEmptyComponent={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <FinaiLogo size={40} />
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            Your chats with {FINAI_NAME} appear here.
          </Typography>
        </View>
      }
      renderItem={({ item: conversation }) => {
        const active = conversation.id === activeId;
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingLeft: 10,
              borderRadius: 14,
              backgroundColor: active ? tokens.surfaceSubtle : 'transparent',
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${conversation.title}${conversation.unread ? ', new reply' : ''}`}
              style={{
                flex: 1,
                minWidth: 0,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingVertical: 10,
              }}
              onPress={() => onSelect(conversation.id)}
            >
              <ChatsCircle
                size={20}
                color={active ? tokens.primary : tokens.foregroundSubtle}
                weight={active ? 'fill' : 'regular'}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="label"
                  numberOfLines={1}
                  style={conversation.unread ? { fontWeight: '700' } : undefined}
                >
                  {conversation.title}
                </Typography>
                <Typography variant="caption" numberOfLines={1}>
                  {conversation.working ? 'Writing a reply…' : conversation.preview}
                </Typography>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Typography variant="caption" style={{ color: tokens.foregroundSubtle }}>
                  {relativeTime(conversation.updatedAt)}
                </Typography>
                {conversation.working ? (
                  <ThinkingOrb state="working" size={14} label="Writing a reply" />
                ) : conversation.unread ? (
                  <View
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 1,
                      borderRadius: 999,
                      backgroundColor: tokens.primary,
                    }}
                  >
                    <Typography
                      variant="caption"
                      style={{ color: tokens.primaryForeground, fontSize: 10, fontWeight: '700' }}
                    >
                      New
                    </Typography>
                  </View>
                ) : null}
              </View>
            </Pressable>
            {onDelete ? (
              <IconButton
                label={`Delete ${conversation.title}`}
                variant="ghost"
                onPress={() => confirmDelete(conversation)}
              >
                <Trash size={18} color={tokens.foregroundMuted} />
              </IconButton>
            ) : null}
          </View>
        );
      }}
    />
  );
}

/**
 * The FinAI chat as a full screen: header (logo or orb, title, history and new chat), the thread
 * filling the height and the composer docked to the bottom. History opens as its own view in
 * place, like on the web; back (button or Android back) returns to the chat.
 */
export function FinaiAssistantScreen(p: FinaiAssistantScreenProps) {
  const { tokens } = useTheme();
  const [view, setView] = React.useState<'chat' | 'history'>('chat');
  const messages = React.useMemo(() => p.messages ?? [], [p.messages]);
  const conversations = p.conversations ?? [];
  const busy = p.sending || messages.some((message) => isFinaiBusy(message));
  const files = p.attachments ?? [];
  const uploading = files.some((file) => file.status === 'uploading');
  const readyFiles = files.filter((file) => file.status === 'ready').length;
  const draft = p.draft ?? '';
  const canSend = p.available && !busy && !uploading && (!!draft.trim() || readyFiles > 0);
  const [attachOpen, setAttachOpen] = React.useState(false);
  const pick = (source: 'library' | 'camera' | 'files') => {
    setAttachOpen(false);
    p.onAttach?.(source);
  };
  const data = React.useMemo(() => [...messages].reverse(), [messages]);
  const empty = !p.loading && messages.length === 0;
  const activeTitle = conversations.find((row) => row.id === p.activeId)?.title;
  const otherUnread = conversations.filter((row) => row.unread && row.id !== p.activeId).length;

  // Follow the reply as it streams; when the reader scrolled up, offer a jump back instead.
  const listRef = React.useRef<FlatList<FinaiAssistantMessage>>(null);
  const nearBottom = React.useRef(true);
  const [showJump, setShowJump] = React.useState(false);
  const last = messages[messages.length - 1];
  const lastKey = `${messages.length}:${last?.id ?? ''}:${last?.status ?? ''}`;
  React.useEffect(() => {
    if (!nearBottom.current) setShowJump(true);
  }, [lastKey]);
  React.useEffect(() => {
    nearBottom.current = true;
    setShowJump(false);
  }, [p.activeId]);
  const jumpToLatest = () => {
    nearBottom.current = true;
    setShowJump(false);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  // Android back closes the history view before leaving the screen.
  React.useEffect(() => {
    if (view !== 'history') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setView('chat');
      return true;
    });
    return () => subscription.remove();
  }, [view]);

  const select = (id: string | null) => {
    p.onSelect(id);
    setView('chat');
  };

  const header =
    view === 'history' ? (
      <ChatHeader
        title="Chats"
        subtitle={`${conversations.length} saved`}
        onBack={() => setView('chat')}
        backLabel="Back to chat"
        actions={
          <IconButton label="New chat" variant="ghost" onPress={() => select(null)}>
            <NotePencil size={21} color={tokens.foreground} />
          </IconButton>
        }
      />
    ) : (
      <ChatHeader
        title={activeTitle ?? FINAI_NAME}
        subtitle={busy ? 'Working on it…' : 'Asks before changing anything'}
        subtitleActive={busy}
        onBack={p.onBack}
        leading={
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: tokens.surfaceSubtle,
            }}
          >
            {busy ? <ThinkingOrb state="working" size={20} /> : <FinaiLogo size={22} />}
          </View>
        }
        actions={
          <>
            <IconButton
              label={otherUnread ? `Chat history, ${otherUnread} unread` : 'Chat history'}
              variant="ghost"
              onPress={() => setView('history')}
            >
              <ClockCounterClockwise size={21} color={tokens.foreground} />
              {otherUnread ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: tokens.primary,
                    borderWidth: 2,
                    borderColor: tokens.background,
                  }}
                />
              ) : null}
            </IconButton>
            <IconButton label="New chat" variant="ghost" onPress={() => select(null)}>
              <NotePencil size={21} color={tokens.foreground} />
            </IconButton>
          </>
        }
      />
    );

  if (view === 'history')
    return (
      <ChatScreenFrame header={header} accessibilityLabel={`Chats with ${FINAI_NAME}`}>
        <ChatHistory
          conversations={conversations}
          activeId={p.activeId}
          onSelect={select}
          onDelete={p.onDelete}
        />
      </ChatScreenFrame>
    );

  return (
    <ChatScreenFrame
      header={header}
      accessibilityLabel={`Chat with ${FINAI_NAME}`}
      bodyStyle={{ paddingLeft: 0, paddingRight: 0, paddingTop: 0 }}
    >
      <View style={{ flex: 1, minHeight: 0 }}>
        {p.loading && messages.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <ThinkingOrb state="searching" size={48} label="Loading your chat" />
          </View>
        ) : empty ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: 'center',
              paddingHorizontal: 16,
              paddingVertical: 20,
              gap: 18,
            }}
          >
            <View style={{ alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 104,
                  height: 104,
                  borderRadius: 52,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: withAlpha(tokens.primary, 0.08),
                  borderWidth: 1,
                  borderColor: withAlpha(tokens.primary, 0.22),
                }}
              >
                <FinaiLogo size={72} />
              </View>
              <Typography
                variant="heading"
                style={{ textAlign: 'center', fontFamily: 'SpaceGrotesk_600SemiBold' }}
              >
                Ask {FINAI_NAME}
              </Typography>
              <Typography
                variant="body"
                style={{ textAlign: 'center', fontSize: 13.5, color: tokens.foregroundMuted }}
              >
                Your money, in plain words.
              </Typography>
              {!p.available ? (
                <Typography
                  variant="caption"
                  style={{ textAlign: 'center', color: tokens.warning }}
                >
                  {finaiErrorMessage('AI_NOT_CONFIGURED')}
                </Typography>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {FINAI_STARTERS.map((starter) => {
                const Icon = starterIcons[starter.icon];
                const disabled = !p.available || busy;
                return (
                  <Pressable
                    key={starter.prompt}
                    accessibilityRole="button"
                    accessibilityLabel={starter.prompt}
                    disabled={disabled}
                    onPress={() => p.onSend(starter.prompt)}
                    style={({ pressed }) => ({
                      // Two per row; the gap is taken out of each half.
                      width: '48.6%',
                      gap: 8,
                      padding: 12,
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: pressed ? tokens.primary : tokens.border,
                      backgroundColor: pressed ? tokens.surfaceSubtle : tokens.card,
                      opacity: disabled ? 0.5 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: withAlpha(tokens.primary, 0.12),
                      }}
                    >
                      <Icon size={17} color={tokens.primary} weight="bold" />
                    </View>
                    <View style={{ gap: 2 }}>
                      <Typography
                        variant="body"
                        style={{ fontSize: 13.5, fontFamily: 'SpaceGrotesk_600SemiBold' }}
                      >
                        {starter.title}
                      </Typography>
                      <Typography
                        variant="caption"
                        numberOfLines={2}
                        style={{ fontSize: 12, lineHeight: 16, color: tokens.foregroundMuted }}
                      >
                        {starter.prompt}
                      </Typography>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            inverted
            data={data}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 14, gap: 14 }}
            keyboardShouldPersistTaps="handled"
            accessibilityLabel={`Chat with ${FINAI_NAME}`}
            onScroll={(event) => {
              nearBottom.current = event.nativeEvent.contentOffset.y < 120;
              if (nearBottom.current) setShowJump(false);
            }}
            scrollEventThrottle={64}
            maintainVisibleContentPosition={{
              minIndexForVisible: 0,
              autoscrollToTopThreshold: 120,
            }}
            onEndReached={() => p.canLoadOlder && p.onLoadOlder?.()}
            onEndReachedThreshold={0.3}
            renderItem={({ item }) =>
              item.role === 'user' ? (
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  {item.attachments?.length ? <SentAttachments files={item.attachments} /> : null}
                  {item.text ? (
                    <View
                      style={{
                        maxWidth: '82%',
                        paddingHorizontal: 13,
                        paddingVertical: 9,
                        borderRadius: 16,
                        borderBottomRightRadius: 4,
                        backgroundColor: tokens.surfaceSubtle,
                      }}
                    >
                      <Typography selectable>{item.text}</Typography>
                    </View>
                  ) : null}
                </View>
              ) : (
                <Reply message={item} onDecide={p.onDecide} showSteps={p.showSteps !== false} />
              )
            }
          />
        )}
        {showJump ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scroll to the latest reply"
            onPress={jumpToLatest}
            style={{
              position: 'absolute',
              bottom: 10,
              alignSelf: 'center',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: tokens.primary,
            }}
          >
            <Typography variant="label" style={{ color: tokens.primaryForeground }}>
              New reply
            </Typography>
            <ArrowDown size={16} weight="bold" color={tokens.primaryForeground} />
          </Pressable>
        ) : null}
      </View>

      {p.error ? (
        <Typography
          variant="caption"
          accessibilityRole="alert"
          style={{ color: tokens.destructive, paddingHorizontal: 16, paddingBottom: 6 }}
        >
          {p.error}
        </Typography>
      ) : null}

      <View
        style={{
          gap: 6,
          marginHorizontal: 12,
          marginTop: 6,
          padding: 6,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceSubtle,
        }}
      >
        {files.length ? (
          <View
            accessibilityLabel="Attached files"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 2 }}
          >
            {files.map((file) => (
              <FileChip
                key={file.key}
                name={file.name}
                kind={file.kind}
                detail={
                  file.status === 'error' ? (file.error ?? 'Failed') : formatFileSize(file.size)
                }
                tone={file.status === 'error' ? 'error' : 'normal'}
                leading={
                  file.status === 'uploading' ? (
                    <ThinkingOrb state="working" size={14} label={`Uploading ${file.name}`} />
                  ) : file.status === 'error' ? (
                    <WarningCircle size={16} color={tokens.destructive} />
                  ) : file.kind === 'image' && file.previewUrl ? (
                    <Image
                      source={{ uri: file.previewUrl }}
                      style={{ width: 20, height: 20, borderRadius: 5 }}
                    />
                  ) : undefined
                }
                {...(p.onRemoveAttachment
                  ? { onRemove: () => p.onRemoveAttachment?.(file.key) }
                  : {})}
              />
            ))}
          </View>
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 6,
            paddingLeft: p.onAttach ? 0 : 8,
          }}
        >
          {p.onAttach ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Attach files"
              disabled={!p.available}
              onPress={() => setAttachOpen(true)}
              style={({ pressed }) => ({
                width: 36,
                height: 36,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: pressed ? tokens.card : 'transparent',
              })}
            >
              <Paperclip size={20} color={tokens.foregroundMuted} />
            </Pressable>
          ) : null}
          <TextInput
            accessibilityLabel={`Message ${FINAI_NAME}`}
            value={draft}
            onChangeText={p.onDraftChange}
            editable={p.available}
            multiline
            maxLength={4000}
            placeholder={p.available ? `Message ${FINAI_NAME}` : 'FinAI is unavailable'}
            placeholderTextColor={tokens.foregroundSubtle}
            style={{
              flex: 1,
              minHeight: 34,
              maxHeight: 140,
              paddingTop: 8,
              paddingBottom: 8,
              color: tokens.foreground,
              fontFamily: 'SpaceGrotesk_400Regular',
              fontSize: 15,
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!canSend}
            onPress={() => p.onSend()}
            style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: canSend ? tokens.primary : tokens.controlDisabledBackground,
            }}
          >
            {busy ? (
              <ThinkingOrb state="working" size={20} />
            ) : (
              <ArrowUp
                size={18}
                weight="bold"
                color={canSend ? tokens.primaryForeground : tokens.controlDisabledForeground}
              />
            )}
          </Pressable>
        </View>
      </View>

      <Sheet visible={attachOpen} onClose={() => setAttachOpen(false)} title="Attach">
        <View style={{ gap: 4 }}>
          {(
            [
              {
                source: 'library',
                label: 'Photos',
                hint: 'Receipts, bills, screenshots',
                Icon: Images,
              },
              { source: 'camera', label: 'Camera', hint: 'Take a photo', Icon: Camera },
              {
                source: 'files',
                label: 'Files',
                hint: 'PDF, Excel (.xlsx), CSV, text',
                Icon: FileIcon,
              },
            ] as const
          ).map(({ source, label, hint, Icon }) => (
            <Pressable
              key={source}
              accessibilityRole="button"
              onPress={() => pick(source)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 12,
                paddingHorizontal: 10,
                borderRadius: 14,
                backgroundColor: pressed ? tokens.surfaceSubtle : 'transparent',
              })}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: tokens.surfaceSubtle,
                }}
              >
                <Icon size={20} color={tokens.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Typography variant="label">{label}</Typography>
                <Typography variant="caption">{hint}</Typography>
              </View>
            </Pressable>
          ))}
          <Typography variant="caption" style={{ paddingHorizontal: 10, paddingTop: 4 }}>
            Up to 5 files, 10 MB each. Files are deleted after the time set in FinAI settings.
          </Typography>
        </View>
      </Sheet>
    </ChatScreenFrame>
  );
}
