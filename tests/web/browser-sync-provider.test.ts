import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getFunctionName } from 'convex/server';
import { describe, expect, it, vi } from 'vitest';
import { revisionCursor } from '@finapp/ui/finance/sync-cursor';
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
      await Promise.resolve();
      await Promise.resolve();
      expect(query).toHaveBeenCalledOnce();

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
  function renderOnline(query: (name: string, args: Record<string, unknown>) => unknown) {
    useConvex.mockReturnValue({
      query: vi.fn((reference: never, args: Record<string, unknown>) =>
        Promise.resolve(query(getFunctionName(reference), args)),
      ),
    });
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useConvexConnectionState.mockReturnValue({ isWebSocketConnected: true });
    useQuery.mockReset();
    useQuery.mockReturnValueOnce({ _id: userId }).mockReturnValueOnce(undefined);
    let sync: { retryNow: () => Promise<void>; syncError: string | null } | undefined;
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
    return sync!;
  }

  it('keeps pulling changes made elsewhere after it has caught up', async () => {
    await repository.markBootstrapCompleted(userId);
    await repository.applyCloudChanges(userId, [], revisionCursor(3n));
    const pulls: unknown[] = [];
    let remote = [accountChange(4n, 'Archived on the web')];
    const sync = renderOnline((name, args) => {
      if (name !== 'sync/queries:changes') throw new Error(`UNEXPECTED_QUERY:${name}`);
      pulls.push(args.afterRevision);
      const after = args.afterRevision as bigint;
      const page = remote.filter((change) => change.revision > after);
      return { page, isDone: true, continueCursor: '_end_cursor', latestRevision: 4n };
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
            latestRevision: 7n,
          };
        case 'sync/queries:bootstrapIdentity':
          return { profile: { _id: userId }, settings: null };
        case 'sync/queries:bootstrapSection':
          return {
            section: args.section,
            page:
              args.section === 'accounts'
                ? [{ _id: 'account-1', name: 'Archived', archivedAt: 5, updatedAt: 5 }]
                : [],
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
    expect(calls.slice(-2)).toEqual(['changes:7', 'changes:8']);
    expect(await repository.getSyncCursor(userId)).toBe('revision:8');
    expect(await repository.getLocalRecord(userId, 'account', 'account-1')).toMatchObject({
      name: 'Changed after the snapshot',
    });

    // The snapshot is read once: the next sync only pulls by revision.
    calls.length = 0;
    await sync.retryNow();
    expect(calls).toEqual(['changes:8', 'changes:8']);
  });
});
