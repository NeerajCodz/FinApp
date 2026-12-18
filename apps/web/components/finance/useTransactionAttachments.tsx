'use client';

import React from 'react';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { toast } from 'sonner';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import type { QuickAttachment } from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import {
  pendingAttachments,
  pickAttachments,
  queueAttachments,
  startAttachmentSync,
  type PickedAttachment,
} from '@/lib/transactionAttachments';

const fileLabel = (mimeType: string) => (mimeType === 'application/pdf' ? 'PDF' : 'Photo');
const isCloudId = (id: string) => /^[a-z0-9]{20,}$/.test(id);

/** Attachments of one transaction: linked (from Convex) plus queued uploads. */
export function useTransactionFiles(userId: string | null | undefined, ids: readonly string[]) {
  const cloudId = ids.find(isCloudId);
  const linked = useQuery(
    api.transactions.attachments.list,
    cloudId ? { transactionId: cloudId } : 'skip',
  );
  const [queued, setQueued] = React.useState<(PickedAttachment & { url: string })[]>([]);
  const key = ids.join('|');
  React.useEffect(() => {
    if (!userId || !key) return;
    let live = true;
    const urls: string[] = [];
    void pendingAttachments(userId, key.split('|')).then((rows) => {
      if (!live) return;
      setQueued(
        rows.map((row) => {
          const url = URL.createObjectURL(row.blob);
          urls.push(url);
          return { ...row, url };
        }),
      );
    });
    return () => {
      live = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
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
      previewUrl: row.url,
      url: row.url,
      pending: true,
    })),
  ];
  return { items, cloudId };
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
  const [picked, setPicked] = React.useState<(PickedAttachment & { url: string })[]>([]);
  React.useEffect(() => {
    if (userId) startAttachmentSync(client, userId);
  }, [client, userId]);
  const pickedRef = React.useRef(picked);
  pickedRef.current = picked;
  React.useEffect(
    () => () => pickedRef.current.forEach((file) => URL.revokeObjectURL(file.url)),
    [],
  );

  const onAttach = React.useCallback(async () => {
    try {
      const files = await pickAttachments();
      if (files.length)
        setPicked((current) =>
          [
            ...current,
            ...files.map((file) => ({ ...file, url: URL.createObjectURL(file.blob) })),
          ].slice(0, 10),
        );
    } catch (error) {
      toast.error(describeSyncError(error, 'Could not add this file.'));
    }
  }, []);

  const onRemove = React.useCallback(
    (key: string) => {
      if (key.startsWith('cloud:'))
        void remove({ id: key.slice('cloud:'.length) as Id<'receipts'> }).catch(() =>
          toast.error('Could not remove this file.'),
        );
      else
        setPicked((current) => {
          const gone = current.find((file) => file.key === key);
          if (gone) URL.revokeObjectURL(gone.url);
          return current.filter((file) => file.key !== key);
        });
    },
    [remove],
  );

  /** Queues the picked files once the transaction is saved (local id and/or cloud id). */
  const commit = React.useCallback(
    async (target: { localId?: string; cloudId?: string }) => {
      if (!userId || !picked.length) return;
      try {
        await queueAttachments(
          client,
          userId,
          target,
          picked.map(({ url: _url, ...file }) => file),
        );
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
      previewUrl: file.url,
      url: file.url,
    })),
  ];
  return {
    attachments,
    onAttach: userId ? () => void onAttach() : undefined,
    onRemove,
    onOpen: openAttachment,
    commit,
  };
}
