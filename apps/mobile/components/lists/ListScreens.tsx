import React from 'react';
import { ScrollView, Switch, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { ArrowLeft, Check } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Button, IconButton, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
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

export function ListPickerRow({
  title,
  subtitle,
  amount,
  selected,
  onToggle,
}: {
  title: string;
  subtitle?: string;
  amount: string;
  selected: boolean;
  onToggle: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={[title, subtitle, amount].filter(Boolean).join(', ')}
      accessibilityState={{ checked: selected }}
      onPress={onToggle}
      style={({ pressed }) => ({
        minHeight: 52,
        paddingVertical: 7,
        borderBottomWidth: 1,
        borderBottomColor: tokens.borderSubtle,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 5,
          borderWidth: 1,
          borderColor: selected ? tokens.primary : tokens.border,
          backgroundColor: selected ? tokens.primary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected ? <Check size={14} color={tokens.primaryForeground} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Typography variant="small" numberOfLines={2}>
          {title}
        </Typography>
        {subtitle ? <Typography variant="caption">{subtitle}</Typography> : null}
      </View>
      <Typography
        variant="small"
        style={{ maxWidth: '46%', textAlign: 'right', fontVariant: ['tabular-nums'] }}
      >
        {amount}
      </Typography>
    </Pressable>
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
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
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
    setSelectedIds(new Set(list.items.map((item) => item.id)));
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
  const editing = id && list && listRole(list) === 'owner' ? list : null;
  const canSave = !pending && name.trim().length > 0 && (!id || Boolean(editing));

  async function save() {
    if (!canSave) return;
    setPending(true);
    setError('');
    const details = { name, description: description.trim() || undefined, icon, color };
    try {
      if (id && editing) {
        const itemsChanged =
          editing.items.length !== selectedIds.size ||
          editing.items.some((item) => !selectedIds.has(item.id));
        await updateList({
          listId: id,
          ...details,
          ...(itemsChanged ? { transactionIds: [...selectedIds] } : {}),
          showCategory,
          showDateTime,
        });
        router.replace(`/lists/${encodeURIComponent(id)}` as never);
      } else {
        const createdId = await createList({ ...details, transactionIds: [...selectedIds] });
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

  function toggle(value: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  const inputStyle = {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    borderRadius: 10,
    backgroundColor: tokens.input,
    color: tokens.foreground,
  };
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: insets.top + 6,
        paddingBottom: insets.bottom + 24,
        gap: 14,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <IconButton
          label="Go back"
          variant="ghost"
          style={{ width: 48, height: 48 }}
          onPress={() => router.back()}
        >
          <ArrowLeft size={20} color={tokens.foregroundMuted} />
        </IconButton>
        <Typography accessibilityRole="header" variant="title" style={{ flex: 1, minWidth: 0 }}>
          {id ? 'Edit list' : 'New list'}
        </Typography>
        {!id || editing ? (
          <Button
            size="sm"
            style={{ height: 'auto', minHeight: 48, minWidth: 48, paddingVertical: 7 }}
            disabled={!canSave}
            onPress={() => void save()}
          >
            {pending ? 'Saving…' : 'Save'}
          </Button>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {error}
        </Text>
      ) : null}
      {id && listState === 'offline' ? (
        <OfflineStateNotice
          description="Connect to the internet to load and edit this list."
          onRetry={retryNow}
        />
      ) : id && listState === 'loading' ? (
        <Typography variant="small" accessibilityLiveRegion="polite">
          Loading list…
        </Typography>
      ) : id && !editing ? (
        <Typography variant="body">This list can’t be edited from this account.</Typography>
      ) : (
        <>
          <View style={{ gap: 8 }}>
            <Typography variant="small">List name</Typography>
            <TextInput
              accessibilityLabel="List name"
              value={name}
              maxLength={80}
              onChangeText={setName}
              placeholder="Weekend in Goa"
              placeholderTextColor={tokens.foregroundSubtle}
              style={inputStyle}
            />
            <Typography variant="small">Description · optional</Typography>
            <TextInput
              accessibilityLabel="Description, optional"
              value={description}
              maxLength={240}
              onChangeText={setDescription}
              placeholder="A short note about this list"
              placeholderTextColor={tokens.foregroundSubtle}
              multiline
              textAlignVertical="top"
              style={[inputStyle, { minHeight: 60 }]}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <EntityIcon value={icon} size={24} color={color} />
              <Typography variant="caption">List appearance</Typography>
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
          {editing ? (
            <View style={{ borderTopWidth: 1, borderColor: tokens.borderSubtle, paddingTop: 10 }}>
              <Typography variant="small">What people with access can see</Typography>
              {[
                { label: 'Category icon and name', value: showCategory, change: setShowCategory },
                {
                  label: 'Transaction date and time',
                  value: showDateTime,
                  change: setShowDateTime,
                },
              ].map(({ label, value, change }) => (
                <Pressable
                  key={label}
                  accessibilityRole="switch"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: value }}
                  onPress={() => change((current) => !current)}
                  style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                >
                  <Typography variant="caption" style={{ flex: 1 }}>
                    {label}
                  </Typography>
                  <View
                    pointerEvents="none"
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  >
                    <Switch value={value} trackColor={{ true: tokens.primary }} />
                  </View>
                </Pressable>
              ))}
              <Typography variant="caption">
                Only the list owner can change these settings.
              </Typography>
            </View>
          ) : null}
          <View
            style={{ borderTopWidth: 1, borderColor: tokens.borderSubtle, paddingTop: 10, gap: 8 }}
          >
            <Typography accessibilityRole="header" variant="heading">
              Transactions
            </Typography>
            <Typography variant="caption" accessibilityLiveRegion="polite">
              {selectedIds.size} {selectedIds.size === 1 ? 'transaction' : 'transactions'} selected
            </Typography>
            {editing?.items.length ? (
              <View>
                <Typography variant="label">On this list</Typography>
                {editing.items.map((item) => (
                  <ListPickerRow
                    key={item.id}
                    title={item.title}
                    subtitle={item.contributor}
                    amount={formatMinor(item.amountMinor, item.currency)}
                    selected={selectedIds.has(item.id)}
                    onToggle={() => toggle(item.id)}
                  />
                ))}
              </View>
            ) : null}
            <Typography variant="label">Add your transactions</Typography>
            <TextInput
              accessibilityLabel="Search transactions"
              value={search}
              onChangeText={setSearch}
              placeholder="Search title, merchant, or category"
              placeholderTextColor={tokens.foregroundSubtle}
              style={inputStyle}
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
              <View>
                {filtered.map((item) => (
                  <ListPickerRow
                    key={item.id}
                    title={item.title}
                    subtitle={`${item.merchant || item.categoryName || item.type} · ${new Date(item.occurredAt).toLocaleDateString()}`}
                    amount={formatMinor(item.amountMinor, item.currency)}
                    selected={selectedIds.has(item.id)}
                    onToggle={() => toggle(item.id)}
                  />
                ))}
              </View>
            ) : (
              <Typography variant="small">No transactions found.</Typography>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}
