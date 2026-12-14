/**
 * Transaction attachments on mobile: Expo pickers and document-directory storage adapter
 * backed by the shared upload queue in `@finapp/ui/finance`.
 */
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import type { ConvexReactClient } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ATTACHMENT_MAX_BYTES,
  createAttachmentQueue,
  guessAttachmentMime,
  newAttachmentKey,
  validatePickedAttachments,
  type AttachmentQueueEntry,
  type BasePickedAttachment,
} from '@finapp/ui/finance';
import { getMappedCloudId, subscribeLocalData } from '@/local/repository';

export { ATTACHMENT_MAX_BYTES };

export type AttachSource = 'camera' | 'library' | 'files';
export type PickedAttachment = BasePickedAttachment & {
  uri: string;
};

type QueueEntry = AttachmentQueueEntry<PickedAttachment>;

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
      key: newAttachmentKey(),
      name: asset.name,
      mimeType: guessAttachmentMime(asset.name, asset.mimeType),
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
        key: newAttachmentKey(),
        name,
        mimeType: guessAttachmentMime(name, asset.mimeType),
        size: asset.fileSize ?? 0,
        uri: asset.uri,
      };
    });
  }
  return validatePickedAttachments(picked);
}

const dir = `${FileSystem.documentDirectory ?? ''}pending-attachments/`;
const queuePath = `${dir}queue.json`;
let queue: QueueEntry[] | null = null;

async function loadEntries(): Promise<QueueEntry[]> {
  if (queue) return queue;
  try {
    const info = await FileSystem.getInfoAsync(queuePath);
    queue = info.exists
      ? (JSON.parse(await FileSystem.readAsStringAsync(queuePath)) as QueueEntry[])
      : [];
  } catch {
    queue = [];
  }
  return queue;
}

async function persistQueue(): Promise<void> {
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
  await FileSystem.writeAsStringAsync(queuePath, JSON.stringify(queue ?? []));
}

const attachmentQueue = createAttachmentQueue<ConvexReactClient, PickedAttachment>({
  loadEntries,
  async prepareEntry(file, userId, target, createdAt) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
    const uri = `${dir}${file.key}`;
    await FileSystem.copyAsync({ from: file.uri, to: uri });
    return { ...file, uri, userId, ...target, createdAt };
  },
  async appendEntries(entries) {
    const current = await loadEntries();
    current.push(...entries);
    await persistQueue();
  },
  async saveEntry(entry) {
    const current = await loadEntries();
    const index = current.findIndex((item) => item.key === entry.key);
    if (index >= 0) current[index] = entry;
    else current.push(entry);
    await persistQueue();
  },
  async dropEntry(entry) {
    queue = (await loadEntries()).filter((item) => item.key !== entry.key);
    await FileSystem.deleteAsync(entry.uri, { idempotent: true }).catch(() => undefined);
    await persistQueue();
  },
  getMappedCloudId: (userId, localId) => getMappedCloudId(userId, 'transaction', localId),
  generateUploadUrl: (client) =>
    client.mutation(api.transactions.attachments.generateUploadUrl, {}),
  readUploadBody: async (entry) => (await fetch(entry.uri)).blob(),
  attachFile: (client, args) =>
    client.mutation(api.transactions.attachments.attach, {
      transactionId: args.transactionId,
      storageId: args.storageId as Id<'_storage'>,
      mimeType: args.mimeType,
      size: args.size,
    }),
  subscribeLocalData: (userId, onChange) =>
    subscribeLocalData(userId, onChange, ['transaction', 'syncStatus']),
});

export const { queueAttachments, pendingAttachments, flushAttachments, startAttachmentSync } =
  attachmentQueue;
