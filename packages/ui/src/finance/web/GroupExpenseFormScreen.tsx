'use client';
import React from 'react';
import {
  CalendarDays,
  ChartColumn,
  Check,
  Equal,
  HandCoins,
  ListPlus,
  Lock,
  NotebookPen,
  Paperclip,
  Percent,
  ReceiptText,
  SlidersHorizontal,
  Store,
  Tag,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { Button, Sheet, StatusPill, Switch } from '@finapp/ui/web';
import { formatMinor } from '@convex/shared/money';
import {
  requiresPayerAccount,
  type AllocationTone,
  type GroupExpenseMethod,
} from '../groupExpenseDraft';
import type { ExpenseComposer } from '../useExpenseComposer';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import { PersonAvatar, Tile } from './GroupUI';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice, type ReceiptReview } from './ReceiptScan';
import {
  AmountRow,
  ChipRow,
  FieldChip,
  InlineError,
  PickerSheet,
  PrimaryAction,
  AttachButton,
  AttachmentStrip,
  ExtraTile,
  ExtraTiles,
  QuickFormHeader,
  QuickFormLayout,
  type AttachSource,
  type QuickAttachment,
  TypeSegment,
  quickFormStyles as s,
} from './QuickForm';
import { formDateLabel } from './TransactionFormScreen';

