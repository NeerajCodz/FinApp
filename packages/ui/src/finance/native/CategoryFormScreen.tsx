import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight } from '@finapp/ui/icons/native';
import { Button, IconButton, Input, Text, Typography, useTheme } from '@finapp/ui/native';
import { CategoryEmojiPicker } from './CategoryEmojiPicker';
import { EntityColorPicker } from './EntityColorPicker';
import { CategoryIcon } from './CategoryIcon';
import { TransactionRow } from './TransactionRow';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { Meter } from '../../charts/native';
import { withAlpha } from '../../tokens';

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

export type CategoryFormScreenProps = {
  mode: 'create' | 'edit';
  name: string;
  icon?: string;
  kind: 'expense' | 'income';
  color?: string;
  pending?: boolean;
  error?: string | null;
  onNameChange: (value: string) => void;
  onIconChange: (value?: string) => void;
  onKindChange: (value: 'expense' | 'income') => void;
  onColorChange: (value?: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  currency?: string;
  limitValue?: string;
  onLimitChange?: (value: string) => void;
  notes?: string;
  onNotesChange?: (value: string) => void;
  /** Spending alert level for the monthly limit, in percent (default 80). */
  alertValue?: string;
  onAlertChange?: (value: string) => void;
  limitAlertPercent?: number;
  isDefault?: boolean;
  onDefaultChange?: (value: boolean) => void;
  spentMinor?: bigint;
  monthlyLimitMinor?: bigint;
  activity?: readonly EntityActivity[];
  onOpenTransaction?: (id: string) => void;
  onViewTransactions?: () => void;
  onOpenAnalytics?: () => void;
};
export function CategoryFormScreen({
  mode,
  name,
  icon,
  kind,
  color,
  pending = false,
  error,
  onNameChange,
  onIconChange,
  onKindChange,
  onColorChange,
  onSubmit,
  onBack,
  currency = 'INR',
  limitValue = '',
  onLimitChange,
  notes = '',
  onNotesChange,
  alertValue = '',
  onAlertChange,
  limitAlertPercent,
  isDefault = false,
  onDefaultChange,
  spentMinor = 0n,
  monthlyLimitMinor,
  activity = [],
  onOpenTransaction,
  onViewTransactions,
  onOpenAnalytics,
}: CategoryFormScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const edit = mode === 'edit';
  const used =
    monthlyLimitMinor && monthlyLimitMinor > 0n
      ? Number((spentMinor * 100n) / monthlyLimitMinor)
      : 0;
  const section = [styles.section, { borderTopColor: tokens.borderSubtle }];
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: tokens.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.page,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View style={styles.header}>
          <IconButton label="Back to categories" variant="ghost" onPress={onBack}>
            <ArrowLeft size={20} color={tokens.foreground} />
          </IconButton>
          <View style={styles.identity}>
            <Typography variant="title" accessibilityRole="header">
              {edit ? 'Edit category' : 'New category'}
            </Typography>
          </View>
          {edit ? <CategoryIcon label={name} icon={icon} /> : null}
        </View>
        <View style={styles.fields}>
          <View style={styles.field}>
            <Typography variant="label">Name</Typography>
            <Input
              accessibilityLabel="Category name"
              value={name}
              onChangeText={onNameChange}
              placeholder="Category name"
              maxLength={80}
              style={styles.input}
            />
          </View>
          <View style={styles.field}>
            <Typography variant="label">Type</Typography>
            <View style={styles.typeRow} accessibilityRole="radiogroup" accessibilityLabel="Type">
              {(['expense', 'income'] as const).map((type) => {
                const selected = kind === type;
                const expense = type === 'expense';
                const tone = expense ? tokens.expense : tokens.income;
                const Icon = expense ? ArrowDownRight : ArrowUpRight;

                return (
                  <Pressable
                    key={type}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => onKindChange(type)}
                    style={({ pressed }) => [
                      styles.typeOption,
                      {
                        borderColor: selected ? tokens.primary : tokens.borderSubtle,
                        backgroundColor: selected ? withAlpha(tokens.primary, 0.12) : tokens.input,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Icon size={16} color={tone} />
                    <Text style={styles.optionLabel}>{expense ? 'Expense' : 'Income'}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={styles.appearance}>
            <View style={styles.field}>
              <Typography variant="label">Emoji</Typography>
              <CategoryEmojiPicker value={icon} onChange={onIconChange} />
            </View>
            <View style={styles.field}>
              <Typography variant="label">Color (optional)</Typography>
              <EntityColorPicker value={color} onChange={onColorChange} />
            </View>
          </View>
        </View>
        {onLimitChange ? (
          <View style={section}>
            <Typography variant="heading" accessibilityRole="header">
              Monthly limit
            </Typography>
            <View style={styles.limitFields}>
              <View style={[styles.field, styles.amountField]}>
                <Typography variant="label">Amount · {currency}</Typography>
                <Input
                  accessibilityLabel={`Monthly limit in ${currency}`}
                  keyboardType="decimal-pad"
                  value={limitValue}
                  onChangeText={onLimitChange}
                  placeholder="Optional"
                  style={styles.input}
                />
              </View>
              {onAlertChange ? (
                <View style={[styles.field, styles.alertField]}>
                  <Typography variant="label">Alert at (%)</Typography>
                  <Input
                    accessibilityLabel="Alert when this percent of the limit is spent"
                    keyboardType="number-pad"
                    value={alertValue}
                    onChangeText={onAlertChange}
                    placeholder="80"
                    style={styles.input}
                  />
                </View>
              ) : null}
            </View>
            {onAlertChange ? (
              <Typography variant="small">
                Get notified at the alert level (80% by default) and at 100%.
              </Typography>
            ) : null}
          </View>
        ) : null}
        {onNotesChange ? (
          <View style={styles.field}>
            <Typography variant="label">Notes (optional)</Typography>
            <Input
              accessibilityLabel="Category notes"
              value={notes}
              onChangeText={onNotesChange}
              multiline
              maxLength={200}
              placeholder="Add a note…"
              style={[styles.input, styles.notes]}
            />
            {edit ? (
              <Text style={[styles.noteCount, { color: tokens.foregroundMuted }]}>
                {notes.length}/200
              </Text>
            ) : null}
          </View>
        ) : null}
        {edit && onDefaultChange ? (
          <View style={[styles.setting, { borderTopColor: tokens.borderSubtle }]}>
            <View style={styles.identity}>
              <Text style={styles.optionLabel}>Set as default category</Text>
              <Typography variant="small">Pre-selected for new {kind} transactions.</Typography>
            </View>
            <Switch
              accessibilityLabel="Set as default category"
              value={isDefault}
              onValueChange={onDefaultChange}
              trackColor={{ true: tokens.primary, false: tokens.border }}
              hitSlop={8}
            />
          </View>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
            {error}
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Button variant="outline" onPress={onBack} style={styles.button}>
            Cancel
          </Button>
          <Button
            style={[styles.button, styles.save]}
            onPress={onSubmit}
            disabled={pending || !name.trim()}
          >
            {pending ? 'Saving…' : edit ? 'Save changes' : 'Create category'}
          </Button>
        </View>
        {edit ? (
          <>
            <View style={section}>
              <View style={styles.header}>
                <Typography variant="heading" accessibilityRole="header">
                  Limit usage
                </Typography>
                <Typography variant="small">
                  {new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                </Typography>
              </View>
              {monthlyLimitMinor ? (
                <>
                  <Text style={styles.optionLabel}>
                    {used}% of {formatMinor(monthlyLimitMinor, currency)}
                  </Text>
                  <Meter
                    value={Number(spentMinor)}
                    max={Number(monthlyLimitMinor)}
                    warnAt={(limitAlertPercent ?? 80) / 100}
                    label={`Alert at ${limitAlertPercent ?? 80}%`}
                    thin
                  />
                  <View style={styles.limitFields}>
                    <View style={styles.amountField}>
                      <Typography variant="small">Spent</Typography>
                      <Text style={styles.optionLabel}>{formatMinor(spentMinor, currency)}</Text>
                    </View>
                    <View style={styles.amountField}>
                      <Typography variant="small">
                        {spentMinor > monthlyLimitMinor ? 'Over limit' : 'Remaining'}
                      </Typography>
                      <Text style={styles.optionLabel}>
                        {formatMinor(
                          spentMinor > monthlyLimitMinor
                            ? spentMinor - monthlyLimitMinor
                            : monthlyLimitMinor - spentMinor,
                          currency,
                        )}
                      </Text>
                    </View>
                  </View>
                </>
              ) : (
                <Typography variant="small">No monthly limit set.</Typography>
              )}
            </View>
            {onOpenAnalytics ? (
              <Pressable
                accessibilityRole="button"
                onPress={onOpenAnalytics}
                style={({ pressed }) => [
                  styles.ledgerAction,
                  { borderTopColor: tokens.borderSubtle, opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Text style={styles.ledgerLabel}>Category analytics</Text>
                <ArrowRight size={16} color={tokens.primary} />
              </Pressable>
            ) : null}
            <View style={section}>
              <Typography variant="heading" accessibilityRole="header">
                Recent transactions
              </Typography>
              {activity.length ? (
                activity.slice(0, 5).map((row) => (
                  <View
                    key={row.id}
                    style={[styles.transaction, { borderBottomColor: tokens.borderSubtle }]}
                  >
                    <TransactionRow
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
                  </View>
                ))
              ) : (
                <FinanceEmptyState
                  kind="activity"
                  title="No posted transactions yet."
                  description="Activity recorded for this category will appear here."
                  compact
                />
              )}
              {onViewTransactions ? (
                <Button variant="ghost" onPress={onViewTransactions} style={styles.button}>
                  View all transactions
                </Button>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 14, gap: 12 },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  identity: { flex: 1, minWidth: 0 },
  fields: { gap: 10 },
  field: { gap: 4 },
  input: { minHeight: 44, paddingHorizontal: 12 },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeOption: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 10,
  },
  optionLabel: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  appearance: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  section: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 6 },
  limitFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amountField: { flexGrow: 1, flexBasis: 132, minWidth: 0 },
  alertField: { flexGrow: 1, flexBasis: 102, minWidth: 0 },
  notes: { minHeight: 62, paddingVertical: 8, textAlignVertical: 'top' },
  noteCount: { fontSize: 12, lineHeight: 17, textAlign: 'right' },
  setting: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { height: 'auto', minHeight: 44, paddingHorizontal: 12, paddingVertical: 7 },
  save: { flexGrow: 1 },
  ledgerAction: {
    minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ledgerLabel: { flex: 1, fontWeight: '700' },
  transaction: { borderBottomWidth: StyleSheet.hairlineWidth },
});
