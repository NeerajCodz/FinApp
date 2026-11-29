import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  UsersThree,
  Wallet,
} from '@finapp/ui/icons/native';
import { Tag } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  Input,
  Separator,
  Sheet,
  Switch,
  Text,
  Textarea,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';
import { withAlpha } from '../../tokens';
import { CategoryIcon } from './CategoryIcon';
import { CurrencyInput } from './CurrencyInput';
import { DateTimePicker } from './DateTimePicker';
import { TransactionCards, type TransactionTableItem } from './TransactionsScreen';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice, ReviewMark, type ReceiptReview } from './ReceiptScan';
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
  onSplitExpense?: () => void;
  status?: string;
  referenceId?: string;
  similarTransactions?: readonly TransactionTableItem[];
  onOpenTransaction?: (id: string) => void;
  /** Line items (`null`: not itemized). The amount is their sum while itemized. */
  items?: readonly LineItemDraft[] | null;
  /** Enables the "Itemize" section. */
  onItemsChange?: (items: LineItemDraft[] | null) => void;
  /** "Scan receipt" entry (create mode, not transfers). */
  receiptScan?: React.ReactNode;
  /** What a receipt scan was unsure about; highlights those fields. */
  review?: ReceiptReview | null;
  onDismissReview?: () => void;
};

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
  const insets = useSafeAreaInsets();
  const [picker, setPicker] = useState<'account' | 'category' | 'destination' | 'date' | null>(
    null,
  );
  const account = accounts.find((item) => item.id === accountId);
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(props.review?.fields.includes(field));
  const category = categories.find((item) => item.id === categoryId);
  const options =
    picker === 'category'
      ? categories
      : accounts.filter(
          (item) =>
            picker !== 'destination' ||
            (item.id !== accountId && item.currency === account?.currency),
        );
  const selectedId =
    picker === 'category' ? categoryId : picker === 'destination' ? destinationId : accountId;
  const panel = {
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    borderRadius: 12,
    backgroundColor: tokens.surfaceRaised,
  } as const;
  const shell = (children: React.ReactNode) => (
    <View
      style={{
        flex: 1,
        backgroundColor: tokens.background,
        padding: 20,
        paddingTop: insets.top + 20,
      }}
    >
      {children}
    </View>
  );
  if (!signedIn) return shell(<Text>Sign in to manage your personal transactions.</Text>);
  if (unavailableMessage)
    return shell(
      <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
        {unavailableMessage}
      </Text>,
    );
  if (loading) return shell(<Text>Loading transaction options…</Text>);
  const itemCurrency = account?.currency ?? currency;
  const destination = accounts.find((item) => item.id === destinationId);
  const destinations = accounts.filter(
    (item) => item.id !== accountId && item.currency === account?.currency,
  );
  const required = ['Title', 'Amount', 'Category', 'Account', 'Date', 'From account', 'To account'];
  const field = (label: string, control: React.ReactNode, show = false, help?: React.ReactNode) => (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ fontFamily: 'Manrope_500Medium', fontSize: 14, lineHeight: 20 }}>
          {label}
          {required.includes(label) ? <Text style={{ color: tokens.expense }}> *</Text> : null}
        </Text>
        <ReviewMark show={show} />
      </View>
      {control}
      {help}
    </View>
  );
  const selectBox = (
    label: string,
    value: string | undefined,
    placeholder: string,
    onPress: () => void,
    trailing?: React.ReactNode,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? placeholder}`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 14,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: pressed ? tokens.primary : tokens.borderSubtle,
        backgroundColor: tokens.surfaceSubtle,
      })}
    >
      <Text
        numberOfLines={1}
        style={{ flex: 1, color: value ? tokens.foreground : tokens.foregroundMuted }}
      >
        {value ?? placeholder}
      </Text>
      {trailing ?? <Text style={{ color: tokens.foregroundMuted, fontSize: 10 }}>▼</Text>}
    </Pressable>
  );
  const linkHelp = (text: string, action: string, onPress?: () => void) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>{text}</Text>
      {onPress ? (
        <Pressable accessibilityRole="link" onPress={onPress} hitSlop={6}>
          <Text
            style={{
              color: tokens.primary,
              fontSize: 13,
              lineHeight: 18,
              textDecorationLine: 'underline',
            }}
          >
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
  const optionCard = (
    key: string,
    Icon: React.ComponentType<{ size?: number; color?: string }>,
    heading: string,
    caption: string,
    onPress: (() => void) | undefined,
    checked?: boolean,
    disabled = false,
  ) => (
    <Pressable
      key={key}
      accessibilityRole={checked === undefined ? 'button' : 'checkbox'}
      accessibilityState={checked === undefined ? { disabled } : { checked, disabled }}
      accessibilityLabel={`${heading}. ${caption}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        padding: 14,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: pressed ? tokens.primary : tokens.borderSubtle,
        backgroundColor: tokens.surfaceSubtle,
        opacity: disabled ? 0.55 : 1,
      })}
    >
      <Icon size={23} color={tokens.foreground} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ fontSize: 13, lineHeight: 18 }}>{heading}</Text>
        <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
          {caption}
        </Text>
      </View>
      {checked !== undefined && (
        <View
          style={{
            width: 18,
            height: 18,
            borderRadius: 4,
            borderWidth: 1,
            alignItems: 'center',
            justifyContent: 'center',
            borderColor: checked ? tokens.primary : tokens.border,
            backgroundColor: checked ? tokens.primary : 'transparent',
          }}
        >
          {checked ? <Check size={13} color={tokens.primaryForeground} /> : null}
        </View>
      )}
    </Pressable>
  );
  const typeIcons = { expense: ArrowDownRight, income: ArrowUpRight, transfer: ArrowLeftRight };
  const dateLabel = new Date(occurredAt).toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  } as Intl.DateTimeFormatOptions);
  const readOnlyBox = (value: string) => (
    <View
      style={{
        ...panel,
        minHeight: 48,
        justifyContent: 'center',
        paddingHorizontal: 14,
        borderRadius: 8,
        backgroundColor: tokens.surfaceSubtle,
      }}
    >
      <Text selectable numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
  const sectionTitle = (text: string) => (
    <Text
      accessibilityRole="header"
      style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 22, lineHeight: 28 }}
    >
      {text}
    </Text>
  );
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: tokens.background }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 32,
          gap: 16,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to transactions"
          onPress={onBack}
          hitSlop={8}
          style={{
            alignSelf: 'flex-start',
            minHeight: 36,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <ArrowLeft size={17} color={tokens.foregroundMuted} />
          <Text style={{ color: tokens.foregroundMuted }}>
            {mode === 'create' ? 'Back to transactions' : 'Transactions / Edit transaction'}
          </Text>
        </Pressable>
        <View style={{ gap: 5 }}>
          <Text
            accessibilityRole="header"
            style={{
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 32,
              lineHeight: 38,
              letterSpacing: -1,
            }}
          >
            {mode === 'create' ? 'New transaction' : 'Edit transaction'}
          </Text>
          <Text style={{ color: tokens.foregroundMuted, fontSize: 16, lineHeight: 22 }}>
            {mode === 'create'
              ? 'Add a new income or expense to keep your finances up to date.'
              : 'Update the details of this transaction.'}
          </Text>
        </View>
        <View style={{ ...panel, gap: 16, padding: 16 }}>
          {mode === 'create' && type !== 'transfer' ? props.receiptScan : null}
          {props.review ? (
            <ReceiptReviewNotice review={props.review} onDismiss={props.onDismissReview} />
          ) : null}
          {field(
            'Transaction type',
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(['expense', 'income', 'transfer'] as const).map((value) => {
                const Icon = typeIcons[value];
                const selected = type === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => onTypeChange(value)}
                    style={{
                      minHeight: 44,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingHorizontal: 18,
                      paddingVertical: 10,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: selected ? tokens.primary : tokens.borderSubtle,
                      backgroundColor: selected
                        ? withAlpha(tokens.primary, 0.1)
                        : tokens.surfaceSubtle,
                    }}
                  >
                    <Icon size={19} color={tokens.foreground} />
                    <Text style={{ fontSize: 15 }}>{value[0]!.toUpperCase() + value.slice(1)}</Text>
                  </Pressable>
                );
              })}
            </View>,
          )}
          {type !== 'transfer' &&
            field(
              'Title',
              <Input
                accessibilityLabel="Transaction title"
                placeholder="e.g. Grocery shopping, Salary, Rent…"
                value={title}
                onChangeText={onTitleChange}
                maxLength={120}
                style={{ minHeight: 48, borderRadius: 8 }}
              />,
              flagged('merchant'),
            )}
          {field(
            'Amount',
            props.items ? (
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Text
                  accessibilityLabel={`Amount ${formatLineAmount(
                    computeLineItems(props.items, itemCurrency).totalMinor,
                    itemCurrency,
                  )}, the sum of the items`}
                  style={{
                    fontFamily: 'SpaceGrotesk_600SemiBold',
                    fontSize: 36,
                    lineHeight: 40,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {formatLineAmount(
                    computeLineItems(props.items, itemCurrency).totalMinor,
                    itemCurrency,
                  )}
                </Text>
                <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
                  Sum of the items below
                </Text>
              </View>
            ) : (
              <CurrencyInput currency={itemCurrency} value={amount} onChangeText={onAmountChange} />
            ),
            flagged('amount') || flagged('currency'),
          )}
          {!!props.onItemsChange && type !== 'transfer' && (
            <Switch
              label="Itemize (starters, drinks, tax…)"
              value={Boolean(props.items)}
              onValueChange={(on) => {
                if (on) props.onItemsChange!(startItemizing(amount, title));
                else {
                  const total = computeLineItems(props.items ?? [], itemCurrency).totalMinor;
                  if (total > 0n) onAmountChange(lineItemsTotalInput(total, itemCurrency));
                  props.onItemsChange!(null);
                }
              }}
            />
          )}
          {!!props.items && !!props.onItemsChange && type !== 'transfer' && (
            <LineItemsEditor
              rows={props.items}
              currency={itemCurrency}
              disabled={saving}
              reviewIds={props.review?.itemIds}
              onChange={props.onItemsChange}
            />
          )}
          {type !== 'transfer' &&
            field(
              'Category',
              selectBox(
                'Category',
                category
                  ? `${category.icon ? `${category.icon} ` : ''}${category.name}`
                  : undefined,
                'Choose category',
                () => setPicker('category'),
              ),
            )}
          {field(
            type === 'transfer' ? 'From account' : 'Account',
            selectBox(
              'Account',
              account
                ? `${account.name}${account.currency ? ` · ${account.currency}` : ''}`
                : undefined,
              'Choose account',
              () => setPicker('account'),
            ),
          )}
          {type === 'transfer' &&
            field(
              'To account',
              selectBox(
                'Destination account',
                destination
                  ? `${destination.name}${destination.currency ? ` · ${destination.currency}` : ''}`
                  : undefined,
                'Choose destination account',
                () => setPicker('destination'),
              ),
              false,
              account && destinations.length === 0
                ? linkHelp(
                    'No other accounts use this currency yet.',
                    'Add an account',
                    onAddAccount,
                  )
                : null,
            )}
          {field(
            'Date',
            <View style={{ gap: 10 }}>
              {selectBox(
                'Date',
                dateLabel,
                'Choose date',
                () => setPicker('date'),
                <CalendarDays size={17} color={tokens.foreground} />,
              )}
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel="Include time"
                accessibilityState={{ checked: hasTime }}
                onPress={() => onHasTimeChange(!hasTime)}
                hitSlop={6}
                style={{
                  alignSelf: 'flex-start',
                  minHeight: 32,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <View
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 3,
                    borderWidth: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderColor: hasTime ? tokens.primary : tokens.border,
                    backgroundColor: hasTime ? tokens.primary : 'transparent',
                  }}
                >
                  {hasTime ? <Check size={11} color={tokens.primaryForeground} /> : null}
                </View>
                <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>Include time</Text>
              </Pressable>
            </View>,
            flagged('occurredAt'),
          )}
          {field(
            'Merchant / Payee',
            <Input
              accessibilityLabel="Merchant or payee"
              placeholder="e.g. Zomato, Amazon, Electricity Board…"
              value={merchant}
              onChangeText={onMerchantChange}
              maxLength={120}
              style={{ minHeight: 48, borderRadius: 8 }}
            />,
            flagged('merchant'),
          )}
          {field(
            'Notes',
            <Textarea
              accessibilityLabel="Transaction note"
              placeholder="Add a note (optional)…"
              value={note}
              onChangeText={onNoteChange}
              maxLength={500}
              style={{ borderRadius: 8 }}
            />,
          )}
          {mode === 'edit' && field('Status', readOnlyBox(props.status ?? 'Saved'))}
          {mode === 'edit' &&
            !!props.referenceId &&
            field('Transaction ID / Reference', readOnlyBox(props.referenceId))}
          {mode === 'create' && (onToggleDefault || (type === 'expense' && onSplitExpense)) ? (
            <View
              style={{
                gap: 10,
                paddingTop: 18,
                borderTopWidth: 1,
                borderTopColor: tokens.borderSubtle,
              }}
            >
              {onToggleDefault &&
                optionCard(
                  'account',
                  Wallet,
                  'Default account',
                  'Use this account for new transactions',
                  () => onToggleDefault('account'),
                  isDefaultAccount,
                  savingDefault || !account,
                )}
              {onToggleDefault &&
                type !== 'transfer' &&
                optionCard(
                  'category',
                  Tag,
                  'Default category',
                  'Use this category next time',
                  () => onToggleDefault('category'),
                  isDefaultCategory,
                  savingDefault || !category,
                )}
              {type === 'expense' &&
                onSplitExpense &&
                optionCard(
                  'split',
                  UsersThree,
                  'Split this transaction',
                  'Share this expense across multiple people',
                  onSplitExpense,
                )}
            </View>
          ) : null}
          {!accounts.length && linkHelp('No available accounts.', 'Add an account', onAddAccount)}
          {type !== 'transfer' &&
            !categories.length &&
            linkHelp('No available categories.', 'Create a category', onManageCategories)}
          {dataError ? (
            <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
              {dataError}
            </Text>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
              {error}
            </Text>
          ) : null}
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'flex-end',
              gap: 12,
              paddingTop: 18,
              borderTopWidth: 1,
              borderTopColor: tokens.borderSubtle,
            }}
          >
            <Button variant="outline" onPress={onBack}>
              Cancel
            </Button>
            <Button disabled={saving || submitDisabled} onPress={onSubmit}>
              {saving ? 'Saving…' : mode === 'create' ? 'Add transaction' : 'Save changes'}
            </Button>
          </View>
        </View>
        {mode === 'edit' && (
          <View style={{ gap: 16 }}>
            <View style={{ ...panel, padding: 16 }}>
              {sectionTitle('Transaction impact')}
              <Text style={{ color: tokens.foregroundMuted, fontSize: 15, marginTop: 5 }}>
                How this change affects your finances.
              </Text>
              <View style={{ marginTop: 14 }}>
                {[
                  ['Amount', `${amount || '0'} ${itemCurrency}`],
                  [
                    'Category',
                    type === 'transfer' ? 'Transfer' : (category?.name ?? 'Uncategorized'),
                  ],
                  ['Account', account?.name ?? 'Unassigned'],
                  ['Date', new Date(occurredAt).toLocaleDateString()],
                  ['Status', props.status ?? 'Saved'],
                ].map(([label, value]) => (
                  <View
                    key={label}
                    style={{
                      flexDirection: 'row',
                      gap: 12,
                      paddingVertical: 12,
                      borderBottomWidth: 1,
                      borderBottomColor: tokens.borderSubtle,
                    }}
                  >
                    <Text style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 14 }}>
                      {label}
                    </Text>
                    <Text style={{ flex: 1.7, fontSize: 14 }}>{value}</Text>
                  </View>
                ))}
              </View>
              <Text style={{ color: tokens.foregroundMuted, fontSize: 13, marginTop: 12 }}>
                Saving updates this transaction in your account
                {type !== 'transfer' ? ' and category totals' : ''}.
              </Text>
            </View>
            <View style={{ ...panel, padding: 16 }}>
              {sectionTitle('Recent similar transactions')}
              <Text
                style={{
                  color: tokens.foregroundMuted,
                  fontSize: 15,
                  marginTop: 5,
                  marginBottom: 8,
                }}
              >
                Other transactions in this category or at this merchant.
              </Text>
              <TransactionCards
                items={props.similarTransactions ?? []}
                onSelect={props.onOpenTransaction}
              />
            </View>
          </View>
        )}
      </ScrollView>
      <Sheet
        visible={picker !== null}
        title={picker === 'date' ? 'Choose date' : `Choose ${picker ?? ''}`}
        onClose={() => setPicker(null)}
      >
        {picker === 'date' ? (
          <DateTimePicker value={occurredAt} showTime={hasTime} onChange={onDateChange} />
        ) : options.length ? (
          <ScrollView style={{ maxHeight: 360 }}>
            {options.map((item) => (
              <React.Fragment key={item.id}>
                <SettingsRow
                  label={item.name}
                  leadingIcon={
                    picker === 'category' ? (
                      <CategoryIcon label={item.name} icon={item.icon} />
                    ) : undefined
                  }
                  value={item.id === selectedId ? 'Selected' : item.currency}
                  onPress={() => {
                    if (picker === 'category') onCategoryChange(item.id);
                    else if (picker === 'destination') onDestinationChange(item.id);
                    else onAccountChange(item.id);
                    setPicker(null);
                  }}
                />
                <Separator />
              </React.Fragment>
            ))}
          </ScrollView>
        ) : (
          <View style={{ gap: 12, padding: 16 }}>
            <Typography variant="body">
              {picker === 'category'
                ? 'No categories yet.'
                : picker === 'destination'
                  ? 'No other accounts use this currency yet.'
                  : 'No accounts yet.'}
            </Typography>
            {picker === 'category' && onManageCategories ? (
              <Button
                variant="outline"
                onPress={() => {
                  setPicker(null);
                  onManageCategories();
                }}
              >
                Create a category
              </Button>
            ) : null}
            {picker !== 'category' && onAddAccount ? (
              <Button
                variant="outline"
                onPress={() => {
                  setPicker(null);
                  onAddAccount();
                }}
              >
                Add an account
              </Button>
            ) : null}
          </View>
        )}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

import { SettingsRow } from './ScreenPrimitives';
