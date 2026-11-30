'use client';

import React from 'react';
import {
  ArrowRight,
  CalendarDays,
  Ellipsis,
  ListPlus,
  NotebookPen,
  Paperclip,
  Store,
  Tag,
  Wallet,
} from 'lucide-react';
import { Button, Sheet } from '@finapp/ui/web';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice, type ReceiptReview } from './ReceiptScan';
import {
  computeLineItems,
  formatLineAmount,
  lineItemsTotalInput,
  startItemizing,
  type LineItemDraft,
} from '../lineItems';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import type { TransactionTableItem } from './TransactionsScreen';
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
  ToggleChip,
  TypeSegment,
  quickFormStyles as s,
  type QuickType,
} from './QuickForm';

export type TransactionFormType = 'expense' | 'income' | 'transfer';
export type TransactionFormOption = { id: string; name: string; currency?: string; icon?: string };
export type TransactionFormScreenProps = {
  mode: 'create' | 'edit';
  type: TransactionFormType;
  title: string;
  amount: string;
  merchant: string;
  note: string;
  occurredAt: number;
  hasTime: boolean;
  currency: string;
  accounts: readonly TransactionFormOption[];
  categories: readonly TransactionFormOption[];
  accountId: string;
  categoryId: string;
  destinationId: string;
  loading?: boolean;
  saving?: boolean;
  error?: string | null;
  dataError?: string | null;
  isDefaultAccount?: boolean;
  isDefaultCategory?: boolean;
  savingDefault?: boolean;
  onTypeChange: (type: TransactionFormType) => void;
  onTitleChange: (value: string) => void;
  onAmountChange: (value: string) => void;
  onMerchantChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onCategoryChange: (id: string) => void;
  onDestinationChange: (id: string) => void;
  onDateChange: (value: number) => void;
  onHasTimeChange: (enabled: boolean) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  onToggleDefault?: (selection: 'account' | 'category') => void;
  onAddAccount?: () => void;
  onManageCategories?: () => void;
  /** Shows a "Split" segment (create mode) that opens the group expense flow. */
  onSplitExpense?: () => void;
  signedIn?: boolean;
  unavailableMessage?: string;
  submitDisabled?: boolean;
  status?: string;
  referenceId?: string;
  /** Kept for API compatibility; the compact form no longer shows a side panel. */
  similarTransactions?: readonly TransactionTableItem[];
  onOpenTransaction?: (id: string) => void;
  /** Line items (`null`: not itemized). The amount is their sum while itemized. */
  items?: readonly LineItemDraft[] | null;
  /** Enables the "Itemize" extra. */
  onItemsChange?: (items: LineItemDraft[] | null) => void;
  /** Opens a picker for a photo or file attachment; the Attach tile shows only with it. */
  onAttach?: (source: AttachSource) => void;
  /** Picked (pending) and attached files. */
  attachments?: readonly QuickAttachment[];
  onRemoveAttachment?: (key: string) => void;
  onOpenAttachment?: (item: QuickAttachment) => void;
  /** The "AI scan" button (receipt scan prefill; create mode, not transfers). */
  receiptScan?: React.ReactNode;
  /** What a receipt scan was unsure about; highlights those fields. */
  review?: ReceiptReview | null;
  onDismissReview?: () => void;
};

type Extra = 'note' | 'merchant' | 'more';

