'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Copy,
  Eye,
  Info,
  Link2,
  ListMusic,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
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
  CustomSelect,
  Dialog,
  Input,
  InputGroup,
  Switch,
  Textarea,
  useTheme,
} from '@finapp/ui/web';
import { EntityColorPicker, EntityIcon, EntityIconPicker } from '@finapp/ui/finance';
import { formatMinor } from '@finapp/ui/finance/money';
import { clearPendingListLink, rememberPendingListLink } from '@/lib/authRoutes';
import s from './ListScreens.module.css';

type ListId = Id<'transactionLists'>;
type Role = 'owner' | 'editor' | 'viewer';
type LinkRole = 'editor' | 'viewer';
type ListDetail = NonNullable<FunctionReturnType<typeof api.lists.queries.get>>;
type ListItem = {
  id: string;
  title: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  canRemove: boolean;
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
};

function useListVars(): CSSProperties {
  const { tokens } = useTheme();
  return {
    '--list-fg': tokens.foreground,
    '--list-muted': tokens.foregroundMuted,
    '--list-border': tokens.borderSubtle,
    '--list-surface': tokens.surfaceRaised,
    '--list-background': tokens.background,
    '--list-accent': tokens.primary,
    '--list-danger': tokens.destructive,
  } as CSSProperties;
}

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

