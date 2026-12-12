import React from 'react';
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
import { formDateLabel } from '../datetime';
import {
  useTransactionFormViewModel,
  type TransactionFormOption,
  type TransactionFormScreenProps as SharedTransactionFormScreenProps,
  type TransactionFormType,
} from '../useTransactionFormViewModel';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice } from './ReceiptScan';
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
  TypeSegment,
} from './QuickForm';

export type { TransactionFormOption, TransactionFormType };
export type TransactionFormScreenProps = SharedTransactionFormScreenProps<() => void>;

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
    accounts,
    categories,
    accountId,
    categoryId,
    destinationId,
    loading = false,
    error,
    dataError,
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
    onAddAccount,
    onManageCategories,
    onSplitExpense,
    submitDisabled = false,
  } = props;
  const { tokens } = useTheme();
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
  } = useTransactionFormViewModel(props);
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

  const icon = (Icon: React.ComponentType<{ size?: number; color?: string }>, active = false) => (
    <Icon size={18} color={active ? tokens.primary : tokens.foregroundMuted} />
  );
  const footer = (
    <View style={{ gap: 8 }}>
      {dataError ? <InlineError text={dataError} /> : null}
      {error ? <InlineError text={error} /> : null}
      <PrimaryAction label={submitLabel} disabled={saving || submitDisabled} onPress={onSubmit} />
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
          total={itemizedTotal}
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
              active={open.more}
              onPress={() => toggle('more')}
            />
          ) : null}
        </ExtraTiles>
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
