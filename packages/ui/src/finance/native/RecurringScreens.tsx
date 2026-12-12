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
  };
};
export type RecurringAccountView = {
  id: string;
  name?: string;
  currency?: string;
  archivedAt?: number;
  cloudId?: string;
};
export type RecurringCreateValues = {
  name: string;
  amount: string;
  accountId: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
};
type SharedProps = { loading?: boolean; error?: string; pending?: boolean; onRetry?: () => void };
export type RecurringIndexViewProps = SharedProps & {
  rules: readonly RecurringRuleView[];
  accounts: readonly RecurringAccountView[];
  connected?: boolean;
  actionError?: string | null;
  onOpen: (id: string) => void;
  onAddAccount: () => void;
  onToggle: (rule: RecurringRuleView) => void;
  onCreate: (values: RecurringCreateValues) => Promise<boolean>;
};
export type RecurringDetailViewProps = SharedProps & {
  rule: RecurringRuleView | null;
  accountName?: string;
  actionError?: string | null;
  onBack: () => void;
  onToggle: (rule: RecurringRuleView) => void;
};
const frequencies = ['daily', 'weekly', 'monthly', 'yearly'] as const;
const dateText = (at?: number) =>
  at && Number.isFinite(at)
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(at)
    : 'Not scheduled';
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

export function RecurringIndexView({
  rules,
  accounts,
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
  const [amount, setAmount] = React.useState('');
  const [accountId, setAccountId] = React.useState('');
  const [frequency, setFrequency] = React.useState<(typeof frequencies)[number]>('monthly');
  const now = Date.now();
  const visible = rules
    .filter((rule) => rule.archivedAt === undefined)
    .slice()
    .sort((a, b) => Number(a.nextOccurrence ?? 0) - Number(b.nextOccurrence ?? 0));
  const active = visible.filter((rule) => rule.enabled);
  const displayed = visible.filter((rule) => {
    const matchesQuery = `${rule.name ?? ''} ${rule.frequency ?? ''}`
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
  async function submit() {
    if (!name.trim() || !amount.trim() || !selectedAccount) return;
    const saved = await onCreate({
      name: name.trim(),
      amount: amount.trim(),
      accountId: selectedAccount.id,
      frequency,
    });
    if (!saved) return;
    setName('');
    setAmount('');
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
              First reminder is tomorrow. Reminders do not record transactions automatically.
            </Typography>
            <Typography variant="label">Name</Typography>
            <Input
              accessibilityLabel="Recurring name"
              placeholder="Name"
              value={name}
              maxLength={80}
              onChangeText={setName}
            />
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
            <Button
              disabled={pending || !name.trim() || !amount.trim() || !selectedAccount}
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
  accountName,
  loading = false,
  error,
  actionError,
  pending = false,
  onRetry,
  onBack,
  onToggle,
}: RecurringDetailViewProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const now = Date.now();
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
  const dates = rule.enabled ? upcoming(rule, now, 5) : [];
  const frequency = rule.frequency || 'Not set';
  const normalized = frequency.charAt(0).toUpperCase() + frequency.slice(1);
  const next = dates[0] ?? rule.nextOccurrence;
  const income = rule.template?.type === 'income';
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
            </Typography>
          </View>
        </View>
        <Button variant="outline" disabled={pending} onPress={() => onToggle(rule)}>
          {rule.enabled ? 'Pause reminder' : 'Resume reminder'}
        </Button>
      </View>
      {!!actionError && (
        <Typography variant="small" style={{ color: tokens.destructive }} accessibilityRole="alert">
          {actionError}
        </Typography>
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
          ['Name', rule.name || 'Recurring reminder'],
          ['Category', 'Unassigned'],
          ['Amount', amount],
          ['Frequency', normalized],
          ['Interval', `Every ${Math.max(1, Number(rule.interval ?? 1))} ${frequency}`],
          ['Next reminder', rule.enabled ? (next ? dateText(next) : 'Not set') : 'Paused'],
          ['Created on', rule.createdAt ? dateText(rule.createdAt) : 'Not available'],
          ['Account', accountName || 'Account unavailable'],
          ['Behavior', rule.autoCreate ? 'Automatic transaction' : 'Reminder only'],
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
        {heading('Transaction history', 'Recorded transactions associated with this reminder.')}
        <Typography variant="small" style={{ color: tokens.foregroundMuted, paddingVertical: 14 }}>
          This reminder does not have linked transaction history. Past reminder dates are not
          recorded payments.
        </Typography>
      </View>
    </ScrollView>
  );
}