function SearchField({
  value,
  onChangeText,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  return (
    <InputGroup className={className} leading={<Search size={15} />} accessibilityLabel={label}>
      <Input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
      />
    </InputGroup>
  );
}

function IconTile({
  icon,
  color,
  shared,
  size = 44,
}: {
  icon?: string;
  color?: string;
  shared?: boolean;
  size?: number;
}) {
  const { tokens } = useTheme();
  return (
    <span className={s.iconTile} style={{ width: size, height: size, flexBasis: size }}>
      <EntityIcon
        value={icon ?? 'phosphor:ListBullets'}
        size={Math.round(size * 0.5)}
        color={color ?? tokens.primary}
      />
      {shared ? (
        <span className={s.sharedBadge} aria-label="Shared list">
          <Share2 size={10} strokeWidth={2.6} />
        </span>
      ) : null}
    </span>
  );
}

function PageHeading({
  title,
  subtitle,
  back,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  back?: () => void;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`${s.heading} ${className ?? ''}`}>
      <div className={s.headingCopy} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {back ? (
          <Button variant="ghost" size="sm" aria-label="Go back" onPress={back}>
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
  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
    onOpenChange?.(value);
  };
  return (
    <div
      className={s.menuRoot}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        aria-label="More list actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
      >
        <MoreHorizontal size={18} />
      </Button>
      {open ? (
        <div className={s.menu} role="menu">
          {items.map((item) => (
            <button
              className={`${s.menuItem} ${item.destructive ? s.danger : ''}`}
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onSelect();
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

function RowSelect({
  value,
  options,
  label,
  onChange,
  disabled,
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  label: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <CustomSelect
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      className={s.selectControl}
      aria-label={label}
      disabled={disabled}
    >
      {options.map((option) => (
        <option value={option.value} key={option.value}>
          {option.label}
        </option>
      ))}
    </CustomSelect>
  );
}

function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <section className={s.empty}>
      <ListMusic size={26} color={tokens.primary} />
      <strong>{title}</strong>
      <span className={s.muted}>{detail}</span>
      {action}
    </section>
  );
}

function isListShared(list: { isShared?: boolean; role?: Role; shareMode?: string }) {
  return list.isShared ?? (list.role !== 'owner' || list.shareMode !== 'private');
}

export function ListsIndexScreen() {
  const vars = useListVars();
  const router = useRouter();
  const lists = useQuery(api.lists.queries.mine, {});
  const trash = useMutation(api.lists.mutations.remove);
  const archive = useMutation(api.lists.lifecycle.archive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  const [error, setError] = useState('');
  const [contextMenuId, setContextMenuId] = useState('');

  const visible = useMemo(() => {
    const rows = (lists ?? []).filter((list) => {
      const matchesSearch = list.name.toLowerCase().includes(search.trim().toLowerCase());
      const matchesFilter =
        filter === 'all' || (filter === 'shared' ? list.role !== 'owner' : list.role === 'owner');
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
    <main className={s.page} style={vars}>
      <PageHeading
        title="Lists"
        subtitle="Keep related transactions together and share access when you need to."
        action={
          <>
            <Button variant="outline" onPress={() => router.push('/lists/archive')}>
              <Archive size={16} /> Archive
            </Button>
            <Button onPress={() => router.push('/lists/new')}>
              <Plus size={17} /> New list
            </Button>
          </>
        }
      />
      <div className={s.toolbar}>
        <SearchField
          className={s.search}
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
      {lists === undefined ? (
        <section className={s.surface} role="status">
          Loading your lists…
        </section>
      ) : visible.length ? (
        <div className={s.directory}>
          {visible.map((list) => {
            const shared = isListShared(list);
            const owner = list.role === 'owner';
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
                  <IconTile icon={list.icon} color={list.color} shared={shared} />
                  <span className={s.rowCopy}>
                    <strong className={s.rowName}>{list.name}</strong>
                    <small className={s.rowMeta}>
                      {list.transactionCount}{' '}
                      {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                      {shared ? ' · Shared' : ''}
                      {!owner ? ` · ${list.role}` : ''}
                    </small>
                  </span>
                  <ArrowUpRight size={17} className={s.rowArrow} />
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
                            onSelect: () => {
                              if (
                                window.confirm(
                                  `Move “${list.name}” to Trash? Transactions stay in their owners’ records.`,
                                )
                              )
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
                            onSelect: () => {
                              if (window.confirm(`Remove “${list.name}” from your shared lists?`))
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
    </main>
  );
}

export function ArchivedListsScreen() {
  const vars = useListVars();
  const router = useRouter();
  const lists = useQuery(api.lists.queries.archived, {});
  const unarchive = useMutation(api.lists.lifecycle.unarchive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const [error, setError] = useState('');
  return (
    <main className={s.page} style={vars}>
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
      {lists === undefined ? (
        <section className={s.surface} role="status">
          Loading archived lists…
        </section>
      ) : lists.length ? (
        <div className={s.directory}>
          {lists.map((list) => (
            <div className={s.listRow} key={list.id}>
              <Link className={s.rowLink} href={`/lists/${encodeURIComponent(list.id)}`}>
                <IconTile icon={list.icon} color={list.color} shared />
                <span className={s.rowCopy}>
                  <strong className={s.rowName}>{list.name}</strong>
                  <small className={s.rowMeta}>
                    {list.transactionCount} transactions · {list.role}
                  </small>
                </span>
                <ArrowUpRight size={17} className={s.rowArrow} />
              </Link>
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
                size="sm"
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
          ))}
        </div>
      ) : (
        <EmptyState title="Nothing archived" detail="Lists you archive will appear here." />
      )}
    </main>
  );
}

export function ListFormScreen({ listId }: { listId?: string }) {
  const vars = useListVars();
  const router = useRouter();
  const id = listId as ListId | undefined;
  const list = useQuery(api.lists.queries.get, id ? { listId: id } : 'skip');
  const transactions = useQuery(api.lists.queries.transactionsForPicker, {});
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
    if (!list || list.role !== 'owner' || list.id !== listId) return;
    setName(list.name);
    setDescription(list.description ?? '');
    setIcon(list.icon ?? 'phosphor:ListBullets');
    setColor(list.color ?? '#8CCF32');
    setShowCategory(list.showCategory);
    setShowDateTime(list.showDateTime);
    setSelectedIds(list.items.map((item) => item.id));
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
          transactionIds: selectedIds,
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

  if (id && list === undefined)
    return (
      <main className={s.page} style={vars}>
        <section className={s.surface}>Loading list…</section>
      </main>
    );
  if (id && (!list || list.role !== 'owner'))
    return (
      <main className={s.page} style={vars}>
        <section className={s.surface}>This list can’t be edited from this account.</section>
      </main>
    );

  return (
    <main className={s.page} style={vars}>
      <PageHeading
        title={id ? 'Edit list' : 'New list'}
        subtitle={
          id
            ? 'Update the list details and visibility settings.'
            : 'Choose a name, a filled icon, and your transactions.'
        }
        back={() => router.back()}
        action={
          <Button type="submit" form="list-form" disabled={pending || !name.trim()}>
            {pending ? 'Saving…' : 'Save list'}
          </Button>
        }
      />
      <form id="list-form" onSubmit={(event) => void save(event)} className={s.formGrid}>
        <section className={`${s.surface} ${s.formFields}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <IconTile icon={icon} color={color} size={52} />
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
            <div>
              <p className={s.sectionTitle}>What collaborators can see</p>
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
                  value={showDateTime}
                  onValueChange={setShowDateTime}
                  label="Show date and time"
                />
              </div>
            </div>
          ) : null}
          {error ? (
            <p className={s.error} role="alert">
              {error}
            </p>
          ) : null}
        </section>
        {!id ? (
          <section className={`${s.surface} ${s.formFields}`}>
            <div>
              <h2 className={s.sectionTitle}>Add transactions</h2>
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
              {transactions === undefined ? (
                <span className={s.muted}>Loading transactions…</span>
              ) : filteredTransactions.length ? (
                filteredTransactions.map((item) => {
                  const selected = selectedIds.includes(item.id);
                  return (
                    <label className={s.pickerRow} key={item.id}>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleTransaction(item.id)}
                      />
                      <span className={s.rowCopy}>
                        <strong className={s.rowName}>{item.title}</strong>
                        <small className={s.rowMeta}>
                          {item.categoryName ?? item.type} ·{' '}
                          {new Date(item.occurredAt).toLocaleDateString()}
                        </small>
                      </span>
                      <strong className={s.rowMeta}>
                        {formatMinor(item.amountMinor, item.currency)}
                      </strong>
                    </label>
                  );
                })
              ) : (
                <span className={s.muted}>No transactions found.</span>
              )}
            </div>
            <small className={s.muted}>{selectedIds.length} selected</small>
          </section>
        ) : null}
      </form>
      <style jsx>{`
        @media (max-width: 760px) {
          form {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </main>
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
  const { tokens } = useTheme();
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
  const [copiedToken, setCopiedToken] = useState('');
  const members = (list.members ?? []) as {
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

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(sharedUrl(token));
      setCopiedToken(token);
      window.setTimeout(() => setCopiedToken(''), 1600);
    } catch {
      setError('Copy failed. Try copying the link again.');
    }
  }

  function expiryValue(localValue: string) {
    if (!localValue) return undefined;
    const parsed = Date.parse(localValue);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return (
    <Dialog visible={open} onClose={onClose} title="Share list" className={s.shareDialog}>
      <div className={s.page} style={{ ...vars, width: '100%', padding: 0 }}>
        <div className={s.detailTitleRow}>
          <IconTile icon={list.icon} color={list.color} shared={isListShared(list)} size={40} />
          <div className={s.rowCopy}>
            <strong className={s.rowName}>{list.name}</strong>
            <span className={s.rowMeta}>People with access</span>
          </div>
        </div>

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
          <div style={{ gridColumn: '1 / -1' }}>
            <Checkbox
              checked={notify}
              onChange={setNotify}
              label="Send an in-app notification to new Finapp users"
            />
          </div>
        </form>

        <div>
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
                  <strong className={s.memberName}>
                    {name}
                    {member.isSelf ? ' (you)' : ''}
                  </strong>
                  <small className={s.memberMeta}>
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
                  size="sm"
                  aria-label={`Remove ${name}`}
                  disabled={pending || locked}
                  onPress={() => {
                    if (window.confirm(`Remove ${name} from this list?`))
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
        </div>

        <div>
          <div className={s.sectionLabel}>
            <h3 className={s.sectionTitle}>General access</h3>
            <span className={s.muted}>Anyone with a link</span>
          </div>
          <div className={s.addPerson}>
            <RowSelect
              value={linkRole}
              label="Link permission"
              onChange={(value) => setLinkRole(value as LinkRole)}
              options={[
                { value: 'viewer', label: 'Anyone · Viewer' },
                { value: 'editor', label: 'Anyone · Editor' },
              ]}
            />
            <Input
              className={s.textControl}
              type="datetime-local"
              aria-label="Optional link expiry date and time"
              value={linkExpiry}
              onChangeText={setLinkExpiry}
              min={localDateInput(Date.now() + 60_000)}
            />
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
            <small className={s.muted} style={{ gridColumn: '1 / -1' }}>
              Anyone with the URL can view. Editing requires sign-in, and editors can only add or
              remove their own transactions.
            </small>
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
                copied={copiedToken === link.token}
                onCopy={() => void copy(link.token)}
                onMutate={perform}
                rotateLink={rotateLink}
                revokeLink={revokeLink}
              />
            );
          })}
          {hasLegacyOnlyToken ? (
            <div className={s.linkRow}>
              <Link2 size={17} color={tokens.foregroundMuted} />
              <span className={s.linkCopy}>
                <strong className={s.linkName}>Legacy view link</strong>
                <small className={s.linkMeta}>Viewer · no expiry</small>
              </span>
              <Button variant="outline" size="sm" onPress={() => void copy(list.publicToken!)}>
                <Copy size={14} />
                {copiedToken === list.publicToken ? 'Copied' : 'Copy'}
              </Button>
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
          ) : null}
          {!links.length && !hasLegacyOnlyToken ? (
            <p className={s.muted}>No link access. Create a viewer or editor link above.</p>
          ) : null}
        </div>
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
    </Dialog>
  );
}

function LinkAccessRow({
  listId,
  link,
  active,
  disabled,
  copied,
  onCopy,
  onMutate,
  rotateLink,
  revokeLink,
}: {
  listId: ListId;
  link: { id: string; token: string; role: LinkRole; expiresAt?: number; revokedAt?: number };
  active: boolean;
  disabled: boolean;
  copied: boolean;
  onCopy: () => void;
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
      <Link2 size={17} className={s.rowArrow} />
      <span className={s.linkCopy}>
        <strong className={s.linkName}>
          {link.role === 'editor'
            ? 'Anyone with the link · Editor'
            : 'Anyone with the link · Viewer'}
        </strong>
        <small className={s.linkMeta}>
          {!active
            ? 'Expired or revoked'
            : link.expiresAt
              ? `Expires ${formatDate(link.expiresAt)}`
              : 'No expiry'}
        </small>
      </span>
      <RowSelect
        value={role}
        label="Link permission"
        disabled={!active || disabled}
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
        disabled={!active || disabled}
        min={localDateInput(Date.now() + 60_000)}
      />
      <Button variant="outline" size="sm" disabled={!active} onPress={onCopy}>
        <Copy size={14} />
        {copied ? 'Copied' : 'Copy'}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={
          !active ||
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
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label="Revoke link"
          disabled={disabled}
          onPress={() =>
            void onMutate(
              () => revokeLink({ listId, linkId: link.id as Id<'transactionListLinks'> }),
              'Link revoked.',
            )
          }
        >
          <X size={14} />
        </Button>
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
  const owner = list.role === 'owner';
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
    <Dialog visible={open} onClose={onClose} title="List information">
      <div className={s.page} style={{ ...vars, width: '100%', padding: 0 }}>
        <p className={s.muted} style={{ margin: 0 }}>
          {owner
            ? 'Choose which transaction details collaborators can see.'
            : `You have ${list.role} access. Only the list owner can change visibility.`}
        </p>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Category</span>
            <span className={s.settingsDescription}>
              When enabled, shows only the category icon and name.
            </span>
          </div>
          {owner ? (
            <Switch value={showCategory} onValueChange={setShowCategory} label="Show category" />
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

function TransactionList({
  items,
  listId,
  linkToken,
  showDateTime,
  onRemoved,
}: {
  items: readonly ListItem[];
  listId: ListId;
  linkToken?: string;
  showDateTime: boolean;
  onRemoved: () => void;
}) {
  const { tokens } = useTheme();
  const removeItem = useMutation(api.lists.mutations.removeItem);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sort, setSort] = useState(showDateTime ? 'date-desc' : 'name');
  const [pending, setPending] = useState('');
  useEffect(() => {
    if (!showDateTime && sort.startsWith('date-')) setSort('name');
  }, [showDateTime, sort]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = items.filter((item) => {
      const matchesType = typeFilter === 'all' || item.type === typeFilter;
      const matchesSearch =
        !term ||
        `${item.title} ${item.type} ${item.categoryName ?? ''} ${item.currency}`
          .toLowerCase()
          .includes(term);
      return matchesType && matchesSearch;
    });
    return rows.sort((a, b) => {
      if (showDateTime && sort === 'date-asc') return (a.occurredAt ?? 0) - (b.occurredAt ?? 0);
      if (sort === 'amount-desc') return Number(b.amountMinor - a.amountMinor);
      if (sort === 'amount-asc') return Number(a.amountMinor - b.amountMinor);
      if (sort === 'name') return a.title.localeCompare(b.title);
      if (showDateTime && sort === 'date-desc') return (b.occurredAt ?? 0) - (a.occurredAt ?? 0);
      return a.title.localeCompare(b.title);
    });
  }, [items, search, typeFilter, sort, showDateTime]);

  return (
    <section className={s.surface}>
      <div className={s.detailToolbar}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 className={s.sectionTitle} style={{ margin: 0 }}>
            Transactions
          </h2>
          <span className={s.muted}>{items.length}</span>
        </div>
        <div className={s.actions}>
          <SearchField
            className={s.search}
            label="Search transactions in this list"
            placeholder="Search this list"
            value={search}
            onChangeText={setSearch}
          />
          <RowSelect
            value={typeFilter}
            label="Filter transaction type"
            onChange={setTypeFilter}
            options={[
              { value: 'all', label: 'All types' },
              { value: 'expense', label: 'Expenses' },
              { value: 'income', label: 'Income' },
              { value: 'transfer', label: 'Transfers' },
              { value: 'refund', label: 'Refunds' },
              { value: 'adjustment', label: 'Adjustments' },
            ]}
          />
          <RowSelect
            value={sort}
            label="Sort transactions"
            onChange={setSort}
            options={[
              ...(showDateTime
                ? [
                    { value: 'date-desc', label: 'Newest first' },
                    { value: 'date-asc', label: 'Oldest first' },
                  ]
                : []),
              { value: 'amount-desc', label: 'Amount · high to low' },
              { value: 'amount-asc', label: 'Amount · low to high' },
              { value: 'name', label: 'Name' },
            ]}
          />
        </div>
      </div>
      {filtered.length ? (
        <div className={s.transactions}>
          {filtered.map((item) => (
            <div className={s.transactionRow} key={item.id}>
              <div className={s.transactionMain}>
                {item.categoryName ? (
                  <span className={s.categoryIcon} aria-label={item.categoryName}>
                    <EntityIcon
                      value={item.categoryIcon ?? 'phosphor:Tag'}
                      size={16}
                      color={tokens.foregroundMuted}
                    />
                  </span>
                ) : null}
                <span className={s.transactionCopy}>
                  <strong className={s.transactionTitle}>{item.title}</strong>
                  <small className={s.transactionMeta}>
                    {item.categoryName ? `${item.categoryName} · ` : ''}
                    {item.type}
                    {item.occurredAt !== undefined ? ` · ${formatDate(item.occurredAt)}` : ''}
                  </small>
                </span>
              </div>
              <strong className={s.transactionAmount}>
                {formatMinor(item.amountMinor, item.currency)}
              </strong>
              {item.canRemove ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${item.title} from this list`}
                  disabled={pending === item.id}
                  onPress={async () => {
                    setPending(item.id);
                    try {
                      await removeItem({
                        listId,
                        itemId: item.id as Id<'transactionListItems'>,
                        ...(linkToken ? { linkToken } : {}),
                      });
                      onRemoved();
                    } catch {
                      window.alert('This transaction can no longer be removed from the list.');
                    } finally {
                      setPending('');
                    }
                  }}
                >
                  <X size={15} />
                </Button>
              ) : (
                <span />
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className={s.muted}>
          {items.length
            ? 'No transactions match these filters.'
            : 'This list has no transactions yet.'}
        </p>
      )}
    </section>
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
  const transactions = useQuery(api.lists.queries.transactionsForPicker, {});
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
  return (
    <Dialog visible={open} onClose={onClose} title="Add your transactions">
      <div className={s.page} style={{ ...vars, width: '100%', padding: 0 }}>
        <p className={s.muted} style={{ margin: 0 }}>
          Only transactions from your account can be added.
        </p>
        <SearchField
          label="Search your transactions"
          placeholder="Search your transactions"
          value={search}
          onChangeText={setSearch}
        />
        <div className={s.transactionPicker}>
          {transactions === undefined ? (
            <span className={s.muted}>Loading transactions…</span>
          ) : filtered.length ? (
            filtered.map((item) => {
              const checked = selected.includes(item.id);
              return (
                <label className={s.pickerRow} key={item.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelected((current) =>
                        checked
                          ? current.filter((value) => value !== item.id)
                          : [...current, item.id],
                      )
                    }
                  />
                  <span className={s.rowCopy}>
                    <strong className={s.rowName}>{item.title}</strong>
                    <small className={s.rowMeta}>
                      {item.categoryName ?? item.type} ·{' '}
                      {new Date(item.occurredAt).toLocaleDateString()}
                    </small>
                  </span>
                  <strong className={s.rowMeta}>
                    {formatMinor(item.amountMinor, item.currency)}
                  </strong>
                </label>
              );
            })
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
            {pending
              ? 'Adding…'
              : `Add ${selected.length || ''} transaction${selected.length === 1 ? '' : 's'}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function ListDetailScreen({ listId, linkToken }: { listId: string; linkToken?: string }) {
  const vars = useListVars();
  const router = useRouter();
  const id = listId as ListId;
  const list = useQuery(api.lists.queries.get, { listId: id, ...(linkToken ? { linkToken } : {}) });
  const remove = useMutation(api.lists.mutations.remove);
  const leave = useMutation(api.lists.mutations.leave);
  const archive = useMutation(api.lists.lifecycle.archive);
  const removeForMe = useMutation(api.lists.lifecycle.removeForMe);
  const [shareOpen, setShareOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  if (list === undefined)
    return (
      <main className={s.page} style={vars}>
        <section className={s.surface} role="status">
          Loading list…
        </section>
      </main>
    );
  if (!list)
    return (
      <main className={s.page} style={vars}>
        <section className={s.surface}>This list isn’t available to your account.</section>
      </main>
    );

  const owner = list.role === 'owner';
  const canEditList = owner;
  const shared = isListShared(list);
  const canLeave = Boolean(
    list.members?.some((member) => member.role === 'owner' && !member.isSelf),
  );

  async function ownerTrash() {
    if (
      !window.confirm(
        `Move “${list?.name ?? 'this list'}” to Trash? The transactions stay in their owners’ records.`,
      )
    )
      return;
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
    if (!window.confirm('Leave this list? Another owner must remain.')) return;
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
    <main className={s.page} style={vars}>
      <header className={`${s.heading} ${s.detailHeading}`}>
        <div className={s.detailTitleRow}>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Back to lists"
            onPress={() => router.push('/lists')}
          >
            <ArrowLeft size={18} />
          </Button>
          <IconTile icon={list.icon} color={list.color} shared={shared} />
          <div className={s.rowCopy}>
            <h1 className={s.detailTitle}>{list.name}</h1>
            {list.description ? (
              <p className={s.detailDescription}>{list.description}</p>
            ) : (
              <p className={s.detailDescription}>
                {owner ? 'Your list' : `Shared by ${list.ownerName}`}
              </p>
            )}
          </div>
        </div>
        <div className={s.actions}>
          {owner ? (
            <Button variant="outline" size="sm" onPress={() => setShareOpen(true)}>
              <Share2 size={15} /> Share
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            aria-label="List information"
            onPress={() => setInfoOpen(true)}
          >
            <Info size={17} />
          </Button>
          {canEditList ? (
            <Button
              variant="ghost"
              size="sm"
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
                        if (!window.confirm('Remove this list from your shared directory?')) return;
                        try {
                          await removeForMe({ listId: id });
                          router.replace('/lists');
                        } catch {
                          setError('Could not remove this list from your directory.');
                        }
                      },
                    },
                  ]
            }
          />
        </div>
      </header>
      {error ? (
        <p className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={s.detailToolbar}>
        <span className={s.muted}>
          {list.items.length} {list.items.length === 1 ? 'transaction' : 'transactions'} ·{' '}
          {list.role}
        </span>
        {list.canAdd ? (
          <Button size="sm" disabled={pending} onPress={() => setAddOpen(true)}>
            <Plus size={15} /> Add transactions
          </Button>
        ) : null}
      </div>
      <TransactionList
        items={list.items as ListItem[]}
        listId={id}
        linkToken={linkToken}
        showDateTime={list.showDateTime}
        onRemoved={() => undefined}
      />
      <ShareDialog list={list} open={shareOpen} onClose={() => setShareOpen(false)} />
      <InfoDialog list={list} open={infoOpen} onClose={() => setInfoOpen(false)} />
      <AddTransactionsDialog
        listId={id}
        linkToken={linkToken}
        open={addOpen}
        onClose={() => setAddOpen(false)}
      />
    </main>
  );
}

export function PublicListScreen({ token }: { token: string }) {
  const vars = useListVars();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const list = useQuery(api.lists.queries.getPublic, { token });
  const remember = useMutation(api.lists.lifecycle.rememberLinkVisit);
  const attempted = useRef(false);
  const [opening, setOpening] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    if (isLoading || !isAuthenticated || attempted.current || !/^[a-f0-9]{64}$/i.test(token))
      return;
    attempted.current = true;
    setOpening(true);
    void remember({ token })
      .then(({ listId: visitedListId }) => {
        clearPendingListLink();
        router.replace(
          `/lists/${encodeURIComponent(String(visitedListId))}?linkToken=${encodeURIComponent(token)}`,
        );
      })
      .catch(() => {
        clearPendingListLink();
        setOpening(false);
        setSignInError(
          'Could not open this shared list in your account. Try again or ask the owner for a new link.',
        );
      });
  }, [isAuthenticated, isLoading, remember, router, token]);

  if (list === undefined)
    return (
      <main className={s.page} style={vars}>
        <section className={s.surface} role="status">
          Opening shared list…
        </section>
      </main>
    );
  if (!list)
    return (
      <main className={s.page} style={vars}>
        <section className={s.empty}>
          <LockKeyhole size={24} />
          <strong>This list isn’t available</strong>
          <span className={s.muted}>The link may have expired or been removed by the owner.</span>
        </section>
      </main>
    );

  return (
    <main className={s.page} style={vars}>
      <header className={s.heading}>
        <div className={s.detailTitleRow}>
          <IconTile icon={list.icon} color={list.color} shared />
          <div className={s.rowCopy}>
            <small className={s.rowMeta}>SHARED TRANSACTION LIST</small>
            <h1 className={s.detailTitle}>{list.name}</h1>
            <p className={s.detailDescription}>Shared by {list.ownerName}</p>
          </div>
        </div>
        <div className={s.actions}>
          <Button
            variant="ghost"
            size="sm"
            aria-label="List information"
            onPress={() => setInfoOpen(true)}
          >
            <Info size={17} />
          </Button>
          {isAuthenticated ? (
            <Button
              variant="outline"
              size="sm"
              disabled={opening}
              onPress={() => {
                setOpening(true);
                setSignInError('');
                void remember({ token })
                  .then(({ listId: visitedListId }) => {
                    clearPendingListLink();
                    router.replace(
                      `/lists/${encodeURIComponent(String(visitedListId))}?linkToken=${encodeURIComponent(token)}`,
                    );
                  })
                  .catch(() => {
                    clearPendingListLink();
                    setOpening(false);
                    setSignInError(
                      'Could not open this shared list in your account. Try again or ask the owner for a new link.',
                    );
                  });
              }}
            >
              {opening ? 'Opening…' : 'Open in Finapp'}
            </Button>
          ) : null}
        </div>
      </header>
      {list.description ? <p className={s.muted}>{list.description}</p> : null}
      {!isAuthenticated ? (
        <div className={s.detailToolbar}>
          <span className={s.muted}>
            Anyone with this link can view. Editors need to sign in to add their own transactions.
          </span>
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              if (!rememberPendingListLink(token)) {
                setSignInError(
                  'Could not save this link for sign-in. Allow session storage and try again.',
                );
                return;
              }
              router.push('/sign-in');
            }}
          >
            Sign in to edit
          </Button>
        </div>
      ) : null}
      {signInError ? (
        <p className={s.error} role="alert">
          {signInError}
        </p>
      ) : null}
      <section className={s.surface}>
        <div className={s.sectionLabel}>
          <h2 className={s.sectionTitle}>Transactions</h2>
          <span className={s.muted}>{list.items.length}</span>
        </div>
        <PublicTransactionRows items={list.items as ListItem[]} showDateTime={list.showDateTime} />
      </section>
      <PublicInfoDialog list={list} open={infoOpen} onClose={() => setInfoOpen(false)} />
    </main>
  );
}

function PublicInfoDialog({
  list,
  open,
  onClose,
}: {
  list: { showCategory?: boolean; showDateTime?: boolean };
  open: boolean;
  onClose: () => void;
}) {
  const vars = useListVars();
  return (
    <Dialog visible={open} onClose={onClose} title="List information">
      <div className={s.page} style={{ ...vars, width: '100%', padding: 0 }}>
        <p className={s.muted} style={{ margin: 0 }}>
          Sharing settings selected by the list owner.
        </p>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Category</span>
            <span className={s.settingsDescription}>
              Only the category icon and name are shown.
            </span>
          </div>
          <span className={s.muted}>{list.showCategory ? 'Shown' : 'Hidden'}</span>
        </div>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Date and time</span>
            <span className={s.settingsDescription}>Transaction date and time visibility.</span>
          </div>
          <span className={s.muted}>{list.showDateTime ? 'Shown' : 'Hidden'}</span>
        </div>
        <div className={s.settingsRow}>
          <div className={s.settingsCopy}>
            <span className={s.settingsName}>Transaction details</span>
            <span className={s.settingsDescription}>
              Account, merchant, notes, and attachments are never shared.
            </span>
          </div>
          <Eye size={17} aria-hidden />
        </div>
      </div>
    </Dialog>
  );
}

function PublicTransactionRows({
  items,
  showDateTime,
}: {
  items: readonly ListItem[];
  showDateTime: boolean;
}) {
  const { tokens } = useTheme();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [sort, setSort] = useState(showDateTime ? 'date-desc' : 'name');
  useEffect(() => {
    if (!showDateTime && sort.startsWith('date-')) setSort('name');
  }, [showDateTime, sort]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items
      .filter(
        (item) =>
          (type === 'all' || item.type === type) &&
          (!term ||
            `${item.title} ${item.type} ${item.categoryName ?? ''}`.toLowerCase().includes(term)),
      )
      .sort((a, b) => {
        if (sort === 'amount-desc') return Number(b.amountMinor - a.amountMinor);
        if (sort === 'amount-asc') return Number(a.amountMinor - b.amountMinor);
        if (sort === 'name') return a.title.localeCompare(b.title);
        if (showDateTime && sort === 'date-asc') return (a.occurredAt ?? 0) - (b.occurredAt ?? 0);
        if (showDateTime && sort === 'date-desc') return (b.occurredAt ?? 0) - (a.occurredAt ?? 0);
        return a.title.localeCompare(b.title);
      });
  }, [items, search, type, sort, showDateTime]);
  return (
    <>
      <div className={s.detailToolbar}>
        <SearchField
          className={s.search}
          label="Search shared transactions"
          placeholder="Search transactions"
          value={search}
          onChangeText={setSearch}
        />
        <RowSelect
          value={type}
          label="Filter transaction type"
          onChange={setType}
          options={[
            { value: 'all', label: 'All types' },
            { value: 'expense', label: 'Expenses' },
            { value: 'income', label: 'Income' },
            { value: 'transfer', label: 'Transfers' },
            { value: 'refund', label: 'Refunds' },
            { value: 'adjustment', label: 'Adjustments' },
          ]}
        />
        <RowSelect
          value={sort}
          label="Sort transactions"
          onChange={setSort}
          options={[
            ...(showDateTime
              ? [
                  { value: 'date-desc', label: 'Newest first' },
                  { value: 'date-asc', label: 'Oldest first' },
                ]
              : []),
            { value: 'amount-desc', label: 'Amount · high to low' },
            { value: 'amount-asc', label: 'Amount · low to high' },
            { value: 'name', label: 'Name' },
          ]}
        />
      </div>
      {filtered.length ? (
        <div className={s.transactions}>
          {filtered.map((item) => (
            <div className={s.transactionRow} key={item.id}>
              <div className={s.transactionMain}>
                {item.categoryName ? (
                  <span className={s.categoryIcon}>
                    <EntityIcon
                      value={item.categoryIcon ?? 'phosphor:Tag'}
                      size={16}
                      color={tokens.foregroundMuted}
                    />
                  </span>
                ) : null}
                <span className={s.transactionCopy}>
                  <strong className={s.transactionTitle}>{item.title}</strong>
                  <small className={s.transactionMeta}>
                    {item.categoryName ? `${item.categoryName} · ` : ''}
                    {item.type}
                    {item.occurredAt !== undefined ? ` · ${formatDate(item.occurredAt)}` : ''}
                  </small>
                </span>
              </div>
              <strong className={s.transactionAmount}>
                {formatMinor(item.amountMinor, item.currency)}
              </strong>
              <span />
            </div>
          ))}
        </div>
      ) : (
        <p className={s.muted}>
          {items.length
            ? 'No transactions match these filters.'
            : 'This list has no transactions yet.'}
        </p>
      )}
    </>
  );
}
