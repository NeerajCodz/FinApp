import React from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable, Text, useTheme } from '@finapp/ui/native';
import { withAlpha } from '@finapp/ui/tokens';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { TrashItem, TrashKind } from '@convex/trash';
import {
  ArrowLeft,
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
} from 'lucide-react-native';
import { resolveOnlineQueryState } from '@finapp/ui/finance';
import { toast } from '@/lib/toast';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useLocalSync } from '@/providers/LocalSyncProvider';

const FILTERS = ['all', 'transaction', 'account', 'category', 'goal', 'recurring', 'list'] as const;
const LABEL = {
  all: 'All',
  transaction: 'Transactions',
  account: 'Accounts',
  category: 'Categories',
  goal: 'Goals',
  recurring: 'Recurring',
  list: 'Lists',
} as const;
const ICON = {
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

function TrashButton({
  label,
  accessibilityLabel,
  icon: Icon,
  tone,
  pending = false,
  disabled = false,
  onPress,
}: {
  label?: string;
  accessibilityLabel?: string;
  icon?: typeof Trash2;
  tone?: 'primary' | 'danger';
  pending?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  const color = tone === 'danger' ? tokens.expense : tokens.foreground;
  const inactive = pending || disabled;
  const accent = tone === 'danger' ? tokens.expense : tokens.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: pending }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        label ? styles.labeledButton : undefined,
        {
          borderColor: tone ? withAlpha(accent, 0.38) : tokens.borderSubtle,
          backgroundColor: tone ? withAlpha(accent, pending ? 0.16 : 0.08) : tokens.surfaceSubtle,
          opacity: disabled && !pending ? 0.5 : pressed ? 0.75 : 1,
        },
      ]}
    >
      {pending ? (
        <ActivityIndicator size="small" color={color} />
      ) : Icon ? (
        <Icon size={16} color={color} />
      ) : null}
      {label ? <Text style={[styles.buttonLabel, { color }]}>{label}</Text> : null}
    </Pressable>
  );
}

