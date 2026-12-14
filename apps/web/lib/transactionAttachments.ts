/**
 * Transaction attachments on the web: browser file picker and IndexedDB storage adapter
 * backed by the shared upload queue in `@finapp/ui/finance`.
 */
import type { ConvexReactClient } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_MAX_BYTES,
  createAttachmentQueue,
  guessAttachmentMime,
  newAttachmentKey,
  validatePickedAttachments,
  type AttachmentQueueEntry,
  type BasePickedAttachment,
} from '@finapp/ui/finance/transaction-attachments';
import { getMappedCloudId, subscribeLocalData } from '@/lib/offline/repository';

export { ATTACHMENT_ACCEPT, ATTACHMENT_MAX_BYTES };

export type PickedAttachment = BasePickedAttachment & {
  blob: Blob;
};

type QueueEntry = AttachmentQueueEntry<PickedAttachment>;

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
        key: newAttachmentKey(),
        name: file.name,
        mimeType: guessAttachmentMime(file.name, file.type),
        size: file.size,
        blob: file as Blob,
      }));
      try {
        resolve(validatePickedAttachments(picked));
      } catch (error) {
        reject(error);
      }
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

const attachmentQueue = createAttachmentQueue<ConvexReactClient, PickedAttachment>({
  canFlush: () => typeof indexedDB !== 'undefined',
  canStartSync: () => typeof window !== 'undefined',
  loadEntries: () =>
    run<QueueEntry[]>('readonly', (store) => store.getAll() as IDBRequest<QueueEntry[]>),
  saveEntry: (entry) => run('readwrite', (store) => store.put(entry)).then(() => undefined),
  dropEntry: (entry) => run('readwrite', (store) => store.delete(entry.key)).then(() => undefined),
  getMappedCloudId: (userId, localId) => getMappedCloudId(userId, 'transaction', localId),
  generateUploadUrl: (client) =>
    client.mutation(api.transactions.attachments.generateUploadUrl, {}),
  readUploadBody: (entry) => entry.blob,
  attachFile: (client, args) =>
    client.mutation(api.transactions.attachments.attach, {
      transactionId: args.transactionId,
      storageId: args.storageId as Id<'_storage'>,
      mimeType: args.mimeType,
      size: args.size,
    }),
  subscribeLocalData: (userId, onChange) =>
    subscribeLocalData(userId, onChange, ['transaction', 'syncStatus']),
  subscribeReconnect: (onReconnect) => {
    window.addEventListener('online', onReconnect);
    return () => window.removeEventListener('online', onReconnect);
  },
});

export const { queueAttachments, pendingAttachments, flushAttachments, startAttachmentSync } =
  attachmentQueue;
