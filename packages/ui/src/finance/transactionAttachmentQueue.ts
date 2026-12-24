/**
 * Shared transaction attachment validation, MIME inference, and persisted upload queue state
 * machine. Platform adapters supply file storage, upload body readers, Convex mutation wiring,
 * and local-data / reconnect subscriptions.
 */

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_ACCEPT = 'image/*,application/pdf';
export const ACCEPTED = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Uploaded-but-unlinked files are purged by the server after a day; upload again before that. */
export const STORAGE_TTL_MS = 20 * 60 * 60 * 1000;
export const ATTACHMENT_SYNC_INTERVAL_MS = 60_000;
export const PERMANENT = [
  'TRANSACTION_UNAVAILABLE',
  'INSUFFICIENT_PERMISSION',
  'UNSUPPORTED_FILE_TYPE',
  'FILE_TOO_LARGE',
  'TOO_MANY_ATTACHMENTS',
] as const;

export type AttachmentTarget = {
  localId?: string;
  cloudId?: string;
};

export type BasePickedAttachment = {
  key: string;
  name: string;
  mimeType: string;
  size: number;
};

export type AttachmentQueueEntry<TFile extends BasePickedAttachment = BasePickedAttachment> =
  TFile &
    AttachmentTarget & {
      userId: string;
      storageId?: string;
      uploadedAt?: number;
      createdAt: number;
    };

export type AttachmentQueueAdapter<TClient, TFile extends BasePickedAttachment> = {
  canFlush?: () => boolean;
  canStartSync?: () => boolean;
  loadEntries: () => Promise<AttachmentQueueEntry<TFile>[]>;
  prepareEntry?: (
    file: TFile,
    userId: string,
    target: AttachmentTarget,
    createdAt: number,
  ) => Promise<AttachmentQueueEntry<TFile>>;
  appendEntries?: (entries: readonly AttachmentQueueEntry<TFile>[]) => Promise<void>;
  saveEntry: (entry: AttachmentQueueEntry<TFile>) => Promise<void>;
  dropEntry: (entry: AttachmentQueueEntry<TFile>) => Promise<void>;
  getMappedCloudId: (userId: string, localId: string) => Promise<string | null>;
  generateUploadUrl: (client: TClient) => Promise<{ uploadUrl: string }>;
  readUploadBody: (entry: AttachmentQueueEntry<TFile>) => Promise<BodyInit> | BodyInit;
  attachFile: (
    client: TClient,
    args: {
      transactionId: string;
      storageId: string;
      mimeType: string;
      size: number;
    },
  ) => Promise<unknown>;
  subscribeLocalData: (userId: string, onChange: () => void) => () => void;
  subscribeReconnect?: (onReconnect: () => void) => () => void;
  fetchImpl?: typeof fetch;
  now?: () => number;
  syncIntervalMs?: number;
};

export function newAttachmentKey(): string {
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function guessAttachmentMime(name: string, mimeType?: string | null): string {
  const declared = mimeType?.toLowerCase();
  if (declared === 'image/jpg') return 'image/jpeg';
  if (declared) return declared;
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'gif') return 'image/gif';
  return 'image/jpeg';
}

export function validatePickedAttachments<T extends { mimeType: string; size: number }>(
  files: readonly T[],
): T[] {
  if (files.some((file) => !ACCEPTED.test(file.mimeType))) {
    throw new Error('Only photos and PDFs can be attached.');
  }
  if (files.some((file) => file.size > ATTACHMENT_MAX_BYTES)) {
    throw new Error('Files must be 10 MB or smaller.');
  }
  return [...files];
}

