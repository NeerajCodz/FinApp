import React from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { ArrowLeft, CalendarDays, Wallet } from '@finapp/ui/icons/native';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Plus, Repeat2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Input, NativeSelect, Pressable, Typography, useTheme } from '@finapp/ui/native';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { nextOccurrence, type Recurrence } from '@convex/recurring/domain';

export type RecurringRuleView = {
  id: string;
  name?: string;
  frequency?: string;
  interval?: number;
  nextOccurrence?: number;
  enabled?: boolean;
  autoCreate?: boolean;
  createdAt?: number;
  archivedAt?: number;
  template?: {
    type?: string;
    amountMinor?: bigint | number | string;
    currency?: string;
    accountId?: string;
    categoryId?: string;
    note?: string;
  };
};
export type RecurringAccountView = {
  id: string;
  name?: string;
  currency?: string;
  archivedAt?: number;
  cloudId?: string;
};
export type RecurringCategoryView = {
  id: string;
  name?: string;
  icon?: string;
  kind?: 'expense' | 'income';
  archivedAt?: number;
  cloudId?: string;
};
export type RecurringLinkedTransactionView = {
  id: string;
  title?: string;
  type?: string;
  amountMinor?: bigint | number | string;
  currency?: string;
  occurredAt?: number;
  status?: string;
  accountName?: string;
  categoryName?: string;
};
export type RecurringCreateValues = {
  name: string;
  type: 'expense' | 'income';
  amount: string;
  accountId: string;
  categoryId?: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  nextOccurrence: number;
  note?: string;
};
export type RecurringUpdateValues = {
  name: string;
  type: 'expense' | 'income';
  amount: string;
  accountId: string;
  categoryId: string | null;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  nextOccurrence: number;
  note: string | null;
};
export type RecurringRecordValues = {
  amount: string;
  occurredAt: number;
  note?: string;
};
type SharedProps = { loading?: boolean; error?: string; pending?: boolean; onRetry?: () => void };
export type RecurringIndexViewProps = SharedProps & {
  rules: readonly RecurringRuleView[];
  accounts: readonly RecurringAccountView[];
  categories?: readonly RecurringCategoryView[];
  connected?: boolean;
  actionError?: string | null;
  onOpen: (id: string) => void;
  onAddAccount: () => void;
  onToggle: (rule: RecurringRuleView) => void;
  onCreate: (values: RecurringCreateValues) => Promise<boolean>;
};
export type RecurringDetailViewProps = SharedProps & {
  rule: RecurringRuleView | null;
  accounts?: readonly RecurringAccountView[];
  categories?: readonly RecurringCategoryView[];
  transactions?: readonly RecurringLinkedTransactionView[];
  accountName?: string;
  accountCurrency?: string;
  categoryName?: string;
  note?: string;
  actionError?: string | null;
  onBack: () => void;
  onToggle: (rule: RecurringRuleView) => void;
  onUpdate?: (values: RecurringUpdateValues) => Promise<boolean>;
  onRecord?: (values: RecurringRecordValues) => Promise<boolean>;
  onOpenTransaction?: (id: string) => void;
};
const frequencies = ['daily', 'weekly', 'monthly', 'yearly'] as const;
const recurringTypes = ['expense', 'income'] as const;
const dateText = (at?: number) =>
  at && Number.isFinite(at)
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(at)
    : 'Not scheduled';

function toDateInputValue(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateInputToTimestamp(value: string, ensureFuture = false): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const candidate = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  )
    return null;
  const ts = candidate.getTime();
  if (ensureFuture && ts <= Date.now()) {
    const endOfDay = new Date(year, month - 1, day, 23, 59, 59, 0).getTime();
    return endOfDay > Date.now() ? endOfDay : null;
  }
  return ts;
}

function tomorrowDateInput(): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return toDateInputValue(tomorrow.getTime());
}

function formatFrequencyInterval(frequency?: string, interval?: number): string {
  const count = Math.max(1, Number(interval ?? 1));
  const unitMap: Record<string, [string, string]> = {
    daily: ['day', 'days'],
    weekly: ['week', 'weeks'],
    monthly: ['month', 'months'],
    yearly: ['year', 'years'],
    custom: ['day', 'days'],
  };
  const unit = frequency ? unitMap[frequency] : undefined;
  if (!unit) return frequency ?? 'Not set';
  return `Every ${count} ${count === 1 ? unit[0] : unit[1]}`;
}

function resolveCategoryName(
  categories: readonly RecurringCategoryView[] | undefined,
  categoryId: string | undefined,
): string | undefined {
  if (!categoryId || !categories?.length) return undefined;
  return categories.find((c) => c.id === categoryId || c.cloudId === categoryId)?.name;
}

function minorToInputString(
  amountMinor: bigint | number | string | undefined,
  currency = 'INR',
): string {
  if (amountMinor === undefined) return '';
  try {
    const minor = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor);
    const decimals = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits;
    const scale = 10n ** BigInt(decimals ?? 2);
    const whole = minor / scale;
    const frac = minor % scale;
    if (!decimals) return whole.toString();
    return `${whole}.${frac.toString().padStart(decimals, '0')}`;
  } catch {
    return '';
  }
}

