import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConvexReactClient } from 'convex/react';

const world = vi.hoisted(() => ({
  documentUri: 'file:///Documents/',
  directories: new Set<string>(),
  files: new Map<string, string>(),
  createCalls: [] as Array<{
    uri: string;
    options?: { intermediates?: boolean; idempotent?: boolean };
  }>,
  copyCalls: [] as Array<{ from: string; to: string }>,
  deleteCalls: [] as string[],
  throwOnCreate: false,
  throwOnDelete: false,
  mappedCloudIds: new Map<string, string | null>(),
}));

function joinUri(...parts: Array<string | { uri: string }>): string {
  return parts
    .map((part) => (typeof part === 'string' ? part : part.uri))
    .reduce((acc, part) => {
      if (!acc) return part;
      const left = acc.replace(/\/+$/, '');
      const right = part.replace(/^\/+/, '');
      return `${left}/${right}`;
    }, '');
}

vi.mock('expo-file-system', () => {
  class MockDirectory {
    readonly uri: string;
    constructor(...uris: Array<string | { uri: string }>) {
      const joined = joinUri(...uris);
      this.uri = joined.endsWith('/') ? joined : `${joined}/`;
    }
    get exists() {
      return world.directories.has(this.uri);
    }
    create(options?: { intermediates?: boolean; idempotent?: boolean }) {
      world.createCalls.push({ uri: this.uri, options });
      if (world.throwOnCreate) throw new Error('CREATE_FAILED');
      if (world.directories.has(this.uri) && !options?.idempotent) {
        throw new Error('DIRECTORY_ALREADY_EXISTS');
      }
      world.directories.add(this.uri);
    }
  }

  class MockFile {
    readonly uri: string;
    constructor(...uris: Array<string | { uri: string }>) {
      this.uri = joinUri(...uris);
    }
    get exists() {
      return world.files.has(this.uri);
    }
    async text() {
      const content = world.files.get(this.uri);
      if (content === undefined) throw new Error('FILE_NOT_FOUND');
      return content;
    }
    write(content: string) {
      world.files.set(this.uri, content);
    }
    async copy(destination: { uri: string }) {
      const content = world.files.get(this.uri);
      if (content === undefined) throw new Error('SOURCE_NOT_FOUND');
      world.copyCalls.push({ from: this.uri, to: destination.uri });
      world.files.set(destination.uri, content);
    }
    delete() {
      world.deleteCalls.push(this.uri);
      if (world.throwOnDelete) throw new Error('DELETE_FAILED');
      if (!world.files.has(this.uri)) throw new Error('FILE_NOT_FOUND');
      world.files.delete(this.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      get document() {
        return new MockDirectory(world.documentUri);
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

vi.mock('@/local/repository', () => ({
  getMappedCloudId: vi.fn(async (_userId: string, _entity: string, localId: string) => {
    return world.mappedCloudIds.get(localId) ?? null;
  }),
  subscribeLocalData: vi.fn(() => () => undefined),
}));

async function loadModule() {
  vi.resetModules();
  return await import('../../apps/mobile/lib/transactionAttachments');
}

describe('mobile transaction attachments filesystem queue', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    world.documentUri = 'file:///Documents/';
    world.directories.clear();
    world.files.clear();
    world.createCalls.length = 0;
    world.copyCalls.length = 0;
    world.deleteCalls.length = 0;
    world.throwOnCreate = false;
    world.throwOnDelete = false;
    world.mappedCloudIds.clear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('returns an empty queue when queue.json does not exist', async () => {
    const mod = await loadModule();
    const pending = await mod.pendingAttachments('user-1', ['tx-local-1']);
    expect(pending).toEqual([]);
  });

  it('falls back to an empty queue when queue.json contains invalid JSON', async () => {
    world.files.set('file:///Documents/pending-attachments/queue.json', '{not-valid-json');
    const mod = await loadModule();
    const pending = await mod.pendingAttachments('user-1', ['tx-local-1']);
    expect(pending).toEqual([]);
  });

  it('reads existing queued entries from pending-attachments/queue.json lazily from Paths.document', async () => {
    const mod = await loadModule();
    // Change Paths.document after module import to verify lazy resolution.
    world.documentUri = 'file:///UpgradedDocuments/';
    const existingUri = 'file:///UpgradedDocuments/pending-attachments/att-existing';
    world.files.set(
      'file:///UpgradedDocuments/pending-attachments/queue.json',
      JSON.stringify([
        {
          key: 'att-existing',
          name: 'receipt.jpg',
          mimeType: 'image/jpeg',
          size: 1024,
          uri: existingUri,
          userId: 'user-1',
          localId: 'tx-local-1',
          createdAt: Date.now(),
        },
      ]),
    );

    const pending = await mod.pendingAttachments('user-1', ['tx-local-1']);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.uri).toBe(existingUri);
  });

  it('creates pending-attachments idempotently, copies files, and persists queue.json', async () => {
    world.files.set('file:///cache/picked-receipt.jpg', 'image-bytes');
    const client = { mutation: vi.fn() } as unknown as ConvexReactClient;
    const mod = await loadModule();

    await mod.queueAttachments(client, 'user-1', { localId: 'tx-local-1' }, [
      {
        key: 'att-1',
        name: 'receipt.jpg',
        mimeType: 'image/jpeg',
        size: 11,
        uri: 'file:///cache/picked-receipt.jpg',
      },
    ]);

    const expectedDest = 'file:///Documents/pending-attachments/att-1';
    expect(world.createCalls).toContainEqual({
      uri: 'file:///Documents/pending-attachments/',
      options: { intermediates: true, idempotent: true },
    });
    expect(world.copyCalls).toEqual([
      { from: 'file:///cache/picked-receipt.jpg', to: expectedDest },
    ]);
    expect(world.files.get(expectedDest)).toBe('image-bytes');

    const persisted = JSON.parse(
      world.files.get('file:///Documents/pending-attachments/queue.json') ?? '[]',
    ) as Array<{ key: string; uri: string; userId: string; localId?: string }>;
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      key: 'att-1',
      uri: expectedDest,
      userId: 'user-1',
      localId: 'tx-local-1',
    });

    const pending = await mod.pendingAttachments('user-1', ['tx-local-1']);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.uri).toBe(expectedDest);
  });

  it('tolerates synchronous errors from Directory.create during queueAttachments and save', async () => {
    world.throwOnCreate = true;
    world.files.set('file:///cache/receipt.pdf', 'pdf-bytes');
    const client = { mutation: vi.fn() } as unknown as ConvexReactClient;
    const mod = await loadModule();

    await expect(
      mod.queueAttachments(client, 'user-1', { localId: 'tx-local-2' }, [
        {
          key: 'att-2',
          name: 'receipt.pdf',
          mimeType: 'application/pdf',
          size: 9,
          uri: 'file:///cache/receipt.pdf',
        },
      ]),
    ).resolves.toBeUndefined();

    expect(world.files.get('file:///Documents/pending-attachments/att-2')).toBe('pdf-bytes');
    expect(world.files.has('file:///Documents/pending-attachments/queue.json')).toBe(true);
  });

  it('deletes the local file when it exists after upload and stays idempotent when already missing', async () => {
    const existingUri = 'file:///Documents/pending-attachments/att-exists';
    const missingUri = 'file:///Documents/pending-attachments/att-missing';
    world.files.set(existingUri, 'existing-content');
    world.files.set(
      'file:///Documents/pending-attachments/queue.json',
      JSON.stringify([
        {
          key: 'att-exists',
          name: 'one.jpg',
          mimeType: 'image/jpeg',
          size: 16,
          uri: existingUri,
          userId: 'user-1',
          cloudId: 'tx-cloud-1',
          createdAt: Date.now(),
        },
        {
          key: 'att-missing',
          name: 'two.jpg',
          mimeType: 'image/jpeg',
          size: 16,
          uri: missingUri,
          userId: 'user-1',
          cloudId: 'tx-cloud-2',
          // Already expired so flushOnce drops it directly without fetching.
          createdAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
        },
      ]),
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === existingUri) {
        return { blob: async () => new Blob([world.files.get(existingUri) ?? '']) } as Response;
      }
      return {
        ok: true,
        json: async () => ({ storageId: 'storage-123' }),
      } as Response;
    }) as typeof fetch;

    const mutation = vi
      .fn()
      .mockResolvedValueOnce({ uploadUrl: 'https://upload.example/put' })
      .mockResolvedValueOnce(undefined);
    const client = { mutation } as unknown as ConvexReactClient;

    const mod = await loadModule();
    await mod.flushAttachments(client, 'user-1');

    expect(world.deleteCalls).toEqual([existingUri]);
    expect(world.files.has(existingUri)).toBe(false);
    expect(await mod.pendingAttachments('user-1', ['tx-cloud-1', 'tx-cloud-2'])).toEqual([]);
  });

  it('swallows synchronous File.delete errors when dropping an entry', async () => {
    const uri = 'file:///Documents/pending-attachments/att-locked';
    world.files.set(uri, 'locked-content');
    world.throwOnDelete = true;
    world.files.set(
      'file:///Documents/pending-attachments/queue.json',
      JSON.stringify([
        {
          key: 'att-locked',
          name: 'locked.jpg',
          mimeType: 'image/jpeg',
          size: 14,
          uri,
          userId: 'user-1',
          cloudId: 'tx-cloud-3',
          createdAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
        },
      ]),
    );

    const client = { mutation: vi.fn() } as unknown as ConvexReactClient;
    const mod = await loadModule();

    await expect(mod.flushAttachments(client, 'user-1')).resolves.toBeUndefined();
    expect(world.deleteCalls).toEqual([uri]);
    expect(await mod.pendingAttachments('user-1', ['tx-cloud-3'])).toEqual([]);
  });
});
