import React from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Pressable } from '@finapp/ui/native';
import { router } from 'expo-router';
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
} from 'lucide-react-native';
import {
  OfflineStateNotice,
  SettingsGroup,
  SettingsHero,
  SettingsIconButton,
  SettingsScreen,
  resolveOnlineQueryState,
} from '@finapp/ui/finance';
import { Text, useTheme } from '@finapp/ui/native';
import { toast } from '@/lib/toast';
import { useLocalSync } from '@/providers/LocalSyncProvider';

type Kind = 'transaction' | 'account' | 'category' | 'budget' | 'goal' | 'recurring' | 'list';
const LABEL: Record<Kind, string> = {
  transaction: 'Transactions',
  account: 'Accounts',
  category: 'Categories',
  // Budgets trashed before they became category limits; restoring sets the category's limit.
  budget: 'Old budgets',
  goal: 'Goals',
  recurring: 'Recurring',
  list: 'Lists',
};
const ICON: Record<Kind, React.ComponentType<{ size?: number; color?: string }>> = {
  transaction: ReceiptText,
  account: Landmark,
  category: Tags,
  budget: Wallet,
  goal: Target,
  recurring: CalendarClock,
  list: List,
};
const back = () =>
  router.canGoBack() ? router.back() : router.navigate('/(tabs)/profile' as never);
const errorText = (cause: unknown) => {
  const raw = cause instanceof Error ? cause.message : '';
  if (raw.includes('ACCOUNT_IN_TRASH')) return 'Restore its account first.';
  if (raw.includes('TRASH_EMPTY_IN_PROGRESS'))
    return 'Trash is still being emptied. Try again shortly.';
  if (raw.includes('NOT_FOUND')) return 'That item is no longer in Trash.';
  return 'Something went wrong. Try again.';
};
function remaining(purgeAt: number | null) {
  if (purgeAt === null) return 'Kept until you delete it';
  const days = Math.max(0, Math.ceil((purgeAt - Date.now()) / 86_400_000));
  return days <= 1 ? 'Deleted within a day' : `Deleted in ${days} days`;
}

