'use client';

import * as React from 'react';
import { useAction, useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  finaiAttachmentError,
  finaiErrorMessage,
  finaiViewing,
  setFinaiViewing,
  shouldToastReply,
  type FinaiAssistantMessage,
  type FinaiLatestReply,
} from './finai';
import { useComposerFiles, type PickedFile } from './useComposerFiles';

const PAGE_SIZE = 30;

function errorCode(cause: unknown): string {
  if (cause && typeof cause === 'object' && 'data' in cause) {
    const data = (cause as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'code' in data)
      return String((data as { code: unknown }).code);
  }
  return cause instanceof Error ? (/[A-Z][A-Z_]{3,}/.exec(cause.message)?.[0] ?? '') : '';
}

export type FinaiUploadPayload = {
  body: BodyInit;
  contentType: string;
};

export type FinaiUploadResolver<T> = (
  file: PickedFile<T>,
) => FinaiUploadPayload | Promise<FinaiUploadPayload>;

/** Shared state and actions for the FinAI assistant screen (web and mobile). */
export function useFinaiAssistant<T>(
  enabled: boolean,
  initialId: string | null,
  resolveUpload: FinaiUploadResolver<T>,
) {
  const [activeId, setActiveId] = React.useState<string | null>(initialId);
  const [draft, setDraft] = React.useState('');
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const status = useQuery(api.ai.assistant.status, enabled ? {} : 'skip');
  const conversations = useQuery(api.ai.assistant.conversations, enabled ? {} : 'skip');
  const history = usePaginatedQuery(
    api.ai.assistant.messages,
    enabled && activeId ? { conversationId: activeId } : 'skip',
    { initialNumItems: PAGE_SIZE },
  );
  const sendAction = useAction(api.ai.assistant.send);
  const remove = useMutation(api.ai.assistant.deleteConversation);
  const createConversation = useMutation(api.ai.assistant.createConversation);
  const markRead = useMutation(api.ai.assistant.markRead);
  const uploadUrl = useMutation(api.ai.attachments.generateUploadUrl);
  const register = useMutation(api.ai.attachments.register);
  const discard = useMutation(api.ai.attachments.discard);
  const composer = useComposerFiles<T>({
    upload: async (file: PickedFile<T>) => {
      const { uploadUrl: url, ticket } = await uploadUrl({});
      const { body, contentType } = await resolveUpload(file);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body,
      });
      if (!response.ok) return { error: 'UPLOAD_FAILED' };
      const { storageId } = (await response.json()) as { storageId: string };
      const result = await register({
        ticket,
        storageId: storageId as Id<'_storage'>,
        name: file.name,
      });
      return 'attachment' in result && result.attachment
        ? { id: String(result.attachment.id) }
        : { error: 'error' in result ? String(result.error) : 'UPLOAD_FAILED' };
    },
    discard: (id) => discard({ attachmentId: id as Id<'finaiAttachments'> }),
    onNotice: setError,
  });

  // The open chat is "on screen": its replies are marked read and never toast.
  React.useEffect(() => {
    if (!enabled || !activeId) return;
    setFinaiViewing(activeId);
    return () => {
      if (finaiViewing() === activeId) setFinaiViewing(null);
    };
  }, [enabled, activeId]);
  const activeUnread = conversations?.some((row) => String(row.id) === activeId && row.unread);
  React.useEffect(() => {
    if (!enabled || !activeId || !activeUnread) return;
    markRead({ conversationId: activeId as Id<'finaiConversations'> }).catch(() => undefined);
  }, [enabled, activeId, activeUnread, markRead]);
  // The prompt shows immediately while the action stores it, only in its own conversation
  // (`conversationId` is null until a new conversation has been created).
  const [optimistic, setOptimistic] = React.useState<{
    conversationId: string | null;
    message: FinaiAssistantMessage;
  } | null>(null);

  const messages = React.useMemo<FinaiAssistantMessage[]>(() => {
    const rows = activeId
      ? [...history.results]
          .reverse()
          .map((row) => ({ ...row, id: String(row.id) }) as FinaiAssistantMessage)
      : [];
    const pending = optimistic?.conversationId === activeId ? optimistic?.message : undefined;
    if (
      pending &&
      !rows.some(
        (row) =>
          row.role === 'user' &&
          row.text === pending.text &&
          (row.attachments?.length ?? 0) === (pending.attachments?.length ?? 0) &&
          row.createdAt >= pending.createdAt - 5_000,
      )
    )
      rows.push(pending, {
        id: 'pending-reply',
        role: 'assistant',
        text: '',
        status: 'pending',
        stage: 'reasoning',
        stageLabel: 'Thinking…',
        createdAt: pending.createdAt + 1,
      });
    return rows;
  }, [activeId, history.results, optimistic]);

  const send = React.useCallback(
    async (override?: string) => {
      const text = (override ?? draft).trim();
      if (sending || composer.files.some((file) => file.status === 'uploading')) return;
      // Suggestions (`override`) never carry the composer's files.
      const files = override === undefined ? composer.take() : [];
      if (!text && !files.length) return;
      setSending(true);
      setError(null);
      if (override === undefined) setDraft('');
      setOptimistic({
        conversationId: activeId,
        message: {
          id: 'pending-user',
          role: 'user',
          text,
          status: 'done',
          createdAt: Date.now(),
          ...(files.length
            ? {
                attachments: files.map((file) => ({
                  id: file.id!,
                  name: file.name,
                  kind: file.kind,
                  size: file.size,
                  available: true,
                  ...(file.previewUrl ? { url: file.previewUrl } : {}),
                })),
              }
            : {}),
        },
      });
      try {
        let conversationId = activeId as Id<'finaiConversations'> | null;
        if (!conversationId) {
          const created = await createConversation({});
          conversationId = created;
          setOptimistic((prev) => (prev ? { ...prev, conversationId: String(created) } : prev));
          // Open it unless the user has already moved to another conversation.
          setActiveId((current) => current ?? String(created));
        }
        await sendAction({
          text,
          conversationId,
          ...(files.length
            ? { attachmentIds: files.map((file) => file.id as Id<'finaiAttachments'>) }
            : {}),
        });
      } catch (cause) {
        const code = errorCode(cause);
        setError(
          /ATTACHMENT|FILE/.test(code) ? finaiAttachmentError(code) : finaiErrorMessage(code),
        );
        if (override === undefined) setDraft(text);
        composer.restore(files);
      } finally {
        setOptimistic(null);
        setSending(false);
      }
    },
    [activeId, composer, createConversation, draft, sendAction, sending],
  );

  const select = React.useCallback((id: string | null) => {
    setActiveId(id);
    setError(null);
  }, []);

  return {
    available: status?.available ?? true,
    conversations: (conversations ?? []).map((row) => ({ ...row, id: String(row.id) })),
    activeId,
    select,
    remove: async (id: string) => {
      await remove({ conversationId: id as Id<'finaiConversations'> });
      if (id === activeId) setActiveId(null);
    },
    messages,
    loading: !!activeId && history.status === 'LoadingFirstPage',
    canLoadOlder: history.status === 'CanLoadMore',
    loadOlder: () => history.loadMore(PAGE_SIZE),
    draft,
    setDraft,
    send,
    sending,
    error,
    attachments: composer.files,
    attach: composer.add,
    removeAttachment: composer.remove,
  };
}

