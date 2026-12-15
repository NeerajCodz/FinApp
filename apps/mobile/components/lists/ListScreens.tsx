import React from 'react';
import { ScrollView, Switch, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { ArrowLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Button, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import {
  EntityColorPicker,
  EntityIcon,
  EntityIconPicker,
  OfflineStateNotice,
  resolveOnlineQueryState,
} from '@finapp/ui/finance';
import { listRole } from '@finapp/ui/finance/list-access';
import { formatMinor } from '@finapp/ui/finance/money';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useLocalSync } from '@/providers/LocalSyncProvider';

type ListId = Id<'transactionLists'>;

function ListIcon({ icon, color, size = 50 }: { icon?: string; color?: string; size?: number }) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        minWidth: size,
        borderRadius: Math.round(size / 3.2),
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.surfaceRaised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <EntityIcon
        value={icon ?? 'phosphor:ListBullets'}
        size={Math.round(size * 0.48)}
        color={color ?? tokens.primary}
      />
    </View>
  );
}

function ListHeader({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle: string;
  back?: () => void;
  action?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={back}
            style={({ pressed }) => ({ padding: 4, opacity: pressed ? 0.2 : 1 })}
          >
            <ArrowLeft size={20} color={tokens.foregroundMuted} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1, gap: 3 }}>
          <Typography variant="title" numberOfLines={1}>
            {title}
          </Typography>
          <Typography variant="caption" numberOfLines={2}>
            {subtitle}
          </Typography>
        </View>
      </View>
      {action}
    </View>
  );
}

