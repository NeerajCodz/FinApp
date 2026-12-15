import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
      React.createElement(ConfirmDialogProvider, null, React.createElement(Consumer)),
    );
    expect(html).toContain('Delete transaction');
    expect(html).not.toContain('role="alertdialog"');
    expect(typeof capturedConfirm).toBe('function');
  });

  it('queues back-to-back confirm requests sequentially in FIFO order', async () => {
    const states: Array<ConfirmQueueEntry | null> = [];
    const queue = createConfirmQueue((active) => {
      states.push(active);
    });

    const firstPromise = queue.enqueue({
      title: 'Move transaction to Trash?',
      description: 'Recoverable for 30 days.',
      confirmLabel: 'Move to Trash',
      destructive: true,
    });
    const secondPromise = queue.enqueue({
      title: 'Revoke token?',
      description: 'Apps using it lose access immediately.',
      confirmLabel: 'Revoke token',
      destructive: true,
    });

    const firstActive = queue.getActive();
    expect(firstActive?.options.title).toBe('Move transaction to Trash?');

    // Confirming the first dialog advances to the second dialog.
    queue.settle(firstActive!.id, true);
    expect(await firstPromise).toBe(true);

    // Calling settle again with the first dialog's id (e.g. AlertDialog calling onClose after onConfirm)
    // must be a no-op and must not dismiss the second queued dialog.
    queue.settle(firstActive!.id, false);
    const secondActive = queue.getActive();
    expect(secondActive?.options.title).toBe('Revoke token?');

    // Dismissing the second dialog resolves false and returns queue to idle.
    queue.settle(secondActive!.id, false);
    expect(await secondPromise).toBe(false);
    expect(queue.getActive()).toBeNull();
    expect(states.map((entry) => entry?.options.title ?? null)).toEqual([
      'Move transaction to Trash?',
      'Revoke token?',
      null,
    ]);
  });

  it('resolves active and queued confirmations to false on cancelAll (unmount cleanup)', async () => {
    const queue = createConfirmQueue(() => {});
    const p1 = queue.enqueue({ title: 'First?' });
    const p2 = queue.enqueue({ title: 'Second?' });

    queue.cancelAll();
    expect(await Promise.all([p1, p2])).toEqual([false, false]);
    expect(queue.getActive()).toBeNull();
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

  it('uses 30-day Trash recovery copy for web and mobile transaction deletes while keeping permanent warnings on /trash', () => {
    const webDetail = readFileSync(
      join(REPO_ROOT, 'apps/web/app/(finance)/transaction/[id]/screen.tsx'),
      'utf8',
    );
    const webBulk = readFileSync(
      join(REPO_ROOT, 'apps/web/app/(finance)/transactions/screen.tsx'),
      'utf8',
    );
    const mobileDetail = readFileSync(
      join(REPO_ROOT, 'apps/mobile/app/transaction/[id].tsx'),
      'utf8',
    );
    const trashPage = readFileSync(
      join(REPO_ROOT, 'apps/web/app/(finance)/trash/screen.tsx'),
      'utf8',
    );

    expect(webDetail).toContain('Move transaction to Trash?');
    expect(webDetail).toContain('30 days');
    expect(webBulk).toContain('to Trash?');
    expect(webBulk).toContain('30 days');
    expect(mobileDetail).toContain('Move transaction to Trash?');
    expect(mobileDetail).toContain('30 days');
    expect(trashPage).toContain('This cannot be undone.');
  });
});
