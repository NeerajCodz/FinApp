import React from 'react';
import {
  Alert,
  Image,
  PanResponder,
  ScrollView,
  Share,
  Switch,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import {
  Archive,
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesCombined,
  Pencil,
  Trash2,
  UserMinus,
  Info,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  UserRound,
  X,
} from 'lucide-react-native';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  Button,
  FilterSheet,
  NativeSelect,
  Pressable,
  Sheet,
  Text,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { EntityIcon, OfflineStateNotice, resolveOnlineQueryState } from '@finapp/ui/finance';
import { Illustration } from '@finapp/ui/illustrations';
import {
  isListShared,
  listRole,
  listRoleLabel,
  type ListRole,
} from '@finapp/ui/finance/list-access';
import { formatMinor } from '@finapp/ui/finance/money';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { toast } from '@/lib/toast';
import { useLocalSync } from '@/providers/LocalSyncProvider';

type ListId = Id<'transactionLists'>;
type ShareId = Id<'transactionListLinks'>;
type LinkRole = 'editor' | 'viewer';

type ListItem = {
  id: string;
  title: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  canRemove: boolean;
  occurredAt?: number;
  contributor?: string;
  privateDetails?: { merchant?: string; note?: string };
  categoryName?: string;
  categoryIcon?: string;
};

type ListMember = {
  email?: string;
  username?: string;
  displayName?: string;
  avatarId?: string;
  avatarUrl?: string | null;
  userId?: string;
  role: ListRole;
  isSelf?: boolean;
  isCreator?: boolean;
  isPrimaryOwner?: boolean;
};

type ListLink = {
  id: string;
  token: string;
  role: LinkRole;
  expiresAt?: number;
  revokedAt?: number;
  createdAt: number;
};

type ListRecord = {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  shareMode: 'private' | 'link' | 'people';
  showCategory: boolean;
  showDateTime: boolean;
  transactionCount: number;
  updatedAt: number;
  access: 'owner' | 'shared';
  role: ListRole;
  canAdd: boolean;
  ownerName: string;
  isShared?: boolean;
  publicToken?: string;
  recipients?: ListMember[];
  members?: ListMember[];
  links?: ListLink[];
  items: ListItem[];
};

const PUBLIC_LIST_URL = 'https://fin.neeraj.fyi/list/shared/';

function ListIcon({
  icon,
  color,
  size = 48,
  shared = false,
}: {
  icon?: string;
  color?: string;
  size?: number;
  shared?: boolean;
}) {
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
      {shared ? (
        <View
          accessibilityLabel="Shared list"
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: Math.max(19, size * 0.42),
            height: Math.max(19, size * 0.42),
            borderRadius: 20,
            borderWidth: 2,
            borderColor: tokens.background,
            backgroundColor: tokens.surfaceRaised,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Share2 size={Math.max(11, size * 0.23)} color={tokens.foregroundMuted} />
        </View>
      ) : null}
    </View>
  );
}

function ListHeader({
  title,
  subtitle,
  leading,
  back,
  action,
}: {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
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
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {back ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={back}
            style={({ pressed }) => ({ padding: 5, opacity: pressed ? 0.2 : 1 })}
          >
            <ArrowLeft size={18} color={tokens.foregroundMuted} />
          </Pressable>
        ) : null}
        {leading}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Typography variant="title" numberOfLines={1}>
            {title}
          </Typography>
          {subtitle ? (
            <Typography variant="caption" numberOfLines={1}>
              {subtitle}
            </Typography>
          ) : null}
        </View>
      </View>
      {action}
    </View>
  );
}

