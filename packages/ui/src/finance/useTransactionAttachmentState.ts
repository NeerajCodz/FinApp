import React from 'react';
import type { QuickAttachment } from './types';
import type { AttachmentTarget, BasePickedAttachment } from './transactionAttachmentQueue';

export const MAX_PICKED_ATTACHMENTS = 10;

export function fileLabel(mimeType: string): string {
  return mimeType === 'application/pdf' ? 'PDF' : 'Photo';
}

export function isCloudAttachmentId(id: string): boolean {
  return /^[a-z0-9]{20,}$/.test(id) && !id.includes('-');
}

export type LinkedAttachmentRow = {
  id: string;
  mimeType: string;
  url: string | null;
  canRemove?: boolean;
};

type QueuedAttachmentWithPreview<TQueued extends BasePickedAttachment> = {
  file: TQueued;
  previewUrl?: string;
};

export type UseTransactionFilesOptions<TQueued extends BasePickedAttachment> = {
  userId: string | null | undefined;
  ids: readonly string[];
  linked: readonly LinkedAttachmentRow[] | undefined;
  loadPending: (userId: string, ids: readonly string[]) => Promise<readonly TQueued[]>;
  getPreviewUrl?: (file: TQueued) => string | undefined;
  createPreviewUrl?: (file: TQueued) => string;
  revokePreviewUrl?: (url: string) => void;
  includeQueuedUrl?: boolean;
};

