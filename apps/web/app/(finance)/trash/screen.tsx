'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { TrashItem, TrashKind } from '@convex/trash';
import {
  ArrowLeft,
  CalendarClock,
  Landmark,
  List,
  LoaderCircle,
  ReceiptText,
  RotateCcw,
  Settings,
  Tags,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react';
import { OfflineStateNotice, resolveOnlineQueryState } from '@finapp/ui/finance';
import { ListSkeleton, useConfirm, useRovingFocus } from '@finapp/ui/web';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import styles from './trash.module.css';
import layout from './TrashLayout.module.css';

const FILTER_KINDS = [
  'all',
  'transaction',
  'account',
  'category',
  'goal',
  'recurring',
  'list',
] as const;
const LABEL = {
  all: 'All',
  transaction: 'Transactions',
  account: 'Accounts',
  category: 'Categories',
  goal: 'Goals',
  recurring: 'Recurring',
  list: 'Lists',
} as const;
const KIND_ICON = {
  transaction: ReceiptText,
  account: Landmark,
  category: Tags,
  budget: Wallet,
  goal: Target,
  recurring: CalendarClock,
  list: List,
} satisfies Record<TrashKind, typeof Trash2>;

type PendingAction = { action: 'empty' } | { action: 'restore' | 'purge'; key: string };

function remaining(purgeAt: number | null, now: number) {
  if (purgeAt === null) return 'Kept until you delete it';
  const days = Math.max(0, Math.ceil((purgeAt - now) / 86_400_000));
  return days <= 1 ? 'Deleted within a day' : `Deleted in ${days} days`;
}

/** Trash: restore or permanently delete finance records and transaction lists. */
export default function TrashPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const { userId, isConnected, retryNow } = useBrowserSync();
  const live = Boolean(userId && isConnected);
  const [filter, setFilter] = React.useState<(typeof FILTER_KINDS)[number]>('all');
  const tabsId = React.useId();
  const filterTabs = useRovingFocus<HTMLButtonElement>({
    count: FILTER_KINDS.length,
    activeIndex: FILTER_KINDS.indexOf(filter),
    isDisabled: () => !isConnected,
    orientation: 'horizontal',
    onActiveIndexChange: (index) => {
      const next = FILTER_KINDS[index];
      if (next) setFilter(next);
    },
  });
  const data = useQuery(api.trash.list, live ? {} : 'skip');
  const restore = useMutation(api.trash.restore);
  const purge = useMutation(api.trash.purge);
  const empty = useMutation(api.trash.empty);
  const [pending, setPending] = React.useState<PendingAction | null>(null);
  const [message, setMessage] = React.useState('');
  const running = React.useRef(false);
  if (!userId)
    return (
      <FinanceSignedOut
        section="TRASH"
        title="Deleted items wait here."
        description="Sign in to restore or permanently delete what you removed."
      />
    );

  const trashState = resolveOnlineQueryState({
    isConnected,
    data,
    isEmpty: (value) => value.items.length === 0,
  });
  const items = trashState === 'ready' ? (data?.items ?? []) : [];
  const counts: Partial<Record<TrashKind, number>> = {};
  for (const item of items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  const visible = filter === 'all' ? items : items.filter((item) => item.kind === filter);
  const emptying = pending?.action === 'empty';
  const disabled = pending !== null || !live;
  const now = Date.now();

  const act = async (operation: PendingAction, run: () => Promise<unknown>, done: string) => {
    if (!live || running.current) return;
    running.current = true;
    setPending(operation);
    setMessage('');
    try {
      await run();
      setMessage(done);
    } catch (cause) {
      setMessage(describeSyncError(cause, 'Something went wrong. Try again.'));
    } finally {
      running.current = false;
      setPending(null);
    }
  };

  const confirmEmpty = async () => {
    const confirmed = await confirm({
      title: 'Empty Trash?',
      description: 'Everything in Trash will be deleted permanently. This cannot be undone.',
      confirmLabel: 'Empty Trash',
      destructive: true,
    });
    if (!confirmed) return;
    void act(
      { action: 'empty' },
      async () => {
        for (let round = 0; round < 50; round += 1) {
          const result = await empty({});
          if (result.inProgress) {
            const { promise, resolve } = Promise.withResolvers<void>();
            setTimeout(resolve, 1_000);
            await promise;
          } else if (!result.more) {
            return;
          }
        }
        throw new Error('TRASH_EMPTY_IN_PROGRESS');
      },
      'Trash emptied.',
    );
  };

  const confirmDelete = async (item: TrashItem, key: string) => {
    const detail =
      item.kind === 'account'
        ? 'Its transactions are deleted too. '
        : item.kind === 'goal'
          ? 'Its contributions are deleted too. '
          : item.kind === 'list'
            ? 'The transactions themselves will remain. '
            : '';
    const confirmed = await confirm({
      title: `Delete “${item.title}” permanently?`,
      description: `${detail}This cannot be undone.`,
      confirmLabel: 'Delete permanently',
      destructive: true,
    });
    if (!confirmed) return;
    void act(
      { action: 'purge', key },
      () => purge({ kind: item.kind, id: item.id }),
      `${item.title} deleted for good.`,
    );
  };

  const retention =
    data && data.retentionDays > 0
      ? `Auto-delete after ${data.retentionDays} ${data.retentionDays === 1 ? 'day' : 'days'}`
      : data
        ? 'Your auto-delete is off'
        : 'Trash retention';

  return (
    <div className={layout.page}>
      <header className={layout.header}>
        <button
          type="button"
          className={layout.iconButton}
          aria-label="Go back"
          onClick={() => router.back()}
        >
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <h1>Trash</h1>
        <button
          type="button"
          className={layout.iconButton}
          aria-label="Trash settings"
          title="Trash settings"
          onClick={() => router.push('/settings/trash')}
        >
          <Settings size={19} aria-hidden="true" />
        </button>
      </header>

      <div className={layout.retention}>
        <CalendarClock size={18} aria-hidden="true" />
        <div>
          <strong>{retention}</strong>
          <p>Items with a deadline are deleted for good. Chat messages aren’t kept here.</p>
        </div>
      </div>

      <section aria-labelledby={`${tabsId}-heading`} className={layout.ledger}>
        <div className={layout.toolbar}>
          <div className={layout.toolbarCopy}>
            <h2 id={`${tabsId}-heading`}>Deleted items</h2>
            {trashState === 'ready' || trashState === 'empty' ? (
              <p>
                {filter === 'all' ? items.length : `${visible.length} of ${items.length}`}{' '}
                {items.length === 1 ? 'item' : 'items'}
              </p>
            ) : null}
          </div>
          {items.length > 0 || emptying ? (
            <button
              type="button"
              className={`${styles.danger} ${layout.command}`}
              disabled={disabled}
              aria-busy={emptying || undefined}
              onClick={() => void confirmEmpty()}
            >
              {emptying ? (
                <LoaderCircle className={layout.spinner} size={16} aria-hidden="true" />
              ) : null}
              <span>{emptying ? 'Emptying…' : 'Empty Trash'}</span>
            </button>
          ) : null}
        </div>

        <div
          className={`${styles.filters} ${layout.filterRail}`}
          role="tablist"
          aria-label="Filter Trash"
          aria-disabled={!isConnected || undefined}
          data-offline={!isConnected || undefined}
          onKeyDown={filterTabs.onKeyDown}
        >
          {FILTER_KINDS.map((kind, index) => {
            const itemProps = filterTabs.getItemProps(index);
            const active = isConnected && filter === kind;
            return (
              <button
                key={kind}
                id={`${tabsId}-tab-${kind}`}
                ref={itemProps.ref}
                type="button"
                role="tab"
                disabled={!isConnected}
                aria-selected={active}
                aria-controls={`${tabsId}-panel`}
                tabIndex={itemProps.tabIndex}
                data-active={active || undefined}
                onClick={() => setFilter(kind)}
              >
                {LABEL[kind]}
                <span>
                  {trashState === 'offline' || trashState === 'loading'
                    ? '—'
                    : kind === 'all'
                      ? items.length
                      : (counts[kind] ?? 0)}
                </span>
              </button>
            );
          })}
        </div>

        <div role="status">
          {message ? <p className={`${styles.message} ${layout.feedback}`}>{message}</p> : null}
        </div>

        <section id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-tab-${filter}`}>
          {trashState === 'offline' ? (
            <OfflineStateNotice
              title="Trash is unavailable offline"
              description="Connect to view, restore, or permanently delete items."
              onRetry={retryNow}
              className={layout.offline}
              compact
            />
          ) : trashState === 'loading' ? (
            <div className={layout.loading}>
              <ListSkeleton rows={4} label="Loading deleted items" />
            </div>
          ) : visible.length ? (
            <ul className={layout.list} role="list">
              {visible.map((item) => {
                const Icon = KIND_ICON[item.kind];
                const key = `${item.kind}:${item.id}`;
                const restoring = pending?.action === 'restore' && pending.key === key;
                const deleting = pending?.action === 'purge' && pending.key === key;
                const RestoreIcon = restoring ? LoaderCircle : RotateCcw;
                const DeleteIcon = deleting ? LoaderCircle : Trash2;
                return (
                  <li key={key} className={`${styles.item} ${layout.row}`}>
                    <div className={layout.identity}>
                      <span className={styles.icon} aria-hidden="true">
                        <Icon size={17} />
                      </span>
                      <div className={`${styles.text} ${layout.copy}`}>
                        <strong>{item.title}</strong>
                        <small>
                          {item.subtitle} · {remaining(item.purgeAt, now)}
                        </small>
                      </div>
                    </div>
                    <div className={`${styles.actions} ${layout.rowActions}`}>
                      <button
                        type="button"
                        className={layout.command}
                        aria-label={restoring ? `Restoring ${item.title}` : `Restore ${item.title}`}
                        aria-busy={restoring || undefined}
                        disabled={disabled}
                        onClick={() =>
                          void act(
                            { action: 'restore', key },
                            () => restore({ kind: item.kind, id: item.id }),
                            `${item.title} restored.`,
                          )
                        }
                      >
                        <RestoreIcon
                          className={restoring ? layout.spinner : undefined}
                          size={16}
                          aria-hidden="true"
                        />
                        <span>{restoring ? 'Restoring…' : 'Restore'}</span>
                      </button>
                      <button
                        type="button"
                        className={layout.command}
                        data-danger
                        aria-label={
                          deleting ? `Deleting ${item.title}` : `Delete ${item.title} for good`
                        }
                        aria-busy={deleting || undefined}
                        disabled={disabled}
                        onClick={() => void confirmDelete(item, key)}
                      >
                        <DeleteIcon
                          className={deleting ? layout.spinner : undefined}
                          size={16}
                          aria-hidden="true"
                        />
                        <span>{deleting ? 'Deleting…' : 'Delete'}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.empty}>
              {trashState === 'empty' ? 'Trash is empty.' : 'No deleted items of this type.'}
            </p>
          )}
        </section>
      </section>
    </div>
  );
}