export type { GroupExpenseMethod } from '../groupExpenseDraft';
export type GroupExpenseGroupOption = { id: string; name: string; currency?: string };
export type GroupExpenseAccountOption = { id: string; name: string };
export type GroupExpenseMemberOption = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
};
export type GroupExpenseShare = { userId: string; amountMinor: bigint };
export type GroupExpenseCategoryOption = {
  id: string;
  name: string;
  icon?: string;
  color?: string;
};
export type GroupExpenseFormScreenProps = {
  signedIn: boolean;
  mode?: 'create' | 'edit';
  loading?: boolean;
  dataError?: string;
  unavailableMessage?: string;
  onRetry?: () => void;
  fixedGroupId?: string;
  groups: readonly GroupExpenseGroupOption[];
  selectedGroupId: string;
  groupName?: string;
  groupIcon?: string;
  groupColor?: string;
  currency: string;
  accounts: readonly GroupExpenseAccountOption[];
  /** The expense stays on its creator's account (an admin editing someone else's expense). */
  accountLocked?: boolean;
  categories?: readonly GroupExpenseCategoryOption[];
  members: readonly GroupExpenseMemberOption[];
  currentUserId?: string | null;
  composer: ExpenseComposer;
  /** Whether the payer can be changed (always enabled for group expense creation and editing). */
  payerEditable?: boolean;
  offline?: boolean;
  error?: string;
  saving?: boolean;
  onGroupChange?: (id: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  onCreateGroup?: () => void;
  onSignIn?: () => void;
  /** Leaves the split for a personal expense / income / transfer (create mode). */
  onSwitchType?: (type: 'expense' | 'income' | 'transfer') => void;
  /** Opens a picker for a photo or file attachment; the Attach tile shows only with it. */
  onAttach?: (source: AttachSource) => void;
  /** Picked (pending) and attached files. */
  attachments?: readonly QuickAttachment[];
  onRemoveAttachment?: (key: string) => void;
  onOpenAttachment?: (item: QuickAttachment) => void;
  /** The "AI scan" button (receipt scan prefill). */
  receiptScan?: React.ReactNode;
  /** What a receipt scan was unsure about; highlights those fields. */
  review?: ReceiptReview | null;
  onDismissReview?: () => void;
};

export const splitMethods: readonly {
  value: GroupExpenseMethod;
  label: string;
  Icon: typeof Equal;
}[] = [
  { value: 'equal', label: 'Equal', Icon: Equal },
  { value: 'exact', label: 'Exact', Icon: SlidersHorizontal },
  { value: 'percentage', label: 'Percent', Icon: Percent },
  { value: 'shares', label: 'Shares', Icon: ChartColumn },
  { value: 'itemized', label: 'By item', Icon: ReceiptText },
];

export function allocationTone(tone: AllocationTone) {
  return tone === 'positive' ? 'income' : tone === 'warning' ? 'warning' : 'destructive';
}

function money(value: bigint | null | undefined, currency: string): string {
  if (value === null || value === undefined) return '—';
  try {
    return formatMinor(value, currency);
  } catch {
    return value.toString();
  }
}

type SheetKind = 'group' | 'paid' | 'split' | 'category' | 'account' | 'date' | null;

export function GroupExpenseFormScreen(p: GroupExpenseFormScreenProps) {
  const c = p.composer;
  const [sheet, setSheet] = React.useState<SheetKind>(null);
  const [tried, setTried] = React.useState(false);
  const [extras, setExtras] = React.useState({ note: false, merchant: false });
  const heading = p.mode === 'edit' ? 'Edit' : 'New expense';
  const memberById = (id: string) => p.members.find((member) => member.userId === id);
  const nameOf = (id: string) =>
    id === p.currentUserId ? 'You' : (memberById(id)?.name ?? 'Member');

  if (!p.signedIn || p.loading || p.dataError || p.unavailableMessage) {
    const text = !p.signedIn
      ? 'Sign in to split an expense.'
      : p.loading
        ? 'Loading…'
        : (p.dataError ?? p.unavailableMessage ?? '');
    return (
      <QuickFormLayout
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          !p.signedIn && p.onSignIn ? (
            <PrimaryAction label="Sign in" onPress={p.onSignIn} />
          ) : p.dataError && p.onRetry ? (
            <PrimaryAction label="Retry" onPress={p.onRetry} />
          ) : (
            <PrimaryAction label="Close" onPress={p.onBack} />
          )
        }
      >
        <p role={p.loading ? 'status' : 'alert'} className={s.muted}>
          {text}
        </p>
      </QuickFormLayout>
    );
  }

  const groupReady = Boolean(p.selectedGroupId);
  const selectedGroup = p.groups.find((group) => group.id === p.selectedGroupId);
  const category = p.categories?.find((item) => item.id === c.categoryId);
  const account = p.accounts.find((item) => item.id === c.accountId);
  const accountNeeded = requiresPayerAccount({
    payerIds: c.payerIds,
    payerAmounts: c.payerAmounts,
    currency: p.currency,
    currentUserId: p.currentUserId,
  });
  const method = splitMethods.find((item) => item.value === c.method) ?? splitMethods[0]!;
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(p.review?.fields.includes(field));
  const showNote = extras.note || Boolean(c.note);
  const showMerchant = extras.merchant || Boolean(c.merchant);
  const err = (key: keyof ExpenseComposer['stepErrors']) =>
    tried && groupReady ? c.stepErrors[key] : '';
  const people = c.participantIds.map((id) => ({
    userId: id,
    name: memberById(id)?.name ?? 'Member',
    avatarId: memberById(id)?.avatarId,
    avatarUrl: memberById(id)?.avatarUrl,
  }));
  const shareOf = (id: string) => c.draft.preview.find((row) => row.userId === id)?.amountMinor;
  const payerLabel =
    c.payerIds.length > 1 ? `${c.payerIds.length} payers` : nameOf(c.payerIds[0] ?? '');
  const firstPayer = memberById(c.payerIds[0] ?? '');
  const MethodIcon = method.Icon;
  const attachments = p.attachments ?? [];

  return (
    <>
      <QuickFormLayout
        onSubmit={(event) => {
          event.preventDefault();
          if (p.saving || !groupReady) return;
          if (c.validation) setTried(true);
          else p.onSubmit();
        }}
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          <>
            {p.offline ? <p className={s.warning}>Offline · syncs later</p> : null}
            {p.error ? <InlineError text={p.error} /> : null}
            {tried && groupReady && c.validation && !p.error ? (
              <InlineError text={c.validation} />
            ) : null}
            <PrimaryAction
              submit
              label={p.saving ? 'Saving…' : p.mode === 'edit' ? 'Review' : 'Add expense'}
              disabled={p.saving || !groupReady}
            />
          </>
        }
      >
        {p.onSwitchType && p.mode !== 'edit' ? (
          <TypeSegment
            value="split"
            types={['expense', 'income', 'transfer', 'split']}
            disabled={p.saving}
            onChange={(next) => {
              if (next !== 'split') p.onSwitchType?.(next);
            }}
          />
        ) : null}
        {p.receiptScan ? <div className={s.actions}>{p.receiptScan}</div> : null}
        {p.review ? <ReceiptReviewNotice review={p.review} onDismiss={p.onDismissReview} /> : null}
        {!p.fixedGroupId && !p.groups.length ? (
          <p className={s.muted}>
            No groups yet.{' '}
            {p.onCreateGroup ? (
              <button type="button" className={s.link} onClick={p.onCreateGroup}>
                Create a group
              </button>
            ) : null}
          </p>
        ) : null}
        <AmountRow
          currency={p.currency}
          value={c.amount}
          onChangeText={(value) => c.set('amount', value)}
          autoFocus={p.mode !== 'edit' && !c.amount}
          disabled={p.saving}
          flagged={flagged('amount') || flagged('currency')}
          error={err('amount')}
          total={c.itemize ? money(c.draft.totalMinor ?? 0n, p.currency || 'INR') : undefined}
        />
        <input
          className={s.input}
          aria-label="Title"
          placeholder="Title"
          value={c.title}
          maxLength={120}
          disabled={p.saving}
          data-flagged={flagged('merchant') || undefined}
          data-invalid={err('details') ? '' : undefined}
          onChange={(event) => c.set('title', event.currentTarget.value)}
        />
        {err('details') ? <InlineError text={err('details')} /> : null}
        <ChipRow>
          <FieldChip
            label="Group"
            icon={
              <Tile icon={p.groupIcon ?? 'phosphor:UsersThree'} color={p.groupColor} size={22} />
            }
            value={groupReady ? (p.groupName ?? selectedGroup?.name) : undefined}
            placeholder="Choose group"
            invalid={!groupReady && p.groups.length > 0}
            disabled={p.saving}
            onPress={p.fixedGroupId ? undefined : () => setSheet('group')}
          />
          <FieldChip
            label="Paid by"
            icon={
              firstPayer ? (
                <PersonAvatar
                  name={firstPayer.name}
                  url={firstPayer.avatarUrl}
                  avatarId={firstPayer.avatarId}
                  size={22}
                />
              ) : (
                <HandCoins size={18} />
              )
            }
            value={payerLabel}
            placeholder="Paid by"
            invalid={Boolean(err('paid'))}
            disabled={!groupReady}
            onPress={() => setSheet('paid')}
          />
          <FieldChip
            label="Split"
            icon={<MethodIcon size={18} />}
            value={`${method.label} · ${c.participantIds.length}`}
            placeholder="Split"
            invalid={Boolean(err('split'))}
            disabled={!groupReady}
            onPress={() => setSheet('split')}
          />
          {p.categories?.length ? (
            <FieldChip
              label="Category"
              icon={
                category?.icon ? <EntityIcon value={category.icon} size={18} /> : <Tag size={18} />
              }
              value={category?.name}
              placeholder="Category"
              onPress={() => setSheet('category')}
            />
          ) : null}
          {p.accountLocked ? (
            <FieldChip
              label="Account"
              icon={<Lock size={18} />}
              value="Creator's account"
              placeholder="Account"
              disabled
            />
          ) : !accountNeeded ? (
            <FieldChip
              label="Account"
              icon={<Wallet size={18} />}
              value="Not needed"
              placeholder="Account"
              disabled
            />
          ) : (
            <FieldChip
              label="Account"
              icon={<Wallet size={18} />}
              value={account?.name}
              placeholder="Account"
              invalid={groupReady && (!p.accounts.length || (tried && !account))}
              disabled={!groupReady}
              onPress={() => setSheet('account')}
            />
          )}
          <FieldChip
            label="Date"
            icon={<CalendarDays size={18} />}
            value={formDateLabel(c.occurredAt, false)}
            placeholder="Date"
            flagged={flagged('occurredAt')}
            onPress={() => setSheet('date')}
          />
        </ChipRow>
        <ExtraTiles>
          {p.onAttach ? (
            <AttachButton
              icon={Paperclip}
              active={attachments.length > 0}
              disabled={p.saving}
              onAttach={p.onAttach}
            />
          ) : null}
          <ExtraTile
            label="Notes"
            icon={NotebookPen}
            active={showNote}
            onPress={() => setExtras((x) => ({ ...x, note: !x.note }))}
          />
          <ExtraTile
            label="Merchant"
            icon={Store}
            active={showMerchant}
            tone={flagged('merchant') && !showMerchant ? 'warning' : undefined}
            onPress={() => setExtras((x) => ({ ...x, merchant: !x.merchant }))}
          />
          <ExtraTile
            label="Items"
            icon={ListPlus}
            active={c.itemize}
            disabled={p.saving}
            onPress={() => c.setItemize(!c.itemize)}
          />
        </ExtraTiles>
        {groupReady && !p.accountLocked && accountNeeded && !p.accounts.length ? (
          <InlineError text={`No ${p.currency} account.`} />
        ) : null}
        {groupReady ? (
          <div className={s.stack} style={{ gap: 6 }}>
            <div className={s.members} role="group" aria-label="Shared with">
              {p.members.map((member) => {
                const included = c.participantIds.includes(member.userId);
                const share = shareOf(member.userId);
                return (
                  <button
                    key={member.userId}
                    type="button"
                    role="checkbox"
                    aria-checked={included}
                    aria-label={`${member.name}${included ? `, ${money(share, p.currency)}` : ''}`}
                    className={s.member}
                    disabled={p.saving}
                    onClick={() => c.toggleParticipant(member.userId, !included)}
                  >
                    <span className={s.memberRing}>
                      <PersonAvatar
                        name={member.name}
                        url={member.avatarUrl}
                        avatarId={member.avatarId}
                        size={36}
                      />
                    </span>
                    <span>
                      {member.userId === p.currentUserId ? 'You' : member.name.split(' ')[0]}
                    </span>
                    <small>{included ? money(share, p.currency) : '—'}</small>
                  </button>
                );
              })}
            </div>
            {c.draft.allocation.tone !== 'positive' && c.draft.totalMinor !== null ? (
              <span>
                <StatusPill
                  label={c.draft.allocation.label}
                  tone={allocationTone(c.draft.allocation.tone)}
                />
              </span>
            ) : null}
            {err('split') || err('paid') ? (
              <InlineError text={err('split') || err('paid')} />
            ) : null}
          </div>
        ) : null}
        <AttachmentStrip
          items={attachments}
          onRemove={p.onRemoveAttachment}
          onOpen={p.onOpenAttachment}
        />
        {c.itemize ? (
          <LineItemsEditor
            rows={c.items}
            currency={p.currency}
            rowErrors={c.itemErrors}
            reviewIds={p.review?.itemIds}
            disabled={p.saving}
            onChange={c.setItems}
            people={c.method === 'itemized' ? people : undefined}
          />
        ) : null}
        {showMerchant ? (
          <input
            className={s.input}
            aria-label="Merchant"
            placeholder="Merchant"
            value={c.merchant}
            disabled={p.saving}
            data-flagged={flagged('merchant') || undefined}
            onChange={(event) => c.set('merchant', event.currentTarget.value)}
          />
        ) : null}
        {showNote ? (
          <textarea
            className={s.input}
            aria-label="Note"
            placeholder="Note"
            value={c.note}
            rows={2}
            disabled={p.saving}
            onChange={(event) => c.set('note', event.currentTarget.value)}
          />
        ) : null}
      </QuickFormLayout>

      <PickerSheet
        visible={sheet === 'group'}
        title="Group"
        selectedId={p.selectedGroupId}
        options={p.groups.map((group) => ({
          id: group.id,
          label: group.name,
          hint: group.currency,
          icon: <UsersRound size={20} aria-hidden />,
        }))}
        onSelect={(id) => p.onGroupChange?.(id)}
        onClose={() => setSheet(null)}
        empty="No groups yet."
        footer={
          p.onCreateGroup ? (
            <Button
              variant="outline"
              onPress={() => {
                setSheet(null);
                p.onCreateGroup!();
              }}
            >
              New group
            </Button>
          ) : null
        }
      />
      <PickerSheet
        visible={sheet === 'category'}
        title="Category"
        selectedId={c.categoryId}
        options={[{ id: '', name: 'None', icon: 'lucide:Tag' }, ...(p.categories ?? [])].map(
          (item) => ({
            id: item.id,
            label: item.name,
            icon: <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} />,
          }),
        )}
        onSelect={(id) => c.set('categoryId', id)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={sheet === 'account'}
        title="Account"
        selectedId={c.accountId}
        options={p.accounts.map((item) => ({
          id: item.id,
          label: item.name,
          hint: p.currency,
          icon: <Wallet size={20} aria-hidden />,
        }))}
        onSelect={(id) => c.set('accountId', id)}
        onClose={() => setSheet(null)}
        empty={`No account uses ${p.currency}.`}
      />
      <Sheet visible={sheet === 'date'} title="Date" onClose={() => setSheet(null)}>
        <DateTimePicker value={c.occurredAt} onChange={(value) => c.set('occurredAt', value)} />
        <div className={s.sheetActions}>
          <Button onPress={() => setSheet(null)}>Done</Button>
        </div>
      </Sheet>
      <Sheet visible={sheet === 'paid'} title="Paid by" onClose={() => setSheet(null)}>
        <PaidEditor p={p} />
        <div className={s.sheetActions}>
          <Button onPress={() => setSheet(null)}>Done</Button>
        </div>
      </Sheet>
      <Sheet visible={sheet === 'split'} title="Split" onClose={() => setSheet(null)}>
        <SplitEditor p={p} />
        <div className={s.sheetActions}>
          <Button onPress={() => setSheet(null)}>Done</Button>
        </div>
      </Sheet>
    </>
  );
}