function IconAction({
  label,
  onPress,
  children,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.2 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

function SearchField({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        borderRadius: 12,
        backgroundColor: tokens.surfaceRaised,
      }}
    >
      <Search size={16} color={tokens.foregroundSubtle} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={tokens.foregroundSubtle}
        returnKeyType="search"
        style={{ flex: 1, minWidth: 0, paddingVertical: 10, color: tokens.foreground }}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => onChangeText('')}
          style={({ pressed }) => ({ opacity: pressed ? 0.2 : 1 })}
        >
          <X size={15} color={tokens.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function ListsIndexScreen() {
  const { tokens } = useTheme();
  const { isConnected, retryNow } = useLocalSync();
  const lists = useQuery(api.lists.queries.mine, isConnected ? {} : 'skip');
  const listsState = resolveOnlineQueryState({ isConnected, data: lists });
  const [search, setSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState('all');
  const [sort, setSort] = React.useState('updated');
  const [actionsFor, setActionsFor] = React.useState<ListRecord | null>(null);
  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = (lists ?? []).filter((list) => {
      const matches =
        !term || (list.name + ' ' + (list.description ?? '')).toLowerCase().includes(term);
      const roleMatches =
        roleFilter === 'all' ||
        (roleFilter === 'owned' ? listRole(list) === 'owner' : listRole(list) !== 'owner');
      return matches && roleMatches;
    });
    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'count') return b.transactionCount - a.transactionCount;
      return b.updatedAt - a.updatedAt;
    });
  }, [lists, roleFilter, search, sort]);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const archive = useMutation(api.lists.lifecycle.archive);
  const trash = useMutation(api.lists.mutations.remove);

  async function runListAction(action: 'archive' | 'remove' | 'trash', list: ListRecord) {
    const listId = list.id as ListId;
    try {
      if (action === 'archive') await archive({ listId });
      if (action === 'remove') await removeForMe({ listId });
      if (action === 'trash') await trash({ listId });
      setActionsFor(null);
      if (action === 'trash' || action === 'remove') router.replace('/lists' as never);
    } catch (cause) {
      toast.error('Could not update the list', {
        description: describeSyncError(cause, 'Could not update the list. Try again.'),
      });
    }
  }

  function confirmAction(action: 'archive' | 'remove' | 'trash', list: ListRecord) {
    const copy =
      action === 'trash'
        ? [
            'Move to Trash?',
            'Only the list will move to Trash. Its transactions stay in their owners’ records.',
          ]
        : action === 'archive'
          ? [
              'Archive this list?',
              'It will be hidden from your Lists directory until you unarchive it.',
            ]
          : ['Remove this list for you?', 'This won’t change access for other people.'];
    Alert.alert(copy[0]!, copy[1]!, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action === 'trash' ? 'Move to Trash' : action === 'archive' ? 'Archive' : 'Remove',
        style: action === 'trash' || action === 'remove' ? 'destructive' : 'default',
        onPress: () => void runListAction(action, list),
      },
    ]);
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 14 }}
    >
      <ListHeader
        title="Lists"
        subtitle="Transactions, collected your way"
        action={
          <View style={{ flexDirection: 'row', gap: 7 }}>
            <IconAction
              label="Archived lists"
              onPress={() => router.push('/lists/archive' as never)}
            >
              <Archive size={18} color={tokens.foregroundMuted} />
            </IconAction>
            <Button size="sm" onPress={() => router.push('/lists/new' as never)}>
              <Plus size={16} color={tokens.primaryForeground} /> New
            </Button>
          </View>
        }
      />
      <SearchField value={search} onChangeText={setSearch} placeholder="Search lists" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        <FilterSheet
          label="Lists"
          value={roleFilter}
          onChange={setRoleFilter}
          options={[
            { label: 'All lists', value: 'all' },
            { label: 'Owned by me', value: 'owned' },
            { label: 'Shared with me', value: 'shared' },
          ]}
        />
        <NativeSelect
          label="Sort lists"
          hideLabel
          value={sort}
          onChange={setSort}
          options={[
            { label: 'Recently updated', value: 'updated' },
            { label: 'Name', value: 'name' },
            { label: 'Transaction count', value: 'count' },
          ]}
        />
      </View>
      {listsState === 'offline' ? (
        <OfflineStateNotice
          description="Lists need an internet connection to load your personal and shared lists."
          onRetry={retryNow}
        />
      ) : listsState === 'loading' ? (
        <Typography variant="small">Loading your lists…</Typography>
      ) : listsState === 'ready' && filtered.length ? (
        <View style={{ gap: 8 }}>
          {filtered.map((list) => (
            <View
              key={list.id}
              style={{
                minHeight: 72,
                padding: 11,
                borderRadius: 15,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                backgroundColor: tokens.surfaceRaised,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={list.name + ', ' + list.transactionCount + ' transactions'}
                onPress={() => router.push(('/lists/' + encodeURIComponent(list.id)) as never)}
                style={({ pressed }) => ({
                  flex: 1,
                  minWidth: 0,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <ListIcon
                  icon={list.icon}
                  color={list.color}
                  size={46}
                  shared={isListShared(list)}
                />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Typography variant="bodyLarge" numberOfLines={1}>
                    {list.name}
                  </Typography>
                  <Typography variant="caption" numberOfLines={1}>
                    {list.transactionCount}{' '}
                    {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                    {listRole(list) !== 'owner' ? ' · ' + listRoleLabel[listRole(list)] : ''}
                  </Typography>
                </View>
                <ArrowUpRight size={17} color={tokens.foregroundMuted} />
              </Pressable>
              <IconAction
                label={'Actions for ' + list.name}
                onPress={() => setActionsFor(list as unknown as ListRecord)}
              >
                <MoreHorizontal size={18} color={tokens.foregroundMuted} />
              </IconAction>
            </View>
          ))}
        </View>
      ) : (
        <View
          style={{
            minHeight: 200,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: 22,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceRaised,
          }}
        >
          <ListIcon size={54} />
          <Typography variant="heading">
            {search || roleFilter !== 'all' ? 'No matching lists' : 'Start a transaction list'}
          </Typography>
          <Typography variant="body" style={{ textAlign: 'center' }}>
            {search || roleFilter !== 'all'
              ? 'Try another search or filter.'
              : 'Collect transactions for a trip, project, or something you want to review.'}
          </Typography>
          {!search && roleFilter === 'all' ? (
            <Button onPress={() => router.push('/lists/new' as never)}>Create a list</Button>
          ) : null}
        </View>
      )}
      <ListActionsSheet
        list={actionsFor}
        onClose={() => setActionsFor(null)}
        onAction={(action, row) => confirmAction(action, row)}
      />
    </ScrollView>
  );
}

function ListActionsSheet({
  list,
  onClose,
  onAction,
}: {
  list: ListRecord | null;
  onClose: () => void;
  onAction: (action: 'archive' | 'remove' | 'trash', list: ListRecord) => void;
}) {
  if (!list) return null;
  return (
    <Sheet visible onClose={onClose} title={list.name}>
      <View style={{ gap: 8 }}>
        {listRole(list) === 'owner' ? (
          <>
            <Button
              variant="ghost"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => {
                onClose();
                router.push(('/lists/' + encodeURIComponent(list.id) + '/edit') as never);
              }}
            >
              Edit list settings
            </Button>
            <Button
              variant="destructive"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => onAction('trash', list)}
            >
              Move list to Trash
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => onAction('archive', list)}
            >
              Archive for me
            </Button>
            <Button
              variant="destructive"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => onAction('remove', list)}
            >
              Remove for me
            </Button>
          </>
        )}
      </View>
    </Sheet>
  );
}

export function ListsArchiveScreen() {
  const { tokens } = useTheme();
  const { isConnected, retryNow } = useLocalSync();
  const lists = useQuery(api.lists.queries.archived, isConnected ? {} : 'skip');
  const listsState = resolveOnlineQueryState({ isConnected, data: lists });
  const unarchive = useMutation(api.lists.lifecycle.unarchive);
  const [search, setSearch] = React.useState('');
  const rows = (lists ?? []).filter(
    (list) => !search || list.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
    >
      <ListHeader
        title="Archived lists"
        subtitle="Only visible to you"
        back={() => router.replace('/lists' as never)}
      />
      <SearchField value={search} onChangeText={setSearch} placeholder="Search archived lists" />
      {listsState === 'offline' ? (
        <OfflineStateNotice
          description="Archived lists need an internet connection to load."
          onRetry={retryNow}
        />
      ) : listsState === 'loading' ? (
        <Typography variant="small">Loading archive…</Typography>
      ) : listsState === 'ready' && rows.length ? (
        rows.map((list) => (
          <View
            key={list.id}
            style={{
              minHeight: 70,
              padding: 11,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 11,
              borderRadius: 15,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceRaised,
            }}
          >
            <Pressable
              onPress={() => router.push(('/lists/' + encodeURIComponent(list.id)) as never)}
              style={({ pressed }) => ({
                flex: 1,
                minWidth: 0,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 11,
                opacity: pressed ? 0.2 : 1,
              })}
            >
              <ListIcon icon={list.icon} color={list.color} shared={isListShared(list)} size={44} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Typography variant="bodyLarge" numberOfLines={1}>
                  {list.name}
                </Typography>
                <Typography variant="caption">{list.transactionCount} transactions</Typography>
              </View>
            </Pressable>
            <Button
              size="sm"
              variant="outline"
              onPress={() => void unarchive({ listId: list.id as ListId })}
            >
              Unarchive
            </Button>
          </View>
        ))
      ) : (
        <Typography variant="small">No archived lists.</Typography>
      )}
    </ScrollView>
  );
}

