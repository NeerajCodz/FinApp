import React from 'react';
import { Alert, Share, ScrollView, Switch, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { ArrowLeft, ArrowUpRight, LockKeyhole, Share2, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Button, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { EntityColorPicker, EntityIcon, EntityIconPicker } from '@finapp/ui/finance';
import { listRole } from '@finapp/ui/finance/list-access';
import { formatMinor } from '@finapp/ui/finance/money';

type ListId = Id<'transactionLists'>;
type ShareMode = 'private' | 'link' | 'people';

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

export function ListsIndexScreen() {
  const { tokens } = useTheme();
  const lists = useQuery(api.lists.queries.mine, {});
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{ padding: 18, paddingBottom: 36, gap: 16 }}
    >
      <ListHeader
        title="Lists"
        subtitle="Collect transactions into shareable sets."
        action={
          <Button size="sm" onPress={() => router.push('/lists/new' as never)}>
            New
          </Button>
        }
      />
      {lists === undefined ? (
        <Typography variant="small">Loading your lists…</Typography>
      ) : lists.length ? (
        <View style={{ gap: 9 }}>
          {lists.map((list) => (
            <Pressable
              key={list.id}
              accessibilityRole="button"
              accessibilityLabel={`${list.name}, ${list.transactionCount} transactions${list.access === 'shared' ? ', shared with you' : ''}`}
              onPress={() => router.push(`/lists/${encodeURIComponent(list.id)}` as never)}
              style={({ pressed }) => ({
                minHeight: 72,
                padding: 12,
                borderRadius: 15,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                backgroundColor: tokens.surfaceRaised,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                opacity: pressed ? 0.76 : 1,
              })}
            >
              <ListIcon icon={list.icon} color={list.color} size={46} />
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Typography variant="bodyLarge" numberOfLines={1}>
                  {list.name}
                </Typography>
                <Typography variant="caption" numberOfLines={1}>
                  {list.transactionCount}{' '}
                  {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                  {list.access === 'shared' ? ' · Shared with you' : ''}
                </Typography>
              </View>
              <ArrowUpRight size={17} color={tokens.foregroundMuted} />
            </Pressable>
          ))}
          <Button variant="outline" onPress={() => router.push('/lists/new' as never)}>
            Create another list
          </Button>
        </View>
      ) : (
        <View
          style={{
            minHeight: 220,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceRaised,
          }}
        >
          <ListIcon size={54} />
          <Typography variant="heading">Start a transaction list</Typography>
          <Typography variant="body" style={{ textAlign: 'center' }}>
            Gather purchases for a trip, a project, or anything you want to review or share.
          </Typography>
          <Button onPress={() => router.push('/lists/new' as never)}>Create a list</Button>
        </View>
      )}
    </ScrollView>
  );
}

export function ListFormScreen({ listId }: { listId?: string }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const id = listId as ListId | undefined;
  const list = useQuery(api.lists.queries.get, id ? { listId: id } : 'skip');
  const transactions = useQuery(api.lists.queries.transactionsForPicker, {});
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
      const message = cause instanceof Error ? cause.message : '';
      setError(
        message.includes('LIST_TRANSACTION_UNAVAILABLE')
          ? 'One of the selected transactions is no longer available. Refresh and try again.'
          : 'Could not save this list. Check your connection and try again.',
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

  if (id && list === undefined)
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
        {transactions === undefined ? (
          <Typography variant="small">Loading transactions…</Typography>
        ) : filtered.length ? (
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

type ListItem = {
  id: string;
  title: string;
  merchant?: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  occurredAt?: number;
  categoryName?: string;
};

function TransactionRows({ items }: { items: readonly ListItem[] }) {
  const { tokens } = useTheme();
  return items.length ? (
    <View style={{ gap: 2 }}>
      {items.map((item) => (
        <View
          key={item.id}
          style={{
            minHeight: 58,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            borderBottomWidth: 1,
            borderBottomColor: tokens.borderSubtle,
          }}
        >
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Typography variant="bodyLarge" numberOfLines={1}>
              {item.title}
            </Typography>
            <Typography variant="caption" numberOfLines={1}>
              {item.merchant || item.categoryName || item.type}
              {item.occurredAt !== undefined
                ? ` · ${new Date(item.occurredAt).toLocaleDateString()}`
                : ''}
            </Typography>
          </View>
          <Typography variant="small" numberOfLines={1}>
            {formatMinor(item.amountMinor, item.currency)}
          </Typography>
        </View>
      ))}
    </View>
  ) : (
    <Typography variant="small">This list has no transactions yet.</Typography>
  );
}

export function ListDetailScreen({ listId }: { listId: string }) {
  const { tokens } = useTheme();
  const id = listId as ListId;
  const list = useQuery(api.lists.queries.get, { listId: id });
  const updateSharing = useMutation(api.lists.mutations.updateSharing);
  const remove = useMutation(api.lists.mutations.remove);
  const [mode, setMode] = React.useState<ShareMode>('private');
  const [recipients, setRecipients] = React.useState('');
  const [notify, setNotify] = React.useState(true);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  React.useEffect(() => {
    if (!list || listRole(list) !== 'owner') return;
    setMode(list.shareMode);
    setRecipients(
      (list.recipients ?? [])
        .map((recipient) =>
          recipient.username ? `@${recipient.username}` : (recipient.email ?? ''),
        )
        .filter(Boolean)
        .join('\n'),
    );
  }, [list]);

  if (list === undefined)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Typography variant="small">Loading list…</Typography>
      </View>
    );
  if (!list)
    return (
      <View style={{ flex: 1, padding: 20, backgroundColor: tokens.background }}>
        <Typography variant="body">This list isn’t available to your account.</Typography>
      </View>
    );

  const currentList = list;
  const owner = listRole(list) === 'owner';
  const link =
    owner && list.publicToken ? `https://fin.neeraj.fyi/shared-list/${list.publicToken}` : '';

  async function saveSharing() {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await updateSharing({
        listId: id,
        mode,
        recipients:
          mode === 'people'
            ? recipients
                .split(/[\n,;]+/)
                .map((value) => value.trim())
                .filter(Boolean)
            : [],
        notify,
      });
      setNotice('Sharing settings saved.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(
        message.includes('LIST_RECIPIENT_NOT_FOUND')
          ? 'A username wasn’t found. Check it or use an email address.'
          : message.includes('LIST_RECIPIENT_REQUIRED')
            ? 'Add at least one email address or username.'
            : 'Could not update sharing. Check your connection and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  async function shareLink() {
    if (!link) return;
    await Share.share({
      message: `${currentList.name}\n${link}`,
      url: link,
      title: currentList.name,
    });
  }

  async function deleteList() {
    setPending(true);
    setError('');
    try {
      await remove({ listId: id });
      router.replace('/lists' as never);
    } catch {
      setError('Could not delete this list. Try again.');
      setPending(false);
    }
  }

  function confirmDelete() {
    Alert.alert(
      `Delete “${currentList.name}”?`,
      'The list and its sharing access will be removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deleteList() },
      ],
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 14 }}
    >
      <ListHeader
        title={list.name}
        subtitle={owner ? 'Your transaction list' : `Shared by ${list.ownerName}`}
        back={() => router.push('/lists' as never)}
        action={
          owner ? (
            <Button
              size="sm"
              variant="outline"
              onPress={() => router.push(`/lists/${encodeURIComponent(listId)}/edit` as never)}
            >
              Edit
            </Button>
          ) : null
        }
      />
      <View
        style={{
          padding: 16,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <ListIcon icon={list.icon} color={list.color} />
        <View style={{ flex: 1, gap: 5 }}>
          {list.description ? <Typography variant="body">{list.description}</Typography> : null}
          <Typography variant="caption">
            {list.items.length} {list.items.length === 1 ? 'transaction' : 'transactions'}
          </Typography>
        </View>
        {owner ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete list"
            disabled={pending}
            onPress={confirmDelete}
            style={({ pressed }) => ({ padding: 6, opacity: pressed ? 0.2 : 1 })}
          >
            <Trash2 size={18} color={tokens.destructive} />
          </Pressable>
        ) : null}
      </View>
      <View
        style={{
          padding: 16,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
          gap: 8,
        }}
      >
        <Typography variant="heading">Transactions</Typography>
        <TransactionRows items={list.items} />
      </View>
      {owner ? (
        <View
          style={{
            padding: 16,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceRaised,
            gap: 12,
          }}
        >
          <View style={{ gap: 3 }}>
            <Typography variant="heading">Sharing</Typography>
            <Typography variant="caption">
              Choose who can view this list. You can change or revoke access at any time.
            </Typography>
          </View>
          {(
            [
              ['private', 'Private', 'Only you can see this list.'],
              [
                'link',
                'Anyone with the link',
                'Anyone who has the link can view these transactions.',
              ],
              ['people', 'Specific people', 'Allow selected email addresses or @usernames.'],
            ] as const
          ).map(([value, label, description]) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ selected: mode === value }}
              onPress={() => setMode(value)}
              style={({ pressed }) => ({
                minHeight: 46,
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
                opacity: pressed ? 0.2 : 1,
              })}
            >
              <View
                style={{
                  width: 19,
                  height: 19,
                  marginTop: 2,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: mode === value ? tokens.primary : tokens.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {mode === value ? (
                  <View
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: 5,
                      backgroundColor: tokens.primary,
                    }}
                  />
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Typography variant="small">{label}</Typography>
                <Typography variant="caption">{description}</Typography>
              </View>
            </Pressable>
          ))}
          {mode === 'people' ? (
            <>
              <TextInput
                value={recipients}
                onChangeText={setRecipients}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                placeholder={'name@example.com\n@username'}
                placeholderTextColor={tokens.foregroundSubtle}
                accessibilityLabel="People who can view this list"
                style={{
                  minHeight: 78,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: tokens.borderSubtle,
                  borderRadius: 11,
                  backgroundColor: tokens.background,
                  color: tokens.foreground,
                }}
              />
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <Typography variant="small" style={{ flex: 1 }}>
                  Send an in-app notification to newly added Finapp users
                </Typography>
                <Switch
                  value={notify}
                  onValueChange={setNotify}
                  trackColor={{ true: tokens.primary }}
                />
              </View>
            </>
          ) : null}
          {mode === 'link' ? (
            <View style={{ gap: 8 }}>
              {link ? (
                <TextInput
                  value={link}
                  editable={false}
                  selectTextOnFocus
                  accessibilityLabel="Share link"
                  style={{
                    minHeight: 42,
                    paddingHorizontal: 10,
                    borderWidth: 1,
                    borderColor: tokens.borderSubtle,
                    borderRadius: 10,
                    backgroundColor: tokens.background,
                    color: tokens.foregroundMuted,
                  }}
                />
              ) : (
                <Typography variant="caption">Save to create a new share link.</Typography>
              )}
              <Button variant="outline" disabled={!link} onPress={() => void shareLink()}>
                <Share2 size={16} color={tokens.foreground} /> Share link
              </Button>
            </View>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
              {error}
            </Text>
          ) : null}
          {notice ? (
            <Text accessibilityLiveRegion="polite" style={{ color: tokens.positive }}>
              {notice}
            </Text>
          ) : null}
          <Button disabled={pending} onPress={() => void saveSharing()}>
            {pending ? 'Saving…' : 'Save sharing'}
          </Button>
          <Button variant="outline" onPress={() => router.push('/lists' as never)}>
            <LockKeyhole size={16} color={tokens.foreground} /> Manage lists
          </Button>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <LockKeyhole size={16} color={tokens.foregroundMuted} />
          <Typography variant="caption">You have view access to this shared list.</Typography>
        </View>
      )}
    </ScrollView>
  );
}

export function PublicListScreen({ token }: { token: string }) {
  const { tokens } = useTheme();
  const list = useQuery(api.lists.queries.getPublic, { token });
  if (list === undefined)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Typography variant="small">Loading shared list…</Typography>
      </View>
    );
  if (!list)
    return (
      <View
        style={{
          flex: 1,
          padding: 24,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          backgroundColor: tokens.background,
        }}
      >
        <LockKeyhole size={26} color={tokens.foregroundMuted} />
        <Typography variant="title">This list isn’t available</Typography>
        <Typography variant="body" style={{ textAlign: 'center' }}>
          The link may have been removed or replaced by the owner.
        </Typography>
      </View>
    );
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{ padding: 18, paddingBottom: 34, gap: 14 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <ListIcon icon={list.icon} color={list.color} />
        <View style={{ flex: 1, gap: 3 }}>
          <Typography variant="caption">SHARED TRANSACTION LIST</Typography>
          <Typography variant="title">{list.name}</Typography>
          <Typography variant="caption">Shared by {list.ownerName}</Typography>
        </View>
      </View>
      {list.description ? <Typography variant="body">{list.description}</Typography> : null}
      <View
        style={{
          padding: 16,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
          gap: 8,
        }}
      >
        <Typography variant="heading">Transactions</Typography>
        <TransactionRows items={list.items} />
      </View>
    </ScrollView>
  );
}
