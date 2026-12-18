import { Linking } from 'react-native';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  isCloudAttachmentId,
  useTransactionAttachments as useSharedTransactionAttachments,
  useTransactionFiles as useSharedTransactionFiles,
  type QuickAttachment,
} from '@finapp/ui/finance';
import { describeSyncError, syncErrorCode } from '@finapp/ui/finance/sync-errors';
import { toast } from '@/lib/toast';
import {
  pendingAttachments,
  pickAttachments,
  queueAttachments,
  startAttachmentSync,
  type AttachSource,
  type PickedAttachment,
} from '@/lib/transactionAttachments';

/** Attachments for one transaction: already linked (from Convex) plus queued uploads. */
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
    getPreviewUrl: (file) => file.uri,
  });
}

export function openAttachment(item: QuickAttachment) {
  const url = item.url ?? (item.mimeType.startsWith('image/') ? item.previewUrl : null);
  if (url) void Linking.openURL(url).catch(() => toast.error('Could not open this file.'));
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

  return useSharedTransactionAttachments<PickedAttachment, AttachSource>({
    userId,
    existingItems: existing.items,
    startSync: (activeUserId) => startAttachmentSync(client, activeUserId),
    pick: pickAttachments,
    removeCloud: (id) => remove({ id: id as Id<'receipts'> }),
    queue: (activeUserId, target, files) => queueAttachments(client, activeUserId, target, files),
    openAttachment,
    onError: (message) => toast.error(message),
    formatPickError: (error) =>
      syncErrorCode(error) === 'CAMERA_PERMISSION'
        ? 'Allow camera access in Settings.'
        : describeSyncError(error, 'Could not add this file.'),
    getPreviewUrl: (file) => file.uri,
  });
}