function ListInfoSheet({
  list,
  visible,
  onClose,
  roleLabel,
}: {
  list: Pick<ListRecord, 'showCategory' | 'showDateTime'>;
  visible: boolean;
  onClose: () => void;
  roleLabel?: string;
}) {
  const { tokens } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="List access and details">
      <View style={{ gap: 13 }}>
        {roleLabel ? <Typography variant="body">Your access: {roleLabel}</Typography> : null}
        <View
          style={{ padding: 13, gap: 5, borderRadius: 12, backgroundColor: tokens.surfaceRaised }}
        >
          <Typography variant="small">Category</Typography>
          <Typography variant="caption">
            {list.showCategory
              ? 'Category icon and name are visible to people with access.'
              : 'Category details are hidden.'}
          </Typography>
        </View>
        <View
          style={{ padding: 13, gap: 5, borderRadius: 12, backgroundColor: tokens.surfaceRaised }}
        >
          <Typography variant="small">Date and time</Typography>
          <Typography variant="caption">
            {list.showDateTime
              ? 'Transaction date and time are visible to people with access.'
              : 'Transaction dates and times are hidden.'}
          </Typography>
        </View>
      </View>
    </Sheet>
  );
}

function memberTitle(member: ListMember) {
  return (
    member.displayName || (member.username ? '@' + member.username : member.email || 'Finapp user')
  );
}

function memberRecipient(member: ListMember) {
  return member.username ? '@' + member.username : member.email || '';
}

function shareUrl(token: string) {
  return PUBLIC_LIST_URL + token;
}

async function shareLink(token: string, name: string) {
  const url = shareUrl(token);
  await Share.share({ message: name + '\n' + url, url, title: name });
}

