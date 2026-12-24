'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  CalendarClock,
  CloudOff,
  Landmark,
  List,
  ReceiptText,
  RotateCcw,
  Settings,
  Tags,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  OfflineStateNotice,
  SettingsGroup,
  SettingsHero,
  SettingsIconButton,
  SettingsShell,
  resolveOnlineQueryState,
} from '@finapp/ui/finance';
import { ListSkeleton, useConfirm, useRovingFocus } from '@finapp/ui/web';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import styles from './trash.module.css';

type Kind = 'transaction' | 'account' | 'category' | 'budget' | 'goal' | 'recurring' | 'list';
const KIND_LABEL: Record<Kind, string> = {
  transaction: 'Transactions',
  account: 'Accounts',
  category: 'Categories',
  // Budgets trashed before they became category limits; restoring sets the category's limit.
  budget: 'Old budgets',
  goal: 'Goals',
  recurring: 'Recurring',
  list: 'Lists',
};
const KIND_ICON: Record<Kind, React.ComponentType<{ size?: number }>> = {
  transaction: ReceiptText,
  account: Landmark,
  category: Tags,
  budget: Wallet,
  goal: Target,
  recurring: CalendarClock,
  list: List,
};

const messageFor = (cause: unknown) => describeSyncError(cause, 'Something went wrong. Try again.');

function remaining(purgeAt: number | null, now: number) {
  if (purgeAt === null) return 'Kept until you delete it';
  const days = Math.max(0, Math.ceil((purgeAt - now) / 86_400_000));
  return days <= 1 ? 'Deleted for good within a day' : `Deleted for good in ${days} days`;
}

const FILTER_KINDS = [
  'all',
  'transaction',
  'account',
  'category',
  'goal',
  'recurring',
  'list',
] as const;