function upcoming(rule: RecurringRuleView, now: number, count: number) {
  let at = Number(rule.nextOccurrence ?? 0);
  const frequency = rule.frequency;
  if (!at || !frequency || !['daily', 'weekly', 'monthly', 'yearly', 'custom'].includes(frequency))
    return [];
  let guard = 0;
  while (at <= now && guard++ < 1024)
    at = nextOccurrence(at, frequency as Recurrence, Math.max(1, Number(rule.interval ?? 1)));
  const result: number[] = [];
  while (at > 0 && result.length < count) {
    result.push(at);
    at = nextOccurrence(at, frequency as Recurrence, Math.max(1, Number(rule.interval ?? 1)));
  }
  return result;
}
function amountText(rule: RecurringRuleView) {
  const value = rule.template?.amountMinor;
  const currency = rule.template?.currency;
  if (value === undefined || !currency) return null;
  try {
    return formatMinor(typeof value === 'bigint' ? value : BigInt(value), currency);
  } catch {
    return null;
  }
}
function txAmountText(tx: RecurringLinkedTransactionView) {
  if (tx.amountMinor === undefined || !tx.currency) return '—';
  try {
    return formatMinor(
      typeof tx.amountMinor === 'bigint' ? tx.amountMinor : BigInt(tx.amountMinor),
      tx.currency,
    );
  } catch {
    return '—';
  }
}

