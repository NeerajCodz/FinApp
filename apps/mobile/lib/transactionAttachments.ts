/**
 * Transaction attachments on mobile: picking photos / files, and a small persisted upload queue.
 *
 * Transactions are created local-first, so a new one has no cloud id until the outbox syncs.
 * Picked files are copied into the app's document directory and queued with the transaction's
 * local id (or cloud id when editing). The queue is flushed whenever local data changes (the
 * id mapping lands when the create syncs), every minute, and right after queuing: each file is
 * uploaded to Convex storage and linked with `transactions.attachments.attach`, which is
 * idempotent by storage id, so retries after a crash are safe.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import type { ConvexReactClient } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { getMappedCloudId, subscribeLocalData } from '@/local/repository';

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Uploaded-but-unlinked files are purged by the server after a day; upload again before that. */
const STORAGE_TTL_MS = 20 * 60 * 60 * 1000;
const PERMANENT = [
  'TRANSACTION_UNAVAILABLE',
  'INSUFFICIENT_PERMISSION',
  'UNSUPPORTED_FILE_TYPE',
  'FILE_TOO_LARGE',
  'TOO_MANY_ATTACHMENTS',
];

export type AttachSource = 'camera' | 'library' | 'files';
export type PickedAttachment = {
  key: string;
  name: string;
  mimeType: string;
  size: number;
  uri: string;
};

function guessMime(name: string, mimeType?: string | null): string {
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

const newKey = () => `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Opens the camera, photo library or file picker. Throws `CAMERA_PERMISSION` / a size error. */
export async function pickAttachments(source: AttachSource): Promise<PickedAttachment[]> {
  let picked: PickedAttachment[];
  if (source === 'files') {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: ['image/*', 'application/pdf'],
    });
    if (result.canceled) return [];
    picked = result.assets.map((asset) => ({
      key: newKey(),
      name: asset.name,
      mimeType: guessMime(asset.name, asset.mimeType),
      size: asset.size ?? 0,
      uri: asset.uri,
    }));
  } else {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new Error('CAMERA_PERMISSION');
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality: 0.8,
      ...(source === 'library' ? { allowsMultipleSelection: true, selectionLimit: 5 } : {}),
    };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled) return [];
    picked = result.assets.map((asset, index) => {
      const name = asset.fileName ?? `photo-${Date.now()}-${index + 1}.jpg`;
      return {
        key: newKey(),
        name,
        mimeType: guessMime(name, asset.mimeType),
        size: asset.fileSize ?? 0,
        uri: asset.uri,
      };
    });
  }
  const accepted = picked.filter((file) => ACCEPTED.test(file.mimeType));
  if (accepted.length < picked.length) throw new Error('Only photos and PDFs can be attached.');
  if (accepted.some((file) => file.size > ATTACHMENT_MAX_BYTES))
    throw new Error('Files must be 10 MB or smaller.');
  return accepted;
}

type QueueEntry = PickedAttachment & {
  userId: string;
  /** Local id of a transaction created on this device (mapped to a cloud id once synced). */
  localId?: string;
  cloudId?: string;
  storageId?: string;
  uploadedAt?: number;
  createdAt: number;
};

function attachmentsDir(): Directory {
  return new Directory(Paths.document, 'pending-attachments');
}

function queueFile(): File {
  return new File(attachmentsDir(), 'queue.json');
}

let queue: QueueEntry[] | null = null;
let flushing: Promise<void> | null = null;
const started = new Map<string, () => void>();

async function load(): Promise<QueueEntry[]> {
  if (queue) return queue;
  try {
    const file = queueFile();
    queue = file.exists ? (JSON.parse(await file.text()) as QueueEntry[]) : [];
  } catch {
    queue = [];
  }
  return queue;
}

async function save(): Promise<void> {
  try {
    attachmentsDir().create({ intermediates: true, idempotent: true });
  } catch {
    // Ignore if the directory already exists.
  }
  queueFile().write(JSON.stringify(queue ?? []));
}

async function drop(entry: QueueEntry): Promise<void> {
  queue = (queue ?? []).filter((item) => item.key !== entry.key);
  try {
    const file = new File(entry.uri);
    if (file.exists) file.delete();
  } catch {
    // Ignore missing or already-deleted files.
  }
}

/** Queues picked files for a transaction and starts uploading them. */
export async function queueAttachments(
  client: ConvexReactClient,
  userId: string,
  target: { localId?: string; cloudId?: string },
  files: readonly PickedAttachment[],
): Promise<void> {
  if (!files.length) return;
  const entries = await load();
  const dir = attachmentsDir();
  try {
    dir.create({ intermediates: true, idempotent: true });
  } catch {
    // Ignore if the directory already exists.
  }
  for (const file of files) {
    const destination = new File(dir, file.key);
    await new File(file.uri).copy(destination);
    entries.push({ ...file, uri: destination.uri, userId, ...target, createdAt: Date.now() });
  }
  await save();
  startAttachmentSync(client, userId);
  void flushAttachments(client, userId);
}

/** Pending (not yet linked) files of a transaction, for showing on the form or detail. */
export async function pendingAttachments(
  userId: string,
  ids: readonly string[],
): Promise<QueueEntry[]> {
  const entries = await load();
  return entries.filter(
    (entry) =>
      entry.userId === userId &&
      ((entry.localId && ids.includes(entry.localId)) ||
        (entry.cloudId && ids.includes(entry.cloudId))),
  );
}

async function flushOnce(client: ConvexReactClient, userId: string): Promise<void> {
  const entries = await load();
  for (const entry of [...entries]) {
    if (entry.userId !== userId) continue;
    if (Date.now() - entry.createdAt > MAX_AGE_MS) {
      await drop(entry);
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
        const body = await (await fetch(entry.uri)).blob();
        const response = await fetch(uploadUrl, {
          method: 'POST',
          headers: { 'Content-Type': entry.mimeType },
          body,
        });
        if (!response.ok) throw new Error('UPLOAD_FAILED');
        entry.storageId = ((await response.json()) as { storageId: string }).storageId;
        entry.uploadedAt = Date.now();
        await save();
      }
      await client.mutation(api.transactions.attachments.attach, {
        transactionId: cloudId,
        storageId: entry.storageId as Id<'_storage'>,
        mimeType: entry.mimeType,
        size: entry.size,
      });
      await drop(entry);
      await save();
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      if (message.includes('UPLOAD_NOT_FOUND')) {
        entry.storageId = undefined;
        await save();
      } else if (PERMANENT.some((code) => message.includes(code))) {
        await drop(entry);
        await save();
      }
      // Anything else (offline, server busy) stays queued for the next flush.
    }
  }
}

export function flushAttachments(client: ConvexReactClient, userId: string): Promise<void> {
  if (!flushing)
    flushing = flushOnce(client, userId).finally(() => {
      flushing = null;
    });
  return flushing;
}

/** Keeps flushing the queue for this user while the app runs (idempotent). */
export function startAttachmentSync(client: ConvexReactClient, userId: string): void {
  if (started.has(userId)) return;
  const unsubscribe = subscribeLocalData(userId, () => void flushAttachments(client, userId), [
    'transaction',
    'syncStatus',
  ]);
  const timer = setInterval(() => void flushAttachments(client, userId), 60_000);
  started.set(userId, () => {
    unsubscribe();
    clearInterval(timer);
  });
  void flushAttachments(client, userId);
}
