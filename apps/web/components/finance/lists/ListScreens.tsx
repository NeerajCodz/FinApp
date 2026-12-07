'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  ListMusic,
  LockKeyhole,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Button, useTheme } from '@finapp/ui/web';
import { EntityColorPicker, EntityIcon, EntityIconPicker } from '@finapp/ui/finance';
import { formatMinor } from '@finapp/ui/finance/money';

type ListId = Id<'transactionLists'>;
type ShareMode = 'private' | 'link' | 'people';

const baseStyle: CSSProperties = {
  maxWidth: 1040,
  margin: '0 auto',
  padding: '30px 20px 56px',
  display: 'grid',
  gap: 20,
};

function useListStyles() {
  const { tokens } = useTheme();
  const panel: CSSProperties = {
    border: `1px solid ${tokens.borderSubtle}`,
    borderRadius: 18,
    background: tokens.surfaceRaised,
    padding: 18,
  };
  const input: CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    border: `1px solid ${tokens.borderSubtle}`,
    borderRadius: 11,
    background: tokens.background,
    color: tokens.foreground,
    padding: '11px 12px',
    font: 'inherit',
  };
  const iconTile: CSSProperties = {
    width: 52,
    height: 52,
    flex: '0 0 52px',
    display: 'grid',
    placeItems: 'center',
    border: `1px solid ${tokens.borderSubtle}`,
    borderRadius: 16,
    background: tokens.background,
  };
  return { tokens, panel, input, iconTile };
}

function PageHeading({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle: string;
  back?: () => void;
  action?: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <header
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
        {back ? (
          <button
            type="button"
            onClick={back}
            aria-label="Go back"
            style={{
              border: 0,
              background: 'transparent',
              color: tokens.foregroundMuted,
              padding: 5,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={20} />
          </button>
        ) : null}
        <div>
          <h1 style={{ margin: 0, color: tokens.foreground, fontSize: 28, letterSpacing: -0.7 }}>
            {title}
          </h1>
          <p style={{ margin: '6px 0 0', color: tokens.foregroundMuted }}>{subtitle}</p>
        </div>
      </div>
      {action}
    </header>
  );
}

export function ListsIndexScreen() {
  const { tokens, panel, iconTile } = useListStyles();
  const router = useRouter();
  const lists = useQuery(api.lists.queries.mine, {});
  return (
    <div style={baseStyle}>
      <PageHeading
        title="Lists"
        subtitle="Collect transactions into shareable sets."
        action={
          <Button onPress={() => router.push('/lists/new')}>
            <Plus size={17} /> New list
          </Button>
        }
      />
      {lists === undefined ? (
        <div style={{ ...panel, color: tokens.foregroundMuted }}>Loading your lists…</div>
      ) : lists.length ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
            gap: 12,
          }}
        >
          {lists.map((list) => (
            <Link
              key={list.id}
              href={`/lists/${encodeURIComponent(list.id)}`}
              style={{
                ...panel,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                textDecoration: 'none',
                color: tokens.foreground,
              }}
            >
              <span style={iconTile}>
                <EntityIcon
                  value={list.icon ?? 'phosphor:ListBullets'}
                  size={24}
                  color={list.color ?? tokens.primary}
                />
              </span>
              <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: 5 }}>
                <strong
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {list.name}
                </strong>
                <small style={{ color: tokens.foregroundMuted }}>
                  {list.transactionCount}{' '}
                  {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                  {list.access === 'shared' ? ' · Shared with you' : ''}
                </small>
              </span>
              <ArrowUpRight size={17} color={tokens.foregroundMuted} />
            </Link>
          ))}
        </div>
      ) : (
        <section
          style={{
            ...panel,
            display: 'grid',
            justifyItems: 'center',
            textAlign: 'center',
            gap: 10,
            padding: 40,
          }}
        >
          <span style={iconTile}>
            <ListMusic size={24} color={tokens.primary} />
          </span>
          <h2 style={{ margin: 0, color: tokens.foreground }}>Start a transaction list</h2>
          <p style={{ maxWidth: 420, margin: 0, color: tokens.foregroundMuted }}>
            Gather purchases for a trip, a project, or anything you want to review or share.
          </p>
          <Button onPress={() => router.push('/lists/new')}>
            <Plus size={17} /> Create a list
          </Button>
        </section>
      )}
    </div>
  );
}

