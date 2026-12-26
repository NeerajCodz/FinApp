import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useSync } = vi.hoisted(() => ({ useSync: vi.fn() }));

vi.mock('@/lib/offline/BrowserSyncProvider', () => ({ useBrowserSync: useSync }));
vi.mock('@/lib/offline/useLocalData', () => ({
  useLocalCollection: (entity: string) => {
    if (entity === 'account') {
      return {
        data: [
          { _id: 'acc_1', id: 'acc_1', name: 'Checking', currency: 'USD' },
          { _id: 'acc_2', id: 'acc_2', name: 'Travel Card', currency: 'USD' },
        ],
        loading: false,
      };
    }
    if (entity === 'category') {
      return {
        data: [{ _id: 'cat_1', id: 'cat_1', name: 'Transport' }],
        loading: false,
      };
    }
    if (entity === 'profile') {
      return {
        data: [{ _id: 'user-a', currency: 'USD' }],
        loading: false,
      };
    }
    return { data: [], loading: false };
  },
}));
vi.mock('@finapp/ui/web', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@finapp/ui/web')>();
  return {
    ...actual,
    Sheet: ({
      visible,
      title,
      description,
      children,
    }: {
      visible: boolean;
      title?: string;
      description?: string;
      children: React.ReactNode;
    }) =>
      visible
        ? React.createElement(
            'div',
            { 'data-testid': 'sheet' },
            title ? React.createElement('h3', null, title) : null,
            description ? React.createElement('p', null, description) : null,
            children,
          )
        : null,
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

import SyncSettingsPage from '../../apps/web/app/(finance)/settings/sync/page';
import { LocalSyncSheet } from '../../apps/web/components/finance/dashboard/LocalSyncSheet';

describe('sync settings and local sync drawer UI', () => {
  beforeEach(() => {
    useSync.mockReturnValue({
      userId: 'user-a',
      syncWindow: 30,
      setSyncWindow: vi.fn(async () => undefined),
      isConnected: true,
      isSyncing: true,
      syncError: null,
      failedEntries: [
        {
          localId: 'outbox-1',
          operation: 'transaction.update',
          entityType: 'transaction',
          recordId: 'tx_secret_1',
          payload: {
            title: 'Coffee shop',
            amountMinor: 650n,
            currency: 'USD',
            accountId: 'acc_1',
          },
          retryCount: 1,
          lastError: 'INVALID_ACCOUNT',
        },
      ],
      conflicts: [
        {
          id: 'conflict-1',
          entityType: 'transaction',
          recordId: 'tx_secret_2',
          localRecord: {
            title: 'Airport taxi',
            amountMinor: 4850n,
            currency: 'USD',
            accountId: 'acc_1',
            memo: 'Local-only memo',
          },
          cloudRecord: {
            title: 'Airport taxi',
            amountMinor: 4500n,
            currency: 'USD',
            accountId: 'acc_2',
            memo: 'Cloud-only memo',
          },
        },
      ],
      retryNow: vi.fn(async () => undefined),
      retryEntry: vi.fn(async () => undefined),
      discardEntry: vi.fn(async () => undefined),
      resolveConflict: vi.fn(async () => undefined),
    });
  });

  it('disables conflict actions during sync and shows readable side-by-side diffs without raw JSON', () => {
    const markup = renderToStaticMarkup(React.createElement(SyncSettingsPage));
    const conflictButtons = [...markup.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
      .map(([button]) => button)
      .filter((button) => button.includes('Keep this device') || button.includes('Use cloud'));

    expect(conflictButtons).toHaveLength(2);
    expect(conflictButtons.every((button) => /\sdisabled(?:="")?(?:\s|>)/.test(button))).toBe(true);
    expect(markup).toContain('<strong>On this device</strong>');
    expect(markup).toContain('<strong>In cloud</strong>');
    expect(markup).toContain('Airport taxi');
    expect(markup).toContain('$48.50');
    expect(markup).toContain('$45');
    expect(markup).toContain('Local-only memo');
    expect(markup).toContain('Cloud-only memo');
    expect(markup).toContain('Transaction edit');
    expect(markup).toContain('Coffee shop');
    expect(markup).toContain('Discard change');
    expect(markup).not.toContain('transaction.update');
    expect(markup).not.toContain('amountMinor');
    expect(markup).not.toContain('4850');
    expect(markup).not.toContain('tx_secret_1');
    expect(markup).not.toContain('tx_secret_2');
  });

  it('does not say everything is synced while an account balance snapshot is pending', () => {
    useSync.mockReturnValue({
      userId: 'user-a',
      syncWindow: 30,
      isConnected: true,
      isSyncing: false,
      failedEntries: [],
      conflicts: [],
      syncError: null,
      status: { accountBalancesPending: true },
    });
    const markup = renderToStaticMarkup(React.createElement(SyncSettingsPage));
    expect(markup).toContain('Account balances are updating');
    expect(markup).toContain('Run Sync now to retry refreshing account balances.');
    expect(markup).not.toContain('Everything is synced');
  });

  it('renders readable failed change and conflict cards inside LocalSyncSheet', () => {
    const markup = renderToStaticMarkup(
      React.createElement(LocalSyncSheet, {
        visible: true,
        onClose: vi.fn(),
        isConnected: true,
        isSyncing: false,
        status: {
          pending: 0,
          syncing: 0,
          failed: 1,
          conflicts: 1,
          lastSyncedAt: Date.UTC(2026, 3, 12, 12, 0, 0),
          accountBalancesPending: false,
        },
        syncError: null,
        lookup: {
          accounts: { acc_1: 'Checking', acc_2: 'Travel Card' },
          categories: { cat_1: 'Transport' },
        },
        failedEntries: [
          {
            localId: 'outbox-1',
            userId: 'user-a',
            operation: 'transaction.update',
            entityType: 'transaction',
            recordId: 'tx_secret_1',
            clientMutationId: 'mut-1',
            createdAt: Date.UTC(2026, 3, 12, 11, 55, 0),
            status: 'failed',
            dependencies: [],
            payload: {
              title: 'Coffee shop',
              amountMinor: 650n,
              currency: 'USD',
              accountId: 'acc_1',
            },
            retryCount: 1,
            lastError: 'INVALID_ACCOUNT',
          },
        ],
        conflicts: [
          {
            id: 'conflict-1',
            entityType: 'transaction',
            recordId: 'tx_secret_2',
            localUpdatedAt: Date.UTC(2026, 3, 12, 11, 50, 0),
            cloudUpdatedAt: Date.UTC(2026, 3, 12, 11, 52, 0),
            createdAt: Date.UTC(2026, 3, 12, 11, 52, 0),
            localRecord: {
              title: 'Airport taxi',
              amountMinor: 4850n,
              currency: 'USD',
              accountId: 'acc_1',
            },
            cloudRecord: {
              title: 'Airport taxi',
              amountMinor: 4500n,
              currency: 'USD',
              accountId: 'acc_2',
            },
          },
        ],
        onRetry: vi.fn(),
        onRetryEntry: vi.fn(),
        onDiscardEntry: vi.fn(),
        onResolveConflict: vi.fn(),
        onOpenSettings: vi.fn(),
      }),
    );

    expect(markup).toContain('Failed changes');
    expect(markup).toContain('Transaction edit');
    expect(markup).toContain('Coffee shop');
    expect(markup).toContain('Retry');
    expect(markup).toContain('Discard change');
    expect(markup).toContain('Conflicts');
    expect(markup).toContain('Airport taxi');
    expect(markup).toContain('On this device');
    expect(markup).toContain('In cloud');
    expect(markup).toContain('$48.50');
    expect(markup).toContain('$45');
    expect(markup).toContain('Keep this device');
    expect(markup).toContain('Use cloud');
    expect(markup).not.toContain('transaction.update');
    expect(markup).not.toContain('amountMinor');
    expect(markup).not.toContain('tx_secret_1');
  });

  it('renders plain translated messages for raw syncError and failed outbox errors', () => {
    useSync.mockReturnValue({
      userId: 'user-a',
      syncWindow: 30,
      setSyncWindow: vi.fn(async () => undefined),
      isConnected: true,
      isSyncing: false,
      syncError: 'LOCAL_STORAGE_FAILED',
      failedEntries: [
        {
          localId: 'entry-1',
          operation: 'transaction.create',
          lastError: '[CONVEX M(transactions:create)] Uncaught Error: INVALID_ACCOUNT',
        },
      ],
      conflicts: [],
      retryNow: vi.fn(async () => undefined),
      retryEntry: vi.fn(async () => undefined),
      resolveConflict: vi.fn(async () => undefined),
    });

    const markup = renderToStaticMarkup(React.createElement(SyncSettingsPage));
    expect(markup).toContain('Could not read local offline data on this device.');
    expect(markup).toContain('That account is no longer available.');
    expect(markup).not.toContain('LOCAL_STORAGE_FAILED');
    expect(markup).not.toContain('INVALID_ACCOUNT');
    expect(markup).not.toContain('[CONVEX');
  });
});
