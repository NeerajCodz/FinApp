import React from 'react';
import { ScrollView, View } from 'react-native';
import { ArrowLeft, CalendarDays, Wallet } from '@finapp/ui/icons/native';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Plus,
  Repeat2,
  Search,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Input, Pressable, Typography, useTheme } from '@finapp/ui/native';
import { FinanceEmptyState } from './FinanceEmptyState';
import { formatMinor } from '../money';
import { nextOccurrence, type Recurrence } from '@convex/recurring/domain';
import { CurrencyInput } from './CurrencyInput';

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
  const insets = useSafeAreaInsets();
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
    .slice()
    .sort((a, b) => Number(a.nextOccurrence ?? 0) - Number(b.nextOccurrence ?? 0));
  const active = visible.filter((rule) => rule.enabled);
  const displayed = visible.filter((rule) => {
    const categoryLabel = resolveCategoryName(categories, rule.template?.categoryId) ?? '';
    const matchesQuery = `${rule.name ?? ''} ${rule.frequency ?? ''} ${categoryLabel}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase());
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
  const metrics = [
    {
      label: 'Total recurring',
      value: String(visible.length),
      note: `${visible.filter((rule) => rule.template?.type !== 'income').length} expenses · ${visible.filter((rule) => rule.template?.type === 'income').length} income`,
      icon: Repeat2,
      color: tokens.foreground,
    },
    {
      label: 'Monthly expenses',
      value: money(monthlyTotal),
      note: `${primaryCurrency ?? ''} · estimated from active reminders`,
      icon: ArrowDownRight,
      color: tokens.expense,
    },
    {
      label: 'Monthly income',
      value: money(monthlyIncome),
      note: `${primaryCurrency ?? ''} · estimated from active reminders`,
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
  const filterCount = (item: 'all' | 'expenses' | 'income' | 'active') =>
    item === 'all'
      ? visible.length
      : item === 'active'
        ? active.length
        : visible.filter((rule) =>
            item === 'income' ? rule.template?.type === 'income' : rule.template?.type !== 'income',
          ).length;
  return (
    <View style={{ flex: 1, backgroundColor: tokens.background }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 110,
          gap: 16,
        }}
      >
        <View style={{ gap: 6 }}>
          <Typography variant="title">Recurring</Typography>
          <Typography variant="body" style={{ color: tokens.foregroundMuted }}>
            Manage your subscriptions, bills and recurring income.
          </Typography>
        </View>
        <View
          style={{
            minHeight: 50,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: 16,
            borderWidth: 1,
            borderRadius: 12,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.card,
          }}
        >
          <Search size={19} color={tokens.foregroundMuted} />
          <Input
            accessibilityLabel="Search recurring"
            placeholder="Search recurring…"
            value={query}
            onChangeText={setQuery}
            style={{
              flex: 1,
              minHeight: 46,
              borderWidth: 0,
              paddingHorizontal: 0,
              backgroundColor: 'transparent',
            }}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {metrics.map(({ label, value, note, icon: Icon, color }) => (
            <View
              key={label}
              style={{
                flexGrow: 1,
                flexBasis: '45%',
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
                padding: 14,
                borderWidth: 1,
                borderRadius: 14,
                borderColor: tokens.borderSubtle,
                backgroundColor: tokens.card,
              }}
            >
              <View
                style={{
                  width: 44,
                  height: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 11,
                  backgroundColor: `${tokens.primary}24`,
                }}
              >
                <Icon size={26} color={tokens.primary} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Typography variant="caption" style={{ color: tokens.foreground }}>
                  {label}
                </Typography>
                <Typography
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{
                    color,
                    fontFamily: 'SpaceGrotesk_600SemiBold',
                    fontSize: 22,
                    lineHeight: 28,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {value}
                </Typography>
                <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                  {note}
                </Typography>
              </View>
            </View>
          ))}
        </View>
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
        {!!adding && (
          <Card style={{ padding: 18, gap: 13 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Typography variant="heading">New recurring reminder</Typography>
              <Button variant="ghost" size="sm" onPress={() => setAdding(false)}>
                Cancel
              </Button>
            </View>
            <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
              {schedulePreview}
            </Typography>
            <Typography variant="label">Name</Typography>
            <Input
              accessibilityLabel="Recurring name"
              placeholder="Name"
              value={name}
              maxLength={80}
              onChangeText={setName}
            />
            <Typography variant="label">Type</Typography>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {recurringTypes.map((option) => (
                <Button
                  key={option}
                  size="sm"
                  variant={type === option ? 'secondary' : 'outline'}
                  accessibilityState={{ selected: type === option }}
                  onPress={() => handleTypeChange(option)}
                >
                  {option === 'income' ? 'Income' : 'Expense'}
                </Button>
              ))}
            </View>
            <Typography variant="label">Amount</Typography>
            <CurrencyInput
              currency={selectedAccount?.currency ?? 'INR'}
              value={amount}
              onChangeText={setAmount}
            />
            <Typography variant="label">Account</Typography>
            {usableAccounts.map((account) => (
              <Button
                key={account.id}
                size="sm"
                variant={selectedAccount?.id === account.id ? 'secondary' : 'outline'}
                onPress={() => setAccountId(account.id)}
                style={{ justifyContent: 'flex-start' }}
              >
                {account.name || 'Account'} · {account.currency || 'INR'}
              </Button>
            ))}
            {usableAccounts.length === 0 && (
              <Button variant="outline" size="sm" onPress={onAddAccount}>
                Add an account
              </Button>
            )}
            <Typography variant="label">Category</Typography>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              <Button
                size="sm"
                variant={categoryId === '' ? 'secondary' : 'outline'}
                accessibilityState={{ selected: categoryId === '' }}
                onPress={() => setCategoryId('')}
              >
                Unassigned
              </Button>
              {availableCategories.map((cat) => (
                <Button
                  key={cat.id}
                  size="sm"
                  variant={categoryId === cat.id ? 'secondary' : 'outline'}
                  accessibilityState={{ selected: categoryId === cat.id }}
                  onPress={() => setCategoryId(cat.id)}
                >
                  {cat.name || 'Category'}
                </Button>
              ))}
            </View>
            <Typography variant="label">Frequency</Typography>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {frequencies.map((option) => (
                <Button
                  key={option}
                  size="sm"
                  variant={frequency === option ? 'secondary' : 'outline'}
                  accessibilityState={{ selected: frequency === option }}
                  onPress={() => setFrequency(option)}
                >
                  {option[0]!.toUpperCase() + option.slice(1)}
                </Button>
              ))}
            </View>
            <Typography variant="label">First due date (YYYY-MM-DD)</Typography>
            <Input
              accessibilityLabel="First due date"
              placeholder="YYYY-MM-DD"
              value={firstDueDate}
              maxLength={10}
              onChangeText={setFirstDueDate}
            />
            <Typography variant="label">Note (optional)</Typography>
            <Input
              accessibilityLabel="Recurring note"
              placeholder="Optional note"
              value={note}
              maxLength={500}
              onChangeText={setNote}
            />
            <Button
              disabled={
                pending || !name.trim() || !amount.trim() || !selectedAccount || !parsedFirstDue
              }
              onPress={submit}
            >
              {pending ? 'Saving…' : 'Create reminder'}
            </Button>
          </Card>
        )}
        <View
          style={{
            padding: 20,
            gap: 16,
            borderWidth: 1,
            borderRadius: 14,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.card,
          }}
        >
          <View style={{ gap: 6 }}>
            <Typography variant="heading" style={{ fontSize: 22, lineHeight: 28 }}>
              Your recurring transactions
            </Typography>
            <Typography variant="body" style={{ color: tokens.foregroundMuted }}>
              View and manage all your subscriptions, bills and recurring income.
            </Typography>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {(['all', 'expenses', 'income', 'active'] as const).map((item) => {
              const selected = filter === item;
              return (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setFilter(item)}
                  style={({ pressed }) => ({
                    minHeight: 46,
                    justifyContent: 'center',
                    paddingHorizontal: 20,
                    borderWidth: 1,
                    borderRadius: 10,
                    borderColor: selected ? tokens.foreground : tokens.borderSubtle,
                    backgroundColor: selected ? tokens.foreground : tokens.surfaceRaised,
                    opacity: pressed ? 0.2 : 1,
                  })}
                >
                  <Typography
                    style={{
                      color: selected ? tokens.background : tokens.foreground,
                      fontSize: 15,
                    }}
                  >
                    {item[0]!.toUpperCase() + item.slice(1)} ({filterCount(item)})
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
              <Button variant="outline" onPress={onRetry}>
                Retry
              </Button>
            </View>
          ) : displayed.length ? (
            <View>
              {displayed.map((rule) => {
                const value = amountText(rule);
                const at = upcoming(rule, now, 1)[0] ?? rule.nextOccurrence;
                const income = rule.template?.type === 'income';
                return (
                  <Pressable
                    key={rule.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${rule.name || 'recurring reminder'}`}
                    onPress={() => onOpen(rule.id)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingVertical: 13,
                      borderTopWidth: 1,
                      borderColor: tokens.borderSubtle,
                      opacity: pressed ? 0.72 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        backgroundColor: `${tokens.primary}24`,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Repeat2 size={19} color={tokens.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Typography
                        numberOfLines={1}
                        style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 15 }}
                      >
                        {rule.name || 'Recurring reminder'}
                      </Typography>
                      <Typography
                        variant="caption"
                        numberOfLines={1}
                        style={{ color: tokens.foregroundMuted }}
                      >
                        {income ? 'Recurring income' : 'Recurring expense'} ·{' '}
                        {resolveCategoryName(categories, rule.template?.categoryId) ?? 'Unassigned'}{' '}
                        ·{' '}
                        {accounts.find(
                          (account) =>
                            account.id === rule.template?.accountId ||
                            account.cloudId === rule.template?.accountId,
                        )?.name ?? 'Account unavailable'}
                      </Typography>
                      <Typography
                        variant="caption"
                        numberOfLines={1}
                        style={{ color: tokens.foregroundMuted }}
                      >
                        {rule.interval && rule.interval > 1 ? `Every ${rule.interval} ` : ''}
                        {rule.frequency ?? 'Not set'} ·{' '}
                        {rule.enabled ? (at ? dateText(at) : 'Not set') : 'Paused'}
                      </Typography>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <Typography
                        style={{
                          color: income ? tokens.income : tokens.expense,
                          fontFamily: 'SpaceGrotesk_600SemiBold',
                          fontSize: 15,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {income ? '+' : '−'}
                        {value ?? '—'}
                      </Typography>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${rule.enabled ? 'Pause' : 'Resume'} ${rule.name || 'reminder'}`}
                        disabled={pending}
                        onPress={() => onToggle(rule)}
                        hitSlop={8}
                        style={({ pressed }) => ({
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                          borderRadius: 999,
                          backgroundColor: rule.enabled
                            ? `${tokens.income}24`
                            : `${tokens.warning}24`,
                          opacity: pressed ? 0.2 : 1,
                        })}
                      >
                        <Typography
                          variant="caption"
                          style={{ color: rule.enabled ? tokens.income : tokens.warning }}
                        >
                          {rule.enabled ? 'Active' : 'Paused'}
                        </Typography>
                      </Pressable>
                    </View>
                    <ChevronRight size={17} color={tokens.foregroundSubtle} />
                  </Pressable>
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
      </ScrollView>
      {!adding && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add recurring reminder"
          disabled={loading || !!error || pending}
          onPress={() => setAdding(true)}
          style={({ pressed }) => ({
            position: 'absolute',
            right: 20,
            bottom: insets.bottom + 24,
            width: 60,
            height: 60,
            borderRadius: 30,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: tokens.primary,
            opacity: loading || !!error || pending ? 0.5 : pressed ? 0.8 : 1,
          })}
        >
          <Plus size={30} color={tokens.primaryForeground} />
        </Pressable>
      )}
    </View>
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
  const insets = useSafeAreaInsets();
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
  const pagePadding = {
    paddingHorizontal: 20,
    paddingTop: insets.top + 12,
    paddingBottom: insets.bottom + 36,
    gap: 16,
  };
  const backButton = (label: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onBack}
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        opacity: pressed ? 0.2 : 1,
      })}
    >
      <ArrowLeft size={17} color={tokens.foregroundMuted} />
      <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
        {label}
      </Typography>
    </Pressable>
  );
  const panelStyle = {
    padding: 18,
    gap: 6,
    borderWidth: 1,
    borderRadius: 14,
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.card,
  } as const;
  if (loading)
    return (
      <View style={[{ flex: 1, backgroundColor: tokens.background }, pagePadding]}>
        <Typography variant="small" accessibilityRole="progressbar">
          Loading recurring schedule…
        </Typography>
      </View>
    );
  if (error || !rule)
    return (
      <View style={[{ flex: 1, backgroundColor: tokens.background }, pagePadding]}>
        {backButton('Back to recurring')}
        <View style={[panelStyle, { gap: 12 }]}>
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
          {!!error && (
            <Button variant="outline" onPress={onRetry}>
              Retry
            </Button>
          )}
        </View>
      </View>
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
  const metrics = [
    { label: `${normalized} amount`, value: amount, note: 'Per occurrence', icon: Wallet },
    {
      label: 'Yearly estimate',
      value: annualText,
      note: 'Based on reminder frequency',
      icon: CalendarDays,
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
    },
  ];
  const heading = (title: string, subtitle: string) => (
    <View style={{ gap: 4, marginBottom: 6 }}>
      <Typography variant="heading">{title}</Typography>
      <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
        {subtitle}
      </Typography>
    </View>
  );
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={pagePadding}
    >
      {backButton('Recurring')}
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: `${tokens.primary}24`,
            }}
          >
            <Repeat2 size={36} color={tokens.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Typography variant="title" numberOfLines={2}>
              {rule.name || 'Recurring reminder'}
            </Typography>
            <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
              {normalized} schedule · {income ? 'Recurring income' : 'Recurring expense'}
              {resolvedCategory ? ` · ${resolvedCategory}` : ''}
            </Typography>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {onRecord && (
            <Button disabled={pending} onPress={openRecord}>
              {income ? 'Record income' : 'Record payment'}
            </Button>
          )}
          {onUpdate && (
            <Button variant="outline" disabled={pending} onPress={openEdit}>
              Edit reminder
            </Button>
          )}
          <Button variant="outline" disabled={pending} onPress={() => onToggle(rule)}>
            {rule.enabled ? 'Pause reminder' : 'Resume reminder'}
          </Button>
        </View>
      </View>
      {!!actionError && (
        <Typography variant="small" style={{ color: tokens.destructive }} accessibilityRole="alert">
          {actionError}
        </Typography>
      )}
      {recording && onRecord && (
        <Card style={{ padding: 18, gap: 12 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Typography variant="heading">{income ? 'Record income' : 'Record payment'}</Typography>
            <Button variant="ghost" size="sm" onPress={() => setRecording(false)}>
              Cancel
            </Button>
          </View>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            Creates a linked transaction and advances the next due date by one interval.
          </Typography>
          <Typography variant="label">Amount</Typography>
          <CurrencyInput
            currency={rule.template?.currency ?? accountCurrency ?? 'INR'}
            value={recordAmount}
            onChangeText={setRecordAmount}
          />
          <Typography variant="label">Date (YYYY-MM-DD)</Typography>
          <Input
            accessibilityLabel="Transaction date"
            placeholder="YYYY-MM-DD"
            value={recordDate}
            maxLength={10}
            onChangeText={setRecordDate}
          />
          <Typography variant="label">Note (optional)</Typography>
          <Input
            accessibilityLabel="Transaction note"
            placeholder="Optional note"
            value={recordNote}
            maxLength={500}
            onChangeText={setRecordNote}
          />
          <Button disabled={pending || !recordValid} onPress={submitRecord}>
            {pending ? 'Recording…' : income ? 'Confirm income' : 'Confirm payment'}
          </Button>
        </Card>
      )}
      {editing && onUpdate && (
        <Card style={{ padding: 18, gap: 12 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Typography variant="heading">Edit reminder</Typography>
            <Button variant="ghost" size="sm" onPress={() => setEditing(false)}>
              Cancel
            </Button>
          </View>
          <Typography variant="label">Name</Typography>
          <Input
            accessibilityLabel="Edit recurring name"
            value={editName}
            maxLength={80}
            onChangeText={setEditName}
          />
          <Typography variant="label">Type</Typography>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            {recurringTypes.map((option) => (
              <Button
                key={option}
                size="sm"
                variant={editType === option ? 'secondary' : 'outline'}
                accessibilityState={{ selected: editType === option }}
                onPress={() => {
                  setEditType(option);
                  if (editCategoryId) {
                    const valid = (categories ?? []).some(
                      (c) =>
                        (c.id === editCategoryId || c.cloudId === editCategoryId) &&
                        c.archivedAt === undefined &&
                        (!c.kind || c.kind === option),
                    );
                    if (!valid) setEditCategoryId('');
                  }
                }}
              >
                {option === 'income' ? 'Income' : 'Expense'}
              </Button>
            ))}
          </View>
          <Typography variant="label">Amount</Typography>
          <CurrencyInput
            currency={editAccount?.currency ?? rule.template?.currency ?? 'INR'}
            value={editAmount}
            onChangeText={setEditAmount}
          />
          <Typography variant="label">Account</Typography>
          {activeAccounts.map((acc) => (
            <Button
              key={acc.id}
              size="sm"
              variant={editAccount?.id === acc.id ? 'secondary' : 'outline'}
              onPress={() => setEditAccountId(acc.id)}
              style={{ justifyContent: 'flex-start' }}
            >
              {acc.name || 'Account'} · {acc.currency || 'INR'}
            </Button>
          ))}
          <Typography variant="label">Category</Typography>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            <Button
              size="sm"
              variant={editCategoryId === '' ? 'secondary' : 'outline'}
              onPress={() => setEditCategoryId('')}
            >
              Unassigned
            </Button>
            {editCategories.map((cat) => (
              <Button
                key={cat.id}
                size="sm"
                variant={editCategoryId === cat.id ? 'secondary' : 'outline'}
                onPress={() => setEditCategoryId(cat.id)}
              >
                {cat.name || 'Category'}
              </Button>
            ))}
          </View>
          <Typography variant="label">Frequency</Typography>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            {frequencies.map((option) => (
              <Button
                key={option}
                size="sm"
                variant={editFrequency === option ? 'secondary' : 'outline'}
                onPress={() => setEditFrequency(option)}
              >
                {option[0]!.toUpperCase() + option.slice(1)}
              </Button>
            ))}
          </View>
          <Typography variant="label">Interval</Typography>
          <Input
            accessibilityLabel="Edit recurring interval"
            keyboardType="number-pad"
            value={editInterval}
            onChangeText={setEditInterval}
          />
          <Typography variant="label">Next due date (YYYY-MM-DD)</Typography>
          <Input
            accessibilityLabel="Edit next due date"
            placeholder="YYYY-MM-DD"
            value={editNextDue}
            maxLength={10}
            onChangeText={setEditNextDue}
          />
          <Typography variant="label">Note (optional)</Typography>
          <Input
            accessibilityLabel="Edit recurring note"
            placeholder="Optional note"
            value={editNote}
            maxLength={500}
            onChangeText={setEditNote}
          />
          <Button disabled={pending || !editValid} onPress={submitEdit}>
            {pending ? 'Saving…' : 'Save changes'}
          </Button>
        </Card>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {metrics.map(({ label, value, note, icon: Icon }) => (
          <View
            key={label}
            style={{
              flexGrow: 1,
              flexBasis: '45%',
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 10,
              padding: 14,
              borderWidth: 1,
              borderRadius: 14,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.card,
            }}
          >
            <View
              style={{
                width: 42,
                height: 42,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 11,
                backgroundColor: `${tokens.primary}24`,
              }}
            >
              <Icon size={24} color={tokens.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Typography variant="caption">{label}</Typography>
              <Typography
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 20, lineHeight: 26 }}
              >
                {value}
              </Typography>
              <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                {note}
              </Typography>
            </View>
          </View>
        ))}
      </View>
      <View style={panelStyle}>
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
          <View
            key={key}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              gap: 8,
              paddingVertical: 9,
              borderTopWidth: 1,
              borderColor: tokens.borderSubtle,
            }}
          >
            <Typography variant="small" style={{ color: tokens.foregroundMuted, flex: 1 }}>
              {key}
            </Typography>
            <Typography variant="small" style={{ flex: 1, textAlign: 'right' }}>
              {value}
            </Typography>
          </View>
        ))}
      </View>
      <View style={panelStyle}>
        {heading('Next reminders', 'Upcoming dates from this schedule, not confirmed payments.')}
        {dates.length ? (
          dates.map((at) => (
            <View
              key={at}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 11,
                borderTopWidth: 1,
                borderColor: tokens.borderSubtle,
              }}
            >
              <CalendarDays size={22} color={tokens.primary} />
              <View style={{ flex: 1, gap: 3 }}>
                <Typography variant="small">{dateText(at)}</Typography>
                <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                  In {Math.ceil((at - now) / 86_400_000)} days
                </Typography>
              </View>
              <Typography
                style={{
                  color: income ? tokens.income : tokens.expense,
                  fontFamily: 'SpaceGrotesk_600SemiBold',
                  fontSize: 15,
                }}
              >
                {amount}
              </Typography>
            </View>
          ))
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
      <View style={panelStyle}>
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
                disabled={!onOpenTransaction}
                onPress={onOpenTransaction ? () => onOpenTransaction(tx.id) : undefined}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  paddingVertical: 11,
                  borderTopWidth: 1,
                  borderColor: tokens.borderSubtle,
                  opacity: pressed && onOpenTransaction ? 0.72 : 1,
                })}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Typography variant="small">
                    {tx.occurredAt ? dateText(tx.occurredAt) : '—'}
                  </Typography>
                  <Typography
                    variant="caption"
                    numberOfLines={1}
                    style={{ color: tokens.foregroundMuted }}
                  >
                    {tx.categoryName || resolvedCategory || 'Unassigned'} ·{' '}
                    {tx.accountName || accountName || 'Account unavailable'} · {statusLabel}
                  </Typography>
                </View>
                <Typography
                  style={{
                    color: txIncome ? tokens.income : tokens.expense,
                    fontFamily: 'SpaceGrotesk_600SemiBold',
                    fontSize: 15,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {txIncome ? '+' : '−'}
                  {txAmountText(tx)}
                </Typography>
              </Pressable>
            );
          })
        ) : (
          <Typography
            variant="small"
            style={{ color: tokens.foregroundMuted, paddingVertical: 14 }}
          >
            No recorded transactions linked to this reminder yet. Use{' '}
            {income ? 'Record income' : 'Record payment'} when you want to log a cycle.
          </Typography>
        )}
      </View>
    </ScrollView>
  );
}
