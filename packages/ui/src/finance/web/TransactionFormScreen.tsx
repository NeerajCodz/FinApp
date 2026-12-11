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
import { formDateLabel } from '../datetime';
import {
  useTransactionFormViewModel,
  type TransactionFormOption,
  type TransactionFormScreenProps as SharedTransactionFormScreenProps,
  type TransactionFormType,
} from '../useTransactionFormViewModel';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice } from './ReceiptScan';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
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
  TypeSegment,
  quickFormStyles as s,
} from './QuickForm';

export type { TransactionFormOption, TransactionFormType };
export type TransactionFormScreenProps = SharedTransactionFormScreenProps<
  (event: React.FormEvent<HTMLFormElement>) => void
>;

export function TransactionFormScreen(p: TransactionFormScreenProps) {
  const {
    heading,
    saving,
    account,
    category,
    destination,
    destinations,
    itemCurrency,
    flagged,
    canItemize,
    showNote,
    showMerchant,
    types,
    itemizedTotal,
    toggleItems,
    attachments,
    hasMore,
    submitLabel,
    picker,
    setPicker,
    open,
    toggle,
  } = useTransactionFormViewModel(p);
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

  return (
    <>
      <QuickFormLayout
        onSubmit={p.onSubmit}
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          <>
            {p.dataError ? <InlineError text={p.dataError} /> : null}
            {p.error ? <InlineError text={p.error} /> : null}
            <PrimaryAction submit label={submitLabel} disabled={saving || p.submitDisabled} />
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
          total={itemizedTotal}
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
              active={open.more}
              onPress={() => toggle('more')}
            />
          ) : null}
        </ExtraTiles>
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
        {hasMore && open.more ? (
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
