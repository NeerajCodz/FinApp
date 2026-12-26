import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Landmark } from '@finapp/ui/icons/native';
import { Button, Input, Label, Sheet, Text, Typography, useTheme } from '@finapp/ui/native';
import { CurrencyInput } from './CurrencyInput';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import { TransactionRow } from './TransactionRow';

import { FinanceEmptyState } from './FinanceEmptyState';
export type AccountFormValue = {
  name: string;
  type: 'cash' | 'bank' | 'card' | 'wallet' | 'loan' | 'other';
  customType: string;
  currency: string;
  openingBalance: string;
  icon?: string;
  color?: string;
  isIncludedInTotal: boolean;
  notes?: string;
  provider?: string;
  accountNumber?: string;
  openedAt?: number;
  includeInAnalytics?: boolean;
};
type EntityActivity = {
  id: string;
  title: string;
  merchant?: string;
  category?: string;
  categoryIcon?: string;
  account?: string;
  date: string;
  amountMinor: bigint;
  currency: string;
  type: string;
};
const accountTypes = [
  ['Bank account', 'bank', 'Checking or savings accounts from banks and financial institutions.'],
  ['Cash', 'cash', 'Physical cash you keep with you.'],
  ['Credit card', 'card', 'Track payments and balances on your credit cards.'],
  ['Wallet', 'wallet', 'Digital wallets and payment accounts.'],
  ['Loan', 'loan', 'Loans you owe, such as home and personal loans.'],
  ['Custom', 'other', 'Other accounts, including investments and savings vaults.'],
] as const;
export function AccountFormScreen({
  title,
  subtitle,
  value,
  currencies,
  saving = false,
  disabled = false,
  error,
  onChange,
  onSubmit,
  onBack,
  submitLabel,
  mode = 'create',
  createdAt,
  activity = [],
  onOpenTransaction,
  onViewTransactions,
  isPrimary,
  onPrimaryChange,
}: {
  title: string;
  subtitle: string;
  value: AccountFormValue;
  currencies: readonly string[];
  saving?: boolean;
  disabled?: boolean;
  error?: string;
  onChange: (value: AccountFormValue) => void;
  onSubmit: () => void;
  onBack: () => void;
  submitLabel: string;
  mode?: 'create' | 'edit';
  createdAt?: number;
  activity?: readonly EntityActivity[];
  onOpenTransaction?: (id: string) => void;
  onViewTransactions?: () => void;
  isPrimary?: boolean;
  onPrimaryChange?: (value: boolean) => void;
}) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const edit = mode === 'edit';
  const typeLabel = accountTypes.find((type) => type[1] === value.type)?.[0];
  const [sheet, setSheet] = useState<'type' | 'currency' | null>(null);
  const [revealNumber, setRevealNumber] = useState(false);
  const [dateError, setDateError] = useState('');
  const [openedDate, setOpenedDate] = useState(
    value.openedAt ? new Date(value.openedAt).toISOString().slice(0, 10) : '',
  );
  React.useEffect(
    () => setOpenedDate(value.openedAt ? new Date(value.openedAt).toISOString().slice(0, 10) : ''),
    [value.openedAt],
  );
  const set = (patch: Partial<AccountFormValue>) => onChange({ ...value, ...patch });
  const section = {
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: tokens.borderSubtle,
  } as const;
  const field = { gap: 4 } as const;
  const tile = (
    <View
      style={{
        width: 44,
        height: 44,
        borderRadius: 8,
        backgroundColor: tokens.surfaceRaised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {value.icon ? (
        <EntityIcon value={value.icon} size={24} color={value.color ?? tokens.primary} />
      ) : (
        <Landmark size={24} color={value.color ?? tokens.primary} />
      )}
    </View>
  );
  const appearance = (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        {tile}
        <EntityIconPicker
          mode="lucide"
          value={value.icon}
          onChange={(icon) => set({ icon })}
          label={edit ? 'Change account icon' : 'Choose account icon'}
        />
      </View>
      <EntityColorPicker
        value={value.color}
        onChange={(color) => set({ color })}
        label={value.color ? 'Color (optional)' : 'Color (optional) · Default theme'}
      />
    </View>
  );
  const setting = (
    label: string,
    note: string,
    checked: boolean,
    change: (value: boolean) => void,
  ) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text>{label}</Text>
        <Typography variant="caption">{note}</Typography>
      </View>
      <Switch
        accessibilityLabel={label}
        value={checked}
        onValueChange={change}
        trackColor={{ false: tokens.border, true: tokens.primary }}
        thumbColor={tokens.foreground}
      />
    </View>
  );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: tokens.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          width: '100%',
          maxWidth: 640,
          alignSelf: 'center',
          paddingHorizontal: 16,
          paddingTop: insets.top,
          paddingBottom: insets.bottom + 16,
          gap: 12,
        }}
      >
        <Button variant="ghost" onPress={onBack} style={{ alignSelf: 'flex-start', minHeight: 48 }}>
          <ArrowLeft size={18} color={tokens.foreground} /> Accounts
        </Button>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {edit && tile}
          <View style={{ flex: 1, gap: 4 }}>
            <Typography variant="title" accessibilityRole="header" style={{ fontSize: 25 }}>
              {title}
            </Typography>
            <Typography variant="small">{subtitle}</Typography>
          </View>
        </View>
        <View style={section}>
          <View style={field}>
            <Label>Account name</Label>
            <Input
              accessibilityLabel="Account name"
              value={value.name}
              onChangeText={(name) => set({ name })}
              placeholder="e.g. HDFC Bank, Cash, PayPal"
              maxLength={80}
            />
          </View>
          <View style={field}>
            <Label>Account type</Label>
            <Button
              accessibilityLabel={`Account type: ${typeLabel ?? ''}`}
              variant="outline"
              onPress={() => setSheet('type')}
              style={{ justifyContent: 'space-between', minHeight: 48 }}
            >
              {typeLabel} ▾
            </Button>
          </View>
          {value.type === 'other' && (
            <View style={field}>
              <Label>Custom type</Label>
              <Input
                accessibilityLabel="Custom type"
                value={value.customType}
                onChangeText={(customType) => set({ customType })}
                maxLength={40}
              />
            </View>
          )}
          {!edit && (
            <View style={field}>
              <Label>Currency</Label>
              <Button
                variant="outline"
                onPress={() => setSheet('currency')}
                style={{ minHeight: 48 }}
              >
                {value.currency || 'Choose currency'} ▾
              </Button>
            </View>
          )}
          {!!edit && (
            <>
              <View style={field}>
                <Label>Account number (optional)</Label>
                <Input
                  accessibilityLabel="Account number"
                  secureTextEntry={!revealNumber}
                  value={value.accountNumber ?? ''}
                  onChangeText={(accountNumber) => set({ accountNumber })}
                  maxLength={80}
                />
                <Button
                  variant="ghost"
                  onPress={() => setRevealNumber(!revealNumber)}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {revealNumber ? 'Hide number' : 'Reveal / edit number'}
                </Button>
              </View>
              <View style={field}>
                <Label>Bank / Provider</Label>
                <Input
                  accessibilityLabel="Bank or provider"
                  value={value.provider ?? ''}
                  onChangeText={(provider) => set({ provider })}
                  maxLength={80}
                />
              </View>
            </>
          )}
          {!!value.currency && (
            <View style={field}>
              <Label>Opening balance · {value.currency}</Label>
              <CurrencyInput
                currency={value.currency}
                value={value.openingBalance}
                onChangeText={(openingBalance) => set({ openingBalance })}
              />
            </View>
          )}
          {!edit &&
            setting(
              'Include in total',
              'Include this account in your total balance.',
              value.isIncludedInTotal,
              (isIncludedInTotal) => set({ isIncludedInTotal }),
            )}
          <View style={field}>
            <Label>Notes (optional)</Label>
            <Input
              accessibilityLabel="Account notes"
              value={value.notes ?? ''}
              onChangeText={(notes) => set({ notes })}
              placeholder="Add any additional information."
              multiline
              maxLength={200}
              style={{ minHeight: 64, textAlignVertical: 'top' }}
            />
          </View>
        </View>
        <View style={section}>
          <Typography variant="heading" accessibilityRole="header">
            Appearance
          </Typography>
          {appearance}
        </View>
        {edit && (
          <>
            <View style={section}>
              <Typography variant="heading" accessibilityRole="header">
                Settings
              </Typography>
              {setting(
                'Include in analytics',
                'Show this account in charts and insights.',
                value.includeInAnalytics !== false,
                (includeInAnalytics) => set({ includeInAnalytics }),
              )}
              {setting(
                'Include in total',
                'Include this account in your net worth.',
                value.isIncludedInTotal,
                (isIncludedInTotal) => set({ isIncludedInTotal }),
              )}
              {onPrimaryChange &&
                setting(
                  'Set as primary account',
                  'Use as the default for new transactions.',
                  isPrimary === true,
                  onPrimaryChange,
                )}
            </View>
            <View style={section}>
              <Typography variant="heading" accessibilityRole="header">
                Account details
              </Typography>
              <View style={field}>
                <Label>Opened on (YYYY-MM-DD)</Label>
                <Input
                  accessibilityLabel="Account opening date"
                  value={openedDate}
                  placeholder="YYYY-MM-DD"
                  onChangeText={(text) => {
                    setOpenedDate(text);
                    const date = Date.parse(`${text}T00:00:00Z`);
                    const valid =
                      /^\d{4}-\d{2}-\d{2}$/.test(text) &&
                      Number.isFinite(date) &&
                      new Date(date).toISOString().slice(0, 10) === text;
                    setDateError(text && !valid ? 'Enter a valid date as YYYY-MM-DD.' : '');
                    if (!text || valid) set({ openedAt: text ? date : undefined });
                  }}
                />
                {!!dateError && <Text style={{ color: tokens.destructive }}>{dateError}</Text>}
              </View>
              <Typography variant="caption">
                Added {createdAt ? new Date(createdAt).toLocaleDateString() : 'date unavailable'}
              </Typography>
              <Label>Currency</Label>
              <Button
                variant="outline"
                onPress={() => setSheet('currency')}
                style={{ minHeight: 48 }}
              >
                {value.currency} ▾
              </Button>
            </View>
          </>
        )}
        {!!error && (
          <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
            {error}
          </Typography>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button variant="outline" onPress={onBack} style={{ minHeight: 48 }}>
            Cancel
          </Button>
          <Button
            style={{ flexGrow: 1, minHeight: 48 }}
            disabled={
              disabled ||
              saving ||
              !!dateError ||
              !value.name.trim() ||
              !value.currency ||
              (value.type === 'other' && !value.customType.trim())
            }
            onPress={onSubmit}
          >
            {saving ? 'Saving…' : submitLabel}
          </Button>
        </View>
        {edit && (
          <View style={section}>
            <Typography variant="heading" accessibilityRole="header">
              Recent transactions
            </Typography>
            {activity.length ? (
              activity
                .slice(0, 5)
                .map((row) => (
                  <TransactionRow
                    key={row.id}
                    title={row.title}
                    category={row.category}
                    categoryIcon={row.categoryIcon}
                    account={row.account}
                    date={row.date}
                    amountMinor={row.amountMinor}
                    currency={row.currency}
                    type={row.type as 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment'}
                    onPress={onOpenTransaction ? () => onOpenTransaction(row.id) : undefined}
                  />
                ))
            ) : (
              <FinanceEmptyState
                kind="activity"
                title="No posted transactions yet."
                description="Activity recorded for this account will appear here."
                compact
              />
            )}
            {!!onViewTransactions && (
              <Button variant="outline" onPress={onViewTransactions}>
                View all transactions
              </Button>
            )}
          </View>
        )}
        <Sheet
          visible={sheet !== null}
          title={sheet === 'type' ? 'Account type' : 'Currency'}
          onClose={() => setSheet(null)}
        >
          <ScrollView>
            {(sheet === 'type'
              ? accountTypes
              : currencies.map((code): [string, string, undefined] => [code, code, undefined])
            ).map(([label, option, description]) => (
              <Button
                key={option}
                accessibilityLabel={label}
                accessibilityHint={description}
                variant="ghost"
                style={{ minHeight: 48 }}
                onPress={() => {
                  set(
                    sheet === 'type'
                      ? {
                          type: option as AccountFormValue['type'],
                          customType: option === 'other' ? value.customType : '',
                        }
                      : { currency: option },
                  );
                  setSheet(null);
                }}
              >
                {label}
              </Button>
            ))}
          </ScrollView>
        </Sheet>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