/** Trash: restore or permanently delete finance records and transaction lists. */
export default function TrashPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const { userId, isConnected, retryNow } = useBrowserSync();
  const live = Boolean(userId && isConnected);
  const [filter, setFilter] = React.useState<Kind | 'all'>('all');
  const tabsId = React.useId();
  const filterTabs = useRovingFocus<HTMLButtonElement>({
    count: FILTER_KINDS.length,
    activeIndex: FILTER_KINDS.findIndex((kind) => kind === filter),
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
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState('');
  const now = Date.now();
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
  const counts = items.reduce<Record<string, number>>((acc, item) => {
    acc[item.kind] = (acc[item.kind] ?? 0) + 1;
    return acc;
  }, {});
  const visible = filter === 'all' ? items : items.filter((item) => item.kind === filter);

  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key);
    setMessage('');
    try {
      await run();
      setMessage(done);
    } catch (cause) {
      setMessage(messageFor(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsShell
      title="Trash"
      subtitle={
        data
          ? data.retentionDays > 0
            ? `Items are deleted for good after ${data.retentionDays} ${data.retentionDays === 1 ? 'day' : 'days'}`
            : 'Items stay until you delete them'
          : 'Deleted items you can restore'
      }
      onBack={() => router.back()}
      actions={
        <SettingsIconButton label="Trash settings" onPress={() => router.push('/settings/trash')}>
          <Settings size={19} aria-hidden="true" />
        </SettingsIconButton>
      }
      wide
    >
      <SettingsHero
        icon={trashState === 'offline' ? <CloudOff size={24} /> : <Trash2 size={24} />}
        title={
          trashState === 'offline'
            ? 'Trash unavailable offline'
            : trashState === 'loading'
              ? 'Loading Trash…'
              : items.length
                ? `${items.length} ${items.length === 1 ? 'item' : 'items'} in Trash`
                : 'Trash is empty'
        }
        description={
          trashState === 'offline'
            ? 'Your deleted items are safe in the cloud. Connect to the internet to view, restore, or permanently delete them.'
            : 'Restore brings an item back exactly as it was. Chat messages aren’t kept in Trash.'
        }
        action={
          trashState === 'ready' && items.length ? (
            <button
              type="button"
              className={styles.danger}
              disabled={busy !== null || !live}
              onClick={async () => {
                if (busy !== null || !live) return;
                const confirmed = await confirm({
                  title: 'Empty Trash?',
                  description:
                    'Everything in Trash will be deleted permanently. This cannot be undone.',
                  confirmLabel: 'Empty Trash',
                  destructive: true,
                });
                if (!confirmed) return;
                void act(
                  'empty',
                  async () => {
                    let complete = false;
                    for (let round = 0; round < 50; round += 1) {
                      const result = await empty({});
                      if (result.inProgress) {
                        await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
                        continue;
                      }
                      if (!result.more) {
                        complete = true;
                        break;
                      }
                    }
                    if (!complete) throw new Error('TRASH_EMPTY_IN_PROGRESS');
                  },
                  'Trash emptied.',
                );
              }}
            >
              Empty Trash
            </button>
          ) : undefined
        }
      />

      <div
        className={styles.filters}
        role="tablist"
        aria-label="Filter Trash"
        aria-disabled={!isConnected || undefined}
        data-offline={!isConnected || undefined}
        onKeyDown={filterTabs.onKeyDown}
        data-span
      >
        {FILTER_KINDS.map((kind, index) => {
          const itemProps = filterTabs.getItemProps(index);
          return (
            <button
              key={kind}
              id={`${tabsId}-tab-${kind}`}
              ref={itemProps.ref}
              type="button"
              role="tab"
              disabled={!isConnected}
              aria-selected={isConnected && filter === kind}
              aria-controls={`${tabsId}-panel`}
              tabIndex={itemProps.tabIndex}
              data-active={(isConnected && filter === kind) || undefined}
              onClick={() => setFilter(kind)}
            >
              {kind === 'all' ? 'All' : KIND_LABEL[kind]}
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

      {message ? (
        <p role="status" className={styles.message} data-span>
          {message}
        </p>
      ) : null}

      <SettingsGroup
        span
        id={`${tabsId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-tab-${filter}`}
      >
        {trashState === 'offline' ? (
          <OfflineStateNotice
            title="You are offline"
            description="Trash needs an internet connection to load deleted items."
            onRetry={retryNow}
            compact
          />
        ) : trashState === 'loading' ? (
          <div style={{ padding: '16px 18px' }}>
            <ListSkeleton rows={4} label="Loading deleted items" />
          </div>
        ) : visible.length ? (
          visible.map((item) => {
            const Icon = KIND_ICON[item.kind as Kind] ?? Trash2;
            const key = `${item.kind}:${item.id}`;
            return (
              <div key={key} className={styles.item}>
                <span className={styles.icon} aria-hidden>
                  <Icon size={18} />
                </span>
                <div className={styles.text}>
                  <strong>{item.title}</strong>
                  <small>
                    {item.subtitle} · {remaining(item.purgeAt, now)}
                  </small>
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void act(
                        key,
                        () => restore({ kind: item.kind, id: item.id }),
                        `${item.title} restored.`,
                      )
                    }
                  >
                    <RotateCcw size={15} aria-hidden /> Restore
                  </button>
                  <button
                    type="button"
                    data-danger
                    aria-label={`Delete ${item.title} for good`}
                    disabled={busy !== null}
                    onClick={async () => {
                      if (busy !== null) return;
                      const extra =
                        item.kind === 'account'
                          ? 'Its transactions are deleted too. '
                          : item.kind === 'goal'
                            ? 'Its contributions are deleted too. '
                            : item.kind === 'list'
                              ? 'The transactions themselves will remain. '
                              : '';
                      const confirmed = await confirm({
                        title: `Delete “${item.title}” permanently?`,
                        description: `${extra}This cannot be undone.`,
                        confirmLabel: 'Delete permanently',
                        destructive: true,
                      });
                      if (!confirmed) return;
                      void act(
                        key,
                        () => purge({ kind: item.kind, id: item.id }),
                        `${item.title} deleted for good.`,
                      );
                    }}
                  >
                    <Trash2 size={15} aria-hidden />
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <p className={styles.empty}>Nothing here.</p>
        )}
      </SettingsGroup>
    </SettingsShell>
  );
}
