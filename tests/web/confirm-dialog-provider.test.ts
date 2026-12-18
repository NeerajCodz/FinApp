import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TRASH_RETENTION_DAYS,
  formatTrashRetentionDuration,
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

  it('formats Trash recovery copy to match configured retention days including 1 day and Never (0)', () => {
    expect(resolveTrashRetentionDays([])).toBe(DEFAULT_TRASH_RETENTION_DAYS);
    expect(resolveTrashRetentionDays([{ trashRetentionDays: 7, updatedAt: 100 }])).toBe(7);
    expect(
      resolveTrashRetentionDays([
        { trashRetentionDays: 14, updatedAt: 100 },
        { trashRetentionDays: 0, updatedAt: 200 },
      ]),
    ).toBe(0);
    expect(resolveTrashRetentionDays([{ trashRetentionDays: -5, updatedAt: 100 }])).toBe(30);

    expect(formatTrashRetentionDuration(1)).toBe('1 day');
    expect(formatTrashRetentionDuration(14)).toBe('14 days');

    expect(trashMoveDescription('transaction', 1)).toContain('1 day before permanent removal');
    expect(trashMoveDescription('transactions', 7)).toContain('7 days before permanent removal');
    expect(trashMoveDescription('recurring', 60)).toContain('60 days before permanent removal');
    expect(trashMoveDescription('goal', 90)).toContain('90 days before permanent removal');
    expect(trashMoveDescription('list', 14)).toContain('stays in Trash for 14 days.');

    expect(trashMoveDescription('transaction', 0)).toContain('until you permanently delete it');
    expect(trashMoveDescription('transactions', 0)).toContain('until you permanently delete them');
    expect(trashMoveDescription('list', 0)).toContain('until you permanently delete it');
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
      expect(content).toContain('resolveTrashRetentionDays');
      expect(content).toContain('trashMoveDescription');
      expect(content).not.toContain('30 days');
    }

    const trashPage = readFileSync(
      join(REPO_ROOT, 'apps/web/app/(finance)/trash/screen.tsx'),
      'utf8',
    );
    expect(trashPage).toContain('This cannot be undone.');
  });
});
