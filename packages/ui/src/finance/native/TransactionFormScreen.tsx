import React, { useState } from 'react';
import { View } from 'react-native';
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
} from 'lucide-react-native';
import { Button, Input, Sheet, Text, Textarea, useTheme } from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import type { TransactionTableItem } from './TransactionsScreen';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice, type ReceiptReview } from './ReceiptScan';
import {
  AmountRow,
  ChipRow,
  FieldChip,
  InlineError,
  PickerSheet,
  PrimaryAction,
  QuickFormHeader,
  QuickFormLayout,
  AttachButton,
  AttachmentStrip,
  ExtraTile,
  ExtraTiles,
  ToggleChip,
  type AttachSource,
  type QuickAttachment,
  TypeSegment,
  type QuickType,
} from './QuickForm';
import {
  computeLineItems,
  formatLineAmount,
  lineItemsTotalInput,
  startItemizing,
  type LineItemDraft,
} from '../lineItems';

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
  onSubmit: () => void;
  onBack: () => void;
  onToggleDefault?: (selection: 'account' | 'category') => void;
  onAddAccount?: () => void;
  onManageCategories?: () => void;
  signedIn?: boolean;
  unavailableMessage?: string;
  submitDisabled?: boolean;
  /** Shows a "Split" segment (create mode) that opens the group expense flow. */
  onSplitExpense?: () => void;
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