export function formDateLabel(occurredAt: number, hasTime: boolean): string {
  const date = new Date(occurredAt);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = same(date, today)
    ? 'Today'
    : same(date, yesterday)
      ? 'Yesterday'
      : date.toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
        });
  return hasTime
    ? `${day}, ${date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
    : day;
}

export function TransactionFormScreen(p: TransactionFormScreenProps) {
  const [picker, setPicker] = React.useState<
    'account' | 'category' | 'destination' | 'date' | null
  >(null);
  const [open, setOpen] = React.useState<Record<Extra, boolean>>({
    note: false,
    merchant: false,
    more: false,
  });
  const toggle = (key: Extra) => setOpen((current) => ({ ...current, [key]: !current[key] }));
  const heading =
    p.mode === 'edit'
      ? 'Edit'
      : p.type === 'income'
        ? 'New income'
        : p.type === 'transfer'
          ? 'New transfer'
          : 'New expense';
  const message = (text: string, alert = false) => (
    <QuickFormLayout
      header={<QuickFormHeader title={heading} onClose={p.onBack} />}
      footer={<PrimaryAction label="Close" onPress={p.onBack} />}
    >
      <p role={alert ? 'alert' : 'status'} className={s.muted}>
        {text}
      </p>
    </QuickFormLayout>
  );
  if (!p.signedIn && p.signedIn !== undefined)
    return message('Sign in to manage your personal transactions.');
  if (p.unavailableMessage) return message(p.unavailableMessage, true);
  if (p.loading) return message('Loading…');

  const saving = Boolean(p.saving);
  const account = p.accounts.find((item) => item.id === p.accountId);
  const category = p.categories.find((item) => item.id === p.categoryId);
  const destination = p.accounts.find((item) => item.id === p.destinationId);
  const destinations = p.accounts.filter(
    (item) => item.id !== p.accountId && item.currency === account?.currency,
  );
  const itemCurrency = account?.currency ?? p.currency;
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(p.review?.fields.includes(field));
  const canItemize = !!p.onItemsChange && p.type !== 'transfer';
  const showNote = open.note || Boolean(p.note);
  const showMerchant = p.type !== 'transfer' && (open.merchant || Boolean(p.merchant));
  const types: QuickType[] =
    p.mode === 'create' && p.onSplitExpense
      ? ['expense', 'income', 'transfer', 'split']
      : ['expense', 'income', 'transfer'];

  const toggleItems = () => {
    if (!p.items) p.onItemsChange!(startItemizing(p.amount, p.title));
    else {
      const total = computeLineItems(p.items, itemCurrency).totalMinor;
      if (total > 0n) p.onAmountChange(lineItemsTotalInput(total, itemCurrency));
      p.onItemsChange!(null);
    }
  };
  const attachments = p.attachments ?? [];
  const hasMore = (p.mode === 'create' && Boolean(p.onToggleDefault)) || p.mode === 'edit';

  return (
    <>
      <QuickFormLayout
        onSubmit={p.onSubmit}
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          <>
            <ExtraTiles>
              {p.onAttach ? (
                <AttachButton
                  icon={Paperclip}
                  active={attachments.length > 0}
                  disabled={saving}
                  onAttach={p.onAttach}
                />
              ) : null}
              <ExtraTile
                label="Notes"
                icon={NotebookPen}
                active={showNote}
                onPress={() => toggle('note')}
              />
              {p.type !== 'transfer' ? (
                <ExtraTile
                  label="Merchant"
                  icon={Store}
                  active={showMerchant}
                  tone={flagged('merchant') && !showMerchant ? 'warning' : undefined}
                  onPress={() => toggle('merchant')}
                />
              ) : null}
              {canItemize ? (
                <ExtraTile
                  label="Items"
                  icon={ListPlus}
                  active={Boolean(p.items)}
                  disabled={saving}
                  onPress={toggleItems}
                />
              ) : null}
              {hasMore ? (
                <ExtraTile
                  label="More"
                  icon={Ellipsis}
                  active={
                    open.more ||
                    (p.mode === 'create' && Boolean(p.isDefaultAccount || p.isDefaultCategory))
                  }
                  onPress={() => toggle('more')}
                />
              ) : null}
            </ExtraTiles>
            {p.dataError ? <InlineError text={p.dataError} /> : null}
            {p.error ? <InlineError text={p.error} /> : null}
            <PrimaryAction
              submit
              label={saving ? 'Saving…' : p.mode === 'create' ? 'Add' : 'Save'}
              disabled={saving || p.submitDisabled}
            />
          </>
        }
      >
        <TypeSegment
          value={p.type}
          types={types}
          disabled={saving}
          onChange={(next) =>
            next === 'split' ? p.onSplitExpense?.() : p.onTypeChange(next as TransactionFormType)
          }
        />
        {p.mode === 'create' && p.type !== 'transfer' && p.receiptScan ? (
          <div className={s.actions}>{p.receiptScan}</div>
        ) : null}
        {p.review ? <ReceiptReviewNotice review={p.review} onDismiss={p.onDismissReview} /> : null}
        <AmountRow
          currency={itemCurrency}
          value={p.amount}
          onChangeText={p.onAmountChange}
          autoFocus={p.mode === 'create' && !p.amount}
          disabled={saving}
          flagged={flagged('amount') || flagged('currency')}
          total={
            p.items
              ? formatLineAmount(computeLineItems(p.items, itemCurrency).totalMinor, itemCurrency)
              : undefined
          }
        />
        {p.type !== 'transfer' ? (
          <input
            className={s.input}
            aria-label="Title"
            placeholder="Title"
            value={p.title}
            maxLength={120}
            disabled={saving}
            data-flagged={flagged('merchant') || undefined}
            onChange={(event) => p.onTitleChange(event.currentTarget.value)}
          />
        ) : null}
        <ChipRow>
          {p.type !== 'transfer' ? (
            <FieldChip
              label="Category"
              icon={
                category?.icon ? <EntityIcon value={category.icon} size={18} /> : <Tag size={18} />
              }
              value={category?.name}
              placeholder="Category"
              invalid={!p.categories.length}
              onPress={() => setPicker('category')}
            />
          ) : null}
          <FieldChip
            label={p.type === 'transfer' ? 'From account' : 'Account'}
            icon={<Wallet size={18} />}
            value={account?.name}
            placeholder={p.type === 'transfer' ? 'From' : 'Account'}
            invalid={!p.accounts.length}
            onPress={() => setPicker('account')}
          />
          {p.type === 'transfer' ? (
            <FieldChip
              label="To account"
              icon={<ArrowRight size={18} />}
              value={destination?.name}
              placeholder="To"
              invalid={Boolean(account) && destinations.length === 0}
              onPress={() => setPicker('destination')}
            />
          ) : null}
          <FieldChip
            label="Date"
            icon={<CalendarDays size={18} />}
            value={formDateLabel(p.occurredAt, p.hasTime)}
            placeholder="Date"
            flagged={flagged('occurredAt')}
            onPress={() => setPicker('date')}
          />
        </ChipRow>
        {p.type === 'transfer' && account && destinations.length === 0 ? (
          <LinkLine
            text={`No other ${account.currency ?? ''} account.`}
            action="Add"
            onPress={p.onAddAccount}
          />
        ) : null}
        {!p.accounts.length ? (
          <LinkLine text="No accounts." action="Add" onPress={p.onAddAccount} />
        ) : null}
        {p.type !== 'transfer' && !p.categories.length ? (
          <LinkLine text="No categories." action="Create" onPress={p.onManageCategories} />
        ) : null}
        <AttachmentStrip
          items={attachments}
          onRemove={p.onRemoveAttachment}
          onOpen={p.onOpenAttachment}
        />
        {p.items && canItemize ? (
          <LineItemsEditor
            rows={p.items}
            currency={itemCurrency}
            disabled={saving}
            reviewIds={p.review?.itemIds}
            onChange={p.onItemsChange!}
          />
        ) : null}
        {showMerchant ? (
          <input
            className={s.input}
            aria-label="Merchant"
            placeholder="Merchant"
            value={p.merchant}
            maxLength={120}
            disabled={saving}
            data-flagged={flagged('merchant') || undefined}
            onChange={(event) => p.onMerchantChange(event.currentTarget.value)}
          />
        ) : null}
        {showNote ? (
          <textarea
            className={s.input}
            aria-label="Note"
            placeholder="Note"
            value={p.note}
            maxLength={500}
            rows={2}
            disabled={saving}
            onChange={(event) => p.onNoteChange(event.currentTarget.value)}
          />
        ) : null}
        {p.mode === 'create' && p.onToggleDefault && open.more ? (
          <ChipRow>
            <ToggleChip
              label="Default account"
              value={Boolean(p.isDefaultAccount)}
              disabled={p.savingDefault || !account}
              onPress={() => p.onToggleDefault!('account')}
              icon={<Wallet size={15} aria-hidden />}
            />
            {p.type !== 'transfer' ? (
              <ToggleChip
                label="Default category"
                value={Boolean(p.isDefaultCategory)}
                disabled={p.savingDefault || !category}
                onPress={() => p.onToggleDefault!('category')}
                icon={<Tag size={15} aria-hidden />}
              />
            ) : null}
          </ChipRow>
        ) : null}
        {p.mode === 'edit' && open.more ? (
          <p className={s.muted}>
            {p.status ?? 'Saved'}
            {p.referenceId ? ` · ${p.referenceId}` : ''}
          </p>
        ) : null}
      </QuickFormLayout>
      <PickerSheet
        visible={picker === 'category'}
        title="Category"
        selectedId={p.categoryId}
        options={p.categories.map((item) => ({
          id: item.id,
          label: item.name,
          icon: <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} />,
        }))}
        onSelect={p.onCategoryChange}
        onClose={() => setPicker(null)}
        empty="No categories yet."
        footer={
          p.onManageCategories ? (
            <Button
              variant="outline"
              onPress={() => {
                setPicker(null);
                p.onManageCategories!();
              }}
            >
              {p.categories.length ? 'Manage' : 'Create a category'}
            </Button>
          ) : null
        }
      />
      <PickerSheet
        visible={picker === 'account' || picker === 'destination'}
        title={
          picker === 'destination'
            ? 'To account'
            : p.type === 'transfer'
              ? 'From account'
              : 'Account'
        }
        selectedId={picker === 'destination' ? p.destinationId : p.accountId}
        options={(picker === 'destination' ? destinations : p.accounts).map((item) => ({
          id: item.id,
          label: item.name,
          hint: item.currency,
          icon: <Wallet size={20} aria-hidden />,
        }))}
        onSelect={picker === 'destination' ? p.onDestinationChange : p.onAccountChange}
        onClose={() => setPicker(null)}
        empty={
          picker === 'destination' ? 'No other account uses this currency.' : 'No accounts yet.'
        }
        footer={
          p.onAddAccount ? (
            <Button
              variant="outline"
              onPress={() => {
                setPicker(null);
                p.onAddAccount!();
              }}
            >
              Add an account
            </Button>
          ) : null
        }
      />
      <Sheet visible={picker === 'date'} title="Date" onClose={() => setPicker(null)}>
        <DateTimePicker value={p.occurredAt} showTime={p.hasTime} onChange={p.onDateChange} />
        <div className={s.sheetActions}>
          <Button
            variant="outline"
            aria-label={p.hasTime ? 'No time' : 'Add time'}
            onPress={() => p.onHasTimeChange(!p.hasTime)}
          >
            {p.hasTime ? 'No time' : '+ Time'}
          </Button>
          <Button onPress={() => setPicker(null)}>Done</Button>
        </div>
      </Sheet>
    </>
  );
}

function LinkLine({
  text,
  action,
  onPress,
}: {
  text: string;
  action: string;
  onPress?: () => void;
}) {
  return (
    <p className={s.error}>
      {text}{' '}
      {onPress ? (
        <button type="button" className={s.link} onClick={onPress}>
          {action}
        </button>
      ) : null}
    </p>
  );
}
