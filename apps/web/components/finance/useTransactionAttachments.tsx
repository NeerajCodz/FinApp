'use client';

import { useConvex, useMutation, useQuery } from 'convex/react';
import { toast } from 'sonner';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  isCloudAttachmentId,
  useTransactionAttachments as useSharedTransactionAttachments,
  useTransactionFiles as useSharedTransactionFiles,
  type QuickAttachment,
} from '@finapp/ui/finance';
import {
  pendingAttachments,
  pickAttachments,
  queueAttachments,
  startAttachmentSync,
  type PickedAttachment,
} from '@/lib/transactionAttachments';

/** Attachments of one transaction: linked (from Convex) plus queued uploads. */
export function useTransactionFiles(userId: string | null | undefined, ids: readonly string[]) {
  const cloudId = ids.find(isCloudAttachmentId);
  const linked = useQuery(
    api.transactions.attachments.list,
    cloudId ? { transactionId: cloudId } : 'skip',
  );
  return useSharedTransactionFiles<PickedAttachment>({
    userId,
    ids,
    linked,
    loadPending: pendingAttachments,
    createPreviewUrl: (file) => URL.createObjectURL(file.blob),
    revokePreviewUrl: (url) => URL.revokeObjectURL(url),
    includeQueuedUrl: true,
  });
}

export function openAttachment(item: QuickAttachment) {
  const url = item.url ?? item.previewUrl;
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Attach on the add / edit forms: picks files, shows them as thumbnails, removes linked ones
 * and, on save, queues the picks for upload (see `lib/transactionAttachments`).
 */
export function useTransactionAttachments(
  userId: string | null | undefined,
  ids: readonly string[] = [],
) {
  const client = useConvex();
  const existing = useTransactionFiles(userId, ids);
  const remove = useMutation(api.transactions.attachments.remove);

  return useSharedTransactionAttachments<PickedAttachment, void>({
    userId,
    existingItems: existing.items,
    startSync: (activeUserId) => startAttachmentSync(client, activeUserId),
    pick: () => pickAttachments(),
    removeCloud: (id) => remove({ id: id as Id<'receipts'> }),
    queue: (activeUserId, target, files) => queueAttachments(client, activeUserId, target, files),
    openAttachment,
    onError: (message) => toast.error(message),
    createPreviewUrl: (file) => URL.createObjectURL(file.blob),
    revokePreviewUrl: (url) => URL.revokeObjectURL(url),
    includePickedUrl: true,
  });
}