/** Merges linked cloud attachments with pending queued uploads for a transaction. */
export function useTransactionFiles<TQueued extends BasePickedAttachment>({
  userId,
  ids,
  linked,
  loadPending,
  getPreviewUrl,
  createPreviewUrl,
  revokePreviewUrl,
  includeQueuedUrl = false,
}: UseTransactionFilesOptions<TQueued>) {
  const cloudId = ids.find(isCloudAttachmentId);
  const [queued, setQueued] = React.useState<QueuedAttachmentWithPreview<TQueued>[]>([]);
  const key = ids.join('|');
  const loadPendingRef = React.useRef(loadPending);
  loadPendingRef.current = loadPending;
  const getPreviewUrlRef = React.useRef(getPreviewUrl);
  getPreviewUrlRef.current = getPreviewUrl;
  const createPreviewUrlRef = React.useRef(createPreviewUrl);
  createPreviewUrlRef.current = createPreviewUrl;
  const revokePreviewUrlRef = React.useRef(revokePreviewUrl);
  revokePreviewUrlRef.current = revokePreviewUrl;

  React.useEffect(() => {
    if (!userId || !key) return;
    let live = true;
    const createdUrls: string[] = [];
    void loadPendingRef.current(userId, key.split('|')).then((rows) => {
      if (!live) return;
      setQueued(
        rows.map((file) => {
          if (createPreviewUrlRef.current) {
            const previewUrl = createPreviewUrlRef.current(file);
            createdUrls.push(previewUrl);
            return { file, previewUrl };
          }
          return { file, previewUrl: getPreviewUrlRef.current?.(file) };
        }),
      );
    });
    return () => {
      live = false;
      if (revokePreviewUrlRef.current) {
        createdUrls.forEach((url) => revokePreviewUrlRef.current?.(url));
      }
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
    ...queued.map(({ file, previewUrl }) => ({
      key: file.key,
      name: file.name,
      mimeType: file.mimeType,
      ...(previewUrl ? { previewUrl } : {}),
      ...(includeQueuedUrl && previewUrl ? { url: previewUrl } : {}),
      pending: true,
    })),
  ];

  return {
    items,
    cloudId,
    canRemove: (linked ?? []).every((row) => Boolean(row.canRemove)),
  };
}

export type UseTransactionAttachmentsOptions<TFile extends BasePickedAttachment, TSource = void> = {
  userId: string | null | undefined;
  existingItems: readonly QuickAttachment[];
  startSync: (userId: string) => void;
  pick: (source: TSource) => Promise<readonly TFile[]>;
  removeCloud: (id: string) => Promise<unknown>;
  queue: (userId: string, target: AttachmentTarget, files: readonly TFile[]) => Promise<void>;
  openAttachment: (item: QuickAttachment) => void;
  onError: (message: string) => void;
  formatPickError?: (error: unknown) => string;
  getPreviewUrl?: (file: TFile) => string | undefined;
  createPreviewUrl?: (file: TFile) => string;
  revokePreviewUrl?: (url: string) => void;
  includePickedUrl?: boolean;
};

type PickedAttachmentWithPreview<TFile extends BasePickedAttachment> = {
  file: TFile;
  previewUrl?: string;
};

/**
 * Shared attachment state for transaction forms: enforces the 10-file cap, dispatches `cloud:`
 * removals, queues picked files on commit, and manages optional preview URL lifecycles.
 */
export function useTransactionAttachments<TFile extends BasePickedAttachment, TSource = void>({
  userId,
  existingItems,
  startSync,
  pick,
  removeCloud,
  queue,
  openAttachment,
  onError,
  formatPickError,
  getPreviewUrl,
  createPreviewUrl,
  revokePreviewUrl,
  includePickedUrl = false,
}: UseTransactionAttachmentsOptions<TFile, TSource>) {
  const [picked, setPicked] = React.useState<PickedAttachmentWithPreview<TFile>[]>([]);
  const pickedRef = React.useRef(picked);
  pickedRef.current = picked;
  const startSyncRef = React.useRef(startSync);
  startSyncRef.current = startSync;
  const pickRef = React.useRef(pick);
  pickRef.current = pick;
  const removeCloudRef = React.useRef(removeCloud);
  removeCloudRef.current = removeCloud;
  const queueRef = React.useRef(queue);
  queueRef.current = queue;
  const onErrorRef = React.useRef(onError);
  onErrorRef.current = onError;
  const formatPickErrorRef = React.useRef(formatPickError);
  formatPickErrorRef.current = formatPickError;
  const getPreviewUrlRef = React.useRef(getPreviewUrl);
  getPreviewUrlRef.current = getPreviewUrl;
  const createPreviewUrlRef = React.useRef(createPreviewUrl);
  createPreviewUrlRef.current = createPreviewUrl;
  const revokePreviewUrlRef = React.useRef(revokePreviewUrl);
  revokePreviewUrlRef.current = revokePreviewUrl;

  React.useEffect(() => {
    if (userId) startSyncRef.current(userId);
  }, [userId]);

  React.useEffect(
    () => () => {
      if (!revokePreviewUrlRef.current) return;
      pickedRef.current.forEach((entry) => {
        if (entry.previewUrl) revokePreviewUrlRef.current?.(entry.previewUrl);
      });
    },
    [],
  );

  const onAttach = React.useCallback(async (source: TSource) => {
    try {
      const files = await pickRef.current(source);
      if (!files.length) return;
      setPicked((current) => {
        const added = files.map((file) => ({
          file,
          previewUrl: createPreviewUrlRef.current
            ? createPreviewUrlRef.current(file)
            : getPreviewUrlRef.current?.(file),
        }));
        const combined = [...current, ...added];
        if (combined.length > MAX_PICKED_ATTACHMENTS && revokePreviewUrlRef.current) {
          combined.slice(MAX_PICKED_ATTACHMENTS).forEach((dropped) => {
            if (dropped.previewUrl) revokePreviewUrlRef.current?.(dropped.previewUrl);
          });
        }
        return combined.slice(0, MAX_PICKED_ATTACHMENTS);
      });
    } catch (error) {
      const message = formatPickErrorRef.current
        ? formatPickErrorRef.current(error)
        : error instanceof Error && error.message
          ? error.message
          : 'Could not add this file.';
      onErrorRef.current(message);
    }
  }, []);

  const onRemove = React.useCallback((key: string) => {
    if (key.startsWith('cloud:')) {
      void removeCloudRef.current(key.slice('cloud:'.length)).catch(() => {
        onErrorRef.current('Could not remove this file.');
      });
      return;
    }
    setPicked((current) => {
      const gone = current.find((entry) => entry.file.key === key);
      if (gone?.previewUrl) revokePreviewUrlRef.current?.(gone.previewUrl);
      return current.filter((entry) => entry.file.key !== key);
    });
  }, []);

  const commit = React.useCallback(
    async (target: AttachmentTarget) => {
      if (!userId || !picked.length) return;
      try {
        await queueRef.current(
          userId,
          target,
          picked.map((entry) => entry.file),
        );
        if (revokePreviewUrlRef.current) {
          picked.forEach((entry) => {
            if (entry.previewUrl) revokePreviewUrlRef.current?.(entry.previewUrl);
          });
        }
        setPicked([]);
      } catch {
        onErrorRef.current('Files could not be saved for upload.');
      }
    },
    [picked, userId],
  );

  const attachments: QuickAttachment[] = [
    ...existingItems,
    ...picked.map(({ file, previewUrl }) => ({
      key: file.key,
      name: file.name,
      mimeType: file.mimeType,
      ...(previewUrl ? { previewUrl } : {}),
      ...(includePickedUrl && previewUrl ? { url: previewUrl } : {}),
    })),
  ];

  type AttachHandler = [TSource] extends [void] ? () => void : (source: TSource) => void;
  const attachHandler: AttachHandler | undefined = userId
    ? (((source?: TSource) => {
        void onAttach(source as TSource);
      }) as AttachHandler)
    : undefined;

  return {
    attachments,
    onAttach: attachHandler,
    onRemove,
    onOpen: openAttachment,
    commit,
  };
}