export type FinaiToastAdapter = {
  success: (message: string) => unknown;
  error: (message: string) => unknown;
};

/** Confirms or cancels a FinAI card as the signed-in user, with toasts for the outcome. */
export function useFinaiDecide(toast: FinaiToastAdapter) {
  const confirm = useAction(api.ai.actions.confirm);
  const cancel = useMutation(api.ai.actions.cancel);
  const toastRef = React.useRef(toast);
  React.useEffect(() => {
    toastRef.current = toast;
  });
  return React.useCallback(
    async (actionId: string, decision: 'confirm' | 'cancel') => {
      const id = actionId as Id<'finaiActions'>;
      try {
        if (decision === 'cancel') {
          await cancel({ actionId: id });
          return;
        }
        const result = await confirm({ actionId: id });
        if (result.status === 'done') toastRef.current.success('Done');
        else toastRef.current.error(finaiErrorMessage(result.errorCode));
      } catch (cause) {
        const code =
          cause && typeof cause === 'object' && 'data' in cause
            ? String((cause as { data?: { code?: string } }).data?.code ?? '')
            : cause instanceof Error
              ? (/[A-Z_]{4,}/.exec(cause.message)?.[0] ?? '')
              : '';
        toastRef.current.error(finaiErrorMessage(code));
      }
    },
    [cancel, confirm],
  );
}

export type FinaiActivityTracker = {
  userId: string | null | undefined;
  seenReplyIds: Set<string> | null;
};

export type FinaiActivitySnapshot = {
  replies: readonly FinaiLatestReply[];
};

/** Update the reply baseline and return replies that became visible after it was established. */
export function collectUnseenReplies(
  tracker: FinaiActivityTracker,
  userId: string | null | undefined,
  activity: FinaiActivitySnapshot | undefined,
): FinaiLatestReply[] {
  if (userId === undefined) return [];
  if (tracker.userId !== userId) {
    tracker.userId = userId;
    tracker.seenReplyIds = activity
      ? new Set(activity.replies.map((reply) => String(reply.replyId)))
      : null;
    return [];
  }
  if (!activity) return [];
  const seenReplyIds = tracker.seenReplyIds;
  if (seenReplyIds === null) {
    tracker.seenReplyIds = new Set(activity.replies.map((reply) => String(reply.replyId)));
    return [];
  }

  const unseen: FinaiLatestReply[] = [];
  for (const reply of activity.replies) {
    const replyId = String(reply.replyId);
    if (seenReplyIds.has(replyId)) continue;
    seenReplyIds.add(replyId);
    unseen.push({
      ...reply,
      conversationId: String(reply.conversationId),
      replyId,
    });
  }
  return unseen;
}

/**
 * FinAI replies keep going after the chat is closed. This watches for them: `working` while a
 * reply is being written, `unreadCount` chats with unseen replies, and `onReply` for each newly
 * finished reply whose chat isn't on screen (never for replies that finished before mount).
 */
export function useFinaiActivity(
  enabled: boolean,
  userId: string | null | undefined,
  onReply: (reply: FinaiLatestReply) => void,
) {
  const activity = useQuery(api.ai.assistant.activity, enabled ? {} : 'skip');
  const tracker = React.useRef<FinaiActivityTracker>({ userId: undefined, seenReplyIds: null });
  const onReplyRef = React.useRef(onReply);
  React.useEffect(() => {
    onReplyRef.current = onReply;
  });

  React.useEffect(() => {
    for (const latest of collectUnseenReplies(tracker.current, userId, activity)) {
      if (shouldToastReply(latest, -1, finaiViewing())) onReplyRef.current(latest);
    }
  }, [activity, userId]);

  return {
    working: activity?.working ?? false,
    unreadCount: activity?.unreadCount ?? 0,
  };
}
