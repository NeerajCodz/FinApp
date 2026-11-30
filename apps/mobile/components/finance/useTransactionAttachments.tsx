import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import type { QuickAttachment } from '@finapp/ui/finance';
import { toast } from '@/lib/toast';
import {
  pendingAttachments,
  pickAttachments,
  queueAttachments,
  startAttachmentSync,
  type AttachSource,
  type PickedAttachment,
} from '@/lib/transactionAttachments';

const fileLabel = (mimeType: string) => (mimeType === 'application/pdf' ? 'PDF' : 'Photo');

/** Attachments for one transaction: already linked (from Convex) plus queued uploads. */
export function useTransactionFiles(userId: string | null | undefined, ids: readonly string[]) {
  const cloudId = ids.find((id) => /^[a-z0-9]{20,}$/.test(id) && !id.includes('-'));
  const linked = useQuery(
    api.transactions.attachments.list,
    cloudId ? { transactionId: cloudId } : 'skip',
  );
  const [queued, setQueued] = useState<PickedAttachment[]>([]);
  const key = ids.join('|');
  useEffect(() => {
    if (!userId || !key) return;
    let live = true;
    void pendingAttachments(userId, key.split('|')).then((rows) => {
      if (live) setQueued(rows);
    });
    return () => {
      live = false;
    };
  }, [userId, key, linked]);
  const items: QuickAttachment[] = [
    ...(linked ?? []).map((row) => ({
      key: `cloud:${row.id}`,
      name: fileLabel(row.mimeType),
      mimeType: row.mimeType,
      url: row.url,
      previewUrl: row.url,
    })),
    ...queued.map((row) => ({
      key: row.key,
      name: row.name,
      mimeType: row.mimeType,
      previewUrl: row.uri,
      pending: true,
    })),
  ];
  return { items, cloudId, canRemove: (linked ?? []).every((row) => row.canRemove) };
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
  const [picked, setPicked] = useState<PickedAttachment[]>([]);
  useEffect(() => {
    if (userId) startAttachmentSync(client, userId);
  }, [client, userId]);

  const onAttach = useCallback(async (source: AttachSource) => {
    try {
      const files = await pickAttachments(source);
      if (files.length) setPicked((current) => [...current, ...files].slice(0, 10));
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      toast.error(
        message === 'CAMERA_PERMISSION'
          ? 'Allow camera access in Settings.'
          : message || 'Could not add this file.',
      );
    }
  }, []);

  const onRemove = useCallback(
    (key: string) => {
      if (key.startsWith('cloud:'))
        void remove({ id: key.slice('cloud:'.length) as Id<'receipts'> }).catch(() =>
          toast.error('Could not remove this file.'),
        );
      else setPicked((current) => current.filter((file) => file.key !== key));
    },
    [remove],
  );

  /** Queues the picked files once the transaction is saved (local id and/or cloud id). */
  const commit = useCallback(
    async (target: { localId?: string; cloudId?: string }) => {
      if (!userId || !picked.length) return;
      try {
        await queueAttachments(client, userId, target, picked);
        setPicked([]);
      } catch {
        toast.error('Files could not be saved for upload.');
      }
    },
    [client, picked, userId],
  );

  const attachments: QuickAttachment[] = [
    ...existing.items,
    ...picked.map((file) => ({
      key: file.key,
      name: file.name,
      mimeType: file.mimeType,
      previewUrl: file.uri,
    })),
  ];
  return {
    attachments,
    onAttach: userId ? (source: AttachSource) => void onAttach(source) : undefined,
    onRemove,
    onOpen: openAttachment,
    commit,
  };
}
