import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ATTACHMENT_MAX_BYTES,
  MAX_AGE_MS,
  PERMANENT,
  STORAGE_TTL_MS,
  createAttachmentQueue,
  guessAttachmentMime,
  validatePickedAttachments,
  type AttachmentQueueAdapter,
  type AttachmentQueueEntry,
  type BasePickedAttachment,
} from '../../packages/ui/src/finance/transactionAttachmentQueue';
import {
  MAX_PICKED_ATTACHMENTS,
  fileLabel,
  isCloudAttachmentId,
  useTransactionAttachments,
  useTransactionFiles,
  type UseTransactionAttachmentsOptions,
} from '../../packages/ui/src/finance/useTransactionAttachmentState';

/** Minimal synchronous hook harness for testing React hooks in Vitest's node environment. */
function mountHook<T>(renderCallback: () => T) {
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const effectDeps: (readonly unknown[] | undefined)[] = [];
  const cleanups: ((() => void) | void)[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effectIndex = 0;
  let latest!: T;

  const useStateSpy = vi.spyOn(React, 'useState').mockImplementation((initial?: unknown) => {
    const index = stateIndex++;
    if (!(index in states)) {
      states[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      states[index] =
        typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[index]) : next;
    };
    return [states[index], setState] as [unknown, React.Dispatch<React.SetStateAction<unknown>>];
  });
  const useRefSpy = vi.spyOn(React, 'useRef').mockImplementation((initial?: unknown) => {
    const index = refIndex++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index] as React.RefObject<unknown>;
  });
  const useCallbackSpy = vi
    .spyOn(React, 'useCallback')
    .mockImplementation(((fn: unknown) => fn) as typeof React.useCallback);
  const useEffectSpy = vi
    .spyOn(React, 'useEffect')
    .mockImplementation((effect: React.EffectCallback, deps?: React.DependencyList) => {
      const index = effectIndex++;
      const prev = effectDeps[index];
      const changed =
        !prev ||
        !deps ||
        prev.length !== deps.length ||
        deps.some((dep, i) => !Object.is(dep, prev[i]));
      if (changed) {
        cleanups[index]?.();
        effectDeps[index] = deps ? [...deps] : undefined;
        cleanups[index] = effect();
      }
    });

  const render = () => {
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    latest = renderCallback();
    return latest;
  };
  render();

  return {
    get current() {
      return latest;
    },
    rerender: render,
    unmount() {
      cleanups.forEach((cleanup) => cleanup?.());
      useStateSpy.mockRestore();
      useRefSpy.mockRestore();
      useCallbackSpy.mockRestore();
      useEffectSpy.mockRestore();
    },
  };
}

type TestFile = BasePickedAttachment & { uri: string };

