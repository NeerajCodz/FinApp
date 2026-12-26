import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getFunctionName } from 'convex/server';
import { describe, expect, it, vi } from 'vitest';
import { revisionCursor } from '@finapp/ui/finance/sync-cursor';
import { openWebDatabase, transactionComplete } from '../../apps/web/lib/offline/database';
import * as repository from '../../apps/web/lib/offline/repository';
import { signOutAndClearLocalData } from '../../apps/web/lib/offline/signOut';

const { useConvex, useConvexAuth, useConvexConnectionState, useQuery } = vi.hoisted(() => ({
  useConvex: vi.fn(),
  useConvexAuth: vi.fn(),
  useConvexConnectionState: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock('convex/react', () => ({
  useConvex,
  useConvexAuth,
  useConvexConnectionState,
  useQuery,
}));

import {
  BrowserSyncProvider,
  type BrowserSyncContextValue,
  useBrowserSync,
} from '../../apps/web/lib/offline/BrowserSyncProvider';

describe('BrowserSyncProvider sign-out coordination', () => {
  it('waits for an in-flight transaction range fetch before clearing local data', async () => {
    const { promise: response, resolve } = Promise.withResolvers<{
      page: never[];
      related: {
        accounts: never[];
        categories: never[];
        groups: never[];
        payers: never[];
        participants: never[];
        tags: never[];
        receipts: never[];
      };
      isDone: true;
      continueCursor: null;
    }>();
    const query = vi.fn(() => response);
    useConvex.mockReturnValue({ query });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: 'user-a' }).mockReturnValueOnce(undefined);

    let sync:
      | {
          stopSyncBeforeSignOut: () => Promise<void>;
          fetchTransactionRange: (startAt: number, endAt: number) => Promise<void>;
        }
      | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }

    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
      expect(sync).toBeDefined();

      const rangeFetch = sync!.fetchTransactionRange(10, 20);
      await vi.waitFor(() => {
        expect(query).toHaveBeenCalledOnce();
      });

      const events: string[] = [];
      const operation = signOutAndClearLocalData(
        'user-a',
        async () => {
          events.push('stop');
          await sync!.stopSyncBeforeSignOut();
        },
        async () => {
          events.push('clear');
        },
        async () => {
          events.push('signOut');
        },
      );

      expect(events).toEqual(['stop']);
      resolve({
        page: [],
        related: {
          accounts: [],
          categories: [],
          groups: [],
          payers: [],
          participants: [],
          tags: [],
          receipts: [],
        },
        isDone: true,
        continueCursor: null,
      });
      await Promise.all([rangeFetch, operation]);
      expect(events).toEqual(['stop', 'clear', 'signOut']);
    } finally {
      useStateSpy.mockRestore();
    }
  });
});

const accountPage = (
  latestRevision: bigint,
  page: readonly repository.LocalRecord[] = [],
  continueCursor = '',
  related: readonly repository.LocalRecord[] = [],
) => ({
  section: 'accounts',
  page,
  latestRevision,
  related,
  isDone: !continueCursor,
  continueCursor,
});

async function settleOperation(
  userId: string,
  operation: string,
  revision: string,
  updatedAt: number,
) {
  await repository.commitLocalWrite(
    userId,
    'notification',
    operation,
    { id: operation },
    {},
    {
      clientMutationId: operation,
    },
  );
  const entry = (await repository.listActiveOutbox(userId)).find(
    (item) => item.operation === operation,
  );
  await repository.markOperationSynced(userId, entry!.localId, {
    serverId: operation,
    revision,
    updatedAt,
  });
}