function ListShareSheet({
  list,
  visible,
  onClose,
}: {
  list: ListRecord;
  visible: boolean;
  onClose: () => void;
}) {
  const { tokens } = useTheme();
  const { height } = useWindowDimensions();
  const setMember = useMutation(api.lists.mutations.setMember);
  const removeMember = useMutation(api.lists.mutations.removeMember);
  const createLink = useMutation(api.lists.mutations.createLink);
  const rotateLink = useMutation(api.lists.mutations.rotateLink);
  const revokeLink = useMutation(api.lists.mutations.revokeLink);
  const revokeLegacyLink = useMutation(api.lists.mutations.revokeLegacyLink);
  const [recipient, setRecipient] = React.useState('');
  const [memberRole, setMemberRole] = React.useState<ListRole>('viewer');
  const [linkRole, setLinkRole] = React.useState<LinkRole>('viewer');
  const [expiry, setExpiry] = React.useState('never');
  const [notify, setNotify] = React.useState(false);
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');
  const members = list.members ?? [
    { displayName: list.ownerName, role: 'owner' as const, isSelf: true, isPrimaryOwner: true },
    ...(list.recipients ?? []).map((member) => ({
      ...member,
      role: member.role ?? ('viewer' as const),
    })),
  ];
  const activeLinks = (list.links ?? []).filter((link) => link.revokedAt === undefined);
  const hasLegacyRow = Boolean(
    list.publicToken && activeLinks.some((link) => link.token === list.publicToken),
  );
  const legacyToken = list.publicToken && !hasLegacyRow ? list.publicToken : undefined;

  function expiryAt(value = expiry) {
    const days = value === '1d' ? 1 : value === '7d' ? 7 : value === '30d' ? 30 : 0;
    return days ? Date.now() + days * 86_400_000 : undefined;
  }

  async function run(key: string, action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(key);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update sharing. Try again.'));
    } finally {
      setBusy('');
    }
  }

  async function addPerson() {
    const value = recipient.trim();
    if (!value) return;
    await run('add-person', async () => {
      await setMember({ listId: list.id as ListId, recipient: value, role: memberRole, notify });
      setRecipient('');
    });
  }

  async function updatePerson(member: ListMember, role: ListRole) {
    const value = memberRecipient(member);
    if (!value) return;
    await run('member-' + value, () =>
      setMember({ listId: list.id as ListId, recipient: value, role, notify: false }),
    );
  }

  async function createAccessLink() {
    await run('create-link', async () => {
      const result = await createLink({
        listId: list.id as ListId,
        role: linkRole,
        expiresAt: expiryAt(),
      });
      await shareLink(result.token, list.name);
    });
  }

  async function rotateAccessLink(link: ListLink, role = link.role) {
    await run('rotate-' + link.id, async () => {
      const expiresAt =
        link.expiresAt === undefined
          ? undefined
          : link.expiresAt > Date.now()
            ? link.expiresAt
            : expiryAt();
      const result = await rotateLink({
        listId: list.id as ListId,
        linkId: link.id as ShareId,
        role,
        expiresAt,
      });
      await shareLink(result.token, list.name);
    });
  }

  async function rotateLegacy() {
    await run('rotate-legacy', async () => {
      const result = await createLink({
        listId: list.id as ListId,
        role: 'viewer',
        expiresAt: expiryAt(),
      });
      await revokeLegacyLink({ listId: list.id as ListId });
      await shareLink(result.token, list.name);
    });
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Share list">
      <ScrollView
        style={{ maxHeight: Math.max(180, height - 160) }}
        contentContainerStyle={{ gap: 17, paddingBottom: 8 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ListIcon icon={list.icon} color={list.color} size={38} shared={isListShared(list)} />
          <View style={{ flex: 1, gap: 2 }}>
            <Typography variant="bodyLarge" numberOfLines={1}>
              {list.name}
            </Typography>
            <Typography variant="caption">Choose who can access this list</Typography>
          </View>
        </View>
        <View style={{ gap: 9 }}>
          <Typography variant="label">People with access</Typography>
          {members.length ? (
            members.map((member) => {
              const name = memberTitle(member);
              const recipientValue = memberRecipient(member);
              return (
                <View
                  key={recipientValue || name}
                  style={{
                    minHeight: 58,
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 9,
                  }}
                >
                  {member.avatarUrl ? (
                    <Image
                      source={{ uri: member.avatarUrl }}
                      style={{ width: 34, height: 34, borderRadius: 17 }}
                    />
                  ) : (
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: tokens.surfaceRaised,
                      }}
                    >
                      <UserRound size={17} color={tokens.foregroundMuted} />
                    </View>
                  )}
                  <View style={{ flexGrow: 1, flexBasis: '55%', minWidth: 0, gap: 2 }}>
                    <Typography variant="small" numberOfLines={1}>
                      {name}
                    </Typography>
                    {member.username && member.email ? (
                      <Typography variant="caption" numberOfLines={1}>
                        {member.email}
                      </Typography>
                    ) : null}
                  </View>
                  <NativeSelect
                    label={'Access for ' + name}
                    hideLabel
                    value={member.role}
                    onChange={(value) => void updatePerson(member, value as ListRole)}
                    disabled={busy.length > 0 || Boolean(member.isSelf || member.isCreator)}
                    options={[
                      { label: 'Viewer', value: 'viewer' },
                      { label: 'Editor', value: 'editor' },
                      { label: 'Owner', value: 'owner' },
                    ]}
                    style={{ width: 126 }}
                  />
                  <IconAction
                    disabled={Boolean(member.isSelf || member.isCreator || busy.length > 0)}
                    label={'Remove ' + name}
                    onPress={() =>
                      Alert.alert(
                        'Remove access?',
                        name + ' will no longer have direct access to this list.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Remove',
                            style: 'destructive',
                            onPress: () =>
                              void run('remove-' + name, () =>
                                removeMember({
                                  listId: list.id as ListId,
                                  recipient: recipientValue,
                                }),
                              ),
                          },
                        ],
                      )
                    }
                  >
                    <X size={17} color={tokens.foregroundMuted} />
                  </IconAction>
                </View>
              );
            })
          ) : (
            <Typography variant="caption">No one else has direct access yet.</Typography>
          )}
          <View style={{ gap: 8 }}>
            <View style={{ gap: 5 }}>
              <Typography variant="caption">Add a person</Typography>
              <TextInput
                value={recipient}
                onChangeText={setRecipient}
                placeholder="Email or username"
                placeholderTextColor={tokens.foregroundSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => void addPerson()}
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
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <NativeSelect
                label="New person access"
                hideLabel
                value={memberRole}
                onChange={(value) => setMemberRole(value as ListRole)}
                options={[
                  { label: 'Viewer', value: 'viewer' },
                  { label: 'Editor', value: 'editor' },
                  { label: 'Owner', value: 'owner' },
                ]}
                style={{ flex: 1 }}
              />
              <Button
                size="sm"
                disabled={!recipient.trim() || busy.length > 0}
                onPress={() => void addPerson()}
              >
                Add
              </Button>
            </View>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <Typography variant="caption" style={{ flex: 1 }}>
              Send an in-app notification to the person
            </Typography>
            <Switch
              value={notify}
              onValueChange={setNotify}
              trackColor={{ true: tokens.primary }}
            />
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: tokens.borderSubtle }} />
        <View style={{ gap: 9 }}>
          <Typography variant="label">General access</Typography>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: tokens.surfaceRaised,
              }}
            >
              <Share2 size={17} color={tokens.foregroundMuted} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Typography variant="small">Anyone with the link</Typography>
              <Typography variant="caption">Anyone with the URL can open this list</Typography>
            </View>
          </View>
          <View style={{ gap: 8 }}>
            <NativeSelect
              label="Link access"
              hideLabel
              value={linkRole}
              onChange={(value) => setLinkRole(value as LinkRole)}
              options={[
                { label: 'Viewer', value: 'viewer' },
                { label: 'Editor', value: 'editor' },
              ]}
              style={{ width: '100%' }}
            />
            <NativeSelect
              label="Link expiration"
              hideLabel
              value={expiry}
              onChange={setExpiry}
              options={[
                { label: 'No expiry', value: 'never' },
                { label: '1 day', value: '1d' },
                { label: '7 days', value: '7d' },
                { label: '30 days', value: '30d' },
              ]}
              style={{ width: '100%' }}
            />
          </View>
          <Button
            variant="outline"
            disabled={busy.length > 0}
            onPress={() => void createAccessLink()}
          >
            <Plus size={16} color={tokens.foreground} /> Create{' '}
            {linkRole === 'viewer' ? 'view' : 'edit'} link
          </Button>
          {legacyToken ? (
            <View
              style={{
                padding: 11,
                gap: 8,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
              }}
            >
              <View
                style={{
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                <View style={{ alignSelf: 'stretch' }}>
                  <Typography variant="small">Legacy view link</Typography>
                  <Typography variant="caption">Anyone with the link can view</Typography>
                </View>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy.length > 0}
                  onPress={() => void shareLink(legacyToken, list.name)}
                >
                  Copy or share
                </Button>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy.length > 0}
                  onPress={() => void rotateLegacy()}
                >
                  Refresh link
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy.length > 0}
                  onPress={() =>
                    void run('revoke-legacy', () => revokeLegacyLink({ listId: list.id as ListId }))
                  }
                >
                  Revoke
                </Button>
              </View>
            </View>
          ) : null}
          {activeLinks.map((link) => {
            const expired = link.expiresAt !== undefined && link.expiresAt <= Date.now();
            return (
              <View
                key={link.id}
                style={{
                  padding: 11,
                  gap: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: tokens.borderSubtle,
                }}
              >
                <View
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <View style={{ alignSelf: 'stretch', gap: 2 }}>
                    <Typography variant="small">
                      Anyone with the link · {link.role === 'viewer' ? 'Viewer' : 'Editor'}
                    </Typography>
                    <Typography variant="caption">
                      {expired
                        ? 'Expired'
                        : link.expiresAt
                          ? 'Expires ' + new Date(link.expiresAt).toLocaleDateString()
                          : 'No expiry'}
                    </Typography>
                  </View>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={expired || busy.length > 0}
                    onPress={() => void shareLink(link.token, list.name)}
                  >
                    Copy or share
                  </Button>
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'flex-start',
                    gap: 7,
                  }}
                >
                  <NativeSelect
                    label="Link permission"
                    hideLabel
                    value={link.role}
                    onChange={(value) => void rotateAccessLink(link, value as LinkRole)}
                    options={[
                      { label: 'Viewer', value: 'viewer' },
                      { label: 'Editor', value: 'editor' },
                    ]}
                    style={{ minWidth: 126, flexGrow: 1 }}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy.length > 0}
                    onPress={() => void rotateAccessLink(link)}
                  >
                    Refresh
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy.length > 0}
                    onPress={() =>
                      void run('revoke-' + link.id, () =>
                        revokeLink({ listId: list.id as ListId, linkId: link.id as ShareId }),
                      )
                    }
                  >
                    Revoke
                  </Button>
                </View>
              </View>
            );
          })}
        </View>
        {error ? (
          <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

function AddTransactionsSheet({
  list,
  visible,
  onClose,
  linkToken,
  onAdded,
}: {
  list: ListRecord;
  visible: boolean;
  onClose: () => void;
  linkToken?: string;
  onAdded: () => void;
}) {
  const { tokens } = useTheme();
  const { isConnected, retryNow } = useLocalSync();
  const [hasOpened, setHasOpened] = React.useState(false);
  const transactions = useQuery(
    api.lists.queries.transactionsForPicker,
    (visible || hasOpened) && isConnected ? {} : 'skip',
  );
  const transactionsState = resolveOnlineQueryState({ isConnected, data: transactions });
  React.useEffect(() => {
    if (visible) setHasOpened(true);
  }, [visible]);
  const addItems = useMutation(api.lists.mutations.addItems);
  const [search, setSearch] = React.useState('');
  const [selected, setSelected] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const rows = (transactions ?? []).filter((transaction) => {
    const term = search.trim().toLowerCase();
    return (
      !term ||
      (
        transaction.title +
        ' ' +
        (transaction.merchant ?? '') +
        ' ' +
        (transaction.categoryName ?? '')
      )
        .toLowerCase()
        .includes(term)
    );
  });
  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }
  async function save() {
    if (!selected.length || busy) return;
    setBusy(true);
    try {
      await addItems({
        listId: list.id as ListId,
        transactionIds: selected,
        ...(linkToken ? { linkToken } : {}),
      });
      setSelected([]);
      onAdded();
      onClose();
    } catch (cause) {
      toast.error('Could not add transactions', {
        description: describeSyncError(cause, 'Could not add transactions. Try again.'),
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet visible={visible} onClose={onClose} title="Add your transactions">
      <SearchField value={search} onChangeText={setSearch} placeholder="Search your transactions" />
      <ScrollView
        style={{ maxHeight: 390 }}
        contentContainerStyle={{ gap: 2 }}
        keyboardShouldPersistTaps="handled"
      >
        {transactionsState === 'offline' ? (
          <OfflineStateNotice
            description="Connect to the internet to load transactions you can add."
            onRetry={retryNow}
            compact
          />
        ) : transactionsState === 'loading' ? (
          <Typography variant="small">Loading transactions…</Typography>
        ) : transactionsState === 'ready' && rows.length ? (
          rows.map((transaction) => {
            const checked = selected.includes(transaction.id);
            return (
              <Pressable
                key={transaction.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() => toggle(transaction.id)}
                style={({ pressed }) => ({
                  minHeight: 58,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: tokens.borderSubtle,
                  opacity: pressed ? 0.2 : 1,
                })}
              >
                <View
                  style={{
                    width: 21,
                    height: 21,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: checked ? tokens.primary : tokens.border,
                    backgroundColor: checked ? tokens.primary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {checked ? <Text style={{ color: tokens.primaryForeground }}>✓</Text> : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Typography variant="small" numberOfLines={1}>
                    {transaction.title}
                  </Typography>
                  <Typography variant="caption" numberOfLines={1}>
                    {transaction.categoryName ?? transaction.type} ·{' '}
                    {new Date(transaction.occurredAt).toLocaleDateString()}
                  </Typography>
                </View>
                <Typography variant="small">
                  {formatMinor(transaction.amountMinor, transaction.currency)}
                </Typography>
              </Pressable>
            );
          })
        ) : (
          <Typography variant="caption">No transactions found.</Typography>
        )}
      </ScrollView>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <Typography variant="caption">{selected.length} selected</Typography>
        <Button disabled={!selected.length || busy} onPress={() => void save()}>
          {busy ? 'Adding…' : 'Add transactions'}
        </Button>
      </View>
    </Sheet>
  );
}

function ListTransactionRow({
  children,
  label,
  removable,
  selecting,
  selected,
  onPress,
  onSelect,
  onSwipeRight,
}: {
  children: React.ReactNode;
  label: string;
  removable: boolean;
  selecting: boolean;
  selected: boolean;
  onPress: () => void;
  onSelect: () => void;
  onSwipeRight: () => void;
}) {
  const callbacks = React.useRef({ removable, selecting, onSwipeRight });
  callbacks.current = { removable, selecting, onSwipeRight };
  const pan = React.useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        callbacks.current.removable &&
        !callbacks.current.selecting &&
        gesture.dx > 12 &&
        gesture.dx > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx >= 70 && gesture.dx > Math.abs(gesture.dy) * 1.5) {
          callbacks.current.onSwipeRight();
        }
      },
    }),
  ).current;

  return (
    <View {...pan.panHandlers}>
      <Pressable
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityLabel={label}
        accessibilityHint={
          selecting
            ? removable
              ? 'Select for removal'
              : 'This transaction cannot be removed'
            : removable
              ? 'Opens details. Long press to select, or swipe right to remove from the list.'
              : 'Opens details'
        }
        accessibilityState={selecting ? { checked: selected, disabled: !removable } : undefined}
        accessibilityActions={
          removable && !selecting
            ? [
                { name: 'select', label: 'Select transaction' },
                { name: 'remove', label: 'Remove from list' },
              ]
            : undefined
        }
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'select') onSelect();
          if (event.nativeEvent.actionName === 'remove') onSwipeRight();
        }}
        onPress={onPress}
        onLongPress={removable && !selecting ? onSelect : undefined}
        disabled={selecting && !removable}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        {children}
      </Pressable>
    </View>
  );
}