export function TransactionFormScreen(props: TransactionFormScreenProps) {
  const {
    signedIn = true,
    unavailableMessage,
    mode,
    type,
    title,
    amount,
    merchant,
    note,
    occurredAt,
    hasTime,
    currency,
    accounts,
    categories,
    accountId,
    categoryId,
    destinationId,
    loading = false,
    saving = false,
    error,
    dataError,
    isDefaultAccount = false,
    isDefaultCategory = false,
    savingDefault = false,
    onTypeChange,
    onTitleChange,
    onAmountChange,
    onMerchantChange,
    onNoteChange,
    onAccountChange,
    onCategoryChange,
    onDestinationChange,
    onDateChange,
    onHasTimeChange,
    onSubmit,
    onBack,
    onToggleDefault,
    onAddAccount,
    onManageCategories,
    onSplitExpense,
    submitDisabled = false,
  } = props;
  const { tokens } = useTheme();
  const [picker, setPicker] = useState<'account' | 'category' | 'destination' | 'date' | null>(
    null,
  );
  const [open, setOpen] = useState<Record<Extra, boolean>>({
    note: false,
    merchant: false,
    more: false,
  });
  const toggle = (key: Extra) => setOpen((current) => ({ ...current, [key]: !current[key] }));
  const heading =
    mode === 'edit'
      ? 'Edit'
      : type === 'income'
        ? 'New income'
        : type === 'transfer'
          ? 'New transfer'
          : 'New expense';
  const message = (text: string) => (
    <QuickFormLayout
      header={<QuickFormHeader title={heading} onClose={onBack} />}
      footer={<PrimaryAction label="Close" onPress={onBack} />}
    >
      <Text accessibilityRole={unavailableMessage ? 'alert' : undefined}>{text}</Text>
    </QuickFormLayout>
  );
  if (!signedIn) return message('Sign in to manage your personal transactions.');
  if (unavailableMessage) return message(unavailableMessage);
  if (loading) return message('Loading…');

  const account = accounts.find((item) => item.id === accountId);
  const category = categories.find((item) => item.id === categoryId);
  const destination = accounts.find((item) => item.id === destinationId);
  const destinations = accounts.filter(
    (item) => item.id !== accountId && item.currency === account?.currency,
  );
  const itemCurrency = account?.currency ?? currency;
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(props.review?.fields.includes(field));
  const canItemize = !!props.onItemsChange && type !== 'transfer';
  const showNote = open.note || Boolean(note);
  const showMerchant = type !== 'transfer' && (open.merchant || Boolean(merchant));
  const icon = (Icon: React.ComponentType<{ size?: number; color?: string }>, active = false) => (
    <Icon size={18} color={active ? tokens.primary : tokens.foregroundMuted} />
  );
  const types: QuickType[] =
    mode === 'create' && onSplitExpense
      ? ['expense', 'income', 'transfer', 'split']
      : ['expense', 'income', 'transfer'];

  const toggleItems = () => {
    if (!props.items) props.onItemsChange!(startItemizing(amount, title));
    else {
      const total = computeLineItems(props.items, itemCurrency).totalMinor;
      if (total > 0n) onAmountChange(lineItemsTotalInput(total, itemCurrency));
      props.onItemsChange!(null);
    }
  };
  const attachments = props.attachments ?? [];
  const hasMore = (mode === 'create' && Boolean(onToggleDefault)) || mode === 'edit';
  const footer = (
    <View style={{ gap: 8 }}>
      <ExtraTiles>
        {props.onAttach ? (
          <AttachButton
            icon={Paperclip}
            active={attachments.length > 0}
            disabled={saving}
            onAttach={props.onAttach}
          />
        ) : null}
        <ExtraTile
          label="Notes"
          icon={NotebookPen}
          active={showNote}
          onPress={() => toggle('note')}
        />
        {type !== 'transfer' ? (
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
            active={Boolean(props.items)}
            disabled={saving}
            onPress={toggleItems}
          />
        ) : null}
        {hasMore ? (
          <ExtraTile
            label="More"
            icon={Ellipsis}
            active={open.more || (mode === 'create' && (isDefaultAccount || isDefaultCategory))}
            onPress={() => toggle('more')}
          />
        ) : null}
      </ExtraTiles>
      {dataError ? <InlineError text={dataError} /> : null}
      {error ? <InlineError text={error} /> : null}
      <PrimaryAction
        label={saving ? 'Saving…' : mode === 'create' ? 'Add' : 'Save'}
        disabled={saving || submitDisabled}
        onPress={onSubmit}
      />
    </View>
  );

  return (
    <>
      <QuickFormLayout
        header={<QuickFormHeader title={heading} onClose={onBack} />}
        footer={footer}
      >
        <TypeSegment
          value={type}
          types={types}
          disabled={saving}
          onChange={(next) =>
            next === 'split' ? onSplitExpense?.() : onTypeChange(next as TransactionFormType)
          }
        />
        {mode === 'create' && type !== 'transfer' && props.receiptScan ? (
          <View style={{ flexDirection: 'row' }}>{props.receiptScan}</View>
        ) : null}
        {props.review ? (
          <ReceiptReviewNotice review={props.review} onDismiss={props.onDismissReview} />
        ) : null}
        <AmountRow
          currency={itemCurrency}
          value={amount}
          onChangeText={onAmountChange}
          autoFocus={mode === 'create' && !amount}
          disabled={saving}
          flagged={flagged('amount') || flagged('currency')}
          total={
            props.items
              ? formatLineAmount(
                  computeLineItems(props.items, itemCurrency).totalMinor,
                  itemCurrency,
                )
              : undefined
          }
        />
        {type !== 'transfer' ? (
          <Input
            accessibilityLabel="Title"
            placeholder="Title"
            value={title}
            onChangeText={onTitleChange}
            maxLength={120}
            editable={!saving}
            error={flagged('merchant')}
            style={{ minHeight: 48, borderRadius: 12 }}
          />
        ) : null}
        <ChipRow>
          {type !== 'transfer' ? (
            <FieldChip
              label="Category"
              icon={
                category?.icon ? (
                  <EntityIcon value={category.icon} size={18} color={tokens.foreground} />
                ) : (
                  icon(Tag)
                )
              }
              value={category?.name}
              placeholder="Category"
              invalid={!categories.length}
              onPress={() => setPicker('category')}
            />
          ) : null}
          <FieldChip
            label={type === 'transfer' ? 'From account' : 'Account'}
            icon={icon(Wallet)}
            value={account?.name}
            placeholder={type === 'transfer' ? 'From' : 'Account'}
            invalid={!accounts.length}
            onPress={() => setPicker('account')}
          />
          {type === 'transfer' ? (
            <FieldChip
              label="To account"
              icon={icon(ArrowRight)}
              value={destination?.name}
              placeholder="To"
              invalid={Boolean(account) && destinations.length === 0}
              onPress={() => setPicker('destination')}
            />
          ) : null}
          <FieldChip
            label="Date"
            icon={icon(CalendarDays)}
            value={formDateLabel(occurredAt, hasTime)}
            placeholder="Date"
            flagged={flagged('occurredAt')}
            onPress={() => setPicker('date')}
          />
        </ChipRow>
        {type === 'transfer' && account && destinations.length === 0 ? (
          <LinkLine
            text={`No other ${account.currency ?? ''} account.`}
            action="Add"
            onPress={onAddAccount}
          />
        ) : null}
        {!accounts.length ? (
          <LinkLine text="No accounts." action="Add" onPress={onAddAccount} />
        ) : null}
        {type !== 'transfer' && !categories.length ? (
          <LinkLine text="No categories." action="Create" onPress={onManageCategories} />
        ) : null}
        <AttachmentStrip
          items={attachments}
          onRemove={props.onRemoveAttachment}
          onOpen={props.onOpenAttachment}
        />
        {props.items && canItemize ? (
          <LineItemsEditor
            rows={props.items}
            currency={itemCurrency}
            disabled={saving}
            reviewIds={props.review?.itemIds}
            onChange={props.onItemsChange!}
          />
        ) : null}
        {showMerchant ? (
          <Input
            accessibilityLabel="Merchant"
            placeholder="Merchant"
            value={merchant}
            onChangeText={onMerchantChange}
            maxLength={120}
            editable={!saving}
            error={flagged('merchant')}
            style={{ minHeight: 44, borderRadius: 12 }}
          />
        ) : null}
        {showNote ? (
          <Textarea
            accessibilityLabel="Note"
            placeholder="Note"
            value={note}
            onChangeText={onNoteChange}
            maxLength={500}
            editable={!saving}
            style={{ borderRadius: 12, minHeight: 72 }}
          />
        ) : null}
        {mode === 'create' && onToggleDefault && open.more ? (
          <ChipRow>
            <ToggleChip
              label="Default account"
              value={isDefaultAccount}
              disabled={savingDefault || !account}
              onPress={() => onToggleDefault('account')}
              icon={icon(Wallet, isDefaultAccount)}
            />
            {type !== 'transfer' ? (
              <ToggleChip
                label="Default category"
                value={isDefaultCategory}
                disabled={savingDefault || !category}
                onPress={() => onToggleDefault('category')}
                icon={icon(Tag, isDefaultCategory)}
              />
            ) : null}
          </ChipRow>
        ) : null}
        {mode === 'edit' && open.more ? (
          <Text selectable style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
            {props.status ?? 'Saved'}
            {props.referenceId ? ` · ${props.referenceId}` : ''}
          </Text>
        ) : null}
      </QuickFormLayout>
      <PickerSheet
        visible={picker === 'category'}
        title="Category"
        selectedId={categoryId}
        options={categories.map((item) => ({
          id: item.id,
          label: item.name,
          icon: (
            <View style={{ width: 28, alignItems: 'center' }}>
              <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} color={tokens.foreground} />
            </View>
          ),
        }))}
        onSelect={onCategoryChange}
        onClose={() => setPicker(null)}
        empty="No categories yet."
        footer={
          onManageCategories ? (
            <Button
              variant="outline"
              onPress={() => {
                setPicker(null);
                onManageCategories();
              }}
            >
              {categories.length ? 'Manage' : 'Create a category'}
            </Button>
          ) : null
        }
      />
      <PickerSheet
        visible={picker === 'account' || picker === 'destination'}
        title={
          picker === 'destination' ? 'To account' : type === 'transfer' ? 'From account' : 'Account'
        }
        selectedId={picker === 'destination' ? destinationId : accountId}
        options={(picker === 'destination' ? destinations : accounts).map((item) => ({
          id: item.id,
          label: item.name,
          hint: item.currency,
          icon: <Wallet size={20} color={tokens.foregroundMuted} />,
        }))}
        onSelect={picker === 'destination' ? onDestinationChange : onAccountChange}
        onClose={() => setPicker(null)}
        empty={
          picker === 'destination' ? 'No other account uses this currency.' : 'No accounts yet.'
        }
        footer={
          onAddAccount ? (
            <Button
              variant="outline"
              onPress={() => {
                setPicker(null);
                onAddAccount();
              }}
            >
              Add an account
            </Button>
          ) : null
        }
      />
      <Sheet visible={picker === 'date'} title="Date" onClose={() => setPicker(null)}>
        <DateTimePicker value={occurredAt} showTime={hasTime} onChange={onDateChange} />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <Button
            variant="outline"
            style={{ flex: 1 }}
            accessibilityLabel={hasTime ? 'No time' : 'Add time'}
            onPress={() => onHasTimeChange(!hasTime)}
          >
            {hasTime ? 'No time' : '+ Time'}
          </Button>
          <Button style={{ flex: 1 }} onPress={() => setPicker(null)}>
            Done
          </Button>
        </View>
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
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ color: tokens.destructive, fontSize: 12, lineHeight: 16 }}>{text}</Text>
      {onPress ? (
        <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8}>
          <Text style={{ color: tokens.primary, fontSize: 12, lineHeight: 16, fontWeight: '600' }}>
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