function PaidEditor({ p }: { p: GroupExpenseFormScreenProps }) {
  const c = p.composer;
  const multiple = c.payerIds.length > 1;
  return (
    <div className={s.stack}>
      <Switch
        label="Several people"
        value={multiple}
        onValueChange={(next) =>
          c.set(
            'payerIds',
            next
              ? c.payerIds
                  .concat(p.members.map((m) => m.userId).filter((id) => !c.payerIds.includes(id)))
                  .slice(0, 2)
              : c.payerIds.slice(0, 1),
          )
        }
      />
      <div className={s.list} role={multiple ? 'group' : 'radiogroup'} aria-label="Who paid">
        {p.members.map((member) => {
          const selected = c.payerIds.includes(member.userId);
          return (
            <div className={s.row} key={member.userId}>
              <button
                type="button"
                role={multiple ? 'checkbox' : 'radio'}
                aria-checked={selected}
                className={s.option}
                style={{ flex: 1, borderBottom: 0 }}
                onClick={() =>
                  multiple ? c.togglePayer(member.userId) : c.set('payerIds', [member.userId])
                }
              >
                <div style={{ flex: 'none', display: 'flex' }}>
                  <PersonAvatar
                    name={member.name}
                    url={member.avatarUrl}
                    avatarId={member.avatarId}
                    size={30}
                  />
                </div>
                <span>{member.name}</span>
                {selected && !multiple ? <Check size={18} aria-hidden /> : null}
              </button>
              {multiple && selected ? (
                <input
                  className={s.basis}
                  aria-label={`Amount ${member.name} paid`}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={c.payerAmounts[member.userId] ?? ''}
                  onChange={(event) => c.setPayerAmount(member.userId, event.currentTarget.value)}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <span>
        <StatusPill
          label={c.payerDraft.allocation.label}
          tone={allocationTone(c.payerDraft.allocation.tone)}
        />
      </span>
    </div>
  );
}

function SplitEditor({ p }: { p: GroupExpenseFormScreenProps }) {
  const c = p.composer;
  const allSelected =
    p.members.length > 0 && p.members.every((m) => c.participantIds.includes(m.userId));
  const shareOf = (id: string) => c.draft.preview.find((row) => row.userId === id)?.amountMinor;
  return (
    <div className={s.stack}>
      <div className={s.methods} role="radiogroup" aria-label="Split method">
        {splitMethods.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={c.method === value}
            className={s.method}
            disabled={p.saving}
            onClick={() => c.setMethod(value)}
          >
            <Icon size={18} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className={s.row}>
        <strong className={s.rowName}>
          {c.participantIds.length}/{p.members.length}
        </strong>
        <Button
          size="sm"
          variant="ghost"
          disabled={p.saving || !p.members.length}
          onPress={() => c.setAllParticipants(allSelected ? [] : p.members.map((m) => m.userId))}
        >
          {allSelected ? 'Clear' : 'Everyone'}
        </Button>
      </div>
      {c.method === 'itemized' ? (
        <p className={s.muted}>Pick who had each item in the item list.</p>
      ) : null}
      <div className={s.list} style={{ maxHeight: 360 }}>
        {p.members.map((member) => {
          const included = c.participantIds.includes(member.userId);
          const name = member.name;
          return (
            <div className={s.row} key={member.userId}>
              <label className={s.row} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  aria-label={`Include ${name}`}
                  checked={included}
                  disabled={p.saving}
                  onChange={(event) =>
                    c.toggleParticipant(member.userId, event.currentTarget.checked)
                  }
                />
                <PersonAvatar
                  name={name}
                  url={member.avatarUrl}
                  avatarId={member.avatarId}
                  size={28}
                />
                <span className={s.rowName}>{name}</span>
              </label>
              {included && c.method !== 'equal' && c.method !== 'itemized' ? (
                <>
                  <input
                    className={s.basis}
                    aria-label={`${c.method === 'exact' ? 'Amount' : c.method === 'percentage' ? 'Percent' : 'Shares'} for ${name}`}
                    inputMode={c.method === 'shares' ? 'numeric' : 'decimal'}
                    placeholder={
                      c.method === 'percentage' ? '33.33' : c.method === 'shares' ? '1' : '0.00'
                    }
                    value={c.basis[member.userId] ?? ''}
                    disabled={p.saving}
                    onChange={(event) => c.setBasis(member.userId, event.currentTarget.value)}
                  />
                  {c.method === 'percentage' ? <span>%</span> : null}
                </>
              ) : null}
              <span className={s.rowAmount}>
                {included ? money(shareOf(member.userId), p.currency) : '—'}
              </span>
            </div>
          );
        })}
      </div>
      <span>
        <StatusPill
          label={c.draft.allocation.label}
          tone={allocationTone(c.draft.allocation.tone)}
        />
      </span>
    </div>
  );
}
