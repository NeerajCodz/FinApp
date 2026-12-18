import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConvexReactClient } from 'convex/react';

const fsWorld = vi.hoisted(() => ({
  documentUri: 'file:///Documents/',
  files: new Map<string, string>(),
  directories: new Set<string>(),
  createDirectory: vi.fn(),
  copyFile: vi.fn(),
  deleteFile: vi.fn(),
  createThrows: false,
  readThrows: false,
  deleteThrows: false,
}));

const repoMock = vi.hoisted(() => ({
  getMappedCloudId: vi.fn<(...args: unknown[]) => Promise<string | null>>(),
  subscribeLocalData: vi.fn(() => () => undefined),
}));

function joinUri(...parts: (string | { uri: string })[]): string {
  return parts
    .map((part) => (typeof part === 'string' ? part : part.uri))
    .reduce((acc, segment) => {
      if (!acc) return segment;
      return `${acc.replace(/\/+$/, '')}/${segment.replace(/^\/+/, '')}`;
    }, '');
}

vi.mock('expo-file-system', () => {
  class MockDirectory {
    readonly uri: string;
    constructor(...uris: (string | { uri: string })[]) {
      const joined = joinUri(...uris);
      this.uri = joined.endsWith('/') ? joined : `${joined}/`;
    }
    get exists() {
      return fsWorld.directories.has(this.uri);
    }
    create(options?: { intermediates?: boolean; idempotent?: boolean }) {
      fsWorld.createDirectory(this.uri, options);
      if (fsWorld.createThrows) throw new Error('CREATE_FAILED');
      if (fsWorld.directories.has(this.uri) && !options?.idempotent) {
        throw new Error('DIRECTORY_ALREADY_EXISTS');
      }
      fsWorld.directories.add(this.uri);
    }
  }

  class MockFile {
    readonly uri: string;
    constructor(...uris: (string | { uri: string })[]) {
      this.uri = joinUri(...uris);
    }
    get exists() {
      return fsWorld.files.has(this.uri);
    }
    async text() {
      if (fsWorld.readThrows) throw new Error('READ_FAILED');
      const content = fsWorld.files.get(this.uri);
      if (content === undefined) throw new Error('FILE_NOT_FOUND');
      return content;
    }
    write(content: string | Uint8Array) {
      fsWorld.files.set(
        this.uri,
        typeof content === 'string' ? content : Buffer.from(content).toString('utf8'),
      );
    }
    async copy(destination: MockFile | MockDirectory) {
      fsWorld.copyFile(this.uri, destination.uri);
      const content = fsWorld.files.get(this.uri);
      if (content === undefined) throw new Error('SOURCE_NOT_FOUND');
      fsWorld.files.set(destination.uri, content);
    }
    delete() {
      fsWorld.deleteFile(this.uri);
      if (fsWorld.deleteThrows) throw new Error('DELETE_FAILED');
      if (!fsWorld.files.has(this.uri)) throw new Error('FILE_NOT_FOUND');
      fsWorld.files.delete(this.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      get document() {
        return new MockDirectory(fsWorld.documentUri);
      },
    },
  };
});

vi.mock('expo-document-picker', () => ({
  getDocumentAsync: vi.fn(),
}));

vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));

vi.mock('@/local/repository', () => repoMock);

async function loadModule() {
  vi.resetModules();
  return import('../../apps/mobile/lib/transactionAttachments');
}

const pendingDir = 'file:///Documents/pending-attachments/';
const queueJsonUri = `${pendingDir}queue.json`;