export function createAttachmentQueue<TClient, TFile extends BasePickedAttachment>(
  adapter: AttachmentQueueAdapter<TClient, TFile>,
) {
  let flushing: Promise<void> | null = null;
  const started = new Map<string, () => void>();
  const now = () => (adapter.now ? adapter.now() : Date.now());
  const intervalMs = adapter.syncIntervalMs ?? ATTACHMENT_SYNC_INTERVAL_MS;

  async function flushOnce(client: TClient, userId: string): Promise<void> {
    const entries = await adapter.loadEntries();
    const fetchFn = adapter.fetchImpl ?? globalThis.fetch;
    for (const current of [...entries]) {
      if (current.userId !== userId) continue;
      let entry = current;
      if (now() - entry.createdAt > MAX_AGE_MS) {
        await adapter.dropEntry(entry);
        continue;
      }
      const cloudId =
        entry.cloudId ??
        (entry.localId ? await adapter.getMappedCloudId(userId, entry.localId) : null);
      if (!cloudId) continue;
      try {
        let storageId = entry.storageId;
        if (!storageId || now() - (entry.uploadedAt ?? 0) > STORAGE_TTL_MS) {
          const { uploadUrl } = await adapter.generateUploadUrl(client);
          const body = await adapter.readUploadBody(entry);
          const response = await fetchFn(uploadUrl, {
            method: 'POST',
            headers: { 'Content-Type': entry.mimeType },
            body,
          });
          if (!response.ok) throw new Error('UPLOAD_FAILED');
          storageId = ((await response.json()) as { storageId: string }).storageId;
          entry = { ...entry, storageId, uploadedAt: now() };
          await adapter.saveEntry(entry);
        }
        await adapter.attachFile(client, {
          transactionId: cloudId,
          storageId,
          mimeType: entry.mimeType,
          size: entry.size,
        });
        await adapter.dropEntry(entry);
      } catch (error) {
        const message = String(error instanceof Error ? error.message : error);
        if (message.includes('UPLOAD_NOT_FOUND')) {
          await adapter.saveEntry({ ...entry, storageId: undefined });
        } else if (PERMANENT.some((code) => message.includes(code))) {
          await adapter.dropEntry(entry);
        }
        // Anything else (offline, server busy) stays queued for the next flush.
      }
    }
  }

  function flushAttachments(client: TClient, userId: string): Promise<void> {
    if (adapter.canFlush && !adapter.canFlush()) return Promise.resolve();
    if (!flushing) {
      flushing = flushOnce(client, userId)
        .catch(() => undefined)
        .finally(() => {
          flushing = null;
        });
    }
    return flushing;
  }

  function startAttachmentSync(client: TClient, userId: string): void {
    if (started.has(userId)) return;
    if (adapter.canStartSync && !adapter.canStartSync()) return;
    const triggerFlush = () => {
      void flushAttachments(client, userId);
    };
    const unsubscribeLocal = adapter.subscribeLocalData(userId, triggerFlush);
    const unsubscribeReconnect = adapter.subscribeReconnect?.(triggerFlush);
    const timer = setInterval(triggerFlush, intervalMs);
    started.set(userId, () => {
      unsubscribeLocal();
      unsubscribeReconnect?.();
      clearInterval(timer);
    });
    triggerFlush();
  }

  function stopAttachmentSync(userId: string): void {
    const stop = started.get(userId);
    if (!stop) return;
    started.delete(userId);
    stop();
  }

  async function queueAttachments(
    client: TClient,
    userId: string,
    target: AttachmentTarget,
    files: readonly TFile[],
  ): Promise<void> {
    if (!files.length) return;
    const prepared: AttachmentQueueEntry<TFile>[] = [];
    for (const file of files) {
      const createdAt = now();
      const entry = adapter.prepareEntry
        ? await adapter.prepareEntry(file, userId, target, createdAt)
        : ({ ...file, userId, ...target, createdAt } as AttachmentQueueEntry<TFile>);
      prepared.push(entry);
    }
    if (adapter.appendEntries) {
      await adapter.appendEntries(prepared);
    } else {
      for (const entry of prepared) {
        await adapter.saveEntry(entry);
      }
    }
    startAttachmentSync(client, userId);
    void flushAttachments(client, userId);
  }

  async function pendingAttachments(
    userId: string,
    ids: readonly string[],
  ): Promise<AttachmentQueueEntry<TFile>[]> {
    try {
      const entries = await adapter.loadEntries();
      return entries.filter(
        (entry) =>
          entry.userId === userId &&
          ((entry.localId && ids.includes(entry.localId)) ||
            (entry.cloudId && ids.includes(entry.cloudId))),
      );
    } catch {
      return [];
    }
  }

  return {
    queueAttachments,
    pendingAttachments,
    flushOnce,
    flushAttachments,
    startAttachmentSync,
    stopAttachmentSync,
  };
}
