import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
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

const require = createRequire(import.meta.url);
const domino = require('domino') as {
  createWindow: (html: string) => Window & {
    Event: typeof Event;
    HTMLElement: typeof HTMLElement;
    Element: typeof Element;
    Node: typeof Node;
  };
};

type MountedHarness = {
  container: HTMLElement;
  document: Document;
  render: (element: React.ReactElement) => Promise<void>;
  click: (element: Element | null) => Promise<void>;
  unmount: () => Promise<void>;
};

async function mountReactTree(initialElement: React.ReactElement): Promise<MountedHarness> {
  const win = domino.createWindow('<!doctype html><html><body><div id="root"></div></body></html>');
  const proto = win.HTMLElement.prototype as HTMLElement & { focus?: () => void };
  if (typeof proto.focus !== 'function') {
    proto.focus = function focus(this: HTMLElement) {
      Object.defineProperty(win.document, 'activeElement', {
        configurable: true,
        value: this,
      });
    };
  }

  const prevGlobals = {
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Element: globalThis.Element,
    Node: globalThis.Node,
    Event: globalThis.Event,
  };

  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: win.document });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: win.HTMLElement });
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: win.Element });
  Object.defineProperty(globalThis, 'Node', { configurable: true, value: win.Node });
  Object.defineProperty(globalThis, 'Event', { configurable: true, value: win.Event });

  const container = win.document.getElementById('root')!;
  let root: Root | null = createRoot(container);

  const flushAct = async (fn: () => void | Promise<void>) => {
    await React.act(async () => {
      await fn();
    });
  };

  await flushAct(() => {
    root!.render(initialElement);
  });

  return {
    container,
    document: win.document,
    render: async (element: React.ReactElement) => {
      await flushAct(() => {
        root!.render(element);
      });
    },
    click: async (element: Element | null) => {
      if (!element) {
        throw new Error('Expected element to click, received null');
      }
      await flushAct(() => {
        const event = new win.Event('click', { bubbles: true, cancelable: true });
        element.dispatchEvent(event);
      });
    },
    unmount: async () => {
      try {
        if (root) {
          await flushAct(() => {
            root!.unmount();
          });
          root = null;
        }
      } finally {
        (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT =
          prevGlobals.IS_REACT_ACT_ENVIRONMENT;
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          value: prevGlobals.window,
        });
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          value: prevGlobals.document,
        });
        Object.defineProperty(globalThis, 'HTMLElement', {
          configurable: true,
          value: prevGlobals.HTMLElement,
        });
        Object.defineProperty(globalThis, 'Element', {
          configurable: true,
          value: prevGlobals.Element,
        });
        Object.defineProperty(globalThis, 'Node', { configurable: true, value: prevGlobals.Node });
        Object.defineProperty(globalThis, 'Event', {
          configurable: true,
          value: prevGlobals.Event,
        });
      }
    },
  };
}

function findButtonByText(container: ParentNode, label: string): HTMLButtonElement | null {
  const buttons = Array.from(container.querySelectorAll('button'));
  return (
    (buttons.find((button) => (button.textContent ?? '').trim() === label) as
      HTMLButtonElement | undefined) ?? null
  );
}

const REPO_ROOT = resolve(__dirname, '../..');

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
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
      React.createElement(ConfirmDialogProvider, {
        resetKey: '/transactions::user-1',
        children: React.createElement(Consumer),
      }),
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
      'apps/web/app/(finance)/activity/screen.tsx',
      'apps/mobile/app/(tabs)/activity.tsx',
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