export default function TrashScreen() {
  const { userId, isConnected, retryNow } = useLocalSync();
  const live = Boolean(userId && isConnected);
  const { tokens } = useTheme();
  const data = useQuery(api.trash.list, live ? {} : 'skip');
  const restore = useMutation(api.trash.restore);
  const purge = useMutation(api.trash.purge);
  const empty = useMutation(api.trash.empty);
  const [filter, setFilter] = React.useState<Kind | 'all'>('all');
  const trashState = resolveOnlineQueryState({
    isConnected,
    data,
    isEmpty: (value) => value.items.length === 0,
  });
  const items = trashState === 'ready' ? (data?.items ?? []) : [];
  const visible = filter === 'all' ? items : items.filter((item) => item.kind === filter);

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
    } catch (cause) {
      toast.error(errorText(cause));
    }
  };

  return (
    <SettingsScreen
      title="Trash"
      subtitle={
        data
          ? data.retentionDays > 0
            ? `Items are deleted for good after ${data.retentionDays} ${data.retentionDays === 1 ? 'day' : 'days'}`
            : 'Items stay until you delete them'
          : 'Deleted items you can restore'
      }
      onBack={back}
      actions={
        <SettingsIconButton
          label="Trash settings"
          onPress={() => router.push('/settings/trash' as never)}
        >
          <Settings size={19} color={tokens.foreground} />
        </SettingsIconButton>
      }
    >
      <SettingsHero
        icon={
          trashState === 'offline' ? (
            <CloudOff size={22} color={tokens.foregroundMuted} />
          ) : (
            <Trash2 size={22} color={tokens.primary} />
          )
        }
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
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                Alert.alert(
                  'Empty Trash?',
                  'Delete everything in Trash for good? This can’t be undone.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Empty Trash',
                      style: 'destructive',
                      onPress: () =>
                        void run(async () => {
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
                        }, 'Trash emptied'),
                    },
                  ],
                )
              }
              style={{
                height: 36,
                paddingHorizontal: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: tokens.expense, fontWeight: '600', fontSize: 13 }}>
                Empty Trash
              </Text>
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}
        style={!isConnected ? { opacity: 0.5 } : undefined}
      >
        {(['all', 'transaction', 'account', 'category', 'goal', 'recurring', 'list'] as const).map(
          (kind) => {
            const active = isConnected && filter === kind;
            const count =
              trashState === 'offline' || trashState === 'loading'
                ? '—'
                : kind === 'all'
                  ? items.length
                  : items.filter((item) => item.kind === kind).length;
            return (
              <Pressable
                key={kind}
                accessibilityRole="tab"
                accessibilityState={{ selected: active, disabled: !isConnected }}
                disabled={!isConnected}
                onPress={() => setFilter(kind)}
                style={{
                  height: 36,
                  paddingHorizontal: 12,
                  borderRadius: 18,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  borderWidth: 1,
                  borderColor: active ? tokens.primary : tokens.borderSubtle,
                  backgroundColor: active ? `${tokens.primary}22` : 'transparent',
                }}
              >
                <Text
                  style={{
                    color: active ? tokens.foreground : tokens.foregroundMuted,
                    fontWeight: '600',
                    fontSize: 13,
                  }}
                >
                  {kind === 'all' ? 'All' : LABEL[kind]}
                </Text>
                <View
                  style={{
                    minWidth: 20,
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                    borderRadius: 999,
                    backgroundColor: tokens.surfaceSubtle,
                  }}
                >
                  <Text
                    style={{
                      color: tokens.foreground,
                      fontSize: 11,
                      fontWeight: '600',
                      textAlign: 'center',
                    }}
                  >
                    {count}
                  </Text>
                </View>
              </Pressable>
            );
          },
        )}
      </ScrollView>
      <SettingsGroup>
        {trashState === 'offline' ? (
          <OfflineStateNotice
            title="You are offline"
            description="Trash needs an internet connection to load deleted items."
            onRetry={retryNow}
            compact
          />
        ) : trashState === 'loading' ? (
          <Text style={{ padding: 16, color: tokens.foregroundMuted }}>Loading…</Text>
        ) : visible.length ? (
          visible.map((item) => {
            const Icon = ICON[item.kind as Kind] ?? Trash2;
            return (
              <View
                key={`${item.kind}:${item.id}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}
              >
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: tokens.surfaceSubtle,
                  }}
                >
                  <Icon size={18} color={tokens.foregroundMuted} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: tokens.foreground, fontWeight: '600' }}>
                    {item.title}
                  </Text>
                  <Text numberOfLines={1} style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
                    {item.subtitle} · {remaining(item.purgeAt)}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Restore ${item.title}`}
                  onPress={() =>
                    void run(
                      () => restore({ kind: item.kind, id: item.id }),
                      `${item.title} restored`,
                    )
                  }
                  style={{
                    height: 36,
                    paddingHorizontal: 12,
                    flexDirection: 'row',
                    gap: 6,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: tokens.borderSubtle,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <RotateCcw size={15} color={tokens.foreground} />
                  <Text style={{ color: tokens.foreground, fontWeight: '600', fontSize: 13 }}>
                    Restore
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${item.title} for good`}
                  onPress={() =>
                    Alert.alert(
                      `Delete “${item.title}” for good?`,
                      item.kind === 'account'
                        ? 'Its transactions are deleted too. This can’t be undone.'
                        : item.kind === 'goal'
                          ? 'Its contributions are deleted too. This can’t be undone.'
                          : item.kind === 'list'
                            ? 'The transactions themselves will remain. This can’t be undone.'
                            : 'This can’t be undone.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: () =>
                            void run(
                              () => purge({ kind: item.kind, id: item.id }),
                              `${item.title} deleted`,
                            ),
                        },
                      ],
                    )
                  }
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: tokens.borderSubtle,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Trash2 size={15} color={tokens.expense} />
                </Pressable>
              </View>
            );
          })
        ) : (
          <Text style={{ padding: 16, color: tokens.foregroundMuted }}>Nothing here.</Text>
        )}
      </SettingsGroup>
    </SettingsScreen>
  );
}