export function ListTransactionSection({
  items,
  showDateTime,
  showCategory,
  canAdd = false,
  onAdd,
  onRemove,
  sort: controlledSort,
}: {
  items: readonly ListItem[];
  showDateTime?: boolean;
  showCategory?: boolean;
  canAdd?: boolean;
  onAdd?: () => void;
  onRemove?: (id: string) => void;
  sort?: string;
}) {
  const { tokens } = useTheme();
  const [search, setSearch] = React.useState('');
  const [kind, setKind] = React.useState('all');
  const [categoryFilter, setCategoryFilter] = React.useState('all');
  const [localSort, setLocalSort] = React.useState('title');
  const sort = controlledSort ?? localSort;
  const [selecting, setSelecting] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const detail = items.find((item) => item.id === detailId);
  const selectedItems = items.filter((item) => item.canRemove && selectedIds.has(item.id));

  function toggleSelection(id: string) {
    setSelecting(true);
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function cancelSelection() {
    setSelecting(false);
    setSelectedIds(new Set());
  }

  function confirmRemove(ids: string[]) {
    if (!onRemove || ids.length === 0) return;
    Alert.alert(
      ids.length === 1
        ? 'Remove transaction from list?'
        : `Remove ${ids.length} transactions from list?`,
      'The transactions stay in their owners’ records.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            ids.forEach((id) => onRemove(id));
            cancelSelection();
          },
        },
      ],
    );
  }
  const categories = [
    ...new Set(
      (showCategory ? items : [])
        .map((item) => item.categoryName)
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort();
  const rows = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    const result = items.filter((item) => {
      const matchesSearch =
        !term ||
        (
          item.title +
          ' ' +
          item.type +
          ' ' +
          (showCategory ? ((showCategory && item.categoryName) ?? '') : '')
        )
          .toLowerCase()
          .includes(term);
      return (
        matchesSearch &&
        (kind === 'all' || item.type === kind) &&
        (!showCategory || categoryFilter === 'all' || item.categoryName === categoryFilter)
      );
    });
    return result.sort((a, b) => {
      if (showDateTime && sort === 'date-asc') return (a.occurredAt ?? 0) - (b.occurredAt ?? 0);
      if (showDateTime && sort === 'date-desc') return (b.occurredAt ?? 0) - (a.occurredAt ?? 0);
      if (sort === 'amount-desc')
        return a.amountMinor === b.amountMinor ? 0 : b.amountMinor > a.amountMinor ? 1 : -1;
      if (sort === 'amount-asc')
        return a.amountMinor === b.amountMinor ? 0 : a.amountMinor > b.amountMinor ? 1 : -1;
      return a.title.localeCompare(b.title);
    });
  }, [categoryFilter, items, kind, search, showCategory, showDateTime, sort]);
  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Typography variant="heading">Transactions</Typography>
        {canAdd ? (
          <Button size="sm" variant="outline" onPress={onAdd}>
            <Plus size={15} color={tokens.foreground} /> Add
          </Button>
        ) : null}
      </View>
      {onRemove && selecting ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Typography variant="caption">{selectedItems.length} selected</Typography>
          <Button size="sm" variant="outline" onPress={cancelSelection}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={selectedItems.length === 0}
            onPress={() => confirmRemove(selectedItems.map((item) => item.id))}
          >
            Remove selected
          </Button>
        </View>
      ) : null}
      {items.length > 0 ? (
        <>
          <SearchField value={search} onChangeText={setSearch} placeholder="Search transactions" />
          {controlledSort === undefined ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
              <FilterSheet
                label="Type"
                value={kind}
                onChange={setKind}
                options={[
                  { label: 'All', value: 'all' },
                  { label: 'Expenses', value: 'expense' },
                  { label: 'Income', value: 'income' },
                  { label: 'Transfers', value: 'transfer' },
                  { label: 'Refunds', value: 'refund' },
                  { label: 'Adjustments', value: 'adjustment' },
                ]}
              />
              {categories.length ? (
                <FilterSheet
                  label="Category"
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  options={[
                    { label: 'All', value: 'all' },
                    ...categories.map((value) => ({ label: value, value })),
                  ]}
                />
              ) : null}
              <FilterSheet
                label="Sort"
                value={sort}
                onChange={setLocalSort}
                options={[
                  ...(showDateTime
                    ? [
                        { label: 'Newest', value: 'date-desc' },
                        { label: 'Oldest', value: 'date-asc' },
                      ]
                    : []),
                  { label: 'Name', value: 'title' },
                  { label: 'Highest amount', value: 'amount-desc' },
                  { label: 'Lowest amount', value: 'amount-asc' },
                ]}
              />
            </View>
          ) : null}
        </>
      ) : null}
      {rows.length ? (
        rows.map((item) => {
          const incoming = item.type === 'income' || item.type === 'refund';
          const outgoing = item.type === 'expense';
          const amount = item.amountMinor < 0n ? -item.amountMinor : item.amountMinor;
          const amountColor = incoming
            ? tokens.income
            : outgoing
              ? tokens.expense
              : tokens.transfer;
          return (
            <ListTransactionRow
              key={item.id}
              label={item.title}
              removable={Boolean(item.canRemove && onRemove)}
              selecting={selecting}
              selected={selectedIds.has(item.id)}
              onPress={() => (selecting ? toggleSelection(item.id) : setDetailId(item.id))}
              onSelect={() => toggleSelection(item.id)}
              onSwipeRight={() => confirmRemove([item.id])}
            >
              <View
                style={{
                  minHeight: 60,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: tokens.borderSubtle,
                }}
              >
                {selecting && item.canRemove && onRemove ? (
                  <Typography variant="body">{selectedIds.has(item.id) ? '☑' : '☐'}</Typography>
                ) : null}
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor:
                      showCategory && item.categoryIcon ? tokens.surfaceSubtle : 'transparent',
                  }}
                >
                  {showCategory && item.categoryIcon ? (
                    <EntityIcon
                      value={item.categoryIcon}
                      size={20}
                      color={tokens.foregroundMuted}
                    />
                  ) : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Typography variant="bodyLarge" numberOfLines={1}>
                    {item.title}
                  </Typography>
                  {showCategory && item.categoryName ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Typography variant="caption" numberOfLines={1}>
                        {item.categoryName}
                      </Typography>
                    </View>
                  ) : null}
                  {showDateTime && item.occurredAt ? (
                    <Typography variant="caption">
                      {new Date(item.occurredAt).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </Typography>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 3 }}>
                  {incoming ? (
                    <ArrowDownLeft size={14} color={amountColor} />
                  ) : outgoing ? (
                    <ArrowUpRight size={14} color={amountColor} />
                  ) : null}
                  <Typography
                    variant="small"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={{ color: amountColor, flexShrink: 1 }}
                  >
                    {incoming ? '+' : outgoing ? '−' : item.amountMinor < 0n ? '−' : ''}
                    {formatMinor(amount, item.currency)}
                  </Typography>
                </View>
              </View>
            </ListTransactionRow>
          );
        })
      ) : (
        <Typography variant="caption">
          {items.length || controlledSort !== undefined
            ? 'No transactions match these filters.'
            : 'This list has no transactions yet.'}
        </Typography>
      )}
      {canAdd ? (
        <Typography variant="caption" style={{ color: tokens.foregroundSubtle }}>
          Only your own transactions can be added to this list.
        </Typography>
      ) : null}
      <Sheet
        visible={Boolean(detail)}
        onClose={() => setDetailId(null)}
        title="Transaction details"
      >
        {detail ? (
          <View style={{ gap: 16, paddingBottom: 8 }}>
            <View
              style={{
                alignItems: 'center',
                gap: 8,
                paddingVertical: 22,
                paddingHorizontal: 16,
                borderRadius: 18,
                backgroundColor: tokens.surfaceRaised,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Illustration scene="transaction" size={76} backdrop={false} />
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: tokens.surfaceSubtle,
                    marginBottom: 4,
                  }}
                >
                  {showCategory && detail.categoryIcon ? (
                    <EntityIcon value={detail.categoryIcon} size={25} color={tokens.foreground} />
                  ) : detail.type === 'income' || detail.type === 'refund' ? (
                    <ArrowDownLeft size={24} color={tokens.income} />
                  ) : detail.type === 'expense' ? (
                    <ArrowUpRight size={24} color={tokens.expense} />
                  ) : (
                    <ChartNoAxesCombined size={24} color={tokens.transfer} />
                  )}
                </View>
              </View>
              <Typography
                variant="caption"
                style={{ color: tokens.foregroundMuted, textTransform: 'capitalize' }}
              >
                {detail.type}
              </Typography>
              <Typography variant="title" style={{ textAlign: 'center' }}>
                {formatMinor(detail.amountMinor, detail.currency)}
              </Typography>
              <Typography
                variant="body"
                style={{ textAlign: 'center', color: tokens.foregroundMuted }}
              >
                {detail.title}
              </Typography>
            </View>
            <View
              style={{
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                borderRadius: 16,
                padding: 16,
                gap: 15,
              }}
            >
              <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                DETAILS
              </Typography>
              {detail.contributor ? (
                <View style={{ gap: 3 }}>
                  <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                    Contributor
                  </Typography>
                  <Typography variant="body">{detail.contributor}</Typography>
                </View>
              ) : null}
              {showDateTime && detail.occurredAt !== undefined ? (
                <View style={{ gap: 3 }}>
                  <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                    Date and time
                  </Typography>
                  <Typography variant="body">
                    {new Date(detail.occurredAt).toLocaleString()}
                  </Typography>
                </View>
              ) : null}
              {showCategory && detail.categoryName ? (
                <View style={{ gap: 3 }}>
                  <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                    Category
                  </Typography>
                  <Typography variant="body">{detail.categoryName}</Typography>
                </View>
              ) : null}
              {detail.privateDetails?.merchant ? (
                <View style={{ gap: 3 }}>
                  <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                    Merchant
                  </Typography>
                  <Typography variant="body">{detail.privateDetails.merchant}</Typography>
                </View>
              ) : null}
              {detail.privateDetails?.note ? (
                <View style={{ gap: 3 }}>
                  <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                    Note
                  </Typography>
                  <Typography variant="body">{detail.privateDetails.note}</Typography>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

export function ListDetailScreen({ listId, linkToken }: { listId: string; linkToken?: string }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { isConnected, retryNow } = useLocalSync();
  const id = listId as ListId;
  const list = useQuery(
    api.lists.queries.get,
    isConnected ? { listId: id, ...(linkToken ? { linkToken } : {}) } : 'skip',
  );
  const listState = resolveOnlineQueryState({ isConnected, data: list });
  const removeItem = useMutation(api.lists.mutations.removeItem);
  const trash = useMutation(api.lists.mutations.remove);
  const archive = useMutation(api.lists.lifecycle.archive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const leave = useMutation(api.lists.mutations.leave);
  const [shareOpen, setShareOpen] = React.useState(false);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  function removeListItem(itemId: string) {
    void removeItem({
      listId: id,
      itemId: itemId as Id<'transactionListItems'>,
      ...(linkToken ? { linkToken } : {}),
    }).catch((cause) =>
      toast.error('Could not remove transaction', {
        description: describeSyncError(cause, 'Could not remove this transaction. Try again.'),
      }),
    );
  }

  async function perform(action: 'archive' | 'remove' | 'leave' | 'trash') {
    if (!list || busy) return;
    setBusy(true);
    try {
      if (action === 'archive') await archive({ listId: id });
      if (action === 'remove') await removeForMe({ listId: id });
      if (action === 'leave') await leave({ listId: id });
      if (action === 'trash') await trash({ listId: id });
      setMoreOpen(false);
      router.replace('/lists' as never);
    } catch (cause) {
      toast.error('Could not update the list', {
        description: describeSyncError(cause, 'Could not update the list. Try again.'),
      });
    } finally {
      setBusy(false);
    }
  }

  function confirmAction(action: 'archive' | 'remove' | 'leave' | 'trash') {
    const copy =
      action === 'trash'
        ? [
            'Move to Trash?',
            'Only this list will move to Trash. Transactions stay in their owners’ records.',
          ]
        : action === 'leave'
          ? ['Leave this list?', 'Another owner must remain on the list.']
          : action === 'archive'
            ? [
                'Archive this list?',
                'It will be hidden from your Lists directory until you unarchive it.',
              ]
            : ['Remove this list for you?', 'This won’t change access for other people.'];
    Alert.alert(copy[0]!, copy[1]!, [
      { text: 'Cancel', style: 'cancel' },
      {
        text:
          action === 'trash'
            ? 'Move to Trash'
            : action === 'archive'
              ? 'Archive'
              : action === 'leave'
                ? 'Leave'
                : 'Remove',
        style: action === 'trash' || action === 'remove' ? 'destructive' : 'default',
        onPress: () => void perform(action),
      },
    ]);
  }

  if (listState === 'offline')
    return (
      <View
        style={{
          flex: 1,
          padding: 16,
          paddingTop: insets.top + 8,
          gap: 13,
          backgroundColor: tokens.background,
        }}
      >
        <ListHeader
          title="List"
          subtitle="Needs a connection"
          back={() => router.push('/lists' as never)}
        />
        <OfflineStateNotice
          description="Connect to the internet to open this list."
          onRetry={retryNow}
        />
      </View>
    );
  if (listState === 'loading')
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
  if (listState === 'empty' || !list)
    return (
      <View style={{ flex: 1, padding: 20, backgroundColor: tokens.background }}>
        <Typography variant="body">This list isn’t available to your account.</Typography>
      </View>
    );
  const current: ListRecord = list;
  const role = listRole(current);
  const owner = role === 'owner';
  const canAdd = current.canAdd ?? (owner || role === 'editor');
  const canLeave =
    owner &&
    (current.members ?? []).some(
      (member) => member.role === 'owner' && member.userId && !member.isSelf,
    );
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 24,
        gap: 13,
      }}
    >
      <ListHeader
        title={current.name}
        subtitle={owner ? 'Your list' : 'Shared by ' + current.ownerName}
        leading={
          <ListIcon
            icon={current.icon}
            color={current.color}
            size={38}
            shared={isListShared(current)}
          />
        }
        back={() => router.push('/lists' as never)}
        action={
          <View style={{ flexDirection: 'row', gap: 5 }}>
            <IconAction
              label="List analytics"
              onPress={() =>
                router.push({
                  pathname: '/list/[id]/analytics',
                  params: { id: listId, ...(linkToken ? { linkToken } : {}) },
                })
              }
            >
              <ChartNoAxesCombined size={18} color={tokens.foreground} />
            </IconAction>
            {owner ? (
              <IconAction label="Share list" onPress={() => setShareOpen(true)}>
                <Share2 size={18} color={tokens.primary} />
              </IconAction>
            ) : null}
            <IconAction label="More list actions" onPress={() => setMoreOpen(true)}>
              <MoreHorizontal size={18} color={tokens.foregroundMuted} />
            </IconAction>
          </View>
        }
      />
      {current.description ? <Typography variant="body">{current.description}</Typography> : null}
      <View
        style={{
          padding: 13,
          borderRadius: 15,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
        }}
      >
        <ListTransactionSection
          items={current.items}
          showDateTime={current.showDateTime}
          showCategory={current.showCategory}
          canAdd={canAdd}
          onAdd={() => setAddOpen(true)}
          onRemove={(itemId) => void removeListItem(itemId)}
        />
      </View>
      <ListInfoSheet
        list={current}
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
        roleLabel={listRoleLabel[role]}
      />
      {owner && shareOpen ? (
        <ListShareSheet list={current} visible={shareOpen} onClose={() => setShareOpen(false)} />
      ) : null}
      {canAdd ? (
        <AddTransactionsSheet
          list={current}
          visible={addOpen}
          linkToken={linkToken}
          onClose={() => setAddOpen(false)}
          onAdded={() => undefined}
        />
      ) : null}
      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title="List actions">
        <View style={{ gap: 7 }}>
          <Button
            variant="ghost"
            style={{ justifyContent: 'flex-start' }}
            onPress={() => {
              setMoreOpen(false);
              setInfoOpen(true);
            }}
          >
            <Info size={16} color={tokens.foregroundMuted} /> List information
          </Button>
          {owner ? (
            <Button
              variant="ghost"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => {
                setMoreOpen(false);
                router.push(('/lists/' + encodeURIComponent(listId) + '/edit') as never);
              }}
            >
              <Pencil size={16} color={tokens.foregroundMuted} /> Edit list settings
            </Button>
          ) : null}
          {canLeave ? (
            <Button
              variant="ghost"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => confirmAction('leave')}
            >
              Leave list
            </Button>
          ) : null}
          {!owner ? (
            <Button
              variant="ghost"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => confirmAction('archive')}
            >
              <Archive size={16} color={tokens.foregroundMuted} /> Archive for me
            </Button>
          ) : null}
          {!owner ? (
            <Button
              variant="destructive"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => confirmAction('remove')}
            >
              <UserMinus size={16} color={tokens.destructiveForeground} /> Remove for me
            </Button>
          ) : null}
          {owner ? (
            <Button
              variant="destructive"
              style={{ justifyContent: 'flex-start' }}
              onPress={() => confirmAction('trash')}
            >
              <Trash2 size={16} color={tokens.destructiveForeground} /> Move to Trash
            </Button>
          ) : null}
        </View>
      </Sheet>
    </ScrollView>
  );
}