export default function TrashScreen() {
  const { userId, isConnected, retryNow } = useLocalSync();
  const live = Boolean(userId && isConnected);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const data = useQuery(api.trash.list, live ? {} : 'skip');
  const restore = useMutation(api.trash.restore);
  const purge = useMutation(api.trash.purge);
  const empty = useMutation(api.trash.empty);
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]>('all');
  const [pending, setPending] = React.useState<PendingAction | null>(null);
  const [retrying, setRetrying] = React.useState(false);
  const running = React.useRef(false);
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
  const now = Date.now();

  const run = async (operation: PendingAction, action: () => Promise<unknown>, done: string) => {
    if (!live || running.current) return;
    running.current = true;
    setPending(operation);
    try {
      await action();
      toast.success(done);
    } catch (cause) {
      toast.error(describeSyncError(cause, 'Something went wrong. Try again.'));
    } finally {
      running.current = false;
      setPending(null);
    }
  };

  const confirmEmpty = () => {
    Alert.alert('Empty Trash?', 'Delete everything in Trash for good? This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Empty Trash',
        style: 'destructive',
        onPress: () =>
          void run(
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
            'Trash emptied',
          ),
      },
    ]);
  };

  const confirmDelete = (item: TrashItem, key: string) => {
    const detail =
      item.kind === 'account'
        ? 'Its transactions are deleted too. '
        : item.kind === 'goal'
          ? 'Its contributions are deleted too. '
          : item.kind === 'list'
            ? 'The transactions themselves will remain. '
            : '';
    Alert.alert(`Delete “${item.title}” permanently?`, `${detail}This can’t be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete permanently',
        style: 'destructive',
        onPress: () =>
          void run(
            { action: 'purge', key },
            () => purge({ kind: item.kind, id: item.id }),
            `${item.title} deleted`,
          ),
      },
    ]);
  };

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryNow();
    } finally {
      setRetrying(false);
    }
  };

  const retention =
    data && data.retentionDays > 0
      ? `Auto-delete after ${data.retentionDays} ${data.retentionDays === 1 ? 'day' : 'days'}`
      : data
        ? 'Your auto-delete is off'
        : 'Trash retention';
  const muted = { color: tokens.foregroundMuted };
  const border = { borderColor: tokens.borderSubtle };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + 6,
          paddingBottom: insets.bottom + 20,
          paddingLeft: insets.left + 12,
          paddingRight: insets.right + 12,
        },
      ]}
    >
      <View style={styles.header}>
        <TrashButton
          icon={ArrowLeft}
          accessibilityLabel="Go back"
          onPress={() =>
            router.canGoBack() ? router.back() : router.navigate('/(tabs)/profile' as never)
          }
        />
        <Text accessibilityRole="header" style={styles.title}>
          Trash
        </Text>
        <TrashButton
          icon={Settings}
          accessibilityLabel="Trash settings"
          onPress={() => router.push('/settings/trash' as never)}
        />
      </View>

      <View style={[styles.retention, border, { backgroundColor: tokens.surfaceSubtle }]}>
        <CalendarClock size={17} color={tokens.primary} />
        <View style={styles.copy}>
          <Text style={styles.sectionTitle}>{retention}</Text>
          <Text style={[styles.detail, muted]}>
            Items with a deadline are deleted for good. Chat messages aren’t kept here.
          </Text>
        </View>
      </View>

      <View>
        <View style={styles.toolbar}>
          <View style={[styles.copy, styles.toolbarCopy]}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Deleted items
            </Text>
            {trashState === 'ready' || trashState === 'empty' ? (
              <Text style={[styles.detail, muted]}>
                {filter === 'all' ? items.length : `${visible.length} of ${items.length}`}{' '}
                {items.length === 1 ? 'item' : 'items'}
              </Text>
            ) : null}
          </View>
          {items.length > 0 || emptying ? (
            <TrashButton
              label={emptying ? 'Emptying…' : 'Empty Trash'}
              tone="danger"
              pending={emptying}
              disabled={!live || pending !== null}
              onPress={confirmEmpty}
            />
          ) : null}
        </View>

        <ScrollView
          horizontal
          accessibilityRole="tablist"
          accessibilityLabel="Filter Trash"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
          style={!isConnected ? styles.dimmed : undefined}
        >
          {FILTERS.map((kind) => {
            const active = isConnected && filter === kind;
            const count =
              trashState === 'offline' || trashState === 'loading'
                ? null
                : kind === 'all'
                  ? items.length
                  : (counts[kind] ?? 0);
            return (
              <Pressable
                key={kind}
                accessibilityRole="tab"
                accessibilityLabel={`${LABEL[kind]}, ${count ?? 'count unavailable'}`}
                accessibilityState={{ selected: active, disabled: !isConnected }}
                disabled={!isConnected}
                onPress={() => setFilter(kind)}
                style={({ pressed }) => [
                  styles.filter,
                  {
                    borderColor: active ? tokens.primary : tokens.borderSubtle,
                    backgroundColor: active ? withAlpha(tokens.primary, 0.12) : tokens.background,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text style={[styles.buttonLabel, !active ? muted : undefined]}>{LABEL[kind]}</Text>
                <Text style={[styles.count, muted]}>{count ?? '—'}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={[styles.ledger, border]}>
          {trashState === 'offline' ? (
            <View style={styles.ledgerRow}>
              <View style={styles.identity}>
                <CloudOff size={18} color={tokens.foregroundMuted} />
                <View style={styles.copy}>
                  <Text style={styles.sectionTitle}>Trash is unavailable offline</Text>
                  <Text style={[styles.detail, muted]}>
                    Connect to view, restore, or permanently delete items.
                  </Text>
                </View>
              </View>
              <TrashButton
                label={retrying ? 'Checking…' : 'Retry connection'}
                pending={retrying}
                onPress={() => void retry()}
              />
            </View>
          ) : trashState === 'loading' ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color={tokens.primary} />
              <Text style={muted} accessibilityLiveRegion="polite">
                Loading deleted items…
              </Text>
            </View>
          ) : visible.length ? (
            visible.map((item) => {
              const Icon = ICON[item.kind];
              const key = `${item.kind}:${item.id}`;
              const restoring = pending?.action === 'restore' && pending.key === key;
              const deleting = pending?.action === 'purge' && pending.key === key;
              return (
                <View key={key} style={[styles.ledgerRow, border, styles.divider]}>
                  <View style={styles.identity}>
                    <View style={[styles.rowIcon, { backgroundColor: tokens.surfaceSubtle }]}>
                      <Icon size={17} color={tokens.foregroundMuted} />
                    </View>
                    <View style={styles.copy}>
                      <Text style={styles.rowTitle}>{item.title}</Text>
                      <Text style={[styles.detail, muted]}>
                        {item.subtitle} · {remaining(item.purgeAt, now)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.rowActions}>
                    <TrashButton
                      label={restoring ? 'Restoring…' : 'Restore'}
                      accessibilityLabel={
                        restoring ? `Restoring ${item.title}` : `Restore ${item.title}`
                      }
                      icon={RotateCcw}
                      tone="primary"
                      pending={restoring}
                      disabled={!live || pending !== null}
                      onPress={() =>
                        void run(
                          { action: 'restore', key },
                          () => restore({ kind: item.kind, id: item.id }),
                          `${item.title} restored`,
                        )
                      }
                    />
                    <TrashButton
                      label={deleting ? 'Deleting…' : 'Delete'}
                      accessibilityLabel={
                        deleting ? `Deleting ${item.title}` : `Delete ${item.title} for good`
                      }
                      icon={Trash2}
                      tone="danger"
                      pending={deleting}
                      disabled={!live || pending !== null}
                      onPress={() => confirmDelete(item, key)}
                    />
                  </View>
                </View>
              );
            })
          ) : (
            <Text style={[styles.empty, muted]}>
              {trashState === 'empty' ? 'Trash is empty.' : 'No deleted items of this type.'}
            </Text>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 920, alignSelf: 'center', gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: 'SpaceGrotesk_600SemiBold',
    letterSpacing: -0.8,
  },
  retention: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 12,
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  sectionTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  detail: { fontSize: 13, lineHeight: 18 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  toolbarCopy: { flexBasis: 132 },
  button: {
    minWidth: 48,
    minHeight: 48,
    flexDirection: 'row',
    flexShrink: 1,
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
  },
  labeledButton: { paddingHorizontal: 10, paddingVertical: 7 },
  buttonLabel: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  filters: { gap: 6, paddingTop: 6, paddingBottom: 8 },
  filter: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 12,
  },
  count: { fontSize: 12, lineHeight: 18, fontVariant: ['tabular-nums'] },
  dimmed: { opacity: 0.55 },
  ledger: { borderBottomWidth: StyleSheet.hairlineWidth },
  ledgerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
    paddingVertical: 8,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexBasis: 220,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  rowIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, maxWidth: '100%' },
  empty: { paddingVertical: 14 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14 },
});