describe('BrowserSyncProvider incremental pulls', () => {
  const userId = 'user-pull';
  const emptyRelated = {
    accounts: [],
    categories: [],
    groups: [],
    payers: [],
    participants: [],
    tags: [],
    receipts: [],
  };
  const accountChange = (revision: bigint, name: string) => ({
    entityType: 'accounts',
    documentId: 'account-1',
    revision,
    updatedAt: Number(revision),
    document: { _id: 'account-1', name, updatedAt: Number(revision) },
  });

  /** Renders the provider online for `userId` and hands back its sync context. */
  function renderOnline(
    query: (name: string, args: Record<string, unknown>) => unknown,
    startupRevision?: bigint,
  ) {
    useConvex.mockReturnValue({
      query: vi.fn((reference: never, args: Record<string, unknown>) =>
        Promise.resolve(query(getFunctionName(reference), args)),
      ),
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery
      .mockReturnValueOnce({ _id: userId })
      .mockReturnValueOnce(
        startupRevision === undefined ? undefined : { latestRevision: startupRevision },
      );
    let sync: BrowserSyncContextValue | undefined;
    let startup: React.EffectCallback | undefined;
    const effectSpy =
      startupRevision !== undefined
        ? vi.spyOn(React, 'useEffect').mockImplementation((effect, deps) => {
            if (deps?.[1] === startupRevision.toString() && deps[2] === userId) startup = effect;
          })
        : undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
      effectSpy?.mockRestore();
    }
    if (startupRevision !== undefined) {
      expect(startup).toBeDefined();
      startup!();
    }
    return sync!;
  }

  it('keeps pulling changes made elsewhere after it has caught up', async () => {
    await repository.markBootstrapCompleted(userId);
    await repository.applyCloudChanges(userId, [], revisionCursor(3n));
    await repository.publishAccountSnapshot(userId, 3n, []);
    const pulls: unknown[] = [];
    let remote = [accountChange(4n, 'Archived on the web')];
    const sync = renderOnline((name, args) => {
      const current = remote.at(-1)!;
      if (name === 'sync/queries:bootstrapSection')
        return accountPage(current.revision, [current.document]);
      if (name !== 'sync/queries:changes') throw new Error(`UNEXPECTED_QUERY:${name}`);
      pulls.push(args.afterRevision);
      const after = args.afterRevision as bigint;
      const page = remote.filter((change) => change.revision > after);
      return {
        page,
        isDone: true,
        continueCursor: '_end_cursor',
        latestRevision: current.revision,
      };
    });

    await sync.retryNow();
    expect(pulls).toEqual([3n, 4n]);
    expect(await repository.getSyncCursor(userId)).toBe('revision:4');
    expect(await repository.getLocalRecord(userId, 'account', 'account-1')).toMatchObject({
      name: 'Archived on the web',
    });

    // A later change made elsewhere is still seen: the pull resumes after revision 4.
    remote = [...remote, accountChange(5n, 'Renamed again')];
    await sync.retryNow();
    expect(pulls).toEqual([3n, 4n, 4n, 5n]);
    expect(await repository.getSyncCursor(userId)).toBe('revision:5');
    expect(await repository.getLocalRecord(userId, 'account', 'account-1')).toMatchObject({
      name: 'Renamed again',
    });
  });

  it('re-reads the snapshot once when an older version left a Convex cursor behind', async () => {
    await repository.markBootstrapCompleted(userId);
    await repository.upsertCloudPage(userId, 'account', [
      { _id: 'account-1', name: 'Stale', updatedAt: 1 },
    ]);
    await repository.applyCloudChanges(userId, [], '_legacy_end_cursor');
    const calls: string[] = [];
    const sync = renderOnline((name, args) => {
      calls.push(
        name === 'sync/queries:changes'
          ? `changes:${String(args.afterRevision ?? 'head')}`
          : name === 'sync/queries:bootstrapSection'
            ? `section:${String(args.section)}`
            : name,
      );
      switch (name) {
        case 'sync/queries:changes':
          return {
            page:
              args.afterRevision === 7n ? [accountChange(8n, 'Changed after the snapshot')] : [],
            isDone: true,
            continueCursor: '_end_cursor',
            latestRevision: args.afterRevision === undefined ? 7n : 8n,
          };
        case 'sync/queries:bootstrapIdentity':
          return { profile: { _id: userId }, settings: null };
        case 'sync/queries:bootstrapSection':
          if (args.section === 'accounts') {
            return accountPage(8n, [
              { _id: 'account-1', name: 'Changed after the snapshot', archivedAt: 5, updatedAt: 8 },
            ]);
          }
          return {
            section: args.section,
            page: [],
            related:
              args.section === 'groupMemberships'
                ? { groups: [], members: [], invites: [], expenses: [], settlements: [] }
                : [],
            isDone: true,
            continueCursor: '',
          };
        case 'sync/queries:bootstrapTransactions':
          return { page: [], related: emptyRelated, isDone: true, continueCursor: '' };
        default:
          throw new Error(`UNEXPECTED_QUERY:${name}`);
      }
    });

    await sync.retryNow();
    // The head revision is read before the snapshot, then pulls continue from it.
    expect(calls[0]).toBe('changes:head');
    expect(calls).toContain('section:accounts');
    expect(calls).toContain('sync/queries:bootstrapTransactions');
    expect(calls.slice(-3)).toEqual(['changes:7', 'changes:8', 'section:accounts']);
    expect(await repository.getSyncCursor(userId)).toBe('revision:8');
    expect(await repository.getLocalRecord(userId, 'account', 'account-1')).toMatchObject({
      name: 'Changed after the snapshot',
    });

    // Manual sync can re-read the accounts, but never re-runs the legacy full bootstrap.
    calls.length = 0;
    await sync.retryNow();
    expect(calls).toEqual(['changes:8', 'changes:8', 'section:accounts']);
  });

  it('repairs a version-3 account snapshot, preserving local edits and retrying failed pages', async () => {
    const db = await openWebDatabase();
    const transaction = db.transaction('syncState', 'readwrite');
    const done = transactionComplete(transaction);
    transaction.objectStore('syncState').put({
      userId,
      cursor: revisionCursor(3n),
      revision: '3',
      bootstrapComplete: true,
      accountSnapshotVersion: 3,
    });
    await done;
    await repository.upsertCloudPage(userId, 'account', [
      { _id: 'account-1', ownerId: userId, name: 'Corrupted' },
      { _id: 'account-2', ownerId: userId, name: 'Pending' },
    ]);
    await repository.commitLocalWrite(
      userId,
      'account',
      'account.update',
      { id: 'account-2', name: 'Local edit', includeInNetWorth: false },
      {},
      { recordId: 'account-2', clientMutationId: 'pending-account' },
    );
    let failSecondPage = true;
    const accountCalls: unknown[] = [];
    const sync = renderOnline((name, args) => {
      if (name === 'sync/queries:changes')
        return { page: [], isDone: true, continueCursor: '', latestRevision: 3n };
      if (name !== 'sync/queries:bootstrapSection' || args.section !== 'accounts')
        throw new Error(`UNEXPECTED_QUERY:${name}`);
      const pagination = args.paginationOpts;
      if (!pagination || typeof pagination !== 'object' || !('cursor' in pagination))
        throw new Error('INVALID_PAGINATION');
      const cursor = pagination.cursor;
      accountCalls.push(cursor);
      if (cursor && failSecondPage) throw new Error('NETWORK_ERROR');
      return {
        section: 'accounts',
        latestRevision: 3n,
        page: cursor
          ? [
              {
                _id: 'account-2',
                ownerId: userId,
                name: 'Cloud edit',
                updatedAt: Date.now() + 60_000,
              },
            ]
          : [
              {
                _id: 'account-1',
                ownerId: userId,
                name: 'Restored',
                includeInNetWorth: false,
                balanceMinor: 125n,
                updatedAt: 1,
              },
            ],
        related: [],
        isDone: !!cursor,
        continueCursor: cursor ? '' : 'next',
      };
    }, 3n);

    await vi.waitFor(() => expect(accountCalls).toEqual([null, 'next']));
    await sync.stopSyncBeforeSignOut();
    expect(await repository.needsAccountSnapshotRefresh(userId)).toBe(true);
    expect(
      (await sync.read('account')).find((account) => account.id === 'account-1'),
    ).toMatchObject({
      name: 'Corrupted',
      balanceStatus: 'pending_sync',
    });
    failSecondPage = false;
    sync.resumeSyncAfterSignOutFailure();
    await vi.waitFor(async () =>
      expect(await repository.needsAccountSnapshotRefresh(userId)).toBe(false),
    );
    expect(accountCalls).toEqual([null, 'next', null, 'next']);
    expect(await repository.getLocalRecord(userId, 'account', 'account-1')).toMatchObject({
      name: 'Restored',
      includeInNetWorth: false,
      balanceMinor: 125n,
    });
    expect(await repository.getLocalRecord(userId, 'account', 'account-2')).toMatchObject({
      name: 'Local edit',
      includeInNetWorth: false,
    });
    expect(await repository.listOutbox(userId)).toContainEqual(
      expect.objectContaining({ clientMutationId: 'pending-account', status: 'conflict' }),
    );
    expect(await repository.readConflicts(userId)).toContainEqual(
      expect.objectContaining({
        recordId: 'account-2',
        cloudRecord: expect.objectContaining({ name: 'Cloud edit' }),
      }),
    );
    const conflict = (await repository.readConflicts(userId)).find(
      (item) => item.recordId === 'account-2',
    );
    expect(conflict).toBeDefined();
    await repository.resolveConflict(userId, conflict!.id, 'cloud');
    expect(
      (await sync.read('account')).find((account) => account.id === 'account-2'),
    ).toMatchObject({
      name: 'Cloud edit',
    });
    expect(await repository.needsAccountSnapshotRefresh(userId)).toBe(false);
  });

  it('keeps balances pending after a failed multi-page pull and repairs automatically on restart', async () => {
    const account = { _id: 'account-1', balanceMinor: 100n, balanceStatus: 'ready' };
    await repository.markBootstrapCompleted(userId);
    await repository.applyCloudChanges(userId, [], revisionCursor(3n));
    await repository.publishAccountSnapshot(userId, 3n, [account]);

    let failPage = true;
    let snapshotReads = 0;
    const pulls: unknown[] = [];
    const handler = (name: string, args: Record<string, unknown>) => {
      if (name === 'sync/queries:bootstrapSection') {
        snapshotReads++;
        return accountPage(5n, [{ ...account, balanceMinor: 160n }]);
      }
      if (name !== 'sync/queries:changes') throw new Error(`UNEXPECTED_QUERY:${name}`);
      pulls.push(args.afterRevision);
      if (args.afterRevision === 3n) {
        return {
          page: [
            {
              entityType: 'transactions',
              documentId: 'bulk-created',
              revision: 4n,
              updatedAt: 4,
              document: { amountMinor: 60n },
            },
          ],
          isDone: false,
          latestRevision: 5n,
        };
      }
      if (failPage) throw new Error('NETWORK_ERROR');
      return {
        page:
          args.afterRevision === 4n
            ? [{ entityType: 'accounts', documentId: 'account-1', revision: 5n, updatedAt: 5 }]
            : [],
        isDone: true,
        latestRevision: 5n,
      };
    };

    const first = renderOnline(handler, 5n);
    await vi.waitFor(() => expect(pulls).toEqual([3n, 4n]));
    await first.stopSyncBeforeSignOut();
    expect(snapshotReads).toBe(0);
    expect(await first.read('account')).toMatchObject([{ balanceStatus: 'pending_sync' }]);
    expect(await repository.getLocalSyncStatus(userId)).toMatchObject({
      accountBalancesPending: true,
    });

    failPage = false;
    const restarted = renderOnline(handler, 5n);
    await vi.waitFor(async () =>
      expect(await restarted.read('account')).toMatchObject([
        { balanceMinor: 160n, balanceStatus: 'ready' },
      ]),
    );
    await restarted.stopSyncBeforeSignOut();
    expect(pulls).toEqual([3n, 4n, 4n, 5n]);
    expect(snapshotReads).toBe(1);
    expect(await repository.getLocalSyncStatus(userId)).toMatchObject({
      accountBalancesPending: false,
    });
  });

  it('does not publish mixed-revision or unversioned pages and repairs on a no-change manual sync', async () => {
    await repository.markBootstrapCompleted(userId);
    await repository.applyCloudChanges(userId, [], revisionCursor(7n));
    const oldAccount = {
      _id: 'account-1',
      balanceMinor: 10n,
      balanceStatus: 'ready',
      updatedAt: 1,
    };
    const oldMember = { _id: 'removed-member', accountId: 'account-1', updatedAt: 1 };
    const newMember = { _id: 'added-member', accountId: 'account-1', updatedAt: 2 };
    await repository.publishAccountSnapshot(userId, 7n, [oldAccount], [oldMember]);

    let latestRevision = 7n;
    let oldBackend = false;
    const sync = renderOnline((name, args) => {
      if (name === 'sync/queries:changes') return { page: [], isDone: true, latestRevision };
      if (name !== 'sync/queries:bootstrapSection') throw new Error(`UNEXPECTED_QUERY:${name}`);
      const cursor = (args.paginationOpts as { cursor: string | null }).cursor;
      if (oldBackend) return { section: 'accounts', page: [], related: [], isDone: true };
      return cursor
        ? accountPage(8n, [
            {
              _id: 'account-2',
              balanceMinor: 20n,
              balanceStatus: 'pending_migration',
              updatedAt: 2,
            },
          ])
        : accountPage(latestRevision, [{ ...oldAccount, balanceMinor: 11n }], 'second', [
            newMember,
          ]);
    });
    await sync.retryNow();
    expect(await sync.read('account')).toMatchObject([
      { balanceMinor: 10n, balanceStatus: 'pending_sync' },
    ]);
    expect(await repository.getLocalRecord(userId, 'account', 'account-2')).toBeNull();
    expect(await sync.read('accountMember')).toMatchObject([oldMember]);

    oldBackend = true;
    await sync.retryNow();
    expect(await repository.getLocalSyncStatus(userId)).toMatchObject({
      accountBalancesPending: true,
    });

    oldBackend = false;
    latestRevision = 8n;
    await sync.retryNow();
    expect(await sync.read('account')).toMatchObject([
      { balanceMinor: 11n, balanceStatus: 'ready' },
      { balanceMinor: 20n, balanceStatus: 'pending_migration' },
    ]);
    expect(await sync.read('accountMember')).toMatchObject([newMember]);
    expect(await repository.getLocalSyncStatus(userId)).toMatchObject({
      accountBalancesPending: false,
    });
  });

  it('never replaces complete accounts with partial transaction bootstrap or range data', async () => {
    const complete = {
      _id: 'account-1',
      ownerId: userId,
      name: 'Private',
      includeInNetWorth: false,
      balanceMinor: 125n,
      openingBalanceMinor: 100n,
      updatedAt: 1,
    };
    const related = {
      ...emptyRelated,
      accounts: [
        { _id: 'account-1', ownerId: userId, name: 'Partial' },
        { _id: 'foreign-account', ownerId: 'another-user', name: 'Foreign' },
      ],
    };
    const sync = renderOnline((name, args) => {
      switch (name) {
        case 'sync/queries:changes':
          return { page: [], isDone: true, continueCursor: '', latestRevision: 0n };
        case 'sync/queries:bootstrapIdentity':
          return { profile: { _id: userId }, settings: null };
        case 'sync/queries:bootstrapSection':
          if (args.section === 'accounts') return accountPage(0n, [complete]);
          return {
            section: args.section,
            page: [],
            related:
              args.section === 'groupMemberships'
                ? { groups: [], members: [], invites: [], expenses: [], settlements: [] }
                : [],
            isDone: true,
            continueCursor: '',
          };
        case 'sync/queries:bootstrapTransactions':
        case 'sync/queries:transactionRange':
          return { page: [], related, isDone: true, continueCursor: '' };
        case 'sync/queries:groupTransactionRange':
          return {
            group: null,
            groupMembers: [],
            transactions: { page: [], isDone: true, continueCursor: '' },
            related,
          };
        case 'sync/queries:groupSettlementRange':
          return { settlements: { page: [], isDone: true, continueCursor: '' } };
        default:
          throw new Error(`UNEXPECTED_QUERY:${name}`);
      }
    });

    await sync.retryNow();
    await sync.fetchTransactionRange(10, 20);
    await sync.fetchGroupRange('group-1', 10, 20);
    expect(await repository.getLocalRecord(userId, 'account', 'account-1')).toMatchObject(complete);
    expect(await repository.getLocalRecord(userId, 'account', 'foreign-account')).toBeNull();
    expect(await repository.needsAccountSnapshotRefresh(userId)).toBe(false);
  });

  it('recovers interrupted syncing outbox entries when flush starts', async () => {
    await repository.markBootstrapCompleted(userId);
    await repository.applyCloudChanges(userId, [], revisionCursor(3n));
    await repository.publishAccountSnapshot(userId, 3n, []);
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.create',
      {
        title: 'Interrupted taxi',
        accountId: 'account-1',
        amountMinor: 1500n,
        occurredAt: 10,
        status: 'posted',
      },
      { title: 'Interrupted taxi', accountId: 'account-1', amountMinor: 1500n, occurredAt: 10 },
      { recordId: 'tx-interrupted', clientMutationId: 'mut-interrupted' },
    );
    const outbox = (await repository.listOutbox(userId)).find(
      (entry) => entry.clientMutationId === 'mut-interrupted',
    )!;
    await repository.updateOutboxStatus(userId, outbox.localId, 'syncing', 0);

    const mutation = vi.fn(async () => 'cloud-tx-1');
    useConvex.mockReturnValue({
      query: vi.fn((reference: never) => {
        if (getFunctionName(reference) === 'sync/queries:mutationReceipt') {
          return Promise.resolve({ serverId: 'cloud-tx-1', revision: '4', updatedAt: 20 });
        }
        const sent = mutation.mock.calls.length > 0;
        if (getFunctionName(reference) === 'sync/queries:bootstrapSection')
          return Promise.resolve(accountPage(sent ? 4n : 3n));
        return Promise.resolve({
          page: sent
            ? [
                {
                  entityType: 'transactions',
                  documentId: 'cloud-tx-1',
                  revision: 4n,
                  updatedAt: 20,
                  clientMutationId: 'mut-interrupted',
                  document: { _id: 'cloud-tx-1', title: 'Interrupted taxi', amountMinor: 1500n },
                },
              ]
            : [],
          isDone: true,
          continueCursor: '_end_cursor',
          latestRevision: sent ? 4n : 3n,
        });
      }),
      mutation,
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: userId }).mockReturnValueOnce(undefined);

    let sync: { retryNow: () => Promise<void> } | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
    }

    await sync!.retryNow();
    expect(mutation).toHaveBeenCalledOnce();
    const outboxAfter = await repository.listOutbox(userId);
    expect(outboxAfter.find((entry) => entry.localId === outbox.localId)?.status).toBe('synced');
  });

  it('batches 7-entity transaction pages into 1 scoped notification and 1 BroadcastChannel message', async () => {
    const batchUserId = 'user-batched-tx-page';
    const peer = new BroadcastChannel('finapp-web-local');
    const channelMessages: unknown[] = [];
    peer.onmessage = (event: MessageEvent<unknown>) => {
      channelMessages.push(event.data);
    };

    let wildcardNotifications = 0;
    let transactionNotifications = 0;
    let accountNotifications = 0;
    const unsubscribes = [
      repository.subscribeLocalData(batchUserId, () => {
        wildcardNotifications += 1;
      }),
      repository.subscribeLocalData(batchUserId, () => {
        transactionNotifications += 1;
      }, ['transaction']),
      repository.subscribeLocalData(batchUserId, () => {
        accountNotifications += 1;
      }, ['account']),
    ];

    try {
      useConvex.mockReturnValue({
        query: vi.fn((reference: never) => {
          if (getFunctionName(reference) !== 'sync/queries:transactionRange')
            throw new Error(`UNEXPECTED_QUERY:${getFunctionName(reference)}`);
          return Promise.resolve({
            page: [{ _id: 'txn-batch-1', updatedAt: 1 }],
            related: {
              accounts: [{ _id: 'acc-projected', ownerId: batchUserId, name: 'Projected' }],
              categories: [{ _id: 'cat-batch-1', ownerId: batchUserId, updatedAt: 1 }],
              groups: [{ _id: 'grp-batch-1', updatedAt: 1 }],
              payers: [
                { _id: 'payer-batch-1', transactionId: 'txn-batch-1', userId: 'u1', updatedAt: 1 },
              ],
              participants: [
                { _id: 'part-batch-1', transactionId: 'txn-batch-1', userId: 'u1', updatedAt: 1 },
              ],
              tags: [
                { _id: 'tag-batch-1', transactionId: 'txn-batch-1', tag: 'dining', updatedAt: 1 },
              ],
              receipts: [{ _id: 'rec-batch-1', transactionId: 'txn-batch-1', updatedAt: 1 }],
            },
            isDone: true,
            continueCursor: '',
          });
        }),
      });
      useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
      useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
      useQuery.mockReset();
      useQuery.mockReturnValueOnce({ _id: batchUserId }).mockReturnValueOnce(undefined);
      let sync:
        | {
            fetchTransactionRange: (startAt: number, endAt: number) => Promise<void>;
          }
        | undefined;
      function CaptureSync() {
        sync = useBrowserSync();
        return null;
      }
      const originalUseState = React.useState;
      let stateCalls = 0;
      const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
        stateCalls += 1;
        return originalUseState(stateCalls === 3 ? true : (initial as never));
      }) as typeof React.useState);
      try {
        renderToStaticMarkup(
          React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
        );
      } finally {
        useStateSpy.mockRestore();
      }

      await sync!.fetchTransactionRange(10, 20);
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(wildcardNotifications).toBe(2);
      expect(transactionNotifications).toBe(1);
      expect(accountNotifications).toBe(0);
      expect(channelMessages).toEqual([
        {
          userId: batchUserId,
          scopes: [
            'transaction',
            'category',
            'group',
            'expensePayer',
            'expenseParticipant',
            'transactionTag',
            'receiptMetadata',
          ],
        },
        {
          userId: batchUserId,
          scopes: ['rangeCoverage'],
        },
      ]);
    } finally {
      peer.close();
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('prunes historical synced outbox rows after post-sync pullChanges finishes', async () => {
    const pruneUserId = 'user-provider-prune';
    await repository.markBootstrapCompleted(pruneUserId);
    await repository.applyCloudChanges(pruneUserId, [], revisionCursor(1n));
    await repository.publishAccountSnapshot(pruneUserId, 1n, []);

    const db = await openWebDatabase();
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    const now = Date.now();
    store.put({
      userId: pruneUserId,
      localId: 'historical-synced-row',
      operation: 'transaction.create',
      payload: {},
      clientMutationId: 'hist-mut-1',
      createdAt: now - 10 * 60 * 1000,
      dependencies: [],
      retryCount: 0,
      status: 'synced',
    });
    store.put({
      userId: pruneUserId,
      localId: 'recent-synced-row',
      operation: 'transaction.create',
      payload: {},
      clientMutationId: 'recent-mut-1',
      createdAt: now - 1000,
      dependencies: [],
      retryCount: 0,
      status: 'synced',
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    useConvex.mockReturnValue({
      query: vi.fn((reference: never) => {
        if (getFunctionName(reference) === 'sync/queries:bootstrapSection')
          return Promise.resolve(accountPage(1n));
        if (getFunctionName(reference) !== 'sync/queries:changes')
          throw new Error(`UNEXPECTED_QUERY:${getFunctionName(reference)}`);
        return Promise.resolve({
          page: [],
          isDone: true,
          continueCursor: '_end_cursor',
          latestRevision: 1n,
        });
      }),
      mutation: vi.fn(),
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: pruneUserId }).mockReturnValueOnce(undefined);

    let sync: { retryNow: () => Promise<void> } | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
    }

    await sync!.retryNow();
    const remaining = await repository.listOutbox(pruneUserId);
    expect(remaining.map((entry) => entry.localId)).toEqual(['recent-synced-row']);
  });

  it('parallelizes bootstrap sections, transactions, and 10 groups within cap 6 in <= 10 waves', async () => {
    const parallelUserId = 'user-parallel-bootstrap';
    const groupCount = 10;
    const transactionPages = 5;
    const groups = Array.from({ length: groupCount }, (_, index) => ({
      _id: `group-${index + 1}`,
      name: `Group ${index + 1}`,
      updatedAt: 1,
    }));

    let inFlight = 0;
    let peakInFlight = 0;
    let bootstrapPeak = 0;
    let groupPeak = 0;
    let waves = 0;
    const waveDelayMs = 15;
    const pendingResolvers: (() => void)[] = [];
    let waveTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleWaveFlush = () => {
      if (waveTimer !== null) return;
      waveTimer = setTimeout(() => {
        waveTimer = null;
        waves += 1;
        const batch = pendingResolvers.splice(0, pendingResolvers.length);
        for (const release of batch) release();
      }, waveDelayMs);
    };

    const queryFn = vi.fn(async (reference: never, args: Record<string, unknown>) => {
      const name = getFunctionName(reference);
      if (name === 'sync/queries:changes') {
        return { page: [], isDone: true, continueCursor: '', latestRevision: 0n };
      }
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      if (
        name === 'sync/queries:bootstrapIdentity' ||
        name === 'sync/queries:bootstrapSection' ||
        name === 'sync/queries:bootstrapTransactions'
      ) {
        bootstrapPeak = Math.max(bootstrapPeak, inFlight);
      } else if (
        name === 'sync/queries:groupTransactionRange' ||
        name === 'sync/queries:groupSettlementRange'
      ) {
        groupPeak = Math.max(groupPeak, inFlight);
      }

      await new Promise<void>((resolve) => {
        pendingResolvers.push(resolve);
        scheduleWaveFlush();
      });
      inFlight -= 1;

      switch (name) {
        case 'sync/queries:bootstrapIdentity':
          return { profile: { _id: parallelUserId }, settings: null };
        case 'sync/queries:bootstrapSection':
          if (args.section === 'accounts') return accountPage(0n);
          return {
            section: args.section,
            page: [],
            related:
              args.section === 'groupMemberships'
                ? { groups, members: [], invites: [], expenses: [], settlements: [] }
                : [],
            isDone: true,
            continueCursor: '',
          };
        case 'sync/queries:bootstrapTransactions': {
          const cursor = (args.paginationOpts as { cursor: string | null }).cursor;
          const pageIndex = cursor ? Number(cursor.replace('tx-p', '')) : 1;
          const isDone = pageIndex >= transactionPages;
          return {
            page: [{ _id: `txn-${pageIndex}`, updatedAt: pageIndex }],
            related: emptyRelated,
            isDone,
            continueCursor: isDone ? '' : `tx-p${pageIndex + 1}`,
          };
        }
        case 'sync/queries:groupTransactionRange':
          return {
            group: null,
            groupMembers: [],
            transactions: { page: [], isDone: true, continueCursor: '' },
            related: emptyRelated,
          };
        case 'sync/queries:groupSettlementRange':
          return { settlements: { page: [], isDone: true, continueCursor: '' } };
        default:
          throw new Error(`UNEXPECTED_QUERY:${name}`);
      }
    });

    useConvex.mockReturnValue({ query: queryFn });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: parallelUserId }).mockReturnValueOnce(undefined);
    let sync: { retryNow: () => Promise<void> } | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
    }

    await sync!.retryNow();
    expect(await repository.hasCompletedBootstrap(parallelUserId)).toBe(true);
    expect(peakInFlight).toBeLessThanOrEqual(6);
    expect(bootstrapPeak).toBeGreaterThan(2);
    expect(groupPeak).toBeGreaterThan(2);
    expect(waves).toBeLessThanOrEqual(10);
  });

  it('runs personal and group range fetches concurrently during sync-window backfill within cap 6', async () => {
    const backfillUserId = 'user-parallel-backfill';
    await repository.markBootstrapCompleted(backfillUserId);
    await repository.applyCloudChanges(backfillUserId, [], revisionCursor(2n));
    await repository.publishAccountSnapshot(backfillUserId, 2n, []);
    await repository.upsertCloudPage(
      backfillUserId,
      'group',
      Array.from({ length: 4 }, (_, index) => ({
        _id: `bf-group-${index + 1}`,
        name: `Group ${index + 1}`,
        updatedAt: 1,
      })),
    );
    await repository.setSyncWindow(backfillUserId, 90);
    expect(await repository.hasPendingSyncWindowBackfill(backfillUserId)).toBe(true);

    let inFlight = 0;
    let peakInFlight = 0;
    let sawPersonalOverlapWithGroup = false;
    let personalInFlight = false;
    let groupInFlight = 0;

    useConvex.mockReturnValue({
      query: vi.fn(async (reference: never) => {
        const name = getFunctionName(reference);
        if (name === 'sync/queries:changes') {
          return { page: [], isDone: true, continueCursor: '', latestRevision: 2n };
        }
        if (name === 'sync/queries:bootstrapSection') return accountPage(2n);
        inFlight += 1;
        peakInFlight = Math.max(peakInFlight, inFlight);
        if (name === 'sync/queries:transactionRange') {
          personalInFlight = true;
          if (groupInFlight > 0) sawPersonalOverlapWithGroup = true;
        } else if (
          name === 'sync/queries:groupTransactionRange' ||
          name === 'sync/queries:groupSettlementRange'
        ) {
          groupInFlight += 1;
          if (personalInFlight) sawPersonalOverlapWithGroup = true;
        }
        await new Promise((resolve) => setTimeout(resolve, 15));
        inFlight -= 1;
        if (name === 'sync/queries:transactionRange') personalInFlight = false;
        else if (
          name === 'sync/queries:groupTransactionRange' ||
          name === 'sync/queries:groupSettlementRange'
        ) {
          groupInFlight -= 1;
        }

        if (name === 'sync/queries:transactionRange') {
          return { page: [], related: emptyRelated, isDone: true, continueCursor: '' };
        }
        if (name === 'sync/queries:groupTransactionRange') {
          return {
            group: null,
            groupMembers: [],
            transactions: { page: [], isDone: true, continueCursor: '' },
            related: emptyRelated,
          };
        }
        if (name === 'sync/queries:groupSettlementRange') {
          return { settlements: { page: [], isDone: true, continueCursor: '' } };
        }
        throw new Error(`UNEXPECTED_QUERY:${name}`);
      }),
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: backfillUserId }).mockReturnValueOnce(undefined);
    let sync: { retryNow: () => Promise<void> } | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
    }

    await sync!.retryNow();
    expect(sawPersonalOverlapWithGroup).toBe(true);
    expect(peakInFlight).toBeLessThanOrEqual(6);
    expect(peakInFlight).toBeGreaterThan(2);
    expect(await repository.hasPendingSyncWindowBackfill(backfillUserId)).toBe(false);
  });

  it('stops launching unstarted bootstrap tasks when stopSyncBeforeSignOut is called', async () => {
    const signOutUserId = 'user-signout-bootstrap';
    const startedQueries: string[] = [];
    const gates: (() => void)[] = [];

    useConvex.mockReturnValue({
      query: vi.fn((reference: never, args: Record<string, unknown>) => {
        const name = getFunctionName(reference);
        const label =
          name === 'sync/queries:bootstrapSection' ? `section:${String(args.section)}` : name;
        startedQueries.push(label);
        return new Promise((resolve) => {
          gates.push(() => {
            if (name === 'sync/queries:bootstrapIdentity') {
              resolve({ profile: { _id: signOutUserId }, settings: null });
              return;
            }
            if (name === 'sync/queries:bootstrapSection') {
              resolve({
                section: args.section,
                page: [],
                related:
                  args.section === 'groupMemberships'
                    ? { groups: [], members: [], invites: [], expenses: [], settlements: [] }
                    : [],
                isDone: true,
                continueCursor: '',
              });
              return;
            }
            resolve({ page: [], related: emptyRelated, isDone: true, continueCursor: '' });
          });
        });
      }),
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: signOutUserId }).mockReturnValueOnce(undefined);

    let sync:
      | {
          retryNow: () => Promise<void>;
          stopSyncBeforeSignOut: () => Promise<void>;
        }
      | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? true : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
    }

    const bootstrapRun = sync!.retryNow();
    // Wait for first wave of 6 bootstrap tasks to launch.
    for (let i = 0; i < 10 && startedQueries.length < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(startedQueries).toHaveLength(6);

    const events: string[] = [];
    const signOutOp = signOutAndClearLocalData(
      signOutUserId,
      async () => {
        events.push('stop');
        await sync!.stopSyncBeforeSignOut();
      },
      async () => {
        events.push('clear');
      },
      async () => {
        events.push('signOut');
      },
    );

    expect(events).toEqual(['stop']);
    // Release the 6 in-flight tasks; the remaining 3 bootstrap tasks must NOT be launched.
    for (const release of gates.splice(0, gates.length)) release();
    await Promise.all([bootstrapRun, signOutOp]);

    expect(startedQueries).toHaveLength(6);
    expect(events).toEqual(['stop', 'clear', 'signOut']);
    expect(await repository.hasCompletedBootstrap(signOutUserId)).toBe(false);
  });
});

