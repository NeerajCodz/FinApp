import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatTrashRetentionDuration,
  resolveListTrashRetentionDays,
  resolveTrashRetentionDays,
  trashMoveDescription,
} from '../../packages/ui/src/finance/trashRetention';
import {
  ConfirmDialogProvider,
  createConfirmQueue,
  useConfirm,
  type ConfirmFn,
  type ConfirmQueueEntry,
} from '../../packages/ui/src/web/ConfirmDialogProvider';

const REPO_ROOT = resolve(__dirname, '../..');

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe('ConfirmDialogProvider and useConfirm', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders children without an open alertdialog while idle', () => {
    let capturedConfirm: ConfirmFn | null = null;
    function Consumer() {
      capturedConfirm = useConfirm();
      return React.createElement('button', { type: 'button' }, 'Delete transaction');
    }

    const html = renderToStaticMarkup(
      React.createElement(
        ConfirmDialogProvider,
        { resetKey: '/transactions::user-1' },
        React.createElement(Consumer),
      ),
    );
    expect(html).toContain('Delete transaction');
    expect(html).not.toContain('role="alertdialog"');
    expect(typeof capturedConfirm).toBe('function');
  });

  it('enforces single-flight protection while allowing sequential confirmations after settlement', async () => {
    const states: Array<ConfirmQueueEntry | null> = [];
    const queue = createConfirmQueue((active) => {
      states.push(active);
    });

    const firstPromise = queue.enqueue({
      title: 'Move transaction to Trash?',
      description: trashMoveDescription('transaction', 30),
      confirmLabel: 'Move to Trash',
      destructive: true,
    });

    // Overlapping confirm call while active must be rejected immediately (resolving false)
    // so double-clicks or rapid triggers cannot queue duplicate destructive actions.
    const duplicatePromise = queue.enqueue({
      title: 'Move transaction to Trash?',
      description: trashMoveDescription('transaction', 30),
      confirmLabel: 'Move to Trash',
      destructive: true,
    });
    expect(await duplicatePromise).toBe(false);

    const firstActive = queue.getActive();
    expect(firstActive?.options.title).toBe('Move transaction to Trash?');

    // Confirming the first dialog clears active before resolving.
    queue.settle(firstActive!.id, true);
    expect(await firstPromise).toBe(true);
    expect(queue.getActive()).toBeNull();

    // Calling settle again with the first dialog's id (e.g. AlertDialog calling onClose after onConfirm)
    // must be a no-op.
    queue.settle(firstActive!.id, false);
    expect(queue.getActive()).toBeNull();

    // Once settled, a subsequent confirmation opens cleanly.
    const secondPromise = queue.enqueue({
      title: 'Revoke token?',
      description: 'Apps using it lose access immediately.',
      confirmLabel: 'Revoke token',
      destructive: true,
    });
    const secondActive = queue.getActive();
    expect(secondActive?.options.title).toBe('Revoke token?');

    queue.settle(secondActive!.id, false);
    expect(await secondPromise).toBe(false);
    expect(queue.getActive()).toBeNull();
    expect(states.map((entry) => entry?.options.title ?? null)).toEqual([
      'Move transaction to Trash?',
      null,
      'Revoke token?',
      null,
    ]);
  });

  it('resolves active confirmation to false on cancelAll (unmount or route/session change)', async () => {
    const queue = createConfirmQueue(() => {});
    const p1 = queue.enqueue({ title: 'First?' });
    const p2 = queue.enqueue({ title: 'Second?' });

    expect(await p2).toBe(false);
    queue.cancelAll();
    expect(await p1).toBe(false);
    expect(queue.getActive()).toBeNull();
  });

  it('scopes ConfirmDialogProvider in web providers by route pathname and account userId', () => {
    const providers = readFileSync(join(REPO_ROOT, 'apps/web/app/providers.tsx'), 'utf8');
    expect(providers).toContain('ScopedConfirmDialogProvider');
    expect(providers).toContain("resetKey={`${pathname ?? ''}::${userId ?? ''}`}");
  });

  it('fails fast in development when useConfirm is called outside ConfirmDialogProvider', () => {
    vi.stubEnv('NODE_ENV', 'development');
    function OrphanConsumer() {
      useConfirm();
      return null;
    }

    expect(() => renderToStaticMarkup(React.createElement(OrphanConsumer))).toThrow(
      /ConfirmDialogProvider/,
    );
  });

  it('falls back safely to resolving false outside development when provider is absent', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    let confirmFn: ConfirmFn | null = null;
    function OrphanConsumer() {
      confirmFn = useConfirm();
      return React.createElement('span', null, 'safe');
    }

    const html = renderToStaticMarkup(React.createElement(OrphanConsumer));
    expect(html).toContain('safe');
    expect(confirmFn).not.toBeNull();
    expect(await confirmFn!({ title: 'Delete?' })).toBe(false);
  });

  it('leaves zero window.confirm calls in apps/web and packages/ui/src', () => {
    const files = [
      ...collectSourceFiles(join(REPO_ROOT, 'apps/web')),
      ...collectSourceFiles(join(REPO_ROOT, 'packages/ui/src')),
    ];
    const offending = files.filter((file) => readFileSync(file, 'utf8').includes('window.confirm'));
    expect(offending).toEqual([]);
  });

  it('formats Trash recovery copy to match verified retention days and uses neutral copy when settings are unknown or loading', () => {
    expect(resolveTrashRetentionDays([])).toBeUndefined();
    expect(resolveTrashRetentionDays({ records: [], loading: true, error: null })).toBeUndefined();
    expect(
      resolveTrashRetentionDays({
        records: [{ trashRetentionDays: 14, updatedAt: 100 }],
        loading: true,
        error: null,
      }),
    ).toBeUndefined();
    expect(
      resolveTrashRetentionDays({
        records: [{ trashRetentionDays: 14, updatedAt: 100 }],
        loading: false,
        error: 'LOCAL_STORAGE_FAILED',
      }),
    ).toBeUndefined();
    expect(
      resolveTrashRetentionDays({
        data: undefined,
        loading: true,
        error: undefined,
      }),
    ).toBeUndefined();
    expect(resolveTrashRetentionDays([{ trashRetentionDays: -5, updatedAt: 100 }])).toBeUndefined();
    expect(resolveTrashRetentionDays([{ updatedAt: 100 }])).toBeUndefined();

    expect(
      resolveTrashRetentionDays({
        records: [{ trashRetentionDays: 7, updatedAt: 100 }],
        loading: false,
        error: null,
      }),
    ).toBe(7);
    expect(
      resolveTrashRetentionDays({
        data: [
          { trashRetentionDays: 14, updatedAt: 100 },
          { trashRetentionDays: 0, updatedAt: 200 },
        ],
        loading: false,
        error: undefined,
      }),
    ).toBe(0);

    expect(formatTrashRetentionDuration(1)).toBe('1 day');
    expect(formatTrashRetentionDuration(14)).toBe('14 days');

    // Unknown/loading settings must never imply a verified 30 days.
    for (const subject of ['transaction', 'transactions', 'recurring', 'goal', 'list'] as const) {
      const neutral = trashMoveDescription(subject, undefined);
      expect(neutral).not.toContain('30');
      expect(neutral).toContain('Trash retention setting');
    }

    expect(trashMoveDescription('transaction', 1)).toContain('1 day before permanent removal');
    expect(trashMoveDescription('transactions', 7)).toContain('7 days before permanent removal');
    expect(trashMoveDescription('recurring', 60)).toContain('60 days before permanent removal');
    expect(trashMoveDescription('goal', 90)).toContain('90 days before permanent removal');
    expect(trashMoveDescription('list', 14)).toContain('stays in Trash for 14 days.');

    expect(trashMoveDescription('transaction', 0)).toContain('until you permanently delete it');
    expect(trashMoveDescription('transactions', 0)).toContain('until you permanently delete them');
    expect(trashMoveDescription('list', 0)).toContain('until you permanently delete it');
  });

  it('uses neutral list deletion copy when acting co-owner retention differs from primary owner retention', () => {
    const actingCoOwnerRetention = resolveTrashRetentionDays({
      records: [{ trashRetentionDays: 7, updatedAt: 500 }],
      loading: false,
      error: null,
    });
    expect(actingCoOwnerRetention).toBe(7);

    // Distinct actor (co-owner with 7-day setting) deleting a list whose primary owner is someone else
    // (whose setting could be 90 days or Never): must NOT promise 7 days or 30 days.
    const coOwnerListRetention = resolveListTrashRetentionDays({
      members: [
        { isSelf: false, isPrimaryOwner: true },
        { isSelf: true, isPrimaryOwner: false },
      ],
      actorRetentionDays: actingCoOwnerRetention,
    });
    expect(coOwnerListRetention).toBeUndefined();
    const coOwnerCopy = trashMoveDescription('list', coOwnerListRetention);
    expect(coOwnerCopy).toContain('primary owner’s Trash retention setting');
    expect(coOwnerCopy).not.toContain('7 days');
    expect(coOwnerCopy).not.toContain('30 days');

    // Shared directory row where primary ownership is not confirmed must also stay neutral.
    const sharedRowRetention = resolveListTrashRetentionDays({
      isShared: true,
      actorRetentionDays: actingCoOwnerRetention,
    });
    expect(sharedRowRetention).toBeUndefined();
    expect(trashMoveDescription('list', sharedRowRetention)).toContain(
      'primary owner’s Trash retention setting',
    );

    // Confirmed primary owner with verified settings gets their exact retention window.
    const primaryOwnerRetention = resolveListTrashRetentionDays({
      members: [
        { isSelf: true, isPrimaryOwner: true },
        { isSelf: false, isPrimaryOwner: false },
      ],
      actorRetentionDays: 90,
    });
    expect(primaryOwnerRetention).toBe(90);
    expect(trashMoveDescription('list', primaryOwnerRetention)).toContain(
      'stays in Trash for 90 days.',
    );

    // Unshared owned directory row belongs to the primary owner and uses their verified setting.
    const unsharedOwnedRetention = resolveListTrashRetentionDays({
      isShared: false,
      actorRetentionDays: 14,
    });
    expect(unsharedOwnedRetention).toBe(14);
    expect(trashMoveDescription('list', unsharedOwnedRetention)).toContain(
      'stays in Trash for 14 days.',
    );

    // Confirmed primary owner with loading/unknown settings still stays neutral (never implies 30 days).
    const loadingPrimaryRetention = resolveListTrashRetentionDays({
      members: [{ isSelf: true, isPrimaryOwner: true }],
      actorRetentionDays: resolveTrashRetentionDays({
        records: [],
        loading: true,
        error: null,
      }),
    });
    expect(loadingPrimaryRetention).toBeUndefined();
    expect(trashMoveDescription('list', loadingPrimaryRetention)).not.toContain('30 days');
  });

  it('uses configured Trash retention copy across web and mobile delete screens while keeping permanent warnings on /trash', () => {
    const trashScreens = [
      'apps/web/app/(finance)/transaction/[id]/screen.tsx',
      'apps/web/app/(finance)/transactions/screen.tsx',
      'apps/web/app/(finance)/recurring/[recurringId]/screen.tsx',
      'apps/web/app/(finance)/goals/[id]/edit/screen.tsx',
      'apps/web/components/finance/lists/ListScreens.tsx',
      'apps/mobile/app/transaction/[id].tsx',
    ];
    for (const relPath of trashScreens) {
      const content = readFileSync(join(REPO_ROOT, relPath), 'utf8');
      expect(content).toContain('resolveTrashRetentionDays(settingsState)');
      expect(content).toContain('trashMoveDescription');
      expect(content).not.toContain('30 days');
    }

    const listScreens = readFileSync(
      join(REPO_ROOT, 'apps/web/components/finance/lists/ListScreens.tsx'),
      'utf8',
    );
    expect(listScreens).toContain('resolveListTrashRetentionDays');

    const trashPage = readFileSync(
      join(REPO_ROOT, 'apps/web/app/(finance)/trash/screen.tsx'),
      'utf8',
    );
    expect(trashPage).toContain(
      'Everything in Trash will be deleted permanently. This cannot be undone.',
    );
    expect(trashPage).toContain('This cannot be undone.');
  });
});