export function ListFormScreen({ listId }: { listId?: string }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { isConnected, retryNow } = useLocalSync();
  const id = listId as ListId | undefined;
  const list = useQuery(api.lists.queries.get, id && isConnected ? { listId: id } : 'skip');
  const transactions = useQuery(api.lists.queries.transactionsForPicker, isConnected ? {} : 'skip');
  const listState = resolveOnlineQueryState({ isConnected, data: list });
  const transactionsState = resolveOnlineQueryState({ isConnected, data: transactions });
  const createList = useMutation(api.lists.mutations.create);
  const updateList = useMutation(api.lists.mutations.update);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [icon, setIcon] = React.useState('phosphor:ListBullets');
  const [color, setColor] = React.useState('#8CCF32');
  const [showCategory, setShowCategory] = React.useState(false);
  const [showDateTime, setShowDateTime] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [search, setSearch] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!list || listRole(list) !== 'owner' || list.id !== listId) return;
    setName(list.name);
    setDescription(list.description ?? '');
    setIcon(list.icon ?? 'phosphor:ListBullets');
    setColor(list.color ?? '#8CCF32');
    setShowCategory(list.showCategory ?? false);
    setShowDateTime(list.showDateTime ?? false);
    setSelectedIds(list.items.map((item) => item.id));
  }, [list, listId]);

  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = transactions ?? [];
    return term
      ? rows.filter((item) =>
          `${item.title} ${item.merchant ?? ''} ${item.categoryName ?? ''}`
            .toLowerCase()
            .includes(term),
        )
      : rows;
  }, [search, transactions]);

  async function save() {
    if (pending || !name.trim()) return;
    setPending(true);
    setError('');
    try {
      if (id) {
        await updateList({
          listId: id,
          name,
          description: description.trim() || undefined,
          icon,
          color,
          transactionIds: selectedIds,
          showCategory,
          showDateTime,
        });
        router.replace(`/lists/${encodeURIComponent(id)}` as never);
      } else {
        const createdId = await createList({
          name,
          description: description.trim() || undefined,
          icon,
          color,
          transactionIds: selectedIds,
        });
        router.replace(`/lists/${encodeURIComponent(String(createdId))}` as never);
      }
    } catch (cause) {
      setError(
        describeSyncError(cause, 'Could not save this list. Check your connection and try again.'),
      );
    } finally {
      setPending(false);
    }
  }

  function toggle(idValue: string) {
    setSelectedIds((current) =>
      current.includes(idValue)
        ? current.filter((value) => value !== idValue)
        : [...current, idValue],
    );
  }

  if (id && listState === 'offline')
    return (
      <View
        style={{
          flex: 1,
          padding: 16,
          paddingTop: insets.top + 8,
          gap: 16,
          backgroundColor: tokens.background,
        }}
      >
        <ListHeader
          title="Edit list"
          subtitle="Choose a name, icon, and the transactions to collect."
          back={() => router.back()}
        />
        <OfflineStateNotice
          description="Connect to the internet to load and edit this list."
          onRetry={retryNow}
        />
      </View>
    );
  if (id && listState === 'loading')
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Typography variant="small">Loading list…</Typography>
      </View>
    );
  if (id && (!list || listRole(list) !== 'owner'))
    return (
      <View style={{ flex: 1, padding: 20, backgroundColor: tokens.background }}>
        <Typography variant="body">This list can’t be edited from this account.</Typography>
      </View>
    );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 36,
        gap: 16,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <ListHeader
        title={id ? 'Edit list' : 'New list'}
        subtitle="Choose a name, icon, and the transactions to collect."
        back={() => router.back()}
        action={
          <Button size="sm" disabled={pending || !name.trim()} onPress={() => void save()}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        }
      />
      <View
        style={{
          padding: 16,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
          gap: 15,
        }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <ListIcon icon={icon} color={color} size={54} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
            <EntityIconPicker
              mode="phosphor"
              value={icon}
              onChange={(value) => value && setIcon(value)}
              compact
              label="Choose list icon"
            />
            <EntityColorPicker
              value={color}
              onChange={(value) => value && setColor(value)}
              compact
              label="Icon color"
            />
          </View>
        </View>
        <View style={{ gap: 6 }}>
          <Typography variant="small">List name</Typography>
          <TextInput
            value={name}
            maxLength={80}
            onChangeText={setName}
            placeholder="Weekend in Goa"
            placeholderTextColor={tokens.foregroundSubtle}
            style={{
              minHeight: 46,
              paddingHorizontal: 12,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              borderRadius: 11,
              backgroundColor: tokens.background,
              color: tokens.foreground,
            }}
          />
        </View>
        <View style={{ gap: 6 }}>
          <Typography variant="small">Description · optional</Typography>
          <TextInput
            value={description}
            maxLength={240}
            onChangeText={setDescription}
            placeholder="A short note about this list"
            placeholderTextColor={tokens.foregroundSubtle}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            style={{
              minHeight: 80,
              padding: 12,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              borderRadius: 11,
              backgroundColor: tokens.background,
              color: tokens.foreground,
            }}
          />
        </View>
        <Typography variant="caption">
          {selectedIds.length} {selectedIds.length === 1 ? 'transaction' : 'transactions'} selected
        </Typography>
        <View
          style={{ gap: 8, borderTopWidth: 1, borderTopColor: tokens.borderSubtle, paddingTop: 12 }}
        >
          <Typography variant="small">What people with access can see</Typography>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Typography variant="caption" style={{ flex: 1 }}>
              Category icon and name
            </Typography>
            <Switch
              value={showCategory}
              onValueChange={setShowCategory}
              trackColor={{ true: tokens.primary }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Typography variant="caption" style={{ flex: 1 }}>
              Transaction date and time
            </Typography>
            <Switch
              value={showDateTime}
              onValueChange={setShowDateTime}
              trackColor={{ true: tokens.primary }}
            />
          </View>
          <Typography variant="caption">Only the list owner can change these settings.</Typography>
        </View>
      </View>
      <View
        style={{
          padding: 16,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
          gap: 10,
        }}
      >
        <View style={{ gap: 3 }}>
          <Typography variant="heading">Add transactions</Typography>
          <Typography variant="caption">Select as many transactions as you need.</Typography>
        </View>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search title, merchant, or category"
          placeholderTextColor={tokens.foregroundSubtle}
          style={{
            minHeight: 44,
            paddingHorizontal: 12,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 11,
            backgroundColor: tokens.background,
            color: tokens.foreground,
          }}
        />
        {transactionsState === 'offline' ? (
          <OfflineStateNotice
            description="Connect to the internet to choose transactions for this list."
            onRetry={retryNow}
            compact
          />
        ) : transactionsState === 'loading' ? (
          <Typography variant="small">Loading transactions…</Typography>
        ) : transactionsState === 'ready' && filtered.length ? (
          filtered.map((item) => {
            const selected = selectedIds.includes(item.id);
            return (
              <Pressable
                key={item.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                onPress={() => toggle(item.id)}
                style={({ pressed }) => ({
                  minHeight: 58,
                  borderRadius: 11,
                  padding: 9,
                  backgroundColor: selected ? tokens.surfaceSubtle : 'transparent',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: selected ? tokens.primary : tokens.border,
                    backgroundColor: selected ? tokens.primary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {selected ? (
                    <Text style={{ color: tokens.primaryForeground, fontSize: 13 }}>✓</Text>
                  ) : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Typography variant="bodyLarge" numberOfLines={1}>
                    {item.title}
                  </Typography>
                  <Typography variant="caption" numberOfLines={1}>
                    {item.merchant || item.categoryName || item.type} ·{' '}
                    {new Date(item.occurredAt).toLocaleDateString()}
                  </Typography>
                </View>
                <Typography variant="small" numberOfLines={1}>
                  {formatMinor(item.amountMinor, item.currency)}
                </Typography>
              </Pressable>
            );
          })
        ) : (
          <Typography variant="small">No transactions found.</Typography>
        )}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {error}
        </Text>
      ) : null}
    </ScrollView>
  );
}
