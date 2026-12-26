'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  ChartNoAxesCombined,
  Copy,
  Eye,
  Info,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  Avatar,
  Button,
  Checkbox,
  CopyButton,
  Dialog,
  Input,
  InputGroup,
  Switch,
  Textarea,
  useConfirm,
  usePopoverDismiss,
  useRovingMenu,
} from '@finapp/ui/web';
import {
  EntityColorPicker,
  EntityIconPicker,
  OfflineStateNotice,
  resolveListTrashRetentionDays,
  resolveOnlineQueryState,
  resolveTrashRetentionDays,
  trashMoveDescription,
} from '@finapp/ui/finance';
import {
  isListShared,
  listRole,
  listRoleLabel,
  type ListRole as Role,
} from '@finapp/ui/finance/list-access';
import { formatMinor } from '@finapp/ui/finance/money';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import {
  EmptyState,
  IconTile,
  ListTransactionSection,
  RowSelect,
  SearchField,
  useListVars,
} from './SharedListScreen';
import s from './ListScreens.module.css';

type ListId = Id<'transactionLists'>;
type LinkRole = 'editor' | 'viewer';
type ListDetail = NonNullable<FunctionReturnType<typeof api.lists.queries.get>>;

function initials(name: string) {
  return name
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function formatDate(value: number | undefined) {
  if (value === undefined) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

function localDateInput(value?: number) {
  if (value === undefined) return '';
  const date = new Date(value - new Date(value).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

function sharedUrl(token: string) {
  return typeof window === 'undefined'
    ? ''
    : `${window.location.origin}/list/shared/${encodeURIComponent(token)}`;
}

function PageHeading({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle?: string;
  back?: () => void;
  action?: ReactNode;
}) {
  return (
    <header className={s.heading}>
      <div className={s.headingIdentity}>
        {back ? (
          <Button variant="ghost" size="icon" aria-label="Go back" onPress={back}>
            <ArrowLeft size={18} />
          </Button>
        ) : null}
        <div className={s.headingCopy}>
          <h1 className={s.title}>{title}</h1>
          {subtitle ? <p className={s.subtitle}>{subtitle}</p> : null}
        </div>
      </div>
      {action ? <div className={s.actions}>{action}</div> : null}
    </header>
  );
}

function MoreMenu({
  items,
  open: controlledOpen,
  onOpenChange,
}: {
  items: { label: string; icon: ReactNode; destructive?: boolean; onSelect: () => void }[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
    onOpenChange?.(value);
  };

  usePopoverDismiss({
    open,
    popoverRef: menuRef,
    onClose: () => setOpen(false),
    triggerRef,
    role: 'menu',
  });

  const { onKeyDown: onMenuKeyDown } = useRovingMenu({
    open,
    menuRef,
  });

  return (
    <div className={s.menuRoot}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        aria-label="More list actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
      >
        <MoreHorizontal size={18} />
      </Button>
      {open ? (
        <div ref={menuRef} className={s.menu} role="menu" onKeyDown={onMenuKeyDown}>
          {items.map((item) => (
            <button
              className={`${s.menuItem} ${item.destructive ? s.danger : ''}`}
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                item.onSelect();
                if (
                  triggerRef.current?.isConnected &&
                  typeof document !== 'undefined' &&
                  (!document.activeElement ||
                    document.activeElement === document.body ||
                    menuRef.current?.contains(document.activeElement))
                ) {
                  triggerRef.current.focus();
                }
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ListsIndexScreen() {
  const vars = useListVars();
  const confirm = useConfirm();
  const router = useRouter();
  const { isConnected, retryNow } = useBrowserSync();
  const settingsState = useLocalRecords('settings');
  const trashRetentionDays = resolveTrashRetentionDays(settingsState);
  const lists = useQuery(api.lists.queries.mine, isConnected ? {} : 'skip');
  const listsState = resolveOnlineQueryState({ isConnected, data: lists });
  const trash = useMutation(api.lists.mutations.remove);
  const archive = useMutation(api.lists.lifecycle.archive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  const [error, setError] = useState('');
  const [contextMenuId, setContextMenuId] = useState('');

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = (lists ?? []).filter((list) => {
      const matchesSearch = list.name.toLowerCase().includes(term);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'shared' ? listRole(list) !== 'owner' : listRole(list) === 'owner');
      return matchesSearch && matchesFilter;
    });
    return rows.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'count') return b.transactionCount - a.transactionCount;
      return b.updatedAt - a.updatedAt;
    });
  }, [lists, search, filter, sort]);

  async function runRowAction(action: () => Promise<unknown>, name: string) {
    setError('');
    try {
      await action();
      if (name === 'trash') router.refresh();
    } catch {
      setError('That list action could not be completed. Refresh and try again.');
    }
  }

  return (
    <div className={s.page} style={vars}>
      <PageHeading
        title="Lists"
        subtitle="Keep related transactions together and share access when you need to."
        action={
          <>
            <Button size="sm" variant="outline" onPress={() => router.push('/lists/archive')}>
              <Archive size={16} /> Archive
            </Button>
            <Button size="sm" onPress={() => router.push('/lists/new')}>
              <Plus size={17} /> New list
            </Button>
          </>
        }
      />
      <div className={s.toolbar}>
        <SearchField
          label="Search lists"
          placeholder="Search lists"
          value={search}
          onChangeText={setSearch}
        />
        <RowSelect
          value={filter}
          label="Filter lists"
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All lists' },
            { value: 'owned', label: 'Owned' },
            { value: 'shared', label: 'Shared with me' },
          ]}
        />
        <RowSelect
          value={sort}
          label="Sort lists"
          onChange={setSort}
          options={[
            { value: 'recent', label: 'Recently updated' },
            { value: 'name', label: 'Name' },
            { value: 'count', label: 'Transaction count' },
          ]}
        />
      </div>
      {error ? (
        <p role="alert" className={s.error}>
          {error}
        </p>
      ) : null}
      {listsState === 'offline' ? (
        <OfflineStateNotice
          description="Lists need an internet connection to load your personal and shared lists."
          onRetry={retryNow}
        />
      ) : listsState === 'loading' ? (
        <section className={s.surface} role="status">
          Loading your lists…
        </section>
      ) : listsState === 'ready' && visible.length ? (
        <div className={s.directory}>
          {visible.map((list) => {
            const shared = isListShared(list);
            const owner = listRole(list) === 'owner';
            return (
              <div
                className={s.listRow}
                key={list.id}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setContextMenuId(list.id);
                }}
              >
                <Link className={s.rowLink} href={`/lists/${encodeURIComponent(list.id)}`}>
                  <IconTile icon={list.icon} color={list.color} shared={shared} size={40} />
                  <span className={s.rowCopy}>
                    <strong className={s.rowName}>{list.name}</strong>
                    <small className={s.rowMeta}>
                      {list.transactionCount}{' '}
                      {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                      {shared ? ' · Shared' : ''}
                      {!owner ? ` · ${listRoleLabel[listRole(list)]}` : ''}
                    </small>
                  </span>
                  <ArrowUpRight size={17} className={s.rowArrow} aria-hidden />
                </Link>
                <MoreMenu
                  open={contextMenuId === list.id}
                  onOpenChange={(open) => setContextMenuId(open ? list.id : '')}
                  items={
                    owner
                      ? [
                          {
                            label: 'Move to Trash',
                            icon: <Trash2 size={15} />,
                            destructive: true,
                            onSelect: async () => {
                              const confirmed = await confirm({
                                title: `Move “${list.name}” to Trash?`,
                                description: trashMoveDescription(
                                  'list',
                                  resolveListTrashRetentionDays({
                                    isShared: shared,
                                    actorRetentionDays: trashRetentionDays,
                                  }),
                                ),
                                confirmLabel: 'Move to Trash',
                                destructive: true,
                              });
                              if (confirmed)
                                void runRowAction(
                                  () => trash({ listId: list.id as ListId }),
                                  'trash',
                                );
                            },
                          },
                        ]
                      : [
                          {
                            label: 'Archive for me',
                            icon: <Archive size={15} />,
                            onSelect: () =>
                              void runRowAction(
                                () => archive({ listId: list.id as ListId }),
                                'archive',
                              ),
                          },
                          {
                            label: 'Remove for me',
                            icon: <UserMinus size={15} />,
                            onSelect: async () => {
                              const confirmed = await confirm({
                                title: `Remove “${list.name}” from your shared lists?`,
                                description:
                                  'You will no longer see this list in your shared directory.',
                                confirmLabel: 'Remove',
                                destructive: true,
                              });
                              if (confirmed)
                                void runRowAction(
                                  () => removeForMe({ listId: list.id as ListId }),
                                  'remove',
                                );
                            },
                          },
                        ]
                  }
                />
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={search || filter !== 'all' ? 'No matching lists' : 'No lists yet'}
          detail={
            search || filter !== 'all'
              ? 'Adjust your search or filters.'
              : 'Create a list to collect related transactions in one place.'
          }
          action={
            !search && filter === 'all' ? (
              <Button onPress={() => router.push('/lists/new')}>Create a list</Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

export function ArchivedListsScreen() {
  const vars = useListVars();
  const router = useRouter();
  const { isConnected, retryNow } = useBrowserSync();
  const lists = useQuery(api.lists.queries.archived, isConnected ? {} : 'skip');
  const listsState = resolveOnlineQueryState({ isConnected, data: lists });
  const unarchive = useMutation(api.lists.lifecycle.unarchive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const [error, setError] = useState('');
  return (
    <div className={s.page} style={vars}>
      <PageHeading
        title="Archived lists"
        subtitle="Archived lists are hidden from your main directory."
        back={() => router.push('/lists')}
      />
      {error ? (
        <p className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      {listsState === 'offline' ? (
        <OfflineStateNotice
          description="Archived lists need an internet connection to load."
          onRetry={retryNow}
        />
      ) : listsState === 'loading' ? (
        <section className={s.surface} role="status">
          Loading archived lists…
        </section>
      ) : listsState === 'ready' && lists?.length ? (
        <div className={s.directory}>
          {lists.map((list) => (
            <div className={`${s.listRow} ${s.archivedRow}`} key={list.id}>
              <Link className={s.rowLink} href={`/lists/${encodeURIComponent(list.id)}`}>
                <IconTile icon={list.icon} color={list.color} shared size={40} />
                <span className={s.rowCopy}>
                  <strong className={s.rowName}>{list.name}</strong>
                  <small className={s.rowMeta}>
                    {list.transactionCount}{' '}
                    {list.transactionCount === 1 ? 'transaction' : 'transactions'} ·{' '}
                    {listRoleLabel[listRole(list)]}
                  </small>
                </span>
                <ArrowUpRight size={17} className={s.rowArrow} aria-hidden />
              </Link>
              <div className={s.actions}>
                <Button
                  variant="outline"
                  size="sm"
                  onPress={async () => {
                    setError('');
                    try {
                      await unarchive({ listId: list.id as ListId });
                    } catch {
                      setError('This list is no longer available.');
                    }
                  }}
                >
                  Restore
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove list for me"
                  onPress={async () => {
                    setError('');
                    try {
                      await removeForMe({ listId: list.id as ListId });
                    } catch {
                      setError('This list could not be removed from your directory.');
                    }
                  }}
                >
                  <UserMinus size={16} />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState title="Nothing archived" detail="Lists you archive will appear here." />
      )}
    </div>
  );
}

type PickerItem = {
  title: string;
  type: string;
  categoryName?: string;
  occurredAt: number;
  amountMinor: bigint;
  currency: string;
};

function TransactionPickerRow({
  item,
  checked,
  onChange,
}: {
  item: PickerItem;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className={s.pickerRow}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className={s.rowCopy}>
        <strong className={s.rowName}>{item.title}</strong>
        <small className={s.rowMeta}>
          {item.categoryName ?? item.type} · {new Date(item.occurredAt).toLocaleDateString()}
        </small>
      </span>
      <strong className={s.pickerAmount}>{formatMinor(item.amountMinor, item.currency)}</strong>
    </label>
  );
}

export function ListFormScreen({ listId }: { listId?: string }) {
  const vars = useListVars();
  const router = useRouter();
  const { isConnected, retryNow } = useBrowserSync();
  const id = listId as ListId | undefined;
  const list = useQuery(api.lists.queries.get, id && isConnected ? { listId: id } : 'skip');
  const transactions = useQuery(
    api.lists.queries.transactionsForPicker,
    !id && isConnected ? {} : 'skip',
  );
  const listState = resolveOnlineQueryState({ isConnected, data: list });
  const transactionsState = resolveOnlineQueryState({ isConnected, data: transactions });
  const createList = useMutation(api.lists.mutations.create);
  const updateList = useMutation(api.lists.mutations.update);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('phosphor:ListBullets');
  const [color, setColor] = useState('#8CCF32');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showCategory, setShowCategory] = useState(false);
  const [showDateTime, setShowDateTime] = useState(false);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!list || listRole(list) !== 'owner' || list.id !== listId) return;
    setName(list.name);
    setDescription(list.description ?? '');
    setIcon(list.icon ?? 'phosphor:ListBullets');
    setColor(list.color ?? '#8CCF32');
    setShowCategory(list.showCategory);
    setShowDateTime(list.showDateTime);
  }, [list, listId]);

  const filteredTransactions = useMemo(() => {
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
  const selectedTransactions = useMemo(() => new Set(selectedIds), [selectedIds]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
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
          showCategory,
          showDateTime,
        });
        router.push(`/lists/${encodeURIComponent(id)}`);
      } else {
        const createdId = await createList({
          name,
          description: description.trim() || undefined,
          icon,
          color,
          transactionIds: selectedIds,
        });
        router.replace(`/lists/${encodeURIComponent(String(createdId))}`);
      }
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      setError(
        code.includes('LIST_TRANSACTION_UNAVAILABLE')
          ? 'One of the selected transactions is no longer available. Refresh and try again.'
          : code.includes('LIST_NAME_REQUIRED')
            ? 'Enter a list name up to 80 characters.'
            : 'Could not save this list. Check your connection and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  const toggleTransaction = (transactionId: string) =>
    setSelectedIds((current) =>
      current.includes(transactionId)
        ? current.filter((value) => value !== transactionId)
        : [...current, transactionId],
    );

  if (id && listState === 'offline')
    return (
      <div className={s.page} style={vars}>
        <PageHeading title="Edit list" back={() => router.back()} />
        <OfflineStateNotice
          description="Connect to the internet to load and edit this list."
          onRetry={retryNow}
        />
      </div>
    );
  if (id && listState === 'loading')
    return (
      <div className={s.page} style={vars}>
        <section className={s.surface} role="status">
          Loading list…
        </section>
      </div>
    );
  if (id && (!list || listRole(list) !== 'owner'))
    return (
      <div className={s.page} style={vars}>
        <section className={s.surface}>This list can’t be edited from this account.</section>
      </div>
    );

  return (
    <div className={`${s.page}${id ? ` ${s.editPage}` : ''}`} style={vars}>
      <PageHeading
        title={id ? 'Edit list' : 'New list'}
        subtitle={
          id
            ? 'Update the list details and visibility settings.'
            : 'Choose a name, a filled icon, and your transactions.'
        }
        back={() => router.back()}
      />
      <form
        onSubmit={(event) => void save(event)}
        className={id ? `${s.formGrid} ${s.editGrid}` : s.formGrid}
      >
        <section className={s.formFields} aria-label="List details">
          <div className={s.appearanceRow}>
            <IconTile icon={icon} color={color} size={44} />
            <div className={s.actions}>
              <EntityIconPicker
                mode="phosphor"
                value={icon}
                onChange={(value) => value && setIcon(value)}
                label="Choose list icon"
                compact
              />
              <EntityColorPicker
                value={color}
                onChange={(value) => value && setColor(value)}
                label="Icon color"
                compact
              />
            </div>
          </div>
          <label className={s.fieldGroup}>
            <span className={s.fieldLabel}>List name</span>
            <Input
              required
              maxLength={80}
              value={name}
              onChangeText={setName}
              placeholder="Weekend in Goa"
            />
          </label>
          <label className={s.fieldGroup}>
            <span className={s.fieldLabel}>
              Description <span className={s.muted}>(optional)</span>
            </span>
            <Textarea
              maxLength={240}
              value={description}
              onChangeText={setDescription}
              placeholder="A short note about this list"
              rows={3}
            />
          </label>
          {id ? (
            <section className={s.formSection}>
              <h2 className={s.sectionTitle}>What collaborators can see</h2>
              <p className={s.muted}>
                Only you can change these settings. Transactions never expose account, note,
                merchant, or attachment details.
              </p>
              <div className={s.settingsRow}>
                <div className={s.settingsCopy}>
                  <span className={s.settingsName}>Category</span>
                  <span className={s.settingsDescription}>Show the category icon and name.</span>
                </div>
                <Switch
                  className={s.settingsSwitch}
                  value={showCategory}
                  onValueChange={setShowCategory}
                  label="Show category"
                />
              </div>
              <div className={s.settingsRow}>
                <div className={s.settingsCopy}>
                  <span className={s.settingsName}>Date and time</span>
                  <span className={s.settingsDescription}>
                    Include when each transaction happened.
                  </span>
                </div>
                <Switch
                  className={s.settingsSwitch}
                  value={showDateTime}
                  onValueChange={setShowDateTime}
                  label="Show date and time"
                />
              </div>
            </section>
          ) : null}
        </section>
        {!id ? (
          <section className={`${s.formFields} ${s.pickerSection}`}>
            <div>
              <div className={s.sectionLabel}>
                <h2 className={s.sectionTitle}>Add transactions</h2>
                <span className={s.muted} role="status">
                  {selectedIds.length} selected
                </span>
              </div>
              <p className={s.muted}>
                Choose only transactions from your account. You can add more later.
              </p>
            </div>
            <SearchField
              label="Search transactions"
              placeholder="Search transactions"
              value={search}
              onChangeText={setSearch}
            />
            <div className={s.transactionPicker}>
              {transactionsState === 'offline' ? (
                <OfflineStateNotice
                  description="Connect to the internet to choose transactions for this list."
                  onRetry={retryNow}
                  compact
                />
              ) : transactionsState === 'loading' ? (
                <span className={s.muted} role="status">
                  Loading transactions…
                </span>
              ) : filteredTransactions.length ? (
                filteredTransactions.map((item) => (
                  <TransactionPickerRow
                    key={item.id}
                    item={item}
                    checked={selectedTransactions.has(item.id)}
                    onChange={() => toggleTransaction(item.id)}
                  />
                ))
              ) : (
                <span className={s.muted}>No transactions found.</span>
              )}
            </div>
          </section>
        ) : null}
        <div className={s.formFooter}>
          {error ? (
            <p className={s.error} role="alert">
              {error}
            </p>
          ) : null}
          <Button size="sm" type="submit" disabled={pending || !name.trim()}>
            {pending ? 'Saving…' : 'Save list'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function ShareDialog({
  list,
  open,
  onClose,
}: {
  list: ListDetail;
  open: boolean;
  onClose: () => void;
}) {
  const vars = useListVars();
  const confirm = useConfirm();
  const listId = list.id as ListId;
  const setMember = useMutation(api.lists.mutations.setMember);
  const removeMember = useMutation(api.lists.mutations.removeMember);
  const createLink = useMutation(api.lists.mutations.createLink);
  const rotateLink = useMutation(api.lists.mutations.rotateLink);
  const revokeLink = useMutation(api.lists.mutations.revokeLink);
  const revokeLegacyLink = useMutation(api.lists.mutations.revokeLegacyLink);
  const [recipient, setRecipient] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [notify, setNotify] = useState(true);
  const [linkRole, setLinkRole] = useState<LinkRole>('viewer');
  const [linkExpiry, setLinkExpiry] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const members = (list.members ?? [
    { displayName: list.ownerName, role: 'owner' as const, isSelf: true, isPrimaryOwner: true },
    ...(list.recipients ?? []).map((member) => ({
      ...member,
      role: member.role ?? ('viewer' as const),
    })),
  ]) as {
    email?: string;
    username?: string;
    displayName?: string;
    recipient?: string;
    role: Role;
    isSelf?: boolean;
    isCreator?: boolean;
    isPrimaryOwner?: boolean;
    avatarId?: string;
    avatarUrl?: string | null;
  }[];
  const links = (list.links ?? []) as {
    id: string;
    token: string;
    role: LinkRole;
    expiresAt?: number;
    revokedAt?: number;
    createdAt: number;
  }[];
  const hasLegacyOnlyToken = Boolean(
    list.publicToken && !links.some((link) => link.token === list.publicToken),
  );

  async function perform(task: () => Promise<unknown>, success: string): Promise<boolean> {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await task();
      setNotice(success);
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(
        message.includes('LIST_RECIPIENT_NOT_FOUND')
          ? 'That username was not found. Check it or use an email address.'
          : message.includes('CREATOR_ROLE_LOCKED')
            ? 'The original list creator cannot be changed here.'
            : message.includes('LIST_RECIPIENT_REQUIRED')
              ? 'Enter a username or email address first.'
              : message.includes('INVALID_LINK_EXPIRY')
                ? 'Choose an expiry time in the future.'
                : 'The sharing change could not be saved. Try again.',
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  function expiryValue(localValue: string) {
    if (!localValue) return undefined;
    const parsed = Date.parse(localValue);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return (
    <Dialog
      visible={open}
      onClose={onClose}
      title="Share list"
      className={`${s.dialog} ${s.shareDialog}`}
    >
      <div className={s.shareContent} style={vars}>
        <div className={s.detailTitleRow}>
          <IconTile icon={list.icon} color={list.color} shared={isListShared(list)} size={40} />
          <strong className={s.rowName}>{list.name}</strong>
        </div>
        {error || notice ? (
          <div className={s.shareFeedback}>
            {error ? (
              <p className={s.error} role="alert">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p className={s.status} role="status">
                {notice}
              </p>
            ) : null}
          </div>
        ) : null}
        <form
          className={s.addPerson}
          onSubmit={(event) => {
            event.preventDefault();
            if (!recipient.trim()) return;
            void perform(
              () => setMember({ listId, recipient: recipient.trim(), role, notify }),
              'Access updated.',
            ).then((saved) => {
              if (saved) setRecipient('');
            });
          }}
        >
          <InputGroup
            className={s.search}
            leading={<UserPlus size={15} />}
            accessibilityLabel="Add person to list"
          >
            <Input
              value={recipient}
              onChangeText={setRecipient}
              placeholder="Add a name, username, or email"
              aria-label="Add person to list"
            />
          </InputGroup>
          <RowSelect
            value={role}
            label="Permission for new person"
            onChange={(value) => setRole(value as Role)}
            options={[
              { value: 'viewer', label: 'Viewer' },
              { value: 'editor', label: 'Editor' },
              { value: 'owner', label: 'Owner' },
            ]}
          />
          <Button size="sm" type="submit" disabled={pending || !recipient.trim()}>
            <Plus size={16} /> Add
          </Button>
          <Checkbox
            className={s.notifyChoice}
            checked={notify}
            onChange={setNotify}
            label="Send an in-app notification to new Finapp users"
          />
        </form>

        <section>
          <div className={s.sectionLabel}>
            <h3 className={s.sectionTitle}>People with access</h3>
            <span className={s.muted}>{members.length}</span>
          </div>
          {members.map((member) => {
            const name =
              member.displayName ||
              (member.username ? `@${member.username}` : member.email || 'Invited person');
            const identity =
              member.recipient || (member.username ? `@${member.username}` : member.email || name);
            const locked = Boolean(member.isSelf || member.isCreator);
            return (
              <div className={s.memberRow} key={identity}>
                <Avatar
                  initials={initials(name)}
                  label={name}
                  size={34}
                  avatarId={member.avatarId}
                  imageUrl={member.avatarUrl}
                />
                <span className={s.memberCopy}>
                  <strong className={s.rowName}>
                    {name}
                    {member.isSelf ? ' (you)' : ''}
                  </strong>
                  <small className={s.rowMeta}>
                    {member.isCreator
                      ? 'Original creator · Owner'
                      : member.isPrimaryOwner
                        ? 'Primary owner'
                        : member.email || identity}
                  </small>
                </span>
                <RowSelect
                  value={member.role}
                  label={`Permission for ${name}`}
                  disabled={pending || locked}
                  onChange={(nextRole) =>
                    void perform(
                      () =>
                        setMember({
                          listId,
                          recipient: identity,
                          role: nextRole as Role,
                          notify: false,
                        }),
                      `${name} permission updated.`,
                    )
                  }
                  options={[
                    { value: 'viewer', label: 'Viewer' },
                    { value: 'editor', label: 'Editor' },
                    { value: 'owner', label: 'Owner' },
                  ]}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${name}`}
                  disabled={pending || locked}
                  onPress={async () => {
                    const confirmed = await confirm({
                      title: `Remove ${name} from this list?`,
                      description: 'They will immediately lose access to this list.',
                      confirmLabel: 'Remove member',
                      destructive: true,
                    });
                    if (confirmed)
                      void perform(
                        () => removeMember({ listId, recipient: identity }),
                        `${name} removed.`,
                      );
                  }}
                >
                  <X size={15} />
                </Button>
              </div>
            );
          })}
        </section>

        <section>
          <h3 className={s.sectionTitle}>General access</h3>
          <p className={s.muted}>
            Anyone with the URL can view. Editing requires sign-in, and editors can only add or
            remove their own transactions.
          </p>
          <div className={s.linkCreation}>
            <RowSelect
              value={linkRole}
              label="Link permission"
              onChange={(value) => setLinkRole(value as LinkRole)}
              options={[
                { value: 'viewer', label: 'Anyone · Viewer' },
                { value: 'editor', label: 'Anyone · Editor' },
              ]}
            />
            <label className={s.fieldGroup}>
              <span className={s.fieldLabel}>Expiry (optional)</span>
              <Input
                className={s.textControl}
                type="datetime-local"
                aria-label="Optional link expiry date and time"
                value={linkExpiry}
                onChangeText={setLinkExpiry}
                min={localDateInput(Date.now() + 60_000)}
              />
            </label>
            <Button
              size="sm"
              disabled={pending}
              onPress={() =>
                void perform(
                  () => createLink({ listId, role: linkRole, expiresAt: expiryValue(linkExpiry) }),
                  'New share link created.',
                )
              }
            >
              <Plus size={16} /> Create link
            </Button>
          </div>
          {links.map((link) => {
            const active = !link.revokedAt && (!link.expiresAt || link.expiresAt > Date.now());
            return (
              <LinkAccessRow
                key={link.id}
                listId={listId}
                link={link}
                active={active}
                disabled={pending}
                onCopyError={() => setError('Copy failed. Try copying the link again.')}
                onMutate={perform}
                rotateLink={rotateLink}
                revokeLink={revokeLink}
              />
            );
          })}
          {hasLegacyOnlyToken ? (
            <div className={s.linkRow}>
              <div className={s.linkIdentity}>
                <Link2 size={17} className={s.rowArrow} aria-hidden />
                <span className={s.rowCopy}>
                  <strong className={s.rowName}>Legacy view link</strong>
                  <small className={s.rowMeta}>Viewer · no expiry</small>
                </span>
              </div>
              <div className={s.actions}>
                <CopyButton
                  value={sharedUrl(list.publicToken!)}
                  label="Copy"
                  aria-label="Copy legacy share link"
                  copiedMessage="Share link copied to clipboard."
                  failedMessage="Copy failed. Try copying the link again."
                  resetMs={1600}
                  icon={<Copy size={14} aria-hidden />}
                  variant="outline"
                  size="sm"
                  onError={() => setError('Copy failed. Try copying the link again.')}
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onPress={() =>
                    void perform(() => revokeLegacyLink({ listId }), 'Legacy link revoked.')
                  }
                >
                  <X size={14} /> Revoke
                </Button>
              </div>
            </div>
          ) : null}
          {!links.length && !hasLegacyOnlyToken ? (
            <p className={s.muted}>No link access. Create a viewer or editor link above.</p>
          ) : null}
        </section>
      </div>
    </Dialog>
  );
}

function LinkAccessRow({
  listId,
  link,
  active,
  disabled,
  onCopyError,
  onMutate,
  rotateLink,
  revokeLink,
}: {
  listId: ListId;
  link: { id: string; token: string; role: LinkRole; expiresAt?: number; revokedAt?: number };
  active: boolean;
  disabled: boolean;
  onCopyError: () => void;
  onMutate: (task: () => Promise<unknown>, success: string) => Promise<boolean>;
  rotateLink: (args: {
    listId: ListId;
    linkId: Id<'transactionListLinks'>;
    role: LinkRole;
    expiresAt?: number;
  }) => Promise<unknown>;
  revokeLink: (args: { listId: ListId; linkId: Id<'transactionListLinks'> }) => Promise<unknown>;
}) {
  const [role, setRole] = useState<LinkRole>(link.role);
  const [expiresAt, setExpiresAt] = useState(localDateInput(link.expiresAt));
  const expiry = expiresAt ? Date.parse(expiresAt) : undefined;
  return (
    <div className={s.linkRow}>
      <div className={s.linkIdentity}>
        <Link2 size={17} className={s.rowArrow} aria-hidden />
        <span className={s.rowCopy}>
          <strong className={s.rowName}>{listRoleLabel[link.role]} link</strong>
          <small className={s.rowMeta}>
            {link.revokedAt
              ? 'Revoked'
              : !active
                ? `Expired ${formatDate(link.expiresAt)}`
                : link.expiresAt
                  ? `Expires ${formatDate(link.expiresAt)}`
                  : 'No expiry'}
          </small>
        </span>
      </div>
      {active ? (
        <>
          <div className={s.linkFields}>
            <RowSelect
              value={role}
              label="Link permission"
              disabled={disabled}
              onChange={(value) => setRole(value as LinkRole)}
              options={[
                { value: 'viewer', label: 'Viewer' },
                { value: 'editor', label: 'Editor' },
              ]}
            />
            <Input
              className={s.textControl}
              type="datetime-local"
              aria-label="Share link expiry"
              value={expiresAt}
              onChangeText={setExpiresAt}
              disabled={disabled}
              min={localDateInput(Date.now() + 60_000)}
            />
          </div>
          <div className={s.actions}>
            <CopyButton
              value={sharedUrl(link.token)}
              label="Copy"
              aria-label={`Copy ${link.role} share link`}
              copiedMessage="Share link copied to clipboard."
              failedMessage="Copy failed. Try copying the link again."
              resetMs={1600}
              icon={<Copy size={14} aria-hidden />}
              variant="outline"
              size="sm"
              onError={onCopyError}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={
                disabled ||
                Boolean(expiresAt && (!Number.isFinite(expiry) || expiry! <= Date.now()))
              }
              onPress={() =>
                void onMutate(
                  () =>
                    rotateLink({
                      listId,
                      linkId: link.id as Id<'transactionListLinks'>,
                      role,
                      expiresAt: expiry,
                    }),
                  'Link refreshed. The old URL no longer works.',
                )
              }
            >
              Refresh
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onPress={() =>
                void onMutate(
                  () => revokeLink({ listId, linkId: link.id as Id<'transactionListLinks'> }),
                  'Link revoked.',
                )
              }
            >
              Revoke
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function InfoDialog({
  list,
  open,
  onClose,
}: {
  list: ListDetail;
  open: boolean;
  onClose: () => void;
}) {
  const vars = useListVars();
  const updateList = useMutation(api.lists.mutations.update);
  const owner = listRole(list) === 'owner';
  const [showCategory, setShowCategory] = useState(Boolean(list.showCategory));
  const [showDateTime, setShowDateTime] = useState(Boolean(list.showDateTime));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setShowCategory(Boolean(list.showCategory));
    setShowDateTime(Boolean(list.showDateTime));
  }, [list.showCategory, list.showDateTime]);

  async function save() {
    if (pending || !owner) return;
    setPending(true);
    setError('');
    try {
      await updateList({
        listId: list.id as ListId,
        name: list.name,
        description: list.description,
        icon: list.icon,
        color: list.color,
        showCategory,
        showDateTime,
      });
      onClose();
    } catch {
      setError('Could not save the list visibility settings.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog visible={open} onClose={onClose} title="List information" className={s.dialog}>
      <div className={s.dialogBody} style={vars}>
        <p className={s.muted}>
          {owner
            ? 'Choose which transaction details collaborators can see.'
            : `${listRoleLabel[listRole(list)]} access · Visibility is managed by the list owner.`}
        </p>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Category</span>
            <span className={s.settingsDescription}>
              When enabled, shows only the category icon and name.
            </span>
          </div>
          {owner ? (
            <Switch
              className={s.settingsSwitch}
              value={showCategory}
              onValueChange={setShowCategory}
              label="Show category"
            />
          ) : (
            <span className={s.muted}>{showCategory ? 'Shown' : 'Hidden'}</span>
          )}
        </div>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Date and time</span>
            <span className={s.settingsDescription}>
              When enabled, shows when each transaction happened.
            </span>
          </div>
          {owner ? (
            <Switch
              className={s.settingsSwitch}
              value={showDateTime}
              onValueChange={setShowDateTime}
              label="Show date and time"
            />
          ) : (
            <span className={s.muted}>{showDateTime ? 'Shown' : 'Hidden'}</span>
          )}
        </div>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Transactions</span>
            <span className={s.settingsDescription}>
              Names, amounts, type, and currency are visible. Account, merchant, notes, and
              attachments are never shared.
            </span>
          </div>
          <Eye size={17} aria-hidden />
        </div>
        {error ? (
          <p role="alert" className={s.error}>
            {error}
          </p>
        ) : null}
        {owner ? (
          <div className={s.footerActions}>
            <Button variant="outline" size="sm" onPress={onClose}>
              Cancel
            </Button>
            <Button size="sm" disabled={pending} onPress={() => void save()}>
              {pending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

function AddTransactionsDialog({
  listId,
  linkToken,
  open,
  onClose,
}: {
  listId: ListId;
  linkToken?: string;
  open: boolean;
  onClose: () => void;
}) {
  const vars = useListVars();
  const { isConnected, retryNow } = useBrowserSync();
  const transactions = useQuery(
    api.lists.queries.transactionsForPicker,
    open && isConnected ? {} : 'skip',
  );
  const transactionsState = resolveOnlineQueryState({ isConnected, data: transactions });
  const addItems = useMutation(api.lists.mutations.addItems);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (transactions ?? []).filter(
      (item) =>
        !term ||
        `${item.title} ${item.merchant ?? ''} ${item.categoryName ?? ''}`
          .toLowerCase()
          .includes(term),
    );
  }, [transactions, search]);
  const selectedTransactions = useMemo(() => new Set(selected), [selected]);
  return (
    <Dialog visible={open} onClose={onClose} title="Add your transactions" className={s.dialog}>
      <div className={`${s.dialogBody} ${s.formFields}`} style={vars}>
        <p className={s.muted}>Only transactions from your account can be added.</p>
        <SearchField
          label="Search your transactions"
          placeholder="Search your transactions"
          value={search}
          onChangeText={setSearch}
        />
        <div className={s.transactionPicker}>
          {transactionsState === 'offline' ? (
            <OfflineStateNotice
              description="Connect to the internet to load transactions you can add."
              onRetry={retryNow}
              compact
            />
          ) : transactionsState === 'loading' ? (
            <span className={s.muted} role="status">
              Loading transactions…
            </span>
          ) : filtered.length ? (
            filtered.map((item) => (
              <TransactionPickerRow
                key={item.id}
                item={item}
                checked={selectedTransactions.has(item.id)}
                onChange={() =>
                  setSelected((current) =>
                    current.includes(item.id)
                      ? current.filter((value) => value !== item.id)
                      : [...current, item.id],
                  )
                }
              />
            ))
          ) : (
            <span className={s.muted}>No transactions match your search.</span>
          )}
        </div>
        {error ? (
          <p className={s.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={s.footerActions}>
          <span className={s.selectionCount} role="status">
            {selected.length} selected
          </span>
          <Button variant="outline" size="sm" onPress={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!selected.length || pending}
            onPress={async () => {
              setPending(true);
              setError('');
              try {
                await addItems({
                  listId,
                  transactionIds: selected,
                  ...(linkToken ? { linkToken } : {}),
                });
                setSelected([]);
                onClose();
              } catch (cause) {
                setError(
                  cause instanceof Error && cause.message.includes('LIST_TRANSACTION_UNAVAILABLE')
                    ? 'A selected transaction is no longer available.'
                    : 'Could not add those transactions.',
                );
              } finally {
                setPending(false);
              }
            }}
          >
            {pending ? 'Adding…' : 'Add transactions'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function ListDetailScreen({ listId, linkToken }: { listId: string; linkToken?: string }) {
  const vars = useListVars();
  const confirm = useConfirm();
  const router = useRouter();
  const { isConnected, retryNow } = useBrowserSync();
  const settingsState = useLocalRecords('settings');
  const trashRetentionDays = resolveTrashRetentionDays(settingsState);
  const id = listId as ListId;
  const list = useQuery(
    api.lists.queries.get,
    isConnected ? { listId: id, ...(linkToken ? { linkToken } : {}) } : 'skip',
  );
  const listState = resolveOnlineQueryState({ isConnected, data: list });
  const remove = useMutation(api.lists.mutations.remove);
  const leave = useMutation(api.lists.mutations.leave);
  const archive = useMutation(api.lists.lifecycle.archive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const [shareOpen, setShareOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  if (listState === 'offline')
    return (
      <div className={s.page} style={vars}>
        <PageHeading title="List" back={() => router.back()} />
        <OfflineStateNotice
          description="Connect to the internet to open this list."
          onRetry={retryNow}
        />
      </div>
    );
  if (listState === 'loading')
    return (
      <div className={s.page} style={vars}>
        <PageHeading title="List" back={() => router.push('/lists')} />
        <p className={s.muted} role="status">
          {linkToken ? 'Opening shared list…' : 'Loading list…'}
        </p>
      </div>
    );
  if (listState === 'empty' || !list)
    return (
      <div className={s.page} style={vars}>
        <section className={s.surface}>This list isn’t available to your account.</section>
      </div>
    );

  const role = listRole(list);
  const owner = role === 'owner';
  const canAdd = list.canAdd ?? (role === 'owner' || role === 'editor');
  const analyticsHref = `/list/${encodeURIComponent(listId)}/analytics${linkToken ? `?linkToken=${encodeURIComponent(linkToken)}` : ''}`;
  const shared = isListShared(list);
  const canLeave = Boolean(
    list.members?.some((member) => member.role === 'owner' && member.userId && !member.isSelf),
  );

  async function ownerTrash() {
    if (pending) return;
    const confirmed = await confirm({
      title: `Move “${list?.name ?? 'this list'}” to Trash?`,
      description: trashMoveDescription(
        'list',
        resolveListTrashRetentionDays({
          members: list?.members,
          actorRetentionDays: trashRetentionDays,
        }),
      ),
      confirmLabel: 'Move to Trash',
      destructive: true,
    });
    if (!confirmed) return;
    setPending(true);
    setError('');
    try {
      await remove({ listId: id });
      router.replace('/lists');
    } catch {
      setError('Could not move this list to Trash.');
    } finally {
      setPending(false);
    }
  }

  async function leaveList() {
    if (pending) return;
    const confirmed = await confirm({
      title: 'Leave this list?',
      description: 'You will lose access to this list. Another owner must remain.',
      confirmLabel: 'Leave list',
      destructive: true,
    });
    if (!confirmed) return;
    setPending(true);
    setError('');
    try {
      await leave({ listId: id });
      router.replace('/lists');
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message.includes('LIST_MUST_HAVE_AN_OWNER')
          ? 'Add another owner before leaving this list.'
          : 'Could not leave this list.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={s.page} style={vars}>
      <header className={`${s.heading} ${s.detailHeading}`}>
        <div className={s.detailTitleRow}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to lists"
            onPress={() => router.push('/lists')}
          >
            <ArrowLeft size={18} />
          </Button>
          <IconTile icon={list.icon} color={list.color} shared={shared} />
          <div className={s.rowCopy}>
            <h1 className={s.detailTitle}>{list.name}</h1>
            {!owner ? (
              <p className={s.detailContext}>
                Shared by {list.ownerName} · {listRoleLabel[role]} access
              </p>
            ) : null}
            {list.description || owner ? (
              <p className={s.detailDescription}>{list.description || 'Your list'}</p>
            ) : null}
          </div>
        </div>
        <div className={s.detailActions}>
          <div className={s.actions}>
            <Button variant="outline" size="sm" onPress={() => router.push(analyticsHref)}>
              <ChartNoAxesCombined size={16} /> Analytics
            </Button>
            {owner ? (
              <Button size="sm" onPress={() => setShareOpen(true)}>
                <Share2 size={15} /> Share
              </Button>
            ) : null}
          </div>
          <div className={s.utilityActions}>
            <Button
              variant="ghost"
              size="icon"
              aria-label="List information"
              onPress={() => setInfoOpen(true)}
            >
              <Info size={17} />
            </Button>
            {owner ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Edit list details"
                onPress={() => router.push(`/lists/${encodeURIComponent(listId)}/edit`)}
              >
                <Pencil size={16} />
              </Button>
            ) : null}
            <MoreMenu
              items={
                owner
                  ? [
                      ...(canLeave
                        ? [
                            {
                              label: 'Leave list',
                              icon: <UserMinus size={15} />,
                              onSelect: () => void leaveList(),
                            },
                          ]
                        : []),
                      {
                        label: 'Move to Trash',
                        icon: <Trash2 size={15} />,
                        destructive: true,
                        onSelect: () => void ownerTrash(),
                      },
                    ]
                  : [
                      {
                        label: 'Archive for me',
                        icon: <Archive size={15} />,
                        onSelect: async () => {
                          try {
                            await archive({ listId: id });
                            router.replace('/lists');
                          } catch {
                            setError('Could not archive this list.');
                          }
                        },
                      },
                      {
                        label: 'Remove for me',
                        icon: <UserMinus size={15} />,
                        destructive: true,
                        onSelect: async () => {
                          if (pending) return;
                          const confirmed = await confirm({
                            title: 'Remove this list from your shared directory?',
                            description:
                              'You will no longer see this list in your shared directory.',
                            confirmLabel: 'Remove',
                            destructive: true,
                          });
                          if (!confirmed) return;
                          setPending(true);
                          try {
                            await removeForMe({ listId: id });
                            router.replace('/lists');
                          } catch {
                            setError('Could not remove this list from your directory.');
                          } finally {
                            setPending(false);
                          }
                        },
                      },
                    ]
              }
            />
          </div>
        </div>
      </header>
      {error ? (
        <p className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      <ListTransactionSection
        items={list.items}
        listId={id}
        linkToken={linkToken}
        showDateTime={list.showDateTime}
        showCategory={list.showCategory}
        action={
          canAdd ? (
            <Button variant="outline" size="sm" disabled={pending} onPress={() => setAddOpen(true)}>
              <Plus size={15} /> Add transactions
            </Button>
          ) : undefined
        }
      />
      {owner && shareOpen ? (
        <ShareDialog list={list} open onClose={() => setShareOpen(false)} />
      ) : null}
      <InfoDialog list={list} open={infoOpen} onClose={() => setInfoOpen(false)} />
      <AddTransactionsDialog
        listId={id}
        linkToken={linkToken}
        open={addOpen}
        onClose={() => setAddOpen(false)}
      />
    </div>
  );
}
