/**
 * Transaction attachments on the web: a file picker and a small persisted upload queue.
 *
 * Transactions are created local-first, so a new one has no cloud id until the outbox syncs.
 * Picked files are stored (as Blobs) in their own IndexedDB database with the transaction's
 * local id (or cloud id when editing). The queue is flushed whenever local data changes (the
 * id mapping lands when the create syncs), every minute and right after queuing: each file is
 * uploaded to Convex storage and linked with `transactions.attachments.attach`, which is
 * idempotent by storage id, so retries are safe.
 */
import type { ConvexReactClient } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { getMappedCloudId, subscribeLocalData } from '@/lib/offline/repository';

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_ACCEPT = 'image/*,application/pdf';
const ACCEPTED = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const STORAGE_TTL_MS = 20 * 60 * 60 * 1000;
const PERMANENT = [
  'TRANSACTION_UNAVAILABLE',
  'INSUFFICIENT_PERMISSION',
  'UNSUPPORTED_FILE_TYPE',
  'FILE_TOO_LARGE',
  'TOO_MANY_ATTACHMENTS',
];

export type PickedAttachment = {
  key: string;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
};

type QueueEntry = PickedAttachment & {
  userId: string;
  localId?: string;
  cloudId?: string;
  storageId?: string;
  uploadedAt?: number;
  createdAt: number;
};

const newKey = () => `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function mimeOf(file: File): string {
  const declared = file.type.toLowerCase();
  if (declared === 'image/jpg') return 'image/jpeg';
  if (declared) return declared;
  return file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
}

/** Opens the browser file picker (photos and PDFs). Rejects with a short message on bad files. */
export function pickAttachments(): Promise<PickedAttachment[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ATTACHMENT_ACCEPT;
    input.multiple = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      const picked = files.map((file) => ({
        key: newKey(),
        name: file.name,
        mimeType: mimeOf(file),
        size: file.size,
        blob: file as Blob,
      }));
      if (picked.some((file) => !ACCEPTED.test(file.mimeType)))
        reject(new Error('Only photos and PDFs can be attached.'));
      else if (picked.some((file) => file.size > ATTACHMENT_MAX_BYTES))
        reject(new Error('Files must be 10 MB or smaller.'));
      else resolve(picked);
    };
    input.click();
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('finapp-attachments', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('queue'))
        request.result.createObjectStore('queue', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('queue', mode);
    const request = action(tx.objectStore('queue'));
    tx.oncomplete = () => {
      db.close();
      resolve(request.result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

const all = () =>
  run<QueueEntry[]>('readonly', (store) => store.getAll() as IDBRequest<QueueEntry[]>);
const put = (entry: QueueEntry) => run('readwrite', (store) => store.put(entry));
const drop = (key: string) => run('readwrite', (store) => store.delete(key));

let flushing: Promise<void> | null = null;
const started = new Set<string>();

/** Queues picked files for a transaction and starts uploading them. */
export async function queueAttachments(
  client: ConvexReactClient,
  userId: string,
  target: { localId?: string; cloudId?: string },
  files: readonly PickedAttachment[],
): Promise<void> {
  for (const file of files) await put({ ...file, userId, ...target, createdAt: Date.now() });
  startAttachmentSync(client, userId);
  void flushAttachments(client, userId);
}

/** Queued (not yet linked) files of a transaction. */
export async function pendingAttachments(
  userId: string,
  ids: readonly string[],
): Promise<QueueEntry[]> {
  try {
    return (await all()).filter(
      (entry) =>
        entry.userId === userId &&
        ((entry.localId && ids.includes(entry.localId)) ||
          (entry.cloudId && ids.includes(entry.cloudId))),
    );
  } catch {
    return [];
  }
}

async function flushOnce(client: ConvexReactClient, userId: string): Promise<void> {
  for (const entry of await all()) {
    if (entry.userId !== userId) continue;
    if (Date.now() - entry.createdAt > MAX_AGE_MS) {
      await drop(entry.key);
      continue;
    }
    const cloudId =
      entry.cloudId ??
      (entry.localId ? await getMappedCloudId(userId, 'transaction', entry.localId) : null);
    if (!cloudId) continue;
    try {
      if (!entry.storageId || Date.now() - (entry.uploadedAt ?? 0) > STORAGE_TTL_MS) {
        const { uploadUrl } = await client.mutation(
          api.transactions.attachments.generateUploadUrl,
          {},
        );
        const response = await fetch(uploadUrl, {
          method: 'POST',
          headers: { 'Content-Type': entry.mimeType },
          body: entry.blob,
        });
        if (!response.ok) throw new Error('UPLOAD_FAILED');
        entry.storageId = ((await response.json()) as { storageId: string }).storageId;
        entry.uploadedAt = Date.now();
        await put(entry);
      }
      await client.mutation(api.transactions.attachments.attach, {
        transactionId: cloudId,
        storageId: entry.storageId as Id<'_storage'>,
        mimeType: entry.mimeType,
        size: entry.size,
      });
      await drop(entry.key);
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      if (message.includes('UPLOAD_NOT_FOUND')) await put({ ...entry, storageId: undefined });
      else if (PERMANENT.some((code) => message.includes(code))) await drop(entry.key);
      // Anything else (offline, server busy) stays queued for the next flush.
    }
  }
}

export function flushAttachments(client: ConvexReactClient, userId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  if (!flushing)
    flushing = flushOnce(client, userId)
      .catch(() => undefined)
      .finally(() => {
        flushing = null;
      });
  return flushing;
}

/** Keeps flushing the queue for this user while the app runs (idempotent). */
export function startAttachmentSync(client: ConvexReactClient, userId: string): void {
  if (started.has(userId) || typeof window === 'undefined') return;
  started.add(userId);
  subscribeLocalData(userId, () => void flushAttachments(client, userId), [
    'transaction',
    'syncStatus',
  ]);
  window.setInterval(() => void flushAttachments(client, userId), 60_000);
  window.addEventListener('online', () => void flushAttachments(client, userId));
  void flushAttachments(client, userId);
}