function createMemoryQueueHarness(initialNow = 1_700_000_000_000) {
  let currentTime = initialNow;
  const store = new Map<string, AttachmentQueueEntry<TestFile>>();
  const localListeners = new Map<string, () => void>();
  let reconnectListener: (() => void) | null = null;
  const mappedCloudIds = new Map<string, string>();
  const generateUploadUrl = vi.fn(async () => ({ uploadUrl: 'https://upload.test/slot' }));
  const attachFile = vi.fn<AttachmentQueueAdapter<{ id: string }, TestFile>['attachFile']>(
    async () => ({ ok: true }),
  );
  const fetchImpl = vi.fn(
    async () =>
      new Response(JSON.stringify({ storageId: 'storage-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );

  const queue = createAttachmentQueue<{ id: string }, TestFile>({
    loadEntries: async () => [...store.values()],
    saveEntry: async (entry) => {
      store.set(entry.key, entry);
    },
    dropEntry: async (entry) => {
      store.delete(entry.key);
    },
    getMappedCloudId: async (_userId, localId) => mappedCloudIds.get(localId) ?? null,
    generateUploadUrl,
    readUploadBody: (entry) => `bytes:${entry.uri}`,
    attachFile,
    subscribeLocalData: (userId, onChange) => {
      localListeners.set(userId, onChange);
      return () => {
        localListeners.delete(userId);
      };
    },
    subscribeReconnect: (onReconnect) => {
      reconnectListener = onReconnect;
      return () => {
        reconnectListener = null;
      };
    },
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => currentTime,
  });

  return {
    queue,
    store,
    mappedCloudIds,
    generateUploadUrl,
    attachFile,
    fetchImpl,
    setNow(value: number) {
      currentTime = value;
    },
    triggerLocalChange(userId: string) {
      localListeners.get(userId)?.();
    },
    triggerReconnect() {
      reconnectListener?.();
    },
    hasLocalListener(userId: string) {
      return localListeners.has(userId);
    },
    hasReconnectListener() {
      return reconnectListener !== null;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('transactionAttachmentQueue', () => {
  it('infers MIME types consistently across extensions and declared types', () => {
    expect(guessAttachmentMime('receipt.pdf')).toBe('application/pdf');
    expect(guessAttachmentMime('scan.PNG')).toBe('image/png');
    expect(guessAttachmentMime('photo.webp')).toBe('image/webp');
    expect(guessAttachmentMime('iphone.HEIC')).toBe('image/heic');
    expect(guessAttachmentMime('anim.gif')).toBe('image/gif');
    expect(guessAttachmentMime('unknown.bin')).toBe('image/jpeg');
    expect(guessAttachmentMime('photo.jpg', 'IMAGE/JPG')).toBe('image/jpeg');
    expect(guessAttachmentMime('doc.bin', 'application/pdf')).toBe('application/pdf');
  });

  it('validates picked attachment MIME types and size limits', () => {
    const valid = [
      { key: '1', name: 'a.pdf', mimeType: 'application/pdf', size: 1024 },
      { key: '2', name: 'b.heic', mimeType: 'image/heic', size: ATTACHMENT_MAX_BYTES },
    ];
    expect(validatePickedAttachments(valid)).toEqual(valid);

    expect(() =>
      validatePickedAttachments([
        { key: '3', name: 'notes.txt', mimeType: 'text/plain', size: 100 },
      ]),
    ).toThrow('Only photos and PDFs can be attached.');

    expect(() =>
      validatePickedAttachments([
        { key: '4', name: 'huge.png', mimeType: 'image/png', size: ATTACHMENT_MAX_BYTES + 1 },
      ]),
    ).toThrow('Files must be 10 MB or smaller.');
  });

  it('uploads, attaches, and drops entries once a localId maps to a cloudId', async () => {
    const harness = createMemoryQueueHarness();
    const client = { id: 'convex' };
    await harness.queue.queueAttachments(client, 'u1', { localId: 'local-tx-1' }, [
      { key: 'att-1', name: 'bill.png', mimeType: 'image/png', size: 500, uri: 'file:///bill.png' },
    ]);

    // Not yet mapped to a cloud ID, so initial flush leaves it pending
    await harness.queue.flushAttachments(client, 'u1');
    expect(await harness.queue.pendingAttachments('u1', ['local-tx-1'])).toHaveLength(1);
    expect(harness.attachFile).not.toHaveBeenCalled();

    harness.mappedCloudIds.set('local-tx-1', 'cloud-tx-1');
    await harness.queue.flushAttachments(client, 'u1');

    expect(harness.generateUploadUrl).toHaveBeenCalledTimes(1);
    expect(harness.fetchImpl).toHaveBeenCalledTimes(1);
    expect(harness.attachFile).toHaveBeenCalledWith(client, {
      transactionId: 'cloud-tx-1',
      storageId: 'storage-1',
      mimeType: 'image/png',
      size: 500,
    });
    expect(harness.store.size).toBe(0);
    harness.queue.stopAttachmentSync('u1');
  });

  it('evicts expired entries past MAX_AGE_MS and re-uploads stale storageIds past STORAGE_TTL_MS', async () => {
    const t0 = 1_700_000_000_000;
    const harness = createMemoryQueueHarness(t0);
    const client = { id: 'convex' };

    harness.store.set('expired', {
      key: 'expired',
      name: 'old.jpg',
      mimeType: 'image/jpeg',
      size: 100,
      uri: 'file:///old.jpg',
      userId: 'u1',
      cloudId: 'cloud-1',
      createdAt: t0 - MAX_AGE_MS - 1,
    });
    harness.store.set('stale-storage', {
      key: 'stale-storage',
      name: 'fresh.jpg',
      mimeType: 'image/jpeg',
      size: 200,
      uri: 'file:///fresh.jpg',
      userId: 'u1',
      cloudId: 'cloud-2',
      storageId: 'old-storage',
      uploadedAt: t0 - STORAGE_TTL_MS - 1,
      createdAt: t0 - 1000,
    });

    await harness.queue.flushOnce(client, 'u1');

    expect(harness.store.has('expired')).toBe(false);
    expect(harness.generateUploadUrl).toHaveBeenCalledTimes(1);
    expect(harness.attachFile).toHaveBeenCalledTimes(1);
    expect(harness.attachFile).toHaveBeenCalledWith(client, {
      transactionId: 'cloud-2',
      storageId: 'storage-1',
      mimeType: 'image/jpeg',
      size: 200,
    });
    expect(harness.store.size).toBe(0);
  });

  it('handles UPLOAD_NOT_FOUND retries, permanent error eviction, and transient retention', async () => {
    const t0 = 1_700_000_000_000;
    const harness = createMemoryQueueHarness(t0);
    const client = { id: 'convex' };

    harness.store.set('missing-upload', {
      key: 'missing-upload',
      name: 'a.png',
      mimeType: 'image/png',
      size: 10,
      uri: 'file:///a.png',
      userId: 'u1',
      cloudId: 'c1',
      storageId: 'gone-storage',
      uploadedAt: t0,
      createdAt: t0,
    });
    harness.store.set('perm-error', {
      key: 'perm-error',
      name: 'b.png',
      mimeType: 'image/png',
      size: 10,
      uri: 'file:///b.png',
      userId: 'u1',
      cloudId: 'c2',
      storageId: 'ok-storage',
      uploadedAt: t0,
      createdAt: t0,
    });
    harness.store.set('transient-error', {
      key: 'transient-error',
      name: 'c.png',
      mimeType: 'image/png',
      size: 10,
      uri: 'file:///c.png',
      userId: 'u1',
      cloudId: 'c3',
      storageId: 'ok-storage-2',
      uploadedAt: t0,
      createdAt: t0,
    });

    harness.attachFile.mockImplementation(async (_client, args) => {
      if (args.transactionId === 'c1') throw new Error('UPLOAD_NOT_FOUND');
      if (args.transactionId === 'c2') throw new Error(PERMANENT[0]);
      throw new Error('NETWORK_TIMEOUT');
    });

    await harness.queue.flushOnce(client, 'u1');

    // UPLOAD_NOT_FOUND clears storageId so next flush re-uploads
    expect(harness.store.get('missing-upload')?.storageId).toBeUndefined();
    // Permanent error evicts entry
    expect(harness.store.has('perm-error')).toBe(false);
    // Transient error keeps entry intact
    expect(harness.store.get('transient-error')?.storageId).toBe('ok-storage-2');
  });

  it('catches background flush errors safely and flushes on local change, reconnect, and interval', async () => {
    vi.useFakeTimers();
    const loadEntries = vi.fn(async () => {
      throw new Error('IDB_BLOCKED');
    });
    const localListeners = new Map<string, () => void>();
    const reconnect = { listener: null as (() => void) | null };
    const queue = createAttachmentQueue<{ id: string }, TestFile>({
      loadEntries,
      saveEntry: async () => undefined,
      dropEntry: async () => undefined,
      getMappedCloudId: async () => null,
      generateUploadUrl: async () => ({ uploadUrl: '' }),
      readUploadBody: () => '',
      attachFile: async () => undefined,
      subscribeLocalData: (userId, onChange) => {
        localListeners.set(userId, onChange);
        return () => localListeners.delete(userId);
      },
      subscribeReconnect: (onReconnect) => {
        reconnect.listener = onReconnect;
        return () => {
          reconnect.listener = null;
        };
      },
    });

    // flushAttachments must resolve cleanly even if loadEntries throws
    await expect(queue.flushAttachments({ id: 'c' }, 'u1')).resolves.toBeUndefined();

    queue.startAttachmentSync({ id: 'c' }, 'u1');
    await vi.advanceTimersByTimeAsync(0);
    const afterStart = loadEntries.mock.calls.length;

    localListeners.get('u1')?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(loadEntries.mock.calls.length).toBeGreaterThan(afterStart);

    const afterLocal = loadEntries.mock.calls.length;
    reconnect.listener?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(loadEntries.mock.calls.length).toBeGreaterThan(afterLocal);

    const afterReconnect = loadEntries.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(loadEntries.mock.calls.length).toBeGreaterThan(afterReconnect);

    queue.stopAttachmentSync('u1');
    expect(localListeners.has('u1')).toBe(false);
    expect(reconnect.listener).toBeNull();
  });
});

describe('useTransactionFiles and useTransactionAttachments', () => {
  it('merges linked and queued items, exposes canRemove, and revokes preview URLs on unmount', async () => {
    expect(fileLabel('application/pdf')).toBe('PDF');
    expect(fileLabel('image/png')).toBe('Photo');
    expect(isCloudAttachmentId('k17abc123456789012345')).toBe(true);
    expect(isCloudAttachmentId('local-12345678901234567890')).toBe(false);

    const created: string[] = [];
    const revoked: string[] = [];
    const loadPending = vi.fn(async () => [
      { key: 'q-1', name: 'bill.pdf', mimeType: 'application/pdf', size: 100 },
    ]);

    const hook = mountHook(() =>
      useTransactionFiles({
        userId: 'u1',
        ids: ['local-1', 'k17abc123456789012345'],
        linked: [
          { id: 'r1', mimeType: 'image/jpeg', url: 'https://cdn/r1.jpg', canRemove: true },
          { id: 'r2', mimeType: 'application/pdf', url: 'https://cdn/r2.pdf', canRemove: false },
        ],
        loadPending,
        createPreviewUrl: (file) => {
          const url = `blob:${file.key}`;
          created.push(url);
          return url;
        },
        revokePreviewUrl: (url) => revoked.push(url),
        includeQueuedUrl: true,
      }),
    );

    await Promise.resolve();
    hook.rerender();

    expect(hook.current.cloudId).toBe('k17abc123456789012345');
    expect(hook.current.canRemove).toBe(false);
    expect(hook.current.items).toEqual([
      {
        key: 'cloud:r1',
        name: 'Photo',
        mimeType: 'image/jpeg',
        url: 'https://cdn/r1.jpg',
        previewUrl: 'https://cdn/r1.jpg',
      },
      {
        key: 'cloud:r2',
        name: 'PDF',
        mimeType: 'application/pdf',
        url: 'https://cdn/r2.pdf',
        previewUrl: 'https://cdn/r2.pdf',
      },
      {
        key: 'q-1',
        name: 'bill.pdf',
        mimeType: 'application/pdf',
        previewUrl: 'blob:q-1',
        url: 'blob:q-1',
        pending: true,
      },
    ]);

    hook.unmount();
    expect(created).toEqual(['blob:q-1']);
    expect(revoked).toEqual(['blob:q-1']);
  });

  it('enforces the 10-file cap, dispatches cloud removals, and commits picked files', async () => {
    const startSync = vi.fn();
    const removeCloud = vi.fn(async () => undefined);
    const queue = vi.fn<UseTransactionAttachmentsOptions<BasePickedAttachment>['queue']>(
      async () => undefined,
    );
    const onError = vi.fn();
    const revoked: string[] = [];

    const batch: BasePickedAttachment[] = Array.from({ length: 12 }, (_, index) => ({
      key: `k-${index}`,
      name: `file-${index}.jpg`,
      mimeType: 'image/jpeg',
      size: 100,
    }));

    const hook = mountHook(() =>
      useTransactionAttachments<BasePickedAttachment, void>({
        userId: 'u1',
        existingItems: [],
        startSync,
        pick: async () => batch,
        removeCloud,
        queue,
        openAttachment: () => undefined,
        onError,
        createPreviewUrl: (file) => `blob:${file.key}`,
        revokePreviewUrl: (url) => revoked.push(url),
        includePickedUrl: true,
      }),
    );

    expect(startSync).toHaveBeenCalledWith('u1');

    hook.current.onAttach?.();
    await Promise.resolve();
    hook.rerender();

    expect(hook.current.attachments).toHaveLength(MAX_PICKED_ATTACHMENTS);
    // The 2 overflow items beyond 10 had their preview URLs revoked
    expect(revoked).toEqual(['blob:k-10', 'blob:k-11']);

    // Cloud removal dispatches to removeCloud
    hook.current.onRemove('cloud:receipt-99');
    expect(removeCloud).toHaveBeenCalledWith('receipt-99');

    // Local removal revokes its preview URL and drops it from picked
    hook.current.onRemove('k-0');
    hook.rerender();
    expect(hook.current.attachments).toHaveLength(9);
    expect(revoked).toContain('blob:k-0');

    // Commit queues remaining 9 files and clears picked
    await hook.current.commit({ localId: 'tx-1' });
    hook.rerender();
    expect(queue).toHaveBeenCalledTimes(1);
    expect(queue.mock.calls[0]![1]).toEqual({ localId: 'tx-1' });
    expect(queue.mock.calls[0]![2]).toHaveLength(9);
    expect(hook.current.attachments).toHaveLength(0);
    expect(onError).not.toHaveBeenCalled();

    hook.unmount();
  });
});