const layout = StyleSheet.create({
  page: { flex: 1 },
  content: { gap: 12 },
  headerCopy: { flexBasis: 164, flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { fontSize: 25, lineHeight: 30 },
  sectionTitle: { fontSize: 18, lineHeight: 24 },
  flow: { gap: 8, minWidth: 0 },
  field: { gap: 4, minWidth: 0 },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 7 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  form: { borderTopWidth: 2, gap: 10, paddingTop: 6, paddingBottom: 8 },
  formSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 2 },
  action: {
    height: 'auto',
    minHeight: 48,
    minWidth: 48,
    maxWidth: '100%',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actionContent: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, gap: 6 },
  actionLabel: { flexShrink: 1, textAlign: 'center', fontFamily: 'SpaceGrotesk_600SemiBold' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  detailAction: { flexBasis: 128, flexGrow: 1 },
  primaryAction: { flexBasis: '100%', flexGrow: 1 },
  input: { minHeight: 48, borderRadius: 10, paddingHorizontal: 10 },
  amountField: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amountInput: { flex: 1, minWidth: 0 },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: StyleSheet.hairlineWidth,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    overflow: 'hidden',
  },
  metric: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  wideMetric: { flexBasis: '100%' },
  metricLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metricValue: {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 19,
    fontVariant: ['tabular-nums'],
  },
  tile: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  heroTile: { width: 42, height: 42, borderRadius: 10 },
  openRow: { minHeight: 48, paddingVertical: 7, justifyContent: 'center' },
  ledgerRow: { borderTopWidth: StyleSheet.hairlineWidth },
  rowLine: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  moneyIdentity: { flexBasis: 134, flexGrow: 1, flexShrink: 1, minWidth: 0 },
  ruleFooter: { flexDirection: 'row', gap: 6, alignItems: 'center', paddingBottom: 4 },
  timeline: { borderStartWidth: 2, paddingStart: 8 },
  rowTitle: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 15 },
  moneyLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  money: {
    flexShrink: 1,
    maxWidth: '100%',
    marginStart: 'auto',
    textAlign: 'right',
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  toggle: { paddingHorizontal: 10 },
  detailValue: { flex: 2, minWidth: 0, textAlign: 'right' },
  back: {
    minHeight: 48,
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
});

type RecurringMetric = {
  label: string;
  value: string;
  note: string;
  icon: typeof Repeat2 | typeof CalendarDays;
  color?: string;
};

function RecurringPage({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="never"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      style={[layout.page, { backgroundColor: tokens.background }]}
      contentContainerStyle={[
        layout.content,
        {
          paddingTop: insets.top + 4,
          paddingBottom: insets.bottom + 16,
          paddingLeft: Math.max(12, insets.left),
          paddingRight: Math.max(12, insets.right),
        },
      ]}
    >
      {children}
    </ScrollView>
  );
}

function RecurringMetrics({ metrics }: { metrics: readonly RecurringMetric[] }) {
  const { tokens } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const singleColumn = width / fontScale < 245;
  return (
    <View
      style={[
        layout.metricGrid,
        { backgroundColor: tokens.borderSubtle, borderColor: tokens.borderSubtle },
      ]}
    >
      {metrics.map(({ label, value, note, icon: Icon, color }) => (
        <View
          key={label}
          style={[
            layout.metric,
            singleColumn && layout.wideMetric,
            { backgroundColor: tokens.card },
          ]}
        >
          <View style={layout.metricLabel}>
            <Icon size={14} color={tokens.primary} />
            <Typography variant="small" style={{ flex: 1, color: tokens.foregroundMuted }}>
              {label}
            </Typography>
          </View>
          <Typography style={[layout.metricValue, { color: color ?? tokens.foreground }]}>
            {value}
          </Typography>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            {note}
          </Typography>
        </View>
      ))}
    </View>
  );
}

function RecurringAction({
  label,
  accessibilityLabel = label,
  variant = 'primary',
  icon: Icon,
  disabled,
  onPress,
  style,
}: {
  label: string;
  accessibilityLabel?: string;
  variant?: 'primary' | 'outline' | 'ghost' | 'secondary';
  icon?: typeof Plus;
  disabled?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const color = disabled
    ? tokens.controlDisabledForeground
    : variant === 'primary'
      ? tokens.primaryForeground
      : variant === 'secondary'
        ? tokens.secondaryForeground
        : tokens.foreground;
  return (
    <Button
      accessibilityLabel={accessibilityLabel}
      variant={variant}
      disabled={disabled}
      onPress={onPress}
      style={[layout.action, style]}
    >
      <View style={layout.actionContent}>
        {Icon ? <Icon size={16} color={color} /> : null}
        <Typography style={[layout.actionLabel, { color }]}>{label}</Typography>
      </View>
    </Button>
  );
}

function ScheduleFieldsHeading() {
  const { tokens } = useTheme();
  return (
    <Typography
      variant="label"
      accessibilityRole="header"
      style={[layout.formSection, { borderColor: tokens.borderSubtle }]}
    >
      Schedule
    </Typography>
  );
}

function RecurringForm({
  title,
  onCancel,
  children,
}: {
  title: string;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[layout.form, { borderColor: tokens.primary }]}>
      <View style={layout.header}>
        <Typography
          variant="heading"
          accessibilityRole="header"
          style={[layout.sectionTitle, layout.headerCopy]}
        >
          {title}
        </Typography>
        <RecurringAction variant="ghost" label="Cancel" onPress={onCancel} />
      </View>
      {children}
    </View>
  );
}

function RecurringAmountField({
  currency,
  value,
  onChangeText,
}: {
  currency: string;
  value: string;
  onChangeText: (value: string) => void;
}) {
  return (
    <View style={layout.field}>
      <Typography variant="label">Amount</Typography>
      <View style={layout.amountField}>
        <Typography variant="small">{currency === 'INR' ? '₹' : currency}</Typography>
        <Input
          accessibilityLabel={`Amount in ${currency}`}
          keyboardType="decimal-pad"
          value={value}
          placeholder="0"
          onChangeText={onChangeText}
          style={[layout.input, layout.amountInput]}
        />
      </View>
    </View>
  );
}

const typeOptions = recurringTypes.map((option) => ({
  value: option,
  label: option === 'income' ? 'Income' : 'Expense',
}));
const frequencyOptions = frequencies.map((option) => ({
  value: option,
  label: option[0]!.toUpperCase() + option.slice(1),
}));
const unassignedOption = { value: '', label: 'Unassigned' };

export function RecurringIndexView({
  rules,
  accounts,
  categories,
  loading = false,
  error,
  pending = false,
  connected = true,
  actionError,
  onRetry,
  onOpen,
  onAddAccount,
  onToggle,
  onCreate,
}: RecurringIndexViewProps) {
  const { tokens } = useTheme();
  const [adding, setAdding] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState<'all' | 'expenses' | 'income' | 'active'>('all');
  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = React.useState('');
  const [accountId, setAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [frequency, setFrequency] = React.useState<(typeof frequencies)[number]>('monthly');
  const [firstDueDate, setFirstDueDate] = React.useState(tomorrowDateInput);
  const [note, setNote] = React.useState('');
  const now = Date.now();
  const visible = rules
    .filter((rule) => rule.archivedAt === undefined)
    .sort((a, b) => Number(a.nextOccurrence ?? 0) - Number(b.nextOccurrence ?? 0));
  const active = visible.filter((rule) => rule.enabled);
  const incomeCount = visible.filter((rule) => rule.template?.type === 'income').length;
  const expenseCount = visible.length - incomeCount;
  const queryKey = query.trim().toLocaleLowerCase();
  const displayed = visible.filter((rule) => {
    const categoryLabel = resolveCategoryName(categories, rule.template?.categoryId) ?? '';
    const matchesQuery = `${rule.name ?? ''} ${rule.frequency ?? ''} ${categoryLabel}`
      .toLocaleLowerCase()
      .includes(queryKey);
    const isIncome = rule.template?.type === 'income';
    return (
      matchesQuery &&
      (filter === 'all' ||
        (filter === 'expenses' && !isIncome) ||
        (filter === 'income' && isIncome) ||
        (filter === 'active' && rule.enabled))
    );
  });
  const primaryCurrency = active.find((rule) => rule.template?.currency)?.template?.currency;
  const monthExpenses = active.filter(
    (rule) => rule.template?.type !== 'income' && rule.template?.currency === primaryCurrency,
  );
  const monthlyTotal = monthExpenses.reduce((sum, rule) => {
    const amount = rule.template?.amountMinor;
    if (amount === undefined) return sum;
    try {
      const base = BigInt(amount);
      const interval = Math.max(1, Number(rule.interval ?? 1));
      switch (rule.frequency) {
        case 'daily':
          return sum + base * BigInt(Math.floor(30 / interval));
        case 'custom':
          return sum + base * BigInt(Math.floor(30 / interval));
        case 'weekly':
          return sum + base * BigInt(Math.floor(4 / interval));
        case 'yearly':
          return sum + base / BigInt(12 * interval);
        default:
          return sum + base / BigInt(interval);
      }
    } catch {
      return sum;
    }
  }, 0n);
  const incomeRules = active.filter(
    (rule) => rule.template?.type === 'income' && rule.template?.currency === primaryCurrency,
  );
  const monthlyIncome = incomeRules.reduce((sum, rule) => {
    const amount = rule.template?.amountMinor;
    if (amount === undefined) return sum;
    try {
      const base = BigInt(amount);
      const interval = Math.max(1, Number(rule.interval ?? 1));
      switch (rule.frequency) {
        case 'daily':
          return sum + base * BigInt(Math.floor(30 / interval));
        case 'custom':
          return sum + base * BigInt(Math.floor(30 / interval));
        case 'weekly':
          return sum + base * BigInt(Math.floor(4 / interval));
        case 'yearly':
          return sum + base / BigInt(12 * interval);
        default:
          return sum + base / BigInt(interval);
      }
    } catch {
      return sum;
    }
  }, 0n);
  const upcomingCount = active
    .flatMap((rule) => upcoming(rule, now, 1))
    .filter((at) => at <= now + 7 * 86_400_000).length;
  const usableAccounts = accounts.filter((account) => account.archivedAt === undefined);
  const selectedAccount =
    usableAccounts.find((account) => account.id === accountId) ?? usableAccounts[0];
  const availableCategories = (categories ?? []).filter(
    (c) => c.archivedAt === undefined && (!c.kind || c.kind === type),
  );
  const parsedFirstDue = parseDateInputToTimestamp(firstDueDate, true);
  const schedulePreview = parsedFirstDue
    ? `First reminder on ${dateText(parsedFirstDue)} · Repeats ${frequency} · Reminder only — does not record transactions automatically.`
    : 'Enter a future first due date (YYYY-MM-DD). Reminders do not record transactions automatically.';

  function handleTypeChange(nextType: 'expense' | 'income') {
    setType(nextType);
    if (categoryId) {
      const stillValid = (categories ?? []).some(
        (c) =>
          (c.id === categoryId || c.cloudId === categoryId) &&
          c.archivedAt === undefined &&
          (!c.kind || c.kind === nextType),
      );
      if (!stillValid) setCategoryId('');
    }
  }

  async function submit() {
    if (!name.trim() || !amount.trim() || !selectedAccount || !parsedFirstDue) return;
    const saved = await onCreate({
      name: name.trim(),
      type,
      amount: amount.trim(),
      accountId: selectedAccount.id,
      categoryId: categoryId || undefined,
      frequency,
      nextOccurrence: parsedFirstDue,
      note: note.trim() || undefined,
    });
    if (!saved) return;
    setName('');
    setType('expense');
    setAmount('');
    setCategoryId('');
    setNote('');
    setFirstDueDate(tomorrowDateInput());
    setAdding(false);
  }
  const money = (value: bigint) => {
    if (!primaryCurrency) return '—';
    try {
      return formatMinor(value, primaryCurrency);
    } catch {
      return '—';
    }
  };
  const metrics: RecurringMetric[] = [
    {
      label: 'Total recurring',
      value: String(visible.length),
      note: `${expenseCount} expenses · ${incomeCount} income`,
      icon: Repeat2,
      color: tokens.foreground,
    },
    {
      label: 'Monthly expenses',
      value: money(monthlyTotal),
      note: primaryCurrency ? `${primaryCurrency} · Monthly estimate` : 'Monthly estimate',
      icon: ArrowDownRight,
      color: tokens.expense,
    },
    {
      label: 'Monthly income',
      value: money(monthlyIncome),
      note: primaryCurrency ? `${primaryCurrency} · Monthly estimate` : 'Monthly estimate',
      icon: ArrowUpRight,
      color: tokens.income,
    },
    {
      label: 'Upcoming this week',
      value: String(upcomingCount),
      note: 'Active reminder dates',
      icon: CalendarDays,
      color: tokens.foreground,
    },
  ];
  const filterCounts = {
    all: visible.length,
    expenses: expenseCount,
    income: incomeCount,
    active: active.length,
  };
  return (
    <RecurringPage>
      <View style={layout.header}>
        <View style={layout.headerCopy}>
          <Typography variant="title" accessibilityRole="header" style={layout.title}>
            Recurring
          </Typography>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            Subscriptions, bills and recurring income.
          </Typography>
        </View>
        {!adding && (
          <Button
            style={layout.action}
            accessibilityLabel="Add recurring reminder"
            disabled={loading || !!error || pending}
            onPress={() => setAdding(true)}
          >
            Add reminder
          </Button>
        )}
      </View>
      <View style={layout.flow}>
        {!connected && (
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            Offline: showing reminders saved on this device.
          </Typography>
        )}
        {!!actionError && (
          <Typography
            variant="small"
            style={{ color: tokens.destructive }}
            accessibilityRole="alert"
          >
            {actionError}
          </Typography>
        )}
        {adding && (
          <RecurringForm title="New recurring reminder" onCancel={() => setAdding(false)}>
            <View style={layout.field}>
              <Typography variant="label">Name</Typography>
              <Input
                accessibilityLabel="Recurring name"
                placeholder="Name"
                value={name}
                maxLength={80}
                onChangeText={setName}
                style={layout.input}
              />
            </View>
            <NativeSelect
              label="Type"
              options={typeOptions}
              value={type}
              onChange={(value) => handleTypeChange(value as typeof type)}
            />
            <RecurringAmountField
              currency={selectedAccount?.currency ?? 'INR'}
              value={amount}
              onChangeText={setAmount}
            />
            {usableAccounts.length ? (
              <NativeSelect
                label="Account"
                options={usableAccounts.map((account) => ({
                  value: account.id,
                  label: `${account.name || 'Account'} · ${account.currency || 'INR'}`,
                }))}
                value={selectedAccount?.id ?? ''}
                onChange={setAccountId}
              />
            ) : (
              <RecurringAction variant="outline" label="Add an account" onPress={onAddAccount} />
            )}
            <NativeSelect
              label="Category"
              options={[
                unassignedOption,
                ...availableCategories.map((category) => ({
                  value: category.id,
                  label: category.name || 'Category',
                })),
              ]}
              value={categoryId}
              onChange={setCategoryId}
            />
            <ScheduleFieldsHeading />
            <NativeSelect
              label="Frequency"
              options={frequencyOptions}
              value={frequency}
              onChange={(value) => setFrequency(value as typeof frequency)}
            />
            <View style={layout.field}>
              <Typography variant="label">First due date (YYYY-MM-DD)</Typography>
              <Input
                accessibilityLabel="First due date"
                placeholder="YYYY-MM-DD"
                value={firstDueDate}
                maxLength={10}
                onChangeText={setFirstDueDate}
                style={layout.input}
              />
            </View>
            <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
              {schedulePreview}
            </Typography>
            <View style={layout.field}>
              <Typography variant="label">Note (optional)</Typography>
              <Input
                accessibilityLabel="Recurring note"
                placeholder="Optional note"
                value={note}
                maxLength={500}
                onChangeText={setNote}
                style={layout.input}
              />
            </View>
            <RecurringAction
              disabled={
                pending || !name.trim() || !amount.trim() || !selectedAccount || !parsedFirstDue
              }
              onPress={submit}
              label={pending ? 'Saving…' : 'Create reminder'}
            />
          </RecurringForm>
        )}
        <RecurringMetrics metrics={metrics} />
        <View style={[layout.section, { borderColor: tokens.borderSubtle }]}>
          <Typography variant="heading" accessibilityRole="header" style={layout.sectionTitle}>
            Your reminders
          </Typography>
          <Input
            accessibilityLabel="Search recurring"
            placeholder="Search recurring…"
            value={query}
            onChangeText={setQuery}
            style={layout.input}
          />
          <View accessibilityLabel="Filter reminders" style={layout.tabs}>
            {(['all', 'expenses', 'income', 'active'] as const).map((item) => {
              const selected = filter === item;
              return (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setFilter(item)}
                  style={({ pressed }) => [
                    layout.filter,
                    {
                      borderColor: selected ? tokens.primary : tokens.borderControl,
                      backgroundColor: selected ? `${tokens.primary}24` : 'transparent',
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Typography variant="small">
                    {item[0]!.toUpperCase() + item.slice(1)} ({filterCounts[item]})
                  </Typography>
                </Pressable>
              );
            })}
          </View>
          {loading ? (
            <Typography
              variant="small"
              accessibilityRole="progressbar"
              style={{ color: tokens.foregroundMuted, paddingVertical: 18 }}
            >
              Loading recurring reminders…
            </Typography>
          ) : error ? (
            <View accessibilityRole="alert" style={{ gap: 12 }}>
              <Typography variant="small" style={{ color: tokens.destructive }}>
                {error}
              </Typography>
              <RecurringAction variant="outline" label="Retry" onPress={onRetry} />
            </View>
          ) : displayed.length ? (
            <View>
              {displayed.map((rule) => {
                const value = amountText(rule);
                const at = upcoming(rule, now, 1)[0] ?? rule.nextOccurrence;
                const income = rule.template?.type === 'income';
                return (
                  <View
                    key={rule.id}
                    style={[layout.ledgerRow, { borderColor: tokens.borderSubtle }]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityHint="Opens reminder details"
                      onPress={() => onOpen(rule.id)}
                      style={({ pressed }) => [
                        layout.openRow,
                        layout.rowLine,
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <View style={[layout.tile, { backgroundColor: `${tokens.primary}24` }]}>
                        <Repeat2 size={16} color={tokens.primary} />
                      </View>
                      <View style={[layout.rowText, layout.moneyLine]}>
                        <View style={[layout.field, layout.moneyIdentity]}>
                          <Typography style={layout.rowTitle}>
                            {rule.name || 'Recurring reminder'}
                          </Typography>
                          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                            {income ? 'Recurring income' : 'Recurring expense'} ·{' '}
                            {resolveCategoryName(categories, rule.template?.categoryId) ??
                              'Unassigned'}{' '}
                            ·{' '}
                            {accounts.find(
                              (account) =>
                                account.id === rule.template?.accountId ||
                                account.cloudId === rule.template?.accountId,
                            )?.name ?? 'Account unavailable'}
                          </Typography>
                        </View>
                        <Typography
                          style={[layout.money, { color: income ? tokens.income : tokens.expense }]}
                        >
                          {value === null ? '—' : `${income ? '+' : '−'}${value}`}
                        </Typography>
                      </View>
                      <ChevronRight size={16} color={tokens.foregroundMuted} />
                    </Pressable>
                    <View style={layout.ruleFooter}>
                      <Typography
                        variant="small"
                        style={[layout.rowText, { color: tokens.foregroundMuted }]}
                      >
                        {formatFrequencyInterval(rule.frequency, rule.interval)} ·{' '}
                        {rule.enabled ? (at ? dateText(at) : 'Not set') : 'Paused'}
                      </Typography>
                      <RecurringAction
                        variant={rule.enabled ? 'ghost' : 'secondary'}
                        label={rule.enabled ? 'Pause' : 'Resume'}
                        accessibilityLabel={`${rule.enabled ? 'Pause' : 'Resume'} ${rule.name || 'reminder'}`}
                        disabled={pending}
                        onPress={() => onToggle(rule)}
                        style={layout.toggle}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : visible.length ? (
            <FinanceEmptyState
              kind="search"
              compact
              title="No recurring reminders match"
              description="Try another search or filter to find a reminder."
            />
          ) : (
            <FinanceEmptyState
              kind="recurring"
              title="No recurring reminders yet"
              description="Add a reminder to keep upcoming payments visible."
            />
          )}
        </View>
      </View>
    </RecurringPage>
  );
}

export function RecurringDetailView({
  rule,
  accounts,
  categories,
  transactions,
  accountName,
  accountCurrency,
  categoryName,
  note: propNote,
  loading = false,
  error,
  actionError,
  pending = false,
  onRetry,
  onBack,
  onToggle,
  onUpdate,
  onRecord,
  onOpenTransaction,
}: RecurringDetailViewProps) {
  const { tokens } = useTheme();
  const now = Date.now();
  const [editing, setEditing] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const [editName, setEditName] = React.useState('');
  const [editType, setEditType] = React.useState<'expense' | 'income'>('expense');
  const [editAmount, setEditAmount] = React.useState('');
  const [editAccountId, setEditAccountId] = React.useState('');
  const [editCategoryId, setEditCategoryId] = React.useState('');
  const [editFrequency, setEditFrequency] =
    React.useState<RecurringUpdateValues['frequency']>('monthly');
  const [editInterval, setEditInterval] = React.useState('1');
  const [editNextDue, setEditNextDue] = React.useState('');
  const [editNote, setEditNote] = React.useState('');

  const [recordAmount, setRecordAmount] = React.useState('');
  const [recordDate, setRecordDate] = React.useState(() => toDateInputValue(Date.now()));
  const [recordNote, setRecordNote] = React.useState('');
  const sectionStyle = [layout.section, { borderColor: tokens.borderSubtle }];
  const lineStyle = [layout.ledgerRow, { borderColor: tokens.borderSubtle }];
  const backButton = (label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onBack}
      style={({ pressed }) => [layout.back, pressed && { opacity: 0.75 }]}
    >
      <ArrowLeft size={17} color={tokens.foregroundMuted} />
      <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
        {label}
      </Typography>
    </Pressable>
  );
  if (loading)
    return (
      <RecurringPage>
        <Typography variant="small" accessibilityRole="progressbar">
          Loading recurring schedule…
        </Typography>
      </RecurringPage>
    );
  if (error || !rule)
    return (
      <RecurringPage>
        {backButton('Back to recurring')}
        <View style={sectionStyle}>
          <Typography variant="heading">
            {error ? 'Schedule unavailable' : 'Schedule not found'}
          </Typography>
          <Typography
            variant="small"
            accessibilityRole={error ? 'alert' : undefined}
            style={{ color: tokens.foregroundMuted }}
          >
            {error || 'This reminder was removed or is not available to your account.'}
          </Typography>
          {!!error && <RecurringAction variant="outline" label="Retry" onPress={onRetry} />}
        </View>
      </RecurringPage>
    );
  const amount = amountText(rule) ?? '—';
  const dates = rule.enabled ? upcoming(rule, now, 3) : [];
  const frequency = rule.frequency || 'Not set';
  const normalized = frequency.charAt(0).toUpperCase() + frequency.slice(1);
  const next = dates[0] ?? rule.nextOccurrence;
  const income = rule.template?.type === 'income';
  const resolvedCategory =
    categoryName || resolveCategoryName(categories, rule.template?.categoryId);
  const activeAccounts = (accounts ?? []).filter((a) => a.archivedAt === undefined);
  const editAccount = activeAccounts.find(
    (a) => a.id === editAccountId || a.cloudId === editAccountId,
  );
  const editCategories = (categories ?? []).filter(
    (c) => c.archivedAt === undefined && (!c.kind || c.kind === editType),
  );
  const parsedEditDue = parseDateInputToTimestamp(editNextDue, false);
  const parsedEditInterval = Number(editInterval);
  const editValid =
    !!editName.trim() &&
    !!editAmount.trim() &&
    !!editAccount &&
    Number.isInteger(parsedEditInterval) &&
    parsedEditInterval >= 1 &&
    parsedEditDue !== null;
  const parsedRecordDate = parseDateInputToTimestamp(recordDate, false);
  const recordValid = !!recordAmount.trim() && parsedRecordDate !== null;
  const linkedTransactions = transactions ?? [];

  function openEdit() {
    if (!rule) return;
    setRecording(false);
    setEditName(rule.name ?? '');
    setEditType(rule.template?.type === 'income' ? 'income' : 'expense');
    setEditAmount(minorToInputString(rule.template?.amountMinor, rule.template?.currency ?? 'INR'));
    const matchedAccount = activeAccounts.find(
      (a) => a.id === rule.template?.accountId || a.cloudId === rule.template?.accountId,
    );
    setEditAccountId(matchedAccount?.id ?? rule.template?.accountId ?? '');
    const matchedCategory = (categories ?? []).find(
      (c) => c.id === rule.template?.categoryId || c.cloudId === rule.template?.categoryId,
    );
    setEditCategoryId(matchedCategory?.id ?? '');
    setEditFrequency(
      (frequencies.includes(rule.frequency as RecurringUpdateValues['frequency'])
        ? rule.frequency
        : 'monthly') as RecurringUpdateValues['frequency'],
    );
    setEditInterval(String(Math.max(1, Number(rule.interval ?? 1))));
    setEditNextDue(toDateInputValue(rule.nextOccurrence ?? Date.now() + 86_400_000));
    setEditNote(rule.template?.note ?? propNote ?? '');
    setEditing(true);
  }

  function openRecord() {
    if (!rule) return;
    setEditing(false);
    setRecordAmount(
      minorToInputString(rule.template?.amountMinor, rule.template?.currency ?? 'INR'),
    );
    setRecordDate(toDateInputValue(Date.now()));
    setRecordNote(rule.template?.note ?? propNote ?? '');
    setRecording(true);
  }

  async function submitEdit() {
    if (!onUpdate || !editValid || !editAccount || parsedEditDue === null) return;
    const saved = await onUpdate({
      name: editName.trim(),
      type: editType,
      amount: editAmount.trim(),
      accountId: editAccount.id,
      categoryId: editCategoryId || null,
      frequency: editFrequency,
      interval: parsedEditInterval,
      nextOccurrence: parsedEditDue,
      note: editNote.trim() || null,
    });
    if (saved) setEditing(false);
  }

  async function submitRecord() {
    if (!onRecord || !recordValid || parsedRecordDate === null) return;
    const saved = await onRecord({
      amount: recordAmount.trim(),
      occurredAt: parsedRecordDate,
      note: recordNote.trim() || undefined,
    });
    if (saved) setRecording(false);
  }
  const annualMinor = (() => {
    const value = rule.template?.amountMinor;
    if (value === undefined) return null;
    try {
      const raw = BigInt(value);
      const interval = Math.max(1, Number(rule.interval ?? 1));
      switch (frequency) {
        case 'monthly':
          return (raw * 12n) / BigInt(interval);
        case 'weekly':
          return raw * BigInt(Math.floor(52 / interval));
        case 'daily':
        case 'custom':
          return raw * BigInt(Math.floor(365 / interval));
        case 'yearly':
          return raw / BigInt(interval);
        default:
          return null;
      }
    } catch {
      return null;
    }
  })();
  const annualText =
    annualMinor !== null && rule.template?.currency
      ? (() => {
          try {
            return formatMinor(annualMinor, rule.template.currency!);
          } catch {
            return '—';
          }
        })()
      : '—';
  const metrics: RecurringMetric[] = [
    {
      label: `${normalized} amount`,
      value: amount,
      note: 'Per occurrence',
      icon: Wallet,
      color: income ? tokens.income : tokens.expense,
    },
    {
      label: 'Next reminder',
      value: rule.enabled ? (next ? dateText(next) : 'Not set') : 'Paused',
      note: 'Reminder date, not a scheduled payment',
      icon: CalendarDays,
    },
    {
      label: 'Status',
      value: rule.enabled ? 'Active' : 'Paused',
      note: rule.autoCreate ? 'Automatic transaction' : 'Reminder only',
      icon: Repeat2,
      color: rule.enabled ? tokens.income : undefined,
    },
    {
      label: 'Yearly estimate',
      value: annualText,
      note: 'Based on reminder frequency',
      icon: CalendarDays,
    },
  ];
  const heading = (title: string, subtitle: string) => (
    <View style={layout.field}>
      <Typography variant="heading" accessibilityRole="header" style={layout.sectionTitle}>
        {title}
      </Typography>
      <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
        {subtitle}
      </Typography>
    </View>
  );
  return (
    <RecurringPage>
      {backButton('Recurring')}
      <View style={layout.flow}>
        <View style={layout.rowLine}>
          <View style={[layout.tile, layout.heroTile, { backgroundColor: `${tokens.primary}24` }]}>
            <Repeat2 size={22} color={tokens.primary} />
          </View>
          <View style={layout.rowText}>
            <Typography variant="title" accessibilityRole="header" style={layout.title}>
              {rule.name || 'Recurring reminder'}
            </Typography>
            <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
              {normalized} schedule · {income ? 'Recurring income' : 'Recurring expense'}
              {resolvedCategory ? ` · ${resolvedCategory}` : ''}
            </Typography>
          </View>
        </View>
        <View style={layout.actions}>
          {onRecord && (
            <RecurringAction
              label={income ? 'Record income' : 'Record payment'}
              disabled={pending}
              onPress={openRecord}
              style={layout.primaryAction}
            />
          )}
          {onUpdate && (
            <RecurringAction
              label="Edit reminder"
              variant="outline"
              disabled={pending}
              onPress={openEdit}
              style={layout.detailAction}
            />
          )}
          <RecurringAction
            label={rule.enabled ? 'Pause reminder' : 'Resume reminder'}
            variant={rule.enabled ? 'outline' : 'secondary'}
            disabled={pending}
            onPress={() => onToggle(rule)}
            style={layout.detailAction}
          />
        </View>
      </View>
      {!!actionError && (
        <Typography variant="small" style={{ color: tokens.destructive }} accessibilityRole="alert">
          {actionError}
        </Typography>
      )}
      {recording && onRecord && (
        <RecurringForm
          title={income ? 'Record income' : 'Record payment'}
          onCancel={() => setRecording(false)}
        >
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            Creates a linked transaction and advances the next due date by one interval.
          </Typography>
          <RecurringAmountField
            currency={rule.template?.currency ?? accountCurrency ?? 'INR'}
            value={recordAmount}
            onChangeText={setRecordAmount}
          />
          <View style={layout.field}>
            <Typography variant="label">Date (YYYY-MM-DD)</Typography>
            <Input
              accessibilityLabel="Transaction date"
              placeholder="YYYY-MM-DD"
              value={recordDate}
              maxLength={10}
              onChangeText={setRecordDate}
              style={layout.input}
            />
          </View>
          <View style={layout.field}>
            <Typography variant="label">Note (optional)</Typography>
            <Input
              accessibilityLabel="Transaction note"
              placeholder="Optional note"
              value={recordNote}
              maxLength={500}
              onChangeText={setRecordNote}
              style={layout.input}
            />
          </View>
          <RecurringAction
            disabled={pending || !recordValid}
            onPress={submitRecord}
            label={pending ? 'Recording…' : income ? 'Confirm income' : 'Confirm payment'}
          />
        </RecurringForm>
      )}
      {editing && onUpdate && (
        <RecurringForm title="Edit reminder" onCancel={() => setEditing(false)}>
          <View style={layout.field}>
            <Typography variant="label">Name</Typography>
            <Input
              accessibilityLabel="Edit recurring name"
              value={editName}
              maxLength={80}
              onChangeText={setEditName}
              style={layout.input}
            />
          </View>
          <NativeSelect
            label="Type"
            options={typeOptions}
            value={editType}
            onChange={(value) => {
              const nextType = value as typeof editType;
              setEditType(nextType);
              if (editCategoryId) {
                const valid = (categories ?? []).some(
                  (c) =>
                    (c.id === editCategoryId || c.cloudId === editCategoryId) &&
                    c.archivedAt === undefined &&
                    (!c.kind || c.kind === nextType),
                );
                if (!valid) setEditCategoryId('');
              }
            }}
          />
          <RecurringAmountField
            currency={editAccount?.currency ?? rule.template?.currency ?? 'INR'}
            value={editAmount}
            onChangeText={setEditAmount}
          />
          <NativeSelect
            label="Account"
            options={activeAccounts.map((account) => ({
              value: account.id,
              label: `${account.name || 'Account'} · ${account.currency || 'INR'}`,
            }))}
            value={editAccount?.id ?? ''}
            onChange={setEditAccountId}
          />
          <NativeSelect
            label="Category"
            options={[
              unassignedOption,
              ...editCategories.map((category) => ({
                value: category.id,
                label: category.name || 'Category',
              })),
            ]}
            value={editCategoryId}
            onChange={setEditCategoryId}
          />
          <ScheduleFieldsHeading />
          <NativeSelect
            label="Frequency"
            options={frequencyOptions}
            value={editFrequency}
            onChange={(value) => setEditFrequency(value as typeof editFrequency)}
          />
          <View style={layout.field}>
            <Typography variant="label">Interval</Typography>
            <Input
              accessibilityLabel="Edit recurring interval"
              keyboardType="number-pad"
              value={editInterval}
              onChangeText={setEditInterval}
              style={layout.input}
            />
          </View>
          <View style={layout.field}>
            <Typography variant="label">Next due date (YYYY-MM-DD)</Typography>
            <Input
              accessibilityLabel="Edit next due date"
              placeholder="YYYY-MM-DD"
              value={editNextDue}
              maxLength={10}
              onChangeText={setEditNextDue}
              style={layout.input}
            />
          </View>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            {parsedEditDue
              ? `Next reminder on ${dateText(parsedEditDue)} · ${formatFrequencyInterval(editFrequency, parsedEditInterval)}`
              : 'Enter a valid next due date (YYYY-MM-DD).'}
          </Typography>
          <View style={layout.field}>
            <Typography variant="label">Note (optional)</Typography>
            <Input
              accessibilityLabel="Edit recurring note"
              placeholder="Optional note"
              value={editNote}
              maxLength={500}
              onChangeText={setEditNote}
              style={layout.input}
            />
          </View>
          <RecurringAction
            disabled={pending || !editValid}
            onPress={submitEdit}
            label={pending ? 'Saving…' : 'Save changes'}
          />
        </RecurringForm>
      )}
      <RecurringMetrics metrics={metrics} />
      <View style={sectionStyle}>
        {heading('Next reminders', 'Upcoming dates, not confirmed payments.')}
        {dates.length ? (
          <View style={[layout.timeline, { borderColor: `${tokens.primary}50` }]}>
            {dates.map((at) => (
              <View key={at} style={[layout.openRow, lineStyle]}>
                <View style={layout.moneyLine}>
                  <View style={[layout.rowLine, layout.moneyIdentity]}>
                    <View style={[layout.tile, { backgroundColor: `${tokens.primary}24` }]}>
                      <CalendarDays size={16} color={tokens.primary} />
                    </View>
                    <View style={layout.rowText}>
                      <Typography style={layout.rowTitle}>{dateText(at)}</Typography>
                      <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                        In {Math.ceil((at - now) / 86_400_000)} days
                      </Typography>
                    </View>
                  </View>
                  <Typography
                    style={[layout.money, { color: income ? tokens.income : tokens.expense }]}
                  >
                    {amount}
                  </Typography>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <FinanceEmptyState
            kind="recurring"
            compact
            title={rule.enabled ? 'No upcoming reminder date' : 'Reminder paused'}
            description={
              rule.enabled
                ? 'A valid upcoming date is not available for this schedule.'
                : 'Resume this reminder to see upcoming dates.'
            }
          />
        )}
      </View>
      <View style={sectionStyle}>
        {heading('Recurring details', 'Information about this recurring transaction.')}
        {[
          ['Type', income ? 'Recurring income' : 'Recurring expense'],
          ['Category', resolvedCategory || 'Unassigned'],
          ['Amount', amount],
          ['Account', accountName || 'Account unavailable'],
          ['Frequency', formatFrequencyInterval(rule.frequency, rule.interval)],
          ['Next due', rule.enabled ? (next ? dateText(next) : 'Not set') : 'Paused'],
          ['Behavior', rule.autoCreate ? 'Automatic transaction' : 'Reminder only'],
          ...(rule.template?.note || propNote
            ? ([['Note', rule.template?.note || propNote || '']] as [string, string][])
            : []),
        ].map(([key, value]) => (
          <View key={key} style={[layout.rowLine, lineStyle, { paddingVertical: 6 }]}>
            <Typography variant="small" style={{ color: tokens.foregroundMuted, flex: 1 }}>
              {key}
            </Typography>
            <Typography variant="small" style={layout.detailValue}>
              {value}
            </Typography>
          </View>
        ))}
      </View>
      <View style={sectionStyle}>
        {heading('Transaction history', 'Recorded transactions linked to this reminder.')}
        {linkedTransactions.length ? (
          linkedTransactions.map((tx) => {
            const txIncome = tx.type === 'income';
            const statusLabel = tx.status
              ? tx.status.charAt(0).toUpperCase() + tx.status.slice(1)
              : 'Posted';
            return (
              <Pressable
                key={tx.id}
                accessibilityRole={onOpenTransaction ? 'button' : undefined}
                accessibilityHint={onOpenTransaction ? 'Opens the linked transaction' : undefined}
                disabled={!onOpenTransaction}
                onPress={onOpenTransaction ? () => onOpenTransaction(tx.id) : undefined}
                style={({ pressed }) => [
                  layout.openRow,
                  layout.rowLine,
                  lineStyle,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <View style={[layout.rowText, layout.moneyLine]}>
                  <View style={[layout.field, layout.moneyIdentity]}>
                    <Typography style={layout.rowTitle}>
                      {tx.title || (txIncome ? 'Recorded income' : 'Recorded payment')}
                    </Typography>
                    <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                      {tx.occurredAt ? dateText(tx.occurredAt) : '—'} · {statusLabel}
                    </Typography>
                    <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                      {tx.categoryName || resolvedCategory || 'Unassigned'} ·{' '}
                      {tx.accountName || accountName || 'Account unavailable'}
                    </Typography>
                  </View>
                  <Typography
                    style={[layout.money, { color: txIncome ? tokens.income : tokens.expense }]}
                  >
                    {txIncome ? '+' : '−'}
                    {txAmountText(tx)}
                  </Typography>
                </View>
                {onOpenTransaction && <ChevronRight size={16} color={tokens.foregroundMuted} />}
              </Pressable>
            );
          })
        ) : (
          <Typography
            variant="small"
            style={{ color: tokens.foregroundMuted, paddingVertical: 14 }}
          >
            No recorded transactions linked to this reminder yet.
            {onRecord
              ? ` Use ${income ? 'Record income' : 'Record payment'} when you want to log a cycle.`
              : ''}
          </Typography>
        )}
      </View>
    </RecurringPage>
  );
}