export function PublicListScreen({ token }: { token: string }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const auth = useConvexAuth();
  const { isConnected, retryNow } = useLocalSync();
  const list = useQuery(api.lists.queries.getPublic, isConnected ? { token } : 'skip');
  const rememberVisit = useMutation(api.lists.lifecycle.rememberLinkVisit);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const lastRememberedToken = React.useRef<string | null>(null);
  const authenticatedList = useQuery(
    api.lists.queries.get,
    isConnected && list?.id && auth.isAuthenticated
      ? { listId: list.id as ListId, linkToken: token }
      : 'skip',
  );
  const listState = resolveOnlineQueryState({ isConnected, data: list });
  const authenticatedListState = resolveOnlineQueryState({
    isConnected,
    data: authenticatedList,
  });

  React.useEffect(() => {
    if (!auth.isAuthenticated || !list || lastRememberedToken.current === token) return;
    lastRememberedToken.current = token;
    void rememberVisit({ token }).catch(() => undefined);
  }, [auth.isAuthenticated, list, rememberVisit, token]);

  if (listState === 'offline')
    return (
      <View
        style={{
          flex: 1,
          padding: 16,
          paddingTop: insets.top + 8,
          gap: 13,
          backgroundColor: tokens.background,
        }}
      >
        <ListHeader
          title="Shared list"
          subtitle="Needs a connection"
          back={() => (router.canGoBack() ? router.back() : router.replace('/lists' as never))}
        />
        <OfflineStateNotice
          description="Connect to the internet to open this shared list."
          onRetry={retryNow}
        />
      </View>
    );
  if (
    listState === 'loading' ||
    (auth.isAuthenticated && list?.id && authenticatedListState === 'loading')
  )
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Illustration scene="invitation" size={156} />
        <Typography variant="small" accessibilityLiveRegion="polite">
          Loading shared list…
        </Typography>
      </View>
    );
  if (listState === 'empty' || !list)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          padding: 24,
          backgroundColor: tokens.background,
        }}
      >
        <Typography variant="title">This list isn’t available</Typography>
        <Typography variant="body" style={{ textAlign: 'center' }}>
          The link may have expired or been removed by the owner.
        </Typography>
      </View>
    );
  if (auth.isAuthenticated && authenticatedList)
    return <ListDetailScreen listId={String(list.id)} linkToken={token} />;
  const current = list;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 24,
        gap: 13,
      }}
    >
      <ListHeader
        title={current.name}
        subtitle={'Shared by ' + current.ownerName}
        leading={<ListIcon icon={current.icon} color={current.color} size={38} shared />}
        action={
          <View style={{ flexDirection: 'row', gap: 5 }}>
            <IconAction
              label="List analytics"
              onPress={() =>
                router.push({
                  pathname: '/list/shared/[token]/analytics',
                  params: { token },
                })
              }
            >
              <ChartNoAxesCombined size={18} color={tokens.foreground} />
            </IconAction>
            <IconAction label="List information" onPress={() => setInfoOpen(true)}>
              <Info size={18} color={tokens.foregroundMuted} />
            </IconAction>
          </View>
        }
      />
      {current.description ? <Typography variant="body">{current.description}</Typography> : null}
      <View
        style={{
          padding: 13,
          borderRadius: 15,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.surfaceRaised,
        }}
      >
        <ListTransactionSection
          items={current.items}
          showDateTime={current.showDateTime}
          showCategory={current.showCategory}
        />
      </View>
      {!auth.isAuthenticated && current.linkRole === 'editor' ? (
        <Button
          variant="outline"
          onPress={() =>
            router.push({
              pathname: '/(auth)/sign-in',
              params: { next: '/list/shared/' + token },
            } as never)
          }
        >
          Sign in to add transactions
        </Button>
      ) : null}
      <ListInfoSheet
        list={current}
        visible={infoOpen}
        onClose={() => setInfoOpen(false)}
        roleLabel="Anyone with the link can view"
      />
    </ScrollView>
  );
}
