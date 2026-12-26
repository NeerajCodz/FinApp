'use client';

import { useRouter } from 'next/navigation';
import {
  useConvexAuth,
  useMutation,
  usePreloadedQuery,
  useQuery,
  type Preloaded,
} from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesCombined,
  Eye,
  Info,
  ListMusic,
  LockKeyhole,
  Search,
  Share2,
} from 'lucide-react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Button, Dialog, Input, InputGroup, Select, useConfirm, useTheme } from '@finapp/ui/web';
import { EntityIcon, formatTransactionDate } from '@finapp/ui/finance';
import { formatMinor } from '@finapp/ui/finance/money';
import { clearPendingListLink, rememberPendingListLink } from '@/lib/authRoutes';
import s from './ListScreens.module.css';

type ListId = Id<'transactionLists'>;
type ListItem = {
  id: string;
  title: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  canRemove: boolean;
  contributor?: string;
  privateDetails?: { merchant?: string; note?: string };
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
};

export function useListVars(): CSSProperties {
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
export function SearchField({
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
    <InputGroup
      className={className ? `${s.search} ${className}` : s.search}
      leading={<Search size={15} aria-hidden />}
      accessibilityLabel={label}
    >
      <Input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
      />
    </InputGroup>
  );
}

export function IconTile({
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
export function RowSelect({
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
    <Select
      value={value}
      options={options}
      onChange={onChange}
      label=""
      aria-label={label}
      className={s.selectControl}
      disabled={disabled}
    />
  );
}

export function EmptyState({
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
      <ListMusic size={22} color={tokens.primary} aria-hidden />
      <strong>{title}</strong>
      <span className={s.muted}>{detail}</span>
      {action}
    </section>
  );
}
function TransactionRow({
  item,
  showCategory,
  showDateTime,
  selecting,
  selected,
  removable,
  onOpen,
  onSelect,
  onRemove,
}: {
  item: ListItem;
  showCategory?: boolean;
  showDateTime?: boolean;
  selecting: boolean;
  selected: boolean;
  removable: boolean;
  onOpen: () => void;
  onSelect: () => void;
  onRemove: () => void;
}) {
  const { tokens } = useTheme();
  const gesture = useRef<{
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
    axis: 'horizontal' | 'vertical' | null;
    held: boolean;
    timer: number | undefined;
  } | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState(0);
  useEffect(
    () => () => {
      clearTimeout(gesture.current?.timer);
    },
    [],
  );
  const positive =
    item.type === 'income' ||
    item.type === 'refund' ||
    (item.type !== 'expense' && item.amountMinor >= 0n);
  const amount = item.amountMinor < 0n ? -item.amountMinor : item.amountMinor;
  const displayAmount = `${positive ? '+' : '−'}${formatMinor(amount, item.currency)}`;
  const Direction = positive ? ArrowDownLeft : ArrowUpRight;
  const hasCategory = showCategory && (item.categoryName || item.categoryIcon);

  return (
    <div className={s.transactionRow}>
      {removable && !selecting ? (
        <span className={s.swipeHint} aria-hidden="true">
          Remove
        </span>
      ) : null}
      <button
        type="button"
        className={s.transactionButton}
        data-selected={selected || undefined}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        aria-pressed={selecting && removable ? selected : undefined}
        aria-label={
          selecting && removable
            ? `Select ${item.title}, ${displayAmount}, for removal`
            : `View ${item.title} details, ${displayAmount}`
        }
        aria-keyshortcuts={removable && !selecting ? 'Shift+Space' : undefined}
        onPointerDown={(event) => {
          suppressClick.current = false;
          if (!removable || selecting || !event.isPrimary || event.button !== 0) return;
          if (event.pointerType === 'mouse') event.currentTarget.setPointerCapture(event.pointerId);
          const current = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            moved: false,
            axis: null as 'horizontal' | 'vertical' | null,
            held: false,
            timer: undefined as number | undefined,
          };
          gesture.current = current;
          current.timer = window.setTimeout(() => {
            if (gesture.current !== current || current.moved) return;
            current.held = true;
            suppressClick.current = true;
            onSelect();
          }, 500);
        }}
        onPointerMove={(event) => {
          const current = gesture.current;
          if (!current || current.pointerId !== event.pointerId || current.held) return;
          const dx = event.clientX - current.x;
          const dy = event.clientY - current.y;
          if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
            current.moved = true;
            clearTimeout(current.timer);
            current.axis ??= dx > 0 && Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
          }
          if (current.axis === 'horizontal' && dx > 0) setOffset(Math.min(dx, 120));
          else setOffset(0);
        }}
        onPointerUp={(event) => {
          const current = gesture.current;
          if (!current || current.pointerId !== event.pointerId) return;
          clearTimeout(current.timer);
          const dx = event.clientX - current.x;
          const dy = event.clientY - current.y;
          if (
            !current.held &&
            current.axis === 'horizontal' &&
            dx >= 80 &&
            dx > Math.abs(dy) * 1.5
          ) {
            suppressClick.current = true;
            onRemove();
          } else if (current.moved || current.held) {
            suppressClick.current = true;
          }
          gesture.current = null;
          setOffset(0);
        }}
        onPointerCancel={() => {
          clearTimeout(gesture.current?.timer);
          gesture.current = null;
          suppressClick.current = true;
          setOffset(0);
        }}
        onContextMenu={(event) => {
          if (gesture.current) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (removable && !selecting && event.shiftKey && event.key === ' ' && !event.repeat) {
            event.preventDefault();
            suppressClick.current = false;
            onSelect();
            return;
          }
          if (event.key === 'Enter' || event.key === ' ') suppressClick.current = false;
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          if (selecting && removable) onSelect();
          else onOpen();
        }}
      >
        <span className={s.transactionMain}>
          {selecting ? (
            <span
              className={s.selectionMark}
              data-unavailable={!removable || undefined}
              aria-hidden
            >
              {selected ? '✓' : ''}
            </span>
          ) : null}
          {showCategory ? (
            <span className={s.categoryIcon} data-empty={!hasCategory || undefined} aria-hidden>
              {hasCategory ? (
                <EntityIcon
                  value={item.categoryIcon ?? 'phosphor:Tag'}
                  size={17}
                  color={tokens.foregroundMuted}
                />
              ) : null}
            </span>
          ) : null}
          <span className={s.rowCopy}>
            <strong className={s.transactionTitle}>{item.title}</strong>
            <small className={s.transactionMeta}>
              {showCategory && item.categoryName ? item.categoryName : item.type}
              {showDateTime && item.occurredAt !== undefined
                ? ` · ${formatTransactionDate(item.occurredAt)}`
                : ''}
            </small>
          </span>
        </span>
        <strong
          className={s.transactionAmount}
          style={{ color: positive ? tokens.income : tokens.expense }}
        >
          <Direction size={14} aria-hidden />
          <span>{displayAmount}</span>
        </strong>
      </button>
    </div>
  );
}

export function ListTransactionSection({
  items,
  listId,
  linkToken,
  showDateTime,
  showCategory,
  sort: controlledSort,
  action,
}: {
  items: readonly ListItem[];
  listId?: ListId;
  linkToken?: string;
  showDateTime?: boolean;
  showCategory?: boolean;
  sort?: string;
  action?: ReactNode;
}) {
  const vars = useListVars();
  const confirm = useConfirm();
  const removeItem = useMutation(api.lists.mutations.removeItem);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [localSort, setSort] = useState(showDateTime ? 'date-desc' : 'name');
  const sort = controlledSort ?? localSort;
  const [pending, setPending] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!showDateTime && localSort.startsWith('date-')) setSort('name');
  }, [showDateTime, localSort]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = items.filter((item) => {
      const matchesType = typeFilter === 'all' || item.type === typeFilter;
      const matchesSearch =
        !term ||
        `${item.title} ${item.type} ${showCategory ? (item.categoryName ?? '') : ''} ${item.currency}`
          .toLowerCase()
          .includes(term);
      return matchesType && matchesSearch;
    });
    if (controlledSort !== undefined) return rows;
    return rows.sort((a, b) => {
      if (showDateTime && sort === 'date-asc') return (a.occurredAt ?? 0) - (b.occurredAt ?? 0);
      if (sort === 'amount-desc') return Number(b.amountMinor - a.amountMinor);
      if (sort === 'amount-asc') return Number(a.amountMinor - b.amountMinor);
      if (sort === 'name') return a.title.localeCompare(b.title);
      if (showDateTime && sort === 'date-desc') return (b.occurredAt ?? 0) - (a.occurredAt ?? 0);
      return a.title.localeCompare(b.title);
    });
  }, [items, search, typeFilter, sort, controlledSort, showDateTime, showCategory]);
  const detail = items.find((item) => item.id === detailId);
  const canSelect = Boolean(listId && items.some((item) => item.canRemove));
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const removableSelected = selected.length
    ? items.filter((item) => item.canRemove && selectedIds.has(item.id))
    : [];

  function toggleSelection(id: string) {
    if (pending) return;
    setSelecting(true);
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  async function removeFromList(targets: readonly ListItem[]) {
    if (!listId || pending) return;
    const allowed = targets.filter(
      (item) => item.canRemove && items.some((row) => row.id === item.id && row.canRemove),
    );
    if (!allowed.length) return;
    const confirmed = await confirm({
      title: `Remove ${allowed.length === 1 ? `“${allowed[0].title}”` : `${allowed.length} transactions`} from this list?`,
      description: 'The underlying transactions will not be deleted.',
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!confirmed) return;
    setPending(true);
    setError('');
    const results = await Promise.allSettled(
      allowed.map((item) =>
        removeItem({
          listId,
          itemId: item.id as Id<'transactionListItems'>,
          ...(linkToken ? { linkToken } : {}),
        }),
      ),
    );
    const removed = new Set(
      allowed.filter((_, index) => results[index].status === 'fulfilled').map((item) => item.id),
    );
    setSelected((current) => current.filter((id) => !removed.has(id)));
    if (results.some((result) => result.status === 'rejected')) {
      setError('Some transactions could not be removed. They may no longer be removable.');
    } else {
      setSelecting(false);
      setSelected([]);
    }
    setPending(false);
  }

  return (
    <section className={s.transactionSection}>
      <div className={s.detailToolbar}>
        <div className={s.sectionLabel}>
          <h2 className={s.sectionTitle}>Transactions</h2>
          <span className={s.rowCount}>{items.length}</span>
        </div>
        {action || canSelect || selecting ? (
          <div className={s.actions}>
            {canSelect || selecting ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onPress={() => {
                  setSelecting(!selecting);
                  setSelected([]);
                  setError('');
                }}
              >
                {selecting ? 'Cancel selection' : 'Select'}
              </Button>
            ) : null}
            {action}
          </div>
        ) : null}
      </div>
      {selecting ? (
        <div className={s.selectionToolbar}>
          <span role="status" className={s.selectionCount}>
            {removableSelected.length} selected
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pending || !removableSelected.length}
            onPress={() => void removeFromList(removableSelected)}
          >
            {pending ? 'Removing…' : 'Remove selected'}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      {items.length > 0 && controlledSort === undefined ? (
        <div className={s.transactionFilters}>
          <SearchField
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
      ) : null}
      {filtered.length ? (
        <div className={s.transactions}>
          {filtered.map((item) => (
            <TransactionRow
              key={item.id}
              item={item}
              showCategory={showCategory}
              showDateTime={showDateTime}
              selecting={selecting}
              selected={item.canRemove && selectedIds.has(item.id)}
              removable={Boolean(listId && item.canRemove)}
              onOpen={() => setDetailId(item.id)}
              onSelect={() => toggleSelection(item.id)}
              onRemove={() => void removeFromList([item])}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            items.length || controlledSort !== undefined
              ? 'No matching transactions'
              : 'No transactions yet'
          }
          detail={
            items.length || controlledSort !== undefined
              ? 'Try another search or filter.'
              : 'Transactions added to this list will appear here.'
          }
        />
      )}
      <Dialog
        visible={Boolean(detail)}
        onClose={() => setDetailId(null)}
        title="Transaction details"
        className={s.dialog}
      >
        {detail ? (
          <div className={s.dialogBody} style={vars}>
            <div className={s.transactionDetailIdentity}>
              <span className={s.transactionDetailIcon} aria-hidden>
                {showCategory && (detail.categoryName || detail.categoryIcon) ? (
                  <EntityIcon value={detail.categoryIcon ?? 'phosphor:Tag'} size={22} />
                ) : (
                  <ArrowUpRight size={22} />
                )}
              </span>
              <h3 className={s.sectionTitle}>{detail.title}</h3>
            </div>
            <dl className={s.detailList}>
              <div className={s.transactionDetailAmount}>
                <dt>Amount</dt>
                <dd>{formatMinor(detail.amountMinor, detail.currency)}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd className={s.transactionDetailType}>{detail.type}</dd>
              </div>
              {detail.contributor ? (
                <div>
                  <dt>Contributor</dt>
                  <dd>{detail.contributor}</dd>
                </div>
              ) : null}
              {showDateTime && detail.occurredAt !== undefined ? (
                <div>
                  <dt>Date and time</dt>
                  <dd>{formatTransactionDate(detail.occurredAt)}</dd>
                </div>
              ) : null}
              {showCategory && detail.categoryName ? (
                <div>
                  <dt>Category</dt>
                  <dd>{detail.categoryName}</dd>
                </div>
              ) : null}
              {detail.privateDetails?.merchant ? (
                <div>
                  <dt>Merchant</dt>
                  <dd>{detail.privateDetails.merchant}</dd>
                </div>
              ) : null}
            </dl>
            {detail.privateDetails?.note ? (
              <div className={s.transactionDetailNote}>
                <h4 className={s.fieldLabel}>Private note</h4>
                <p>{detail.privateDetails.note}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
export function PublicListScreen({ token }: { token: string }) {
  const list = useQuery(api.lists.queries.getPublic, { token });
  return <PublicListContent token={token} list={list} />;
}

export function PreloadedPublicListScreen({
  token,
  preloaded,
}: {
  token: string;
  preloaded: Preloaded<typeof api.lists.queries.getPublic>;
}) {
  const list = usePreloadedQuery(preloaded);
  return <PublicListContent token={token} list={list} />;
}

function PublicListContent({
  token,
  list,
}: {
  token: string;
  list: FunctionReturnType<typeof api.lists.queries.getPublic> | undefined;
}) {
  const vars = useListVars();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useConvexAuth();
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
        <p className={s.muted} role="status">
          Opening shared list…
        </p>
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
      <header className={`${s.heading} ${s.detailHeading}`}>
        <div className={s.detailTitleRow}>
          <IconTile icon={list.icon} color={list.color} shared />
          <div className={s.rowCopy}>
            <h1 className={s.detailTitle}>{list.name}</h1>
            <p className={s.detailContext}>Shared by {list.ownerName}</p>
            {list.description ? <p className={s.detailDescription}>{list.description}</p> : null}
          </div>
        </div>
        <div className={s.detailActions}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="List information"
            onPress={() => setInfoOpen(true)}
          >
            <Info size={17} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onPress={() => router.push(`/list/shared/${encodeURIComponent(token)}/analytics`)}
          >
            <ChartNoAxesCombined size={16} /> Analytics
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
      {!isAuthenticated && list.linkRole === 'editor' ? (
        <div className={s.publicNotice}>
          <span className={s.muted}>Sign in to add your own transactions to this list.</span>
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
      <ListTransactionSection
        items={list.items}
        showDateTime={list.showDateTime}
        showCategory={list.showCategory}
      />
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
    <Dialog visible={open} onClose={onClose} title="List information" className={s.dialog}>
      <div className={s.dialogBody} style={vars}>
        <p className={s.muted}>Sharing settings selected by the list owner.</p>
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