describe('ConfirmDialogProvider mounted React lifecycle', () => {
  it('cancels a pending confirmation when the originating screen changes via resetKey', async () => {
    const syntheticAction = vi.fn<(screen: string) => void>();
    const results: boolean[] = [];

    function SyntheticScreen({ screen }: { screen: string }) {
      const confirm = useConfirm();
      return React.createElement(
        'button',
        {
          type: 'button',
          onClick: () => {
            void confirm({
              title: 'Archive synthetic item?',
              description: 'Synthetic non-destructive test prompt.',
              confirmLabel: 'Archive item',
              destructive: true,
            }).then((confirmed) => {
              results.push(confirmed);
              if (confirmed) syntheticAction(screen);
            });
          },
        },
        `Trigger on ${screen}`,
      );
    }

    function Harness({ screen, actor }: { screen: string; actor: string }) {
      return React.createElement(ConfirmDialogProvider, {
        resetKey: `${screen}::${actor}`,
        children:
          screen === '/transactions'
            ? React.createElement(SyntheticScreen, { screen })
            : React.createElement('div', null, 'Destination screen'),
      });
    }

    const mounted = await mountReactTree(
      React.createElement(Harness, { screen: '/transactions', actor: 'actor-1' }),
    );
    try {
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);

      await mounted.click(findButtonByText(mounted.container, 'Trigger on /transactions'));
      const dialog = mounted.container.querySelector('[role="alertdialog"]');
      expect(dialog).toBeTruthy();
      expect(dialog?.textContent).toContain('Archive synthetic item?');
      expect(results).toEqual([]);

      await mounted.render(React.createElement(Harness, { screen: '/goals', actor: 'actor-1' }));

      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
      expect(results).toEqual([false]);
      expect(syntheticAction).not.toHaveBeenCalled();
    } finally {
      await mounted.unmount();
    }
  });

  it('cancels a pending confirmation when its originating screen component unmounts without a resetKey change', async () => {
    const syntheticAction = vi.fn();
    const results: boolean[] = [];

    function OriginatingSubScreen() {
      const confirm = useConfirm();
      return React.createElement(
        'button',
        {
          type: 'button',
          onClick: () => {
            void confirm({
              title: 'Run synthetic sub-screen action?',
              confirmLabel: 'Proceed',
            }).then((confirmed) => {
              results.push(confirmed);
              if (confirmed) syntheticAction();
            });
          },
        },
        'Open sub-screen prompt',
      );
    }

    function Harness({ showScreen }: { showScreen: boolean }) {
      return React.createElement(ConfirmDialogProvider, {
        resetKey: '/lists::actor-1',
        children: showScreen
          ? React.createElement(OriginatingSubScreen)
          : React.createElement('span', null, 'Sub-screen closed'),
      });
    }

    const mounted = await mountReactTree(React.createElement(Harness, { showScreen: true }));
    try {
      await mounted.click(findButtonByText(mounted.container, 'Open sub-screen prompt'));
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
      expect(results).toEqual([]);

      await mounted.render(React.createElement(Harness, { showScreen: false }));

      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
      expect(results).toEqual([false]);
      expect(syntheticAction).not.toHaveBeenCalled();
    } finally {
      await mounted.unmount();
    }
  });

  it('cancels a pending confirmation when the active actor switches or signs out', async () => {
    const syntheticAction = vi.fn<(actor: string) => void>();
    const results: boolean[] = [];

    function ActorScopedTrigger({ actor }: { actor: string }) {
      const confirm = useConfirm();
      return React.createElement(
        'button',
        {
          type: 'button',
          onClick: () => {
            void confirm({
              title: `Confirm synthetic action for ${actor}?`,
              confirmLabel: 'Confirm action',
            }).then((confirmed) => {
              results.push(confirmed);
              if (confirmed) syntheticAction(actor);
            });
          },
        },
        'Trigger actor action',
      );
    }

    function Harness({ actor }: { actor: string }) {
      return React.createElement(ConfirmDialogProvider, {
        resetKey: `/transactions::${actor}`,
        children: React.createElement(ActorScopedTrigger, { actor }),
      });
    }

    const mounted = await mountReactTree(React.createElement(Harness, { actor: 'actor-1' }));
    try {
      // Open prompt for actor-1, then switch to actor-2 before settling.
      await mounted.click(findButtonByText(mounted.container, 'Trigger actor action'));
      expect(mounted.container.querySelector('[role="alertdialog"]')?.textContent).toContain(
        'Confirm synthetic action for actor-1?',
      );

      await mounted.render(React.createElement(Harness, { actor: 'actor-2' }));
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
      expect(results).toEqual([false]);
      expect(syntheticAction).not.toHaveBeenCalled();

      // Open prompt for actor-2, then sign out (empty actor) before settling.
      await mounted.click(findButtonByText(mounted.container, 'Trigger actor action'));
      expect(mounted.container.querySelector('[role="alertdialog"]')?.textContent).toContain(
        'Confirm synthetic action for actor-2?',
      );

      await mounted.render(React.createElement(Harness, { actor: '' }));
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
      expect(results).toEqual([false, false]);
      expect(syntheticAction).not.toHaveBeenCalled();
    } finally {
      await mounted.unmount();
    }
  });

  it('allows only one same-action confirmation while active and runs the synthetic callback once', async () => {
    const syntheticAction = vi.fn<(attempt: number) => void>();
    const settledResults: Array<{ attempt: number; confirmed: boolean }> = [];
    let attemptCounter = 0;

    function SameActionTrigger() {
      const confirm = useConfirm();
      return React.createElement(
        'button',
        {
          type: 'button',
          onClick: () => {
            const attempt = ++attemptCounter;
            void confirm({
              title: 'Run synthetic action?',
              description: 'Only one confirmation should be active for repeated triggers.',
              confirmLabel: 'Run action',
              cancelLabel: 'Cancel',
            }).then((confirmed) => {
              settledResults.push({ attempt, confirmed });
              if (confirmed) syntheticAction(attempt);
            });
          },
        },
        'Trigger synthetic action',
      );
    }

    const mounted = await mountReactTree(
      React.createElement(ConfirmDialogProvider, {
        resetKey: '/transactions::actor-1',
        children: React.createElement(SameActionTrigger),
      }),
    );

    try {
      const triggerButton = findButtonByText(mounted.container, 'Trigger synthetic action');
      // Rapidly trigger the same action twice before the first prompt settles.
      await mounted.click(triggerButton);
      await mounted.click(triggerButton);

      const dialogs = mounted.container.querySelectorAll('[role="alertdialog"]');
      expect(dialogs).toHaveLength(1);
      // Second trigger was immediately rejected with false while the first remains pending.
      expect(settledResults).toEqual([{ attempt: 2, confirmed: false }]);
      expect(syntheticAction).not.toHaveBeenCalled();

      // Confirming the active dialog settles attempt 1 to true and executes the callback once.
      await mounted.click(findButtonByText(mounted.container, 'Run action'));
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
      expect(settledResults).toEqual([
        { attempt: 2, confirmed: false },
        { attempt: 1, confirmed: true },
      ]);
      expect(syntheticAction).toHaveBeenCalledTimes(1);
      expect(syntheticAction).toHaveBeenCalledWith(1);

      // Once settled, a subsequent trigger opens a fresh confirmation cleanly.
      await mounted.click(triggerButton);
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
      await mounted.click(findButtonByText(mounted.container, 'Cancel'));
      expect(mounted.container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
      expect(settledResults).toEqual([
        { attempt: 2, confirmed: false },
        { attempt: 1, confirmed: true },
        { attempt: 3, confirmed: false },
      ]);
      expect(syntheticAction).toHaveBeenCalledTimes(1);
    } finally {
      await mounted.unmount();
    }
  });
});