export function ListFormScreen({ listId }: { listId?: string }) {
  const { tokens, panel, input, iconTile } = useListStyles();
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
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!list || list.access !== 'owner' || list.id !== listId) return;
    setName(list.name);
    setDescription(list.description ?? '');
    setIcon(list.icon ?? 'phosphor:ListBullets');
    setColor(list.color ?? '#8CCF32');
    setSelectedIds(list.items.map((item) => item.id));
  }, [list, listId]);

  const filtered = useMemo(() => {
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
      <div style={baseStyle}>
        <div style={{ ...panel, color: tokens.foregroundMuted }}>Loading list…</div>
      </div>
    );
  if (id && (!list || list.access !== 'owner'))
    return (
      <div style={baseStyle}>
        <div style={panel}>This list can’t be edited from this account.</div>
      </div>
    );

  return (
    <div style={baseStyle}>
      <PageHeading
        title={id ? 'Edit list' : 'New list'}
        subtitle="Choose a name, a filled icon, and the transactions to collect."
        back={() => router.back()}
        action={
          <Button type="submit" form="transaction-list-form" disabled={pending || !name.trim()}>
            {pending ? 'Saving…' : 'Save list'}
          </Button>
        }
      />
      <form
        id="transaction-list-form"
        onSubmit={(event) => void save(event)}
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(250px, 0.8fr) minmax(360px, 1.2fr)',
          gap: 14,
        }}
      >
        <section style={{ ...panel, display: 'grid', alignContent: 'start', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
            <span style={iconTile}>
              <EntityIcon value={icon} size={25} color={color} />
            </span>
            <div style={{ display: 'grid', gap: 9 }}>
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
              />
            </div>
          </div>
          <label style={{ display: 'grid', gap: 7, color: tokens.foreground }}>
            List name
            <input
              maxLength={80}
              required
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder="Weekend in Goa"
              style={input}
            />
          </label>
          <label style={{ display: 'grid', gap: 7, color: tokens.foreground }}>
            Description{' '}
            <span style={{ color: tokens.foregroundMuted, fontWeight: 400 }}>(optional)</span>
            <textarea
              maxLength={240}
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              placeholder="A short note about this list"
              rows={4}
              style={{ ...input, resize: 'vertical' }}
            />
          </label>
          <div style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
            {selectedIds.length}{' '}
            {selectedIds.length === 1 ? 'transaction selected' : 'transactions selected'}
          </div>
          {error ? (
            <p role="alert" style={{ margin: 0, color: tokens.destructive }}>
              {error}
            </p>
          ) : null}
        </section>
        <section style={{ ...panel, display: 'grid', gap: 12, alignContent: 'start' }}>
          <div>
            <h2 style={{ margin: 0, color: tokens.foreground, fontSize: 18 }}>Add transactions</h2>
            <p style={{ margin: '5px 0 0', color: tokens.foregroundMuted, fontSize: 13 }}>
              Select multiple transactions. They appear in the same order here.
            </p>
          </div>
          <input
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search title, merchant, or category"
            aria-label="Search transactions"
            style={input}
          />
          <div style={{ maxHeight: 600, overflow: 'auto', display: 'grid', gap: 5 }}>
            {transactions === undefined ? (
              <p style={{ color: tokens.foregroundMuted }}>Loading transactions…</p>
            ) : filtered.length ? (
              filtered.map((item) => {
                const selected = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '20px minmax(0, 1fr) auto',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 8px',
                      borderRadius: 10,
                      cursor: 'pointer',
                      background: selected ? tokens.surfaceSubtle : 'transparent',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleTransaction(item.id)}
                    />
                    <span style={{ minWidth: 0, display: 'grid', gap: 3 }}>
                      <strong
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          color: tokens.foreground,
                        }}
                      >
                        {item.title}
                      </strong>
                      <small style={{ color: tokens.foregroundMuted }}>
                        {item.merchant || item.categoryName || item.type} ·{' '}
                        {new Date(item.occurredAt).toLocaleDateString()}
                      </small>
                    </span>
                    <strong style={{ color: tokens.foreground, fontSize: 13 }}>
                      {formatMinor(item.amountMinor, item.currency)}
                    </strong>
                  </label>
                );
              })
            ) : (
              <p style={{ color: tokens.foregroundMuted }}>No transactions found.</p>
            )}
          </div>
          {error ? (
            <p role="alert" style={{ margin: 0, color: tokens.destructive }}>
              {error}
            </p>
          ) : null}
        </section>
      </form>
      <style jsx>{`
        @media (max-width: 760px) {
          form {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </div>
  );
}

function TransactionRows({
  items,
}: {
  items: readonly {
    id: string;
    title: string;
    merchant?: string;
    type: string;
    amountMinor: bigint;
    currency: string;
    occurredAt: number;
    categoryName?: string;
  }[];
}) {
  const { tokens } = useTheme();
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {items.length ? (
        items.map((item) => (
          <div
            key={item.id}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto',
              gap: 12,
              alignItems: 'center',
              padding: '11px 4px',
              borderBottom: `1px solid ${tokens.borderSubtle}`,
            }}
          >
            <span style={{ minWidth: 0, display: 'grid', gap: 3 }}>
              <strong style={{ color: tokens.foreground }}>{item.title}</strong>
              <small style={{ color: tokens.foregroundMuted }}>
                {item.merchant || item.categoryName || item.type} ·{' '}
                {new Date(item.occurredAt).toLocaleDateString()}
              </small>
            </span>
            <strong style={{ color: tokens.foreground, fontVariantNumeric: 'tabular-nums' }}>
              {formatMinor(item.amountMinor, item.currency)}
            </strong>
          </div>
        ))
      ) : (
        <p style={{ color: tokens.foregroundMuted }}>This list has no transactions yet.</p>
      )}
    </div>
  );
}

export function ListDetailScreen({ listId }: { listId: string }) {
  const { tokens, panel, iconTile, input } = useListStyles();
  const router = useRouter();
  const id = listId as ListId;
  const list = useQuery(api.lists.queries.get, { listId: id });
  const updateSharing = useMutation(api.lists.mutations.updateSharing);
  const remove = useMutation(api.lists.mutations.remove);
  const [mode, setMode] = useState<ShareMode>('private');
  const [recipients, setRecipients] = useState('');
  const [notify, setNotify] = useState(true);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!list || list.access !== 'owner') return;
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
      <div style={baseStyle}>
        <div style={{ ...panel, color: tokens.foregroundMuted }}>Loading list…</div>
      </div>
    );
  if (!list)
    return (
      <div style={baseStyle}>
        <div style={panel}>This list isn’t available to your account.</div>
      </div>
    );

  const currentList = list;
  const isOwner = list.access === 'owner';
  const link =
    isOwner && list.publicToken ? `${window.location.origin}/shared-list/${list.publicToken}` : '';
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
          ? 'A username wasn’t found. Check the username or use an email address.'
          : message.includes('LIST_RECIPIENT_REQUIRED')
            ? 'Add at least one email address or username.'
            : 'Could not update sharing. Check your connection and try again.',
      );
    } finally {
      setPending(false);
    }
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy the link. Select and copy it from the field.');
    }
  }

  async function deleteList() {
    if (!window.confirm(`Delete “${currentList.name}”?`)) return;
    setPending(true);
    try {
      await remove({ listId: id });
      router.replace('/lists');
    } catch {
      setError('Could not delete this list. Try again.');
      setPending(false);
    }
  }

  return (
    <div style={baseStyle}>
      <PageHeading
        title={list.name}
        subtitle={isOwner ? 'Your transaction list' : `Shared by ${list.ownerName}`}
        back={() => router.push('/lists')}
        action={
          isOwner ? (
            <Button
              variant="outline"
              onPress={() => router.push(`/lists/${encodeURIComponent(listId)}/edit`)}
            >
              Edit list
            </Button>
          ) : null
        }
      />
      <section style={{ ...panel, display: 'flex', alignItems: 'flex-start', gap: 15 }}>
        <span style={iconTile}>
          <EntityIcon
            value={list.icon ?? 'phosphor:ListBullets'}
            size={25}
            color={list.color ?? tokens.primary}
          />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          {list.description ? (
            <p style={{ margin: '2px 0 12px', color: tokens.foregroundMuted }}>
              {list.description}
            </p>
          ) : null}
          <span style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
            {list.items.length} {list.items.length === 1 ? 'transaction' : 'transactions'}
          </span>
        </div>
        {isOwner ? (
          <button
            type="button"
            onClick={() => void deleteList()}
            aria-label="Delete list"
            disabled={pending}
            style={{
              border: 0,
              background: 'transparent',
              color: tokens.destructive,
              cursor: 'pointer',
            }}
          >
            <Trash2 size={18} />
          </button>
        ) : null}
      </section>
      <section style={panel}>
        <h2 style={{ margin: '0 0 8px', color: tokens.foreground, fontSize: 18 }}>Transactions</h2>
        <TransactionRows items={list.items} />
      </section>
      {isOwner ? (
        <section style={{ ...panel, display: 'grid', gap: 14 }}>
          <div>
            <h2 style={{ margin: 0, color: tokens.foreground, fontSize: 18 }}>Sharing</h2>
            <p style={{ margin: '5px 0 0', color: tokens.foregroundMuted, fontSize: 13 }}>
              Choose who can view this list. You can change or revoke access at any time.
            </p>
          </div>
          <label
            style={{ display: 'flex', alignItems: 'flex-start', gap: 10, color: tokens.foreground }}
          >
            <input
              type="radio"
              name="list-sharing"
              checked={mode === 'private'}
              onChange={() => setMode('private')}
            />
            <span>
              <strong>Private</strong>
              <br />
              <small style={{ color: tokens.foregroundMuted }}>Only you can see this list.</small>
            </span>
          </label>
          <label
            style={{ display: 'flex', alignItems: 'flex-start', gap: 10, color: tokens.foreground }}
          >
            <input
              type="radio"
              name="list-sharing"
              checked={mode === 'link'}
              onChange={() => setMode('link')}
            />
            <span>
              <strong>Anyone with the link</strong>
              <br />
              <small style={{ color: tokens.foregroundMuted }}>
                Anyone who has the link can view the selected transactions.
              </small>
            </span>
          </label>
          <label
            style={{ display: 'flex', alignItems: 'flex-start', gap: 10, color: tokens.foreground }}
          >
            <input
              type="radio"
              name="list-sharing"
              checked={mode === 'people'}
              onChange={() => setMode('people')}
            />
            <span>
              <strong>Specific people</strong>
              <br />
              <small style={{ color: tokens.foregroundMuted }}>
                Only the email addresses or @usernames you add can view it.
              </small>
            </span>
          </label>
          {mode === 'people' ? (
            <>
              <textarea
                value={recipients}
                onChange={(event) => setRecipients(event.currentTarget.value)}
                rows={4}
                placeholder={'name@example.com\n@username'}
                aria-label="People who can view this list"
                style={{ ...input, resize: 'vertical' }}
              />
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: tokens.foreground,
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={notify}
                  onChange={(event) => setNotify(event.currentTarget.checked)}
                />
                Send an in-app notification to newly added Finapp users
              </label>
            </>
          ) : null}
          {mode === 'link' ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {link ? (
                <input
                  aria-label="Share link"
                  readOnly
                  value={link}
                  style={{ ...input, flex: '1 1 280px' }}
                />
              ) : (
                <span style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
                  Save to create a new share link.
                </span>
              )}
              <Button variant="outline" disabled={!link} onPress={() => void copyLink()}>
                <Share2 size={16} />
                {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          ) : null}
          {error ? (
            <p role="alert" style={{ margin: 0, color: tokens.destructive }}>
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" style={{ margin: 0, color: tokens.positive }}>
              {notice}
            </p>
          ) : null}
          <div>
            <Button disabled={pending} onPress={() => void saveSharing()}>
              {pending ? 'Saving…' : 'Save sharing'}
            </Button>
          </div>
        </section>
      ) : (
        <p style={{ color: tokens.foregroundMuted, display: 'flex', alignItems: 'center', gap: 8 }}>
          <LockKeyhole size={16} /> You have view access to this shared list.
        </p>
      )}
    </div>
  );
}

export function PublicListScreen({ token }: { token: string }) {
  const { tokens, panel, iconTile } = useListStyles();
  const list = useQuery(api.lists.queries.getPublic, { token });
  if (list === undefined)
    return (
      <div style={baseStyle}>
        <div style={panel}>Loading shared list…</div>
      </div>
    );
  if (!list)
    return (
      <div style={baseStyle}>
        <section style={{ ...panel, textAlign: 'center', padding: 36 }}>
          <LockKeyhole size={25} color={tokens.foregroundMuted} />
          <h1 style={{ color: tokens.foreground }}>This list isn’t available</h1>
          <p style={{ color: tokens.foregroundMuted }}>
            The link may have been removed or replaced by the owner.
          </p>
        </section>
      </div>
    );
  return (
    <div style={baseStyle}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={iconTile}>
          <EntityIcon
            value={list.icon ?? 'phosphor:ListBullets'}
            size={25}
            color={list.color ?? tokens.primary}
          />
        </span>
        <div>
          <span style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
            SHARED TRANSACTION LIST
          </span>
          <h1 style={{ margin: '4px 0', color: tokens.foreground }}>{list.name}</h1>
          <p style={{ margin: 0, color: tokens.foregroundMuted }}>Shared by {list.ownerName}</p>
        </div>
      </header>
      {list.description ? (
        <p style={{ color: tokens.foregroundMuted }}>{list.description}</p>
      ) : null}
      <section style={panel}>
        <h2 style={{ margin: '0 0 8px', color: tokens.foreground, fontSize: 18 }}>Transactions</h2>
        <TransactionRows items={list.items} />
      </section>
    </div>
  );
}