describe('mobile transaction attachment queue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fsWorld.documentUri = 'file:///Documents/';
    fsWorld.files.clear();
    fsWorld.directories.clear();
    fsWorld.createDirectory.mockReset();
    fsWorld.copyFile.mockReset();
    fsWorld.deleteFile.mockReset();
    fsWorld.createThrows = false;
    fsWorld.readThrows = false;
    fsWorld.deleteThrows = false;
    repoMock.getMappedCloudId.mockReset().mockResolvedValue(null);
    repoMock.subscribeLocalData.mockReset().mockReturnValue(() => undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns an empty queue when queue.json does not exist', async () => {
    const mod = await loadModule();
    expect(await mod.pendingAttachments('user-1', ['local-tx-1'])).toEqual([]);
  });

  it('queues attachments, copies files into pending-attachments, and persists queue.json', async () => {
    const mod = await loadModule();
    const client = { mutation: vi.fn() } as unknown as ConvexReactClient;

    fsWorld.files.set('file:///cache/receipt-1.jpg', 'jpeg-bytes');
    fsWorld.files.set('file:///cache/invoice-2.pdf', 'pdf-bytes');

    await mod.queueAttachments(client, 'user-1', { localId: 'local-tx-1' }, [
      {
        key: 'att-1',
        name: 'receipt-1.jpg',
        mimeType: 'image/jpeg',
        size: 1024,
        uri: 'file:///cache/receipt-1.jpg',
      },
      {
        key: 'att-2',
        name: 'invoice-2.pdf',
        mimeType: 'application/pdf',
        size: 2048,
        uri: 'file:///cache/invoice-2.pdf',
      },
    ]);

    expect(fsWorld.createDirectory).toHaveBeenCalledWith(pendingDir, {
      intermediates: true,
      idempotent: true,
    });
    expect(fsWorld.copyFile).toHaveBeenCalledWith(
      'file:///cache/receipt-1.jpg',
      `${pendingDir}att-1`,
    );
    expect(fsWorld.copyFile).toHaveBeenCalledWith(
      'file:///cache/invoice-2.pdf',
      `${pendingDir}att-2`,
    );
    expect(fsWorld.files.get(`${pendingDir}att-1`)).toBe('jpeg-bytes');
    expect(fsWorld.files.get(`${pendingDir}att-2`)).toBe('pdf-bytes');

    const persisted = JSON.parse(fsWorld.files.get(queueJsonUri) ?? '[]');
    expect(persisted).toHaveLength(2);
    expect(persisted[0]).toMatchObject({
      key: 'att-1',
      uri: `${pendingDir}att-1`,
      userId: 'user-1',
      localId: 'local-tx-1',
    });
    expect(persisted[1]).toMatchObject({
      key: 'att-2',
      uri: `${pendingDir}att-2`,
      userId: 'user-1',
      localId: 'local-tx-1',
    });

    const pending = await mod.pendingAttachments('user-1', ['local-tx-1']);
    expect(pending.map((entry) => entry.uri)).toEqual([`${pendingDir}att-1`, `${pendingDir}att-2`]);
  });

  it('tolerates synchronous errors from Directory.create during queueAttachments and save', async () => {
    fsWorld.createThrows = true;
    fsWorld.files.set('file:///cache/receipt.pdf', 'pdf-bytes');
    const client = { mutation: vi.fn() } as unknown as ConvexReactClient;
    const mod = await loadModule();

    await expect(
      mod.queueAttachments(client, 'user-1', { localId: 'local-tx-2' }, [
        {
          key: 'att-2',
          name: 'receipt.pdf',
          mimeType: 'application/pdf',
          size: 9,
          uri: 'file:///cache/receipt.pdf',
        },
      ]),
    ).resolves.toBeUndefined();

    expect(fsWorld.files.get(`${pendingDir}att-2`)).toBe('pdf-bytes');
    expect(fsWorld.files.has(queueJsonUri)).toBe(true);
  });

  it('loads persisted queue entries from queue.json lazily from Paths.document on startup', async () => {
    const mod = await loadModule();
    // Change Paths.document after module import to verify lazy resolution.
    fsWorld.documentUri = 'file:///UpgradedDocuments/';
    const upgradedPendingDir = 'file:///UpgradedDocuments/pending-attachments/';
    fsWorld.files.set(
      `${upgradedPendingDir}queue.json`,
      JSON.stringify([
        {
          key: 'att-existing',
          name: 'photo.png',
          mimeType: 'image/png',
          size: 512,
          uri: `${upgradedPendingDir}att-existing`,
          userId: 'user-1',
          localId: 'local-tx-9',
          createdAt: Date.now(),
        },
      ]),
    );

    const pending = await mod.pendingAttachments('user-1', ['local-tx-9']);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      key: 'att-existing',
      uri: `${upgradedPendingDir}att-existing`,
      localId: 'local-tx-9',
    });
  });

  it('recovers with an empty queue when queue.json is corrupt or unreadable', async () => {
    fsWorld.files.set(queueJsonUri, '{not-valid-json');
    const modCorrupt = await loadModule();
    expect(await modCorrupt.pendingAttachments('user-1', ['local-tx-1'])).toEqual([]);

    fsWorld.files.set(queueJsonUri, '[]');
    fsWorld.readThrows = true;
    const modUnreadable = await loadModule();
    expect(await modUnreadable.pendingAttachments('user-1', ['local-tx-1'])).toEqual([]);
  });

  it('deletes cached files on drop and handles already-missing files idempotently', async () => {
    const existingUri = `${pendingDir}att-present`;
    const missingUri = `${pendingDir}att-missing`;
    fsWorld.files.set(existingUri, 'cached-image-data');
    fsWorld.files.set(
      queueJsonUri,
      JSON.stringify([
        {
          key: 'att-present',
          name: 'present.jpg',
          mimeType: 'image/jpeg',
          size: 100,
          uri: existingUri,
          userId: 'user-1',
          cloudId: 'cloud-tx-1',
          storageId: 'storage-1',
          uploadedAt: Date.now(),
          createdAt: Date.now(),
        },
        {
          key: 'att-missing',
          name: 'missing.jpg',
          mimeType: 'image/jpeg',
          size: 100,
          uri: missingUri,
          userId: 'user-1',
          cloudId: 'cloud-tx-2',
          storageId: 'storage-2',
          uploadedAt: Date.now(),
          createdAt: Date.now(),
        },
      ]),
    );

    const client = {
      mutation: vi.fn().mockResolvedValue(undefined),
    } as unknown as ConvexReactClient;

    const mod = await loadModule();
    await mod.flushAttachments(client, 'user-1');

    expect(fsWorld.deleteFile).toHaveBeenCalledWith(existingUri);
    expect(fsWorld.deleteFile).not.toHaveBeenCalledWith(missingUri);
    expect(fsWorld.files.has(existingUri)).toBe(false);
    expect(JSON.parse(fsWorld.files.get(queueJsonUri) ?? 'null')).toEqual([]);
  });

  it('does not crash if deleting a cached file throws during a permanent upload failure', async () => {
    const uri = `${pendingDir}att-perm`;
    fsWorld.files.set(uri, 'cached-data');
    fsWorld.deleteThrows = true;
    fsWorld.files.set(
      queueJsonUri,
      JSON.stringify([
        {
          key: 'att-perm',
          name: 'bad.jpg',
          mimeType: 'image/jpeg',
          size: 100,
          uri,
          userId: 'user-1',
          cloudId: 'cloud-tx-3',
          storageId: 'storage-3',
          uploadedAt: Date.now(),
          createdAt: Date.now(),
        },
      ]),
    );

    const client = {
      mutation: vi.fn().mockRejectedValue(new Error('TRANSACTION_UNAVAILABLE')),
    } as unknown as ConvexReactClient;

    const mod = await loadModule();
    await expect(mod.flushAttachments(client, 'user-1')).resolves.toBeUndefined();
    expect(fsWorld.deleteFile).toHaveBeenCalledWith(uri);
    expect(JSON.parse(fsWorld.files.get(queueJsonUri) ?? 'null')).toEqual([]);
  });
});