describe('BrowserSyncProvider range coverage cache', () => {
  const userId = 'user-range-coverage';
  const emptyRelated = {
    accounts: [],
    categories: [],
    groups: [],
    payers: [],
    participants: [],
    tags: [],
    receipts: [],
  };

  function renderProvider(
    online: boolean,
    query: (name: string, args: Record<string, unknown>) => unknown,
    reactiveLatestRevision?: bigint,
  ) {
    useConvex.mockReturnValue({
      query: vi.fn((reference: never, args: Record<string, unknown>) =>
        Promise.resolve(query(getFunctionName(reference), args)),
      ),
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: online });
    useQuery.mockReset();
    useQuery
      .mockReturnValueOnce({ _id: userId })
      .mockReturnValueOnce(
        reactiveLatestRevision !== undefined
          ? { latestRevision: reactiveLatestRevision }
          : undefined,
      );
    let sync:
      | {
          read: (entity: 'transaction') => Promise<repository.LocalRecord[]>;
          retryNow: () => Promise<void>;
          fetchTransactionRange: (
            startAt: number,
            endAt: number,
            options?: { force?: boolean },
          ) => Promise<void>;
          fetchGroupRange: (
            groupId: string,
            startAt: number,
            endAt: number,
            options?: { force?: boolean },
          ) => Promise<void>;
        }
      | undefined;
    function CaptureSync() {
      sync = useBrowserSync();
      return null;
    }
    const originalUseState = React.useState;
    let stateCalls = 0;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
      stateCalls += 1;
      return originalUseState(stateCalls === 3 ? online : (initial as never));
    }) as typeof React.useState);
    try {
      renderToStaticMarkup(
        React.createElement(BrowserSyncProvider, null, React.createElement(CaptureSync)),
      );
    } finally {
      useStateSpy.mockRestore();
    }
    return sync!;
  }

  function makeBootstrapHandler(queries: string[], groupIds: readonly string[] = ['group-1']) {
    return (name: string, args: Record<string, unknown>) => {
      queries.push(name);
      switch (name) {
        case 'sync/queries:changes':
          return { page: [], isDone: true, continueCursor: '', latestRevision: 1n };
        case 'sync/queries:bootstrapIdentity':
          return { profile: { _id: userId }, settings: null };
        case 'sync/queries:bootstrapSection':
          if (args.section === 'accounts') return accountPage(1n);
          return {
            section: args.section,
            page: [],
            related:
              args.section === 'groupMemberships'
                ? {
                    groups: groupIds.map((id) => ({ _id: id, name: id, updatedAt: 1 })),
                    members: [],
                    invites: [],
                    expenses: [],
                    settlements: [],
                  }
                : [],
            isDone: true,
            continueCursor: '',
          };
        case 'sync/queries:bootstrapTransactions':
        case 'sync/queries:transactionRange':
          return { page: [], related: emptyRelated, isDone: true, continueCursor: '' };
        case 'sync/queries:groupTransactionRange':
          return {
            group: null,
            groupMembers: [],
            transactions: { page: [], isDone: true, continueCursor: '' },
            related: emptyRelated,
          };
        case 'sync/queries:groupSettlementRange':
          return { settlements: { page: [], isDone: true, continueCursor: '' } };
        default:
          throw new Error(`UNEXPECTED_QUERY:${name}`);
      }
    };
  }

  it('skips covered transaction and group queries after bootstrap and caches analytics 60d->14d->60d toggles', async () => {
    let now = Date.UTC(2026, 2, 15, 12, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const day = 86_400_000;
      const queries: string[] = [];
      const sync = renderProvider(true, makeBootstrapHandler(queries, ['group-1', 'group-2']));

      // Initial bootstrap + pullChanges covers the 30d window for transactions and both groups.
      await sync.retryNow();
      expect(queries).toContain('sync/queries:bootstrapTransactions');
      expect(queries).toContain('sync/queries:groupTransactionRange');
      queries.length = 0;

      // Advance clock slightly to simulate post-bootstrap navigation.
      now += 10_000;
      const navNow = Date.now();

      // 1. /categories (month start .. future monthEndAt) extends past bootstrap's downloaded
      // window (< baseTime), so it fetches once (verifying future horizon) and caches thereafter.
      const monthStartAt = Date.UTC(2026, 2, 1, 0, 0, 0);
      const monthEndAt = Date.UTC(2026, 3, 1, 0, 0, 0);
      await sync.fetchTransactionRange(monthStartAt, monthEndAt);
      expect(queries).toEqual(['sync/queries:transactionRange']);
      queries.length = 0;

      // 2. /activity (last 7d) and /analytics Week (14d transactions + 7d groups) are now covered.
      await sync.fetchTransactionRange(navNow - 7 * day, navNow + 1);
      await sync.fetchTransactionRange(monthStartAt, monthEndAt);
      await sync.fetchTransactionRange(navNow - 14 * day, navNow + 1);
      await sync.fetchGroupRange('group-1', navNow - 7 * day, navNow + 1);
      await sync.fetchGroupRange('group-2', navNow - 7 * day, navNow + 1);

      expect(queries).toEqual([]);

      // 4. /analytics Month (60d transactions + 30d groups): fetches 60d tx once, groups already covered.
      const sixtyDayStart = Date.UTC(2026, 0, 15, 0, 0, 0);
      await sync.fetchTransactionRange(sixtyDayStart, navNow + 1);
      await sync.fetchGroupRange('group-1', monthStartAt, navNow + 1);
      await sync.fetchGroupRange('group-2', monthStartAt, navNow + 1);
      expect(queries).toEqual(['sync/queries:transactionRange']);
      queries.length = 0;

      // 5. Switch /analytics Month -> Week (14d) -> Month (60d) with advancing Date.now(): zero queries!
      now = navNow + 30_000;
      const laterNow = Date.now();
      await sync.fetchTransactionRange(laterNow - 14 * day, laterNow + 1);
      await sync.fetchGroupRange('group-1', laterNow - 7 * day, laterNow + 1);
      await sync.fetchTransactionRange(sixtyDayStart, laterNow + 1);
      await sync.fetchGroupRange('group-1', monthStartAt, laterNow + 1);
      expect(queries).toEqual([]);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('resolves strictly covered ranges offline and distinguishes incomplete offline ranges past the verified watermark', async () => {
    const now = Date.UTC(2026, 2, 15, 12, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const day = 86_400_000;
      const queries: string[] = [];
      const onlineSync = renderProvider(true, makeBootstrapHandler(queries, ['group-1']));
      await onlineSync.retryNow();
      queries.length = 0;

      const offlineSync = renderProvider(false, makeBootstrapHandler(queries, ['group-1']));

      // Ranges within the verified pull watermark resolve cleanly offline.
      await expect(
        offlineSync.fetchTransactionRange(now - 7 * day, now + 1),
      ).resolves.toBeUndefined();
      await expect(
        offlineSync.fetchGroupRange('group-1', now - 7 * day, now + 1),
      ).resolves.toBeUndefined();
      expect(queries).toEqual([]);

      // Ranges extending past the verified pull watermark are incomplete offline and reject.
      await expect(offlineSync.fetchTransactionRange(now - 7 * day, now + 5_000)).rejects.toThrow(
        'ONLINE_RANGE_SYNC_REQUIRED',
      );
      await expect(
        offlineSync.fetchGroupRange('group-1', now - 7 * day, now + 5_000),
      ).rejects.toThrow('ONLINE_RANGE_SYNC_REQUIRED');

      // Uncovered earlier ranges reject offline with ONLINE_RANGE_SYNC_REQUIRED.
      await expect(offlineSync.fetchTransactionRange(now - 90 * day, now + 1)).rejects.toThrow(
        'ONLINE_RANGE_SYNC_REQUIRED',
      );
      await expect(offlineSync.fetchGroupRange('group-1', now - 90 * day, now + 1)).rejects.toThrow(
        'ONLINE_RANGE_SYNC_REQUIRED',
      );
      // Forced refresh while offline also rejects with ONLINE_RANGE_SYNC_REQUIRED.
      await expect(
        offlineSync.fetchGroupRange('group-1', now - 7 * day, now + 1, { force: true }),
      ).rejects.toThrow('ONLINE_RANGE_SYNC_REQUIRED');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('does not skip wider range fetches after receipt-only progress followed by a failed or delayed pull', async () => {
    let now = Date.UTC(2026, 2, 15, 12, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const day = 86_400_000;
      const queries: string[] = [];
      let failChangesPull = false;
      let serverRevision = 1n;
      const baseHandler = makeBootstrapHandler(queries, ['group-1']);
      const handler = (name: string, args: Record<string, unknown>) => {
        if (name === 'sync/queries:changes') {
          queries.push(name);
          if (failChangesPull) throw new Error('PULL_NETWORK_FAILED');
          return { page: [], isDone: true, continueCursor: '', latestRevision: serverRevision };
        }
        if (name === 'sync/queries:bootstrapSection' && args.section === 'accounts')
          return accountPage(serverRevision);
        return baseHandler(name, args);
      };

      const sync = renderProvider(true, handler, 1n);
      await sync.retryNow();
      queries.length = 0;

      // 1. Receipt-only progress advances lastSyncedAt & revision while the next pull fails.
      now += 60_000;
      serverRevision = 2n;
      await settleOperation(userId, 'notification.markAllRead', '2', now);
      failChangesPull = true;
      await sync.retryNow();
      queries.length = 0;

      // Wider range past the old verified pull watermark MUST fetch instead of skipping.
      await sync.fetchTransactionRange(now - 7 * day, now + 5_000);
      await sync.fetchGroupRange('group-1', now - 7 * day, now + 5_000);
      expect(queries).toEqual([
        'sync/queries:transactionRange',
        'sync/queries:groupTransactionRange',
        'sync/queries:groupSettlementRange',
      ]);
      queries.length = 0;

      // 2. Receipt-only progress followed by a delayed pull (remoteRevision ahead, pull not yet run).
      failChangesPull = false;
      await sync.retryNow();
      queries.length = 0;

      now += 60_000;
      serverRevision = 3n;
      const recordId = await repository.commitLocalWrite(
        userId,
        'transaction',
        'transaction.create',
        { title: 'Acknowledged transaction' },
        {},
      );
      const queued = (await repository.listActiveOutbox(userId)).find(
        (entry) => entry.recordId === recordId,
      );
      await repository.markSynced(userId, queued!.localId, 'transaction', recordId, {
        serverId: 'srv-tx-2',
        revision: '3',
        updatedAt: now,
      });
      const delayedSync = renderProvider(true, handler, 3n);
      await delayedSync.fetchTransactionRange(now - 7 * day, now + 5_000);
      await delayedSync.fetchGroupRange('group-1', now - 7 * day, now + 5_000);
      expect(queries).toEqual([
        'sync/queries:transactionRange',
        'sync/queries:groupTransactionRange',
        'sync/queries:groupSettlementRange',
      ]);
      queries.length = 0;

      // 3. Once the delayed pull completes, subsequent live-tail navigation skips redundant fetches.
      await delayedSync.retryNow();
      queries.length = 0;
      now += 10_000;
      await delayedSync.fetchTransactionRange(now - 7 * day, now + 1);
      await delayedSync.fetchGroupRange('group-1', now - 7 * day, now + 1);
      expect(queries).toEqual([]);
    } finally {
      warnSpy.mockRestore();
      nowSpy.mockRestore();
    }
  });

  it('fetches a future-dated transaction already present at bootstrap outside the downloaded window even when incremental replay is caught up', async () => {
    let now = Date.UTC(2026, 2, 15, 12, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const baseTime = now;
      const day = 86_400_000;
      const futureOccurredAt = baseTime + 5 * day; // March 20, outside bootstrap's < March 15 window
      const serverTransactions = [
        {
          _id: 'tx-past',
          ownerId: userId,
          title: 'Past coffee',
          occurredAt: baseTime - 2 * day,
          updatedAt: baseTime - 2 * day,
        },
        {
          _id: 'tx-future-preexisting',
          ownerId: userId,
          title: 'Scheduled rent',
          occurredAt: futureOccurredAt,
          updatedAt: baseTime - 5 * day, // Already existed before bootstrap; not in incremental replay
        },
      ];
      const queries: string[] = [];
      const baseHandler = makeBootstrapHandler(queries, ['group-1']);
      const handler = (name: string, args: Record<string, unknown>) => {
        if (name === 'sync/queries:bootstrapTransactions') {
          queries.push(name);
          const windowDays = Number(args.windowDays);
          const bootEndAt = Date.now();
          const bootStartAt = windowDays === -1 ? 0 : bootEndAt - windowDays * day;
          return {
            page: serverTransactions.filter(
              (tx) => tx.occurredAt >= bootStartAt && tx.occurredAt < bootEndAt,
            ),
            related: emptyRelated,
            isDone: true,
            continueCursor: '',
          };
        }
        if (name === 'sync/queries:transactionRange') {
          queries.push(name);
          const startAt = Number(args.startAt);
          const endAt = Number(args.endAt);
          return {
            page: serverTransactions.filter(
              (tx) => tx.occurredAt >= startAt && tx.occurredAt < endAt,
            ),
            related: emptyRelated,
            isDone: true,
            continueCursor: '',
          };
        }
        return baseHandler(name, args);
      };

      const sync = renderProvider(true, handler, 1n);
      await sync.retryNow();
      queries.length = 0;

      // Bootstrap downloaded tx-past only; incremental replay from bootstrap cursor did not
      // include tx-future-preexisting because it already existed prior to bootstrap.
      expect((await sync.read('transaction')).map((row) => row.id)).toEqual(['tx-past']);

      // Requesting a range covering the future-dated row MUST NOT be skipped by caught-up live-tail.
      now = baseTime + 10_000;
      const monthStartAt = Date.UTC(2026, 2, 1, 0, 0, 0);
      const monthEndAt = Date.UTC(2026, 3, 1, 0, 0, 0);
      await sync.fetchTransactionRange(monthStartAt, monthEndAt);
      expect(queries).toEqual(['sync/queries:transactionRange']);
      expect((await sync.read('transaction')).map((row) => row.id).sort()).toEqual([
        'tx-future-preexisting',
        'tx-past',
      ]);

      // Subsequent visit to the same range is now covered by the verified horizon.
      queries.length = 0;
      now = baseTime + 20_000;
      await sync.fetchTransactionRange(monthStartAt, monthEndAt);
      expect(queries).toEqual([]);

      // Even if a client stays on bootstrap-only coverage and time + pulls advance past the
      // future-dated row's occurredAt, requesting a range covering it STILL fetches it because
      // the bootstrap row's verified horizon was bounded to baseTime + 1.
      await repository.clearLocalData(userId);
      now = baseTime;
      queries.length = 0;
      const secondSync = renderProvider(true, handler, 1n);
      await secondSync.retryNow();
      queries.length = 0;
      expect((await secondSync.read('transaction')).map((row) => row.id)).toEqual(['tx-past']);

      now = baseTime + 6 * day; // March 21, after futureOccurredAt (March 20)
      await secondSync.retryNow(); // Pull advances scopeWatermark to March 21 without replaying tx-future
      queries.length = 0;
      await secondSync.fetchTransactionRange(now - 7 * day, now + 1);
      expect(queries).toEqual(['sync/queries:transactionRange']);
      expect((await secondSync.read('transaction')).map((row) => row.id).sort()).toEqual([
        'tx-future-preexisting',
        'tx-past',
      ]);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('bypasses coverage cache when { force: true } is passed', async () => {
    const queries: string[] = [];
    const sync = renderProvider(true, makeBootstrapHandler(queries, ['group-1']));
    await sync.retryNow();
    queries.length = 0;

    const now = Date.now();
    const day = 86_400_000;
    await sync.fetchGroupRange('group-1', now - 7 * day, now + 1);
    expect(queries).toEqual([]);

    await sync.fetchGroupRange('group-1', now - 7 * day, now + 1, { force: true });
    expect(queries).toEqual([
      'sync/queries:groupTransactionRange',
      'sync/queries:groupSettlementRange',
    ]);
    queries.length = 0;

    await sync.fetchTransactionRange(now - 7 * day, now + 1, { force: true });
    expect(queries).toEqual(['sync/queries:transactionRange']);
  });

  it('clears stale rangeCoverage rows and forces group refresh during resnapshotLegacyCursor', async () => {
    const day = 86_400_000;
    const now = Date.now();
    await repository.markBootstrapCompleted(userId);
    await repository.applyCloudChanges(userId, [], '_legacy_cursor');
    await repository.recordRangeCoverage(userId, 'transactions', 0, now + 1);
    await repository.recordGroupRangeCoverage(userId, 'group-1', 0, now + 1);

    const queries: string[] = [];
    const sync = renderProvider(true, makeBootstrapHandler(queries, ['group-1']));
    await sync.retryNow();

    // Legacy resnapshot forced group history refresh despite prior [0, now+1] coverage.
    expect(queries).toContain('sync/queries:bootstrapTransactions');
    expect(queries).toContain('sync/queries:groupTransactionRange');
    expect(queries).toContain('sync/queries:groupSettlementRange');
    // Stale [0, now+1] coverage was cleared and replaced by the 30d snapshot window.
    expect(await repository.isRangeCovered(userId, 'transactions', 0, now - 60 * day)).toBe(false);
    expect(await repository.isGroupRangeCovered(userId, 'group-1', 0, now - 60 * day)).toBe(false);
    expect(await repository.isRangeCovered(userId, 'transactions', now - 7 * day, now + 1)).toBe(
      true,
    );
    expect(await repository.isGroupRangeCovered(userId, 'group-1', now - 7 * day, now + 1)).toBe(
      true,
    );
  });

  it('reduces post-bootstrap navigation Convex queries by >90% and UI reload notifications by >85%', async () => {
    let now = Date.UTC(2026, 2, 15, 12, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const day = 86_400_000;
    const groups = ['group-1', 'group-2', 'group-3', 'group-4'];
    const monthStartAt = Date.UTC(2026, 2, 1, 0, 0, 0);
    const monthEndAt = Date.UTC(2026, 3, 1, 0, 0, 0);
    const sixtyDayStart = Date.UTC(2026, 0, 15, 0, 0, 0);

    const runNavigationSteps = async (
      sync: ReturnType<typeof renderProvider>,
      force: boolean,
    ): Promise<number> => {
      const opts = force ? { force: true } : undefined;
      let uiNotifications = 0;
      const unsubscribe = repository.subscribeLocalData(userId, () => {
        uiNotifications += 1;
      }, ['transaction', 'group', 'settlement']);
      try {
        // 8-step post-bootstrap navigation flow across /activity, /categories, /analytics (Week & Month).
        now += 5_000;
        await sync.fetchTransactionRange(now - 7 * day, now + 1, opts); // 1. /activity 7d
        now += 5_000;
        await sync.fetchTransactionRange(monthStartAt, monthEndAt, opts); // 2. /categories month
        now += 5_000;
        await sync.fetchTransactionRange(now - 14 * day, now + 1, opts); // 3. /analytics Week
        await Promise.all(
          groups.map((groupId) => sync.fetchGroupRange(groupId, now - 7 * day, now + 1, opts)),
        );
        now += 5_000;
        await sync.fetchTransactionRange(sixtyDayStart, now + 1, opts); // 4. /analytics Month (60d)
        await Promise.all(
          groups.map((groupId) => sync.fetchGroupRange(groupId, monthStartAt, now + 1, opts)),
        );
        now += 5_000;
        await sync.fetchTransactionRange(now - 14 * day, now + 1, opts); // 5. /analytics Week again
        await Promise.all(
          groups.map((groupId) => sync.fetchGroupRange(groupId, now - 7 * day, now + 1, opts)),
        );
        now += 5_000;
        await sync.fetchTransactionRange(sixtyDayStart, now + 1, opts); // 6. /analytics Month again
        await Promise.all(
          groups.map((groupId) => sync.fetchGroupRange(groupId, monthStartAt, now + 1, opts)),
        );
        now += 5_000;
        await sync.fetchTransactionRange(now - 7 * day, now + 1, opts); // 7. /activity again
        now += 5_000;
        await sync.fetchTransactionRange(monthStartAt, monthEndAt, opts); // 8. /categories again
        return uiNotifications;
      } finally {
        unsubscribe();
      }
    };

    try {
      const queries: string[] = [];
      const sync = renderProvider(true, (name, args) => {
        queries.push(name);
        if (name === 'sync/queries:transactionRange') {
          return {
            page: [{ _id: 'tx-60d', updatedAt: 1 }],
            related: emptyRelated,
            isDone: true,
            continueCursor: '',
          };
        }
        if (name === 'sync/queries:groupTransactionRange') {
          return {
            group: null,
            groupMembers: [],
            transactions: {
              page: [{ _id: `gtx-${String(args.groupId)}`, updatedAt: 1 }],
              isDone: true,
              continueCursor: '',
            },
            related: emptyRelated,
          };
        }
        return makeBootstrapHandler([], groups)(name, args);
      });

      await sync.retryNow();
      queries.length = 0;

      const cachedNotifications = await runNavigationSteps(sync, false);
      const cachedQueries = queries.length;

      queries.length = 0;
      const uncachedNotifications = await runNavigationSteps(sync, true);
      const uncachedQueries = queries.length;

      expect(cachedQueries).toBe(3);
      expect(uncachedQueries).toBe(40);
      expect(cachedQueries / uncachedQueries).toBeLessThan(0.1);
      expect(cachedNotifications).toBe(3);
      expect(uncachedNotifications).toBe(24);
      expect(cachedNotifications / uncachedNotifications).toBeLessThan(0.15);
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe('BrowserSyncProvider coalesced syncStatus refreshes', () => {
  function mountSyncStatusEffect(userId: string) {
    useConvex.mockReturnValue({ query: vi.fn(), mutation: vi.fn() });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: userId }).mockReturnValueOnce(undefined);

    const stateSetters: Array<ReturnType<typeof vi.fn>> = [];
    const originalUseState = React.useState;
    const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial?: unknown) => {
      const [value] = originalUseState(initial as never);
      const setter = vi.fn();
      stateSetters.push(setter);
      return [value, setter];
    }) as unknown as typeof React.useState);

    const effects: Array<{ effect: React.EffectCallback; deps?: React.DependencyList }> = [];
    const useEffectSpy = vi.spyOn(React, 'useEffect').mockImplementation((effect, deps) => {
      effects.push({ effect, deps });
    });

    try {
      renderToStaticMarkup(React.createElement(BrowserSyncProvider, null, null));
    } finally {
      useStateSpy.mockRestore();
      useEffectSpy.mockRestore();
    }

    const syncStatusEntry = effects.find(
      (entry) => entry.deps?.length === 1 && entry.deps[0] === userId,
    );
    expect(syncStatusEntry).toBeDefined();

    return {
      runEffect: () => syncStatusEntry!.effect(),
      stateSetters,
    };
  }

  it('coalesces a 25-mutation flush into <= 10 non-overlapping single-outbox-scan refreshes and delivers final counts', async () => {
    const userId = 'user-web-flush-bench';
    for (let index = 0; index < 25; index += 1) {
      await repository.commitLocalWrite(
        userId,
        'account',
        'account.create',
        { name: `Account ${index}` },
        { id: `acc-${index}`, name: `Account ${index}` },
        { recordId: `acc-${index}`, clientMutationId: `flush-mut-${index}` },
      );
    }

    let inFlightRefreshes = 0;
    let maxConcurrentRefreshes = 0;
    const realGetSyncState = repository.getSyncState;
    const listActiveOutboxSpy = vi.spyOn(repository, 'listActiveOutbox');
    const listOutboxSpy = vi.spyOn(repository, 'listOutbox');
    const getLocalSyncStatusSpy = vi.spyOn(repository, 'getLocalSyncStatus');
    const getSyncStateSpy = vi.spyOn(repository, 'getSyncState').mockImplementation(async (uid) => {
      inFlightRefreshes += 1;
      maxConcurrentRefreshes = Math.max(maxConcurrentRefreshes, inFlightRefreshes);
      try {
        return await realGetSyncState(uid);
      } finally {
        inFlightRefreshes -= 1;
      }
    });

    const { runEffect, stateSetters } = mountSyncStatusEffect(userId);
    const cleanup = runEffect();
    try {
      // Wait for immediate mount refresh to finish.
      await new Promise((resolve) => setTimeout(resolve, 30));
      const mountOutboxCalls = listActiveOutboxSpy.mock.calls.length;
      expect(mountOutboxCalls).toBe(1);
      expect(listOutboxSpy).not.toHaveBeenCalled();
      expect(getSyncStateSpy).toHaveBeenCalledTimes(1);
      expect(getLocalSyncStatusSpy).not.toHaveBeenCalled();

      // Run a 25-mutation flush emitting 50+ syncStatus notifications.
      // syncOutbox itself performs 1 initial listActiveOutbox(userId, ['pending']) read
      // (and O(1) getOutboxEntry point lookups per entry).
      const { syncOutbox } = await import('../../apps/web/lib/offline/sync');
      await syncOutbox(userId, async (entry) => ({
        serverId: `cloud-${entry.recordId ?? entry.localId}`,
        revision: '1',
        updatedAt: Date.now(),
      }));
      // Wait for the trailing coalesced refresh window to settle.
      await new Promise((resolve) => setTimeout(resolve, 120));

      const refreshCount = getSyncStateSpy.mock.calls.length - 1;
      const refreshOutboxCalls = listActiveOutboxSpy.mock.calls.length - mountOutboxCalls - 1;
      expect(refreshCount).toBeGreaterThanOrEqual(1);
      expect(refreshCount).toBeLessThanOrEqual(10);
      // Exactly 1 listActiveOutbox read per refresh cycle (no duplicate or full outbox scan).
      expect(refreshOutboxCalls).toBe(refreshCount);
      expect(listOutboxSpy).not.toHaveBeenCalled();
      expect(maxConcurrentRefreshes).toBe(1);
      expect(getLocalSyncStatusSpy).not.toHaveBeenCalled();

      // Verify final status setter received exact zeroed counts.
      const statusCalls = stateSetters
        .flatMap((setter) => setter.mock.calls.map(([arg]) => arg))
        .filter(
          (arg): arg is repository.LocalSyncStatus =>
            typeof arg === 'object' && arg !== null && 'pending' in arg && 'conflicts' in arg,
        );
      expect(statusCalls.at(-1)).toMatchObject({
        pending: 0,
        syncing: 0,
        failed: 0,
        conflicts: 0,
      });
    } finally {
      if (typeof cleanup === 'function') cleanup();
    }
  });

  it('delivers open conflicts within one trailing window and cancels pending timers on unmount', async () => {
    const userId = 'user-web-conflict-unmount';
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.update',
      { title: 'Local edit' },
      { id: 'tx-conflict-1', title: 'Local edit' },
      { recordId: 'tx-conflict-1', clientMutationId: 'conflict-mut-1' },
    );
    const [entry] = await repository.listOutbox(userId);

    const { runEffect, stateSetters } = mountSyncStatusEffect(userId);
    const cleanup = runEffect();
    await new Promise((resolve) => setTimeout(resolve, 30));

    await repository.recordOutboxConflict(userId, entry!, {
      localRecord: { id: 'tx-conflict-1', title: 'Local edit' },
      cloudRecord: { id: 'tx-conflict-1', title: 'Cloud edit' },
      lastError: 'CONFLICT',
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    const conflictCalls = stateSetters
      .flatMap((setter) => setter.mock.calls.map(([arg]) => arg))
      .filter(
        (arg): arg is repository.LocalConflict[] =>
          Array.isArray(arg) && arg.length > 0 && 'recordId' in arg[0] && 'cloudRecord' in arg[0],
      );
    expect(conflictCalls.at(-1)).toMatchObject([
      {
        recordId: 'tx-conflict-1',
        localRecord: { title: 'Local edit' },
        cloudRecord: { title: 'Cloud edit' },
      },
    ]);

    // Trigger another notification and immediately unmount; no state updates should occur after cleanup.
    for (const setter of stateSetters) setter.mockClear();
    await repository.commitLocalWrite(
      userId,
      'account',
      'account.create',
      { name: 'After unmount' },
      { id: 'acc-after-unmount', name: 'After unmount' },
      { recordId: 'acc-after-unmount', clientMutationId: 'after-unmount-1' },
    );
    if (typeof cleanup === 'function') cleanup();
    await new Promise((resolve) => setTimeout(resolve, 120));

    const totalSetterCallsAfterUnmount = stateSetters.reduce(
      (sum, setter) => sum + setter.mock.calls.length,
      0,
    );
    expect(totalSetterCallsAfterUnmount).toBe(0);
  });
});
