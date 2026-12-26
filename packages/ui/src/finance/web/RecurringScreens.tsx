'use client';
import React from 'react';
import {
  ArrowLeft,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Repeat2,
  Search,
  Plus,
  ChevronRight,
  Wallet,
} from 'lucide-react';
import { Button, CustomSelect } from '@finapp/ui/web';
import { formatMinor } from '../money';
import { nextOccurrence, type Recurrence } from '@convex/recurring/domain';
import { FinanceEmptyState } from './FinanceEmptyState';
import styles from './RecurringLayout.module.css';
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
    merchant?: string;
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
  onToggle: (rule: RecurringRuleView) => void;
  onCreate: (values: RecurringCreateValues) => Promise<boolean>;
  onAddAccount?: () => void;
};
export type RecurringDetailViewProps = SharedProps & {
  rule: RecurringRuleView | null;
  accounts?: readonly RecurringAccountView[];
  categories?: readonly RecurringCategoryView[];
  transactions?: readonly RecurringLinkedTransactionView[];
  accountName?: string;
  accountCurrency?: string;
  categoryName?: string;
  categoryIcon?: string;
  merchant?: string;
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

function formatDateLabel(at: number): string {
  return new Date(at).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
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
  if (!at || !['daily', 'weekly', 'monthly', 'yearly', 'custom'].includes(rule.frequency ?? ''))
    return [];
  let guard = 0;
  while (at <= now && guard++ < 1024)
    at = nextOccurrence(at, rule.frequency as Recurrence, Math.max(1, Number(rule.interval ?? 1)));
  const dates: number[] = [];
  while (at > now && dates.length < count) {
    dates.push(at);
    at = nextOccurrence(at, rule.frequency as Recurrence, Math.max(1, Number(rule.interval ?? 1)));
  }
  return dates;
}
function amountText(rule: RecurringRuleView) {
  try {
    return rule.template?.amountMinor !== undefined && rule.template.currency
      ? formatMinor(BigInt(rule.template.amountMinor), rule.template.currency)
      : '—';
  } catch {
    return '—';
  }
}
function txAmountText(tx: RecurringLinkedTransactionView) {
  try {
    return tx.amountMinor !== undefined && tx.currency
      ? formatMinor(BigInt(tx.amountMinor), tx.currency)
      : '—';
  } catch {
    return '—';
  }
}
function estimate(rule: RecurringRuleView, months: number) {
  try {
    const amount = BigInt(rule.template?.amountMinor ?? 0);
    const interval = Math.max(1, Number(rule.interval ?? 1));
    switch (rule.frequency) {
      case 'daily':
      case 'custom':
        return amount * BigInt(Math.floor((months === 12 ? 365 : 30) / interval));
      case 'weekly':
        return amount * BigInt(Math.floor((months === 12 ? 52 : 4) / interval));
      case 'monthly':
        return (amount * BigInt(months)) / BigInt(interval);
      case 'yearly':
        return (amount * BigInt(months)) / BigInt(12 * interval);
      default:
        return 0n;
    }
  } catch {
    return 0n;
  }
}
type RecurringMetric = {
  label: string;
  value: string;
  note: string;
  icon: typeof Repeat2;
  tone?: string;
};

function RecurringMetrics({ metrics }: { metrics: readonly RecurringMetric[] }) {
  return (
    <dl className={styles.metrics}>
      {metrics.map(({ label, value, note, icon: Icon, tone }) => (
        <div className={styles.metric} key={label}>
          <dt>
            <Icon size={15} aria-hidden="true" />
            {label}
          </dt>
          <dd className={tone}>{value}</dd>
          <dd className={styles.metricNote}>{note}</dd>
        </div>
      ))}
    </dl>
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
    <label className={styles.field}>
      <span>Amount</span>
      <span className={styles.amountField}>
        <span aria-hidden="true">{currency === 'INR' ? '₹' : currency}</span>
        <input
          aria-label={`Amount in ${currency}`}
          inputMode="decimal"
          className={styles.input}
          value={value}
          placeholder="0"
          onChange={(event) => onChangeText(event.target.value)}
        />
      </span>
    </label>
  );
}

function focusForm(form: HTMLFormElement | null) {
  form?.focus();
}

export function RecurringIndexView(p: RecurringIndexViewProps) {
  const [adding, setAdding] = React.useState(false),
    [query, setQuery] = React.useState(''),
    [filter, setFilter] = React.useState<'all' | 'expenses' | 'income' | 'active'>('all');
  const [name, setName] = React.useState(''),
    [type, setType] = React.useState<'expense' | 'income'>('expense'),
    [amount, setAmount] = React.useState(''),
    [accountId, setAccountId] = React.useState(''),
    [categoryId, setCategoryId] = React.useState(''),
    [frequency, setFrequency] = React.useState<RecurringCreateValues['frequency']>('monthly'),
    [firstDueDate, setFirstDueDate] = React.useState(tomorrowDateInput),
    [note, setNote] = React.useState('');
  const now = Date.now(),
    visible = p.rules
      .filter((r) => r.archivedAt === undefined)
      .sort((a, b) => Number(a.nextOccurrence ?? 0) - Number(b.nextOccurrence ?? 0)),
    active = visible.filter((r) => r.enabled);
  const incomeCount = visible.filter((r) => r.template?.type === 'income').length;
  const filterCounts = {
    all: visible.length,
    expenses: visible.length - incomeCount,
    income: incomeCount,
    active: active.length,
  };
  const queryKey = query.trim().toLocaleLowerCase();
  const currency = active.find((r) => r.template?.currency)?.template?.currency;
  const expenses = active.filter(
      (r) => r.template?.type !== 'income' && r.template?.currency === currency,
    ),
    income = active.filter(
      (r) => r.template?.type === 'income' && r.template?.currency === currency,
    );
  const displayed = visible.filter((r) => {
    const categoryLabel = resolveCategoryName(p.categories, r.template?.categoryId) ?? '';
    return (
      `${r.name ?? ''} ${r.frequency ?? ''} ${categoryLabel}`
        .toLocaleLowerCase()
        .includes(queryKey) &&
      (filter === 'all' ||
        (filter === 'active' && r.enabled) ||
        (filter === 'income' && r.template?.type === 'income') ||
        (filter === 'expenses' && r.template?.type !== 'income'))
    );
  });
  const accounts = p.accounts.filter((a) => a.archivedAt === undefined),
    account = accounts.find((a) => a.id === accountId);
  const availableCategories = (p.categories ?? []).filter(
    (c) => c.archivedAt === undefined && (!c.kind || c.kind === type),
  );
  const parsedFirstDue = parseDateInputToTimestamp(firstDueDate, true);
  const schedulePreview = parsedFirstDue
    ? `First reminder on ${formatDateLabel(parsedFirstDue)} · Repeats ${frequency} · Reminder only — does not record transactions automatically.`
    : 'Choose a future first due date. Reminders do not record transactions automatically.';

  function handleTypeChange(nextType: 'expense' | 'income') {
    setType(nextType);
    if (categoryId) {
      const stillValid = (p.categories ?? []).some(
        (c) =>
          (c.id === categoryId || c.cloudId === categoryId) &&
          c.archivedAt === undefined &&
          (!c.kind || c.kind === nextType),
      );
      if (!stillValid) setCategoryId('');
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !amount.trim() || !account || !parsedFirstDue) return;
    if (
      await p.onCreate({
        name: name.trim(),
        type,
        amount: amount.trim(),
        accountId: account.id,
        categoryId: categoryId || undefined,
        frequency,
        nextOccurrence: parsedFirstDue,
        note: note.trim() || undefined,
      })
    ) {
      setAdding(false);
      setName('');
      setType('expense');
      setAmount('');
      setCategoryId('');
      setNote('');
      setFirstDueDate(tomorrowDateInput());
    }
  }
  const metrics: RecurringMetric[] = [
    {
      label: 'Total recurring',
      value: String(visible.length),
      note: `${filterCounts.expenses} expenses · ${incomeCount} income`,
      icon: Repeat2,
    },
    {
      label: 'Monthly expenses',
      value: currency
        ? formatMinor(
            expenses.reduce((sum, r) => sum + estimate(r, 1), 0n),
            currency,
          )
        : '—',
      note: currency ? `${currency} · Monthly estimate` : 'Monthly estimate',
      icon: ArrowDownRight,
      tone: styles.expense,
    },
    {
      label: 'Monthly income',
      value: currency
        ? formatMinor(
            income.reduce((sum, r) => sum + estimate(r, 1), 0n),
            currency,
          )
        : '—',
      note: currency ? `${currency} · Monthly estimate` : 'Monthly estimate',
      icon: ArrowUpRight,
      tone: styles.income,
    },
    {
      label: 'Upcoming this week',
      value: String(
        active.flatMap((r) => upcoming(r, now, 1)).filter((at) => at <= now + 7 * 86400000).length,
      ),
      note: 'Active reminder dates',
      icon: CalendarDays,
    },
  ];
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <h1 className={styles.heading}>Recurring</h1>
          <p className={styles.subtitle}>Subscriptions, bills and recurring income.</p>
        </div>
        {!adding && (
          <Button
            disabled={p.loading || !!p.error || p.pending}
            onPress={() => setAdding(true)}
            aria-label="Add recurring reminder"
          >
            <Plus size={17} aria-hidden="true" />
            <span>Add reminder</span>
          </Button>
        )}
      </header>
      {p.connected === false && (
        <p className={styles.help}>Offline: showing reminders saved on this device.</p>
      )}
      {p.actionError && (
        <p role="alert" className={styles.error}>
          {p.actionError}
        </p>
      )}
      {adding && (
        <form
          ref={focusForm}
          tabIndex={-1}
          aria-label="New recurring reminder"
          className={styles.form}
          onSubmit={submit}
        >
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>New recurring reminder</h2>
            <Button type="button" variant="ghost" onPress={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
          <div className={styles.fields}>
            <label className={styles.field}>
              <span>Name</span>
              <input
                className={styles.input}
                aria-label="Recurring name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label className={styles.field}>
              <span>Type</span>
              <CustomSelect
                aria-label="Recurring type"
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as 'expense' | 'income')}
              >
                {recurringTypes.map((t) => (
                  <option key={t} value={t}>
                    {t === 'income' ? 'Income' : 'Expense'}
                  </option>
                ))}
              </CustomSelect>
            </label>
            <RecurringAmountField
              currency={account?.currency ?? 'INR'}
              value={amount}
              onChangeText={setAmount}
            />
            <label className={styles.field}>
              <span>Account</span>
              <CustomSelect
                aria-label="Recurring account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">Choose account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name ?? 'Account'} · {a.currency ?? 'INR'}
                  </option>
                ))}
              </CustomSelect>
            </label>
            <label className={styles.field}>
              <span>Category</span>
              <CustomSelect
                aria-label="Recurring category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {availableCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name ?? 'Category'}
                  </option>
                ))}
              </CustomSelect>
            </label>
            <label className={styles.field}>
              <span>Note (optional)</span>
              <input
                className={styles.input}
                aria-label="Recurring note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                placeholder="Optional note"
              />
            </label>
          </div>
          {!accounts.length && (
            <Button type="button" variant="outline" onPress={p.onAddAccount}>
              Add an account
            </Button>
          )}
          <fieldset className={styles.scheduleFields}>
            <legend>Schedule</legend>
            <div className={styles.fields}>
              <label className={styles.field}>
                <span>Frequency</span>
                <CustomSelect
                  aria-label="Recurring frequency"
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as typeof frequency)}
                >
                  {frequencies.map((f) => (
                    <option key={f} value={f}>
                      {f[0]!.toUpperCase() + f.slice(1)}
                    </option>
                  ))}
                </CustomSelect>
              </label>
              <label className={styles.field}>
                <span>First due date</span>
                <input
                  type="date"
                  className={styles.input}
                  aria-label="First due date"
                  min={toDateInputValue(now)}
                  value={firstDueDate}
                  onChange={(e) => setFirstDueDate(e.target.value)}
                  required
                />
              </label>
            </div>
            <p className={styles.help}>{schedulePreview}</p>
          </fieldset>
          <footer className={styles.footer}>
            <Button
              type="submit"
              disabled={p.pending || !name.trim() || !amount.trim() || !account || !parsedFirstDue}
            >
              {p.pending ? 'Saving…' : 'Create reminder'}
            </Button>
          </footer>
        </form>
      )}
      <RecurringMetrics metrics={metrics} />
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Your reminders</h2>
          <label className={styles.search}>
            <Search size={18} aria-hidden="true" />
            <input
              aria-label="Search recurring"
              className={styles.input}
              type="search"
              placeholder="Search recurring…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        <div className={styles.tabs} role="group" aria-label="Filter reminders">
          {(['all', 'expenses', 'income', 'active'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={styles.filter}
              onClick={() => setFilter(f)}
            >
              {f[0]!.toUpperCase() + f.slice(1)} ({filterCounts[f]})
            </button>
          ))}
        </div>
        {p.loading ? (
          <p className={styles.empty} role="status">
            Loading recurring reminders…
          </p>
        ) : p.error ? (
          <div role="alert">
            <p className={styles.error}>{p.error}</p>
            <Button variant="outline" onPress={p.onRetry}>
              Retry
            </Button>
          </div>
        ) : displayed.length ? (
          <ul className={styles.ledger} role="list">
            {displayed.map((r) => {
              const at = upcoming(r, now, 1)[0] ?? r.nextOccurrence;
              const categoryLabel =
                resolveCategoryName(p.categories, r.template?.categoryId) ?? 'Unassigned';
              const title = r.name || 'Recurring reminder';
              const isIncome = r.template?.type === 'income';
              const value = amountText(r);
              const accountLabel =
                p.accounts.find(
                  (a) => a.id === r.template?.accountId || a.cloudId === r.template?.accountId,
                )?.name ?? 'Account unavailable';
              return (
                <li key={r.id} className={styles.rule}>
                  <button
                    type="button"
                    className={styles.openRow}
                    aria-label={`Open ${title}`}
                    onClick={() => p.onOpen(r.id)}
                  >
                    <span className={styles.moneyRow}>
                      <span className={styles.identity}>
                        <span className={styles.tile}>
                          <Repeat2 size={17} aria-hidden="true" />
                        </span>
                        <span className={styles.rowText}>
                          <strong>{title}</strong>
                          <small>{isIncome ? 'Recurring income' : 'Recurring expense'}</small>
                          <small>
                            {categoryLabel} · {accountLabel}
                          </small>
                        </span>
                      </span>
                      <strong
                        className={`${styles.amount} ${isIncome ? styles.income : styles.expense}`}
                      >
                        {value === '—' ? value : `${isIncome ? '+' : '−'}${value}`}
                      </strong>
                    </span>
                    <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />
                  </button>
                  <div className={styles.ruleFooter}>
                    <span className={styles.cadence}>
                      {formatFrequencyInterval(r.frequency, r.interval)} ·{' '}
                      {r.enabled ? (at ? formatDateLabel(at) : 'Not set') : 'Paused'}
                    </span>
                    <Button
                      variant={r.enabled ? 'ghost' : 'secondary'}
                      className={styles.toggle}
                      disabled={p.pending}
                      aria-label={`${r.enabled ? 'Pause' : 'Resume'} ${title}`}
                      onPress={() => p.onToggle(r)}
                    >
                      {r.enabled ? 'Pause' : 'Resume'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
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
      </section>
    </div>
  );
}
export function RecurringDetailView(p: RecurringDetailViewProps) {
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

  if (p.loading)
    return (
      <div className={styles.page}>
        <p role="status">Loading recurring schedule…</p>
      </div>
    );
  if (p.error || !p.rule)
    return (
      <div className={styles.page}>
        <button type="button" className={styles.back} onClick={p.onBack}>
          <ArrowLeft size={17} aria-hidden="true" />
          Back to Recurring
        </button>
        <section className={styles.section}>
          <h1 className={styles.sectionTitle}>
            {p.error ? 'Schedule unavailable' : 'Schedule not found'}
          </h1>
          <p role={p.error ? 'alert' : undefined} className={styles.subtitle}>
            {p.error || 'This reminder was removed or is not available to your account.'}
          </p>
          {p.error && (
            <Button variant="outline" onPress={p.onRetry}>
              Retry
            </Button>
          )}
        </section>
      </div>
    );

  const r = p.rule;
  const isIncome = r.template?.type === 'income';
  const amount = amountText(r);
  const dates = r.enabled ? upcoming(r, now, 3) : [];
  const frequency = r.frequency ?? 'Not set';
  const normalized = frequency[0]!.toUpperCase() + frequency.slice(1);
  const next = dates[0] ?? r.nextOccurrence;
  const resolvedCategory =
    p.categoryName || resolveCategoryName(p.categories, r.template?.categoryId);
  const activeAccounts = (p.accounts ?? []).filter((a) => a.archivedAt === undefined);
  const editAccount = activeAccounts.find(
    (a) => a.id === editAccountId || a.cloudId === editAccountId,
  );
  const editCategories = (p.categories ?? []).filter(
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

  function openEdit() {
    setRecording(false);
    setEditName(r.name ?? '');
    setEditType(r.template?.type === 'income' ? 'income' : 'expense');
    setEditAmount(minorToInputString(r.template?.amountMinor, r.template?.currency ?? 'INR'));
    const matchedAccount = activeAccounts.find(
      (a) => a.id === r.template?.accountId || a.cloudId === r.template?.accountId,
    );
    setEditAccountId(matchedAccount?.id ?? r.template?.accountId ?? '');
    const matchedCategory = (p.categories ?? []).find(
      (c) => c.id === r.template?.categoryId || c.cloudId === r.template?.categoryId,
    );
    setEditCategoryId(matchedCategory?.id ?? '');
    setEditFrequency(
      (frequencies.includes(r.frequency as RecurringUpdateValues['frequency'])
        ? r.frequency
        : 'monthly') as RecurringUpdateValues['frequency'],
    );
    setEditInterval(String(Math.max(1, Number(r.interval ?? 1))));
    setEditNextDue(toDateInputValue(r.nextOccurrence ?? Date.now() + 86400000));
    setEditNote(r.template?.note ?? p.note ?? '');
    setEditing(true);
  }

  function openRecord() {
    setEditing(false);
    setRecordAmount(minorToInputString(r.template?.amountMinor, r.template?.currency ?? 'INR'));
    setRecordDate(toDateInputValue(Date.now()));
    setRecordNote(r.template?.note ?? p.note ?? '');
    setRecording(true);
  }

  async function submitEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!p.onUpdate || !editValid || !editAccount || parsedEditDue === null) return;
    const saved = await p.onUpdate({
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

  async function submitRecord(event: React.FormEvent) {
    event.preventDefault();
    if (!p.onRecord || !recordValid || parsedRecordDate === null) return;
    const saved = await p.onRecord({
      amount: recordAmount.trim(),
      occurredAt: parsedRecordDate,
      note: recordNote.trim() || undefined,
    });
    if (saved) setRecording(false);
  }

  const resolvedAccountName =
    p.accountName ??
    (p.accounts ?? []).find(
      (a) => a.id === r.template?.accountId || a.cloudId === r.template?.accountId,
    )?.name;
  const accountDisplay = resolvedAccountName
    ? r.template?.currency
      ? `${resolvedAccountName} · ${r.template.currency}`
      : resolvedAccountName
    : 'Account unavailable';

  const metrics: RecurringMetric[] = [
    {
      label: `${normalized} amount`,
      value: amount,
      note: 'Per occurrence',
      icon: Wallet,
      tone: isIncome ? styles.income : styles.expense,
    },
    {
      label: 'Next reminder',
      value: r.enabled ? (next ? formatDateLabel(next) : 'Not set') : 'Paused',
      note: 'Reminder date, not a scheduled payment',
      icon: CalendarDays,
      tone: undefined,
    },
    {
      label: 'Status',
      value: r.enabled ? 'Active' : 'Paused',
      note: r.autoCreate ? 'Automatic transaction' : 'Reminder only',
      icon: Repeat2,
      tone: r.enabled ? styles.income : undefined,
    },
    {
      label: 'Yearly estimate',
      value: r.template?.currency ? formatMinor(estimate(r, 12), r.template.currency) : '—',
      note: 'Based on reminder frequency',
      icon: CalendarDays,
    },
  ];
  const linkedTransactions = p.transactions ?? [];
  const openTransaction = p.onOpenTransaction;

  return (
    <div className={styles.page}>
      <button type="button" className={styles.back} onClick={p.onBack}>
        <ArrowLeft size={17} aria-hidden="true" />
        Back to Recurring
      </button>
      <header className={styles.detailHeader}>
        <div className={styles.identity}>
          <span className={`${styles.tile} ${styles.heroTile}`}>
            <Repeat2 size={23} aria-hidden="true" />
          </span>
          <div>
            <h1 className={styles.heading}>{r.name || 'Recurring reminder'}</h1>
            <p className={styles.subtitle}>
              {normalized} schedule · {isIncome ? 'Recurring income' : 'Recurring expense'}
              {resolvedCategory ? ` · ${resolvedCategory}` : ''}
            </p>
          </div>
        </div>
        <div className={styles.actions}>
          {p.onRecord && (
            <Button className={styles.primaryAction} disabled={p.pending} onPress={openRecord}>
              {isIncome ? 'Record income' : 'Record payment'}
            </Button>
          )}
          {p.onUpdate && (
            <Button variant="outline" disabled={p.pending} onPress={openEdit}>
              Edit reminder
            </Button>
          )}
          <Button
            variant={r.enabled ? 'outline' : 'secondary'}
            disabled={p.pending}
            onPress={() => p.onToggle(r)}
          >
            {r.enabled ? 'Pause reminder' : 'Resume reminder'}
          </Button>
        </div>
      </header>
      {p.actionError && (
        <p role="alert" className={styles.error}>
          {p.actionError}
        </p>
      )}
      {recording && p.onRecord && (
        <form
          ref={focusForm}
          tabIndex={-1}
          aria-label={isIncome ? 'Record income' : 'Record payment'}
          className={styles.form}
          onSubmit={submitRecord}
        >
          <div className={styles.sectionHeader}>
            <div>
              <h2 className={styles.sectionTitle}>
                {isIncome ? 'Record income' : 'Record payment'}
              </h2>
              <p className={styles.subtitle}>
                Creates a linked transaction and advances the next due date by one interval.
              </p>
            </div>
            <Button type="button" variant="ghost" onPress={() => setRecording(false)}>
              Cancel
            </Button>
          </div>
          <div className={styles.fields}>
            <RecurringAmountField
              currency={r.template?.currency ?? p.accountCurrency ?? 'INR'}
              value={recordAmount}
              onChangeText={setRecordAmount}
            />
            <label className={styles.field}>
              <span>Date</span>
              <input
                type="date"
                className={styles.input}
                aria-label="Transaction date"
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
                required
              />
            </label>
            <label className={`${styles.field} ${styles.wide}`}>
              <span>Note (optional)</span>
              <input
                className={styles.input}
                aria-label="Transaction note"
                value={recordNote}
                onChange={(e) => setRecordNote(e.target.value)}
                maxLength={500}
              />
            </label>
          </div>
          <footer className={styles.footer}>
            <Button type="submit" disabled={p.pending || !recordValid}>
              {p.pending ? 'Recording…' : isIncome ? 'Confirm income' : 'Confirm payment'}
            </Button>
          </footer>
        </form>
      )}
      {editing && p.onUpdate && (
        <form
          ref={focusForm}
          tabIndex={-1}
          aria-label="Edit reminder"
          className={styles.form}
          onSubmit={submitEdit}
        >
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Edit reminder</h2>
            <Button type="button" variant="ghost" onPress={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
          <div className={styles.fields}>
            <label className={styles.field}>
              <span>Name</span>
              <input
                className={styles.input}
                aria-label="Edit recurring name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label className={styles.field}>
              <span>Type</span>
              <CustomSelect
                aria-label="Edit recurring type"
                value={editType}
                onChange={(e) => {
                  const nextType = e.target.value as 'expense' | 'income';
                  setEditType(nextType);
                  if (editCategoryId) {
                    const valid = (p.categories ?? []).some(
                      (c) =>
                        (c.id === editCategoryId || c.cloudId === editCategoryId) &&
                        c.archivedAt === undefined &&
                        (!c.kind || c.kind === nextType),
                    );
                    if (!valid) setEditCategoryId('');
                  }
                }}
              >
                {recurringTypes.map((t) => (
                  <option key={t} value={t}>
                    {t === 'income' ? 'Income' : 'Expense'}
                  </option>
                ))}
              </CustomSelect>
            </label>
            <RecurringAmountField
              currency={editAccount?.currency ?? r.template?.currency ?? 'INR'}
              value={editAmount}
              onChangeText={setEditAmount}
            />
            <label className={styles.field}>
              <span>Account</span>
              <CustomSelect
                aria-label="Edit recurring account"
                value={editAccountId}
                onChange={(e) => setEditAccountId(e.target.value)}
              >
                <option value="">Choose account</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name ?? 'Account'} · {a.currency ?? 'INR'}
                  </option>
                ))}
              </CustomSelect>
            </label>
            <label className={styles.field}>
              <span>Category</span>
              <CustomSelect
                aria-label="Edit recurring category"
                value={editCategoryId}
                onChange={(e) => setEditCategoryId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {editCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name ?? 'Category'}
                  </option>
                ))}
              </CustomSelect>
            </label>
            <label className={styles.field}>
              <span>Note (optional)</span>
              <input
                className={styles.input}
                aria-label="Edit recurring note"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                maxLength={500}
              />
            </label>
          </div>
          <fieldset className={styles.scheduleFields}>
            <legend>Schedule</legend>
            <div className={styles.fields}>
              <label className={styles.field}>
                <span>Frequency</span>
                <CustomSelect
                  aria-label="Edit recurring frequency"
                  value={editFrequency}
                  onChange={(e) =>
                    setEditFrequency(e.target.value as RecurringUpdateValues['frequency'])
                  }
                >
                  {frequencies.map((f) => (
                    <option key={f} value={f}>
                      {f[0]!.toUpperCase() + f.slice(1)}
                    </option>
                  ))}
                </CustomSelect>
              </label>
              <label className={styles.field}>
                <span>Interval</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  className={styles.input}
                  aria-label="Edit recurring interval"
                  value={editInterval}
                  onChange={(e) => setEditInterval(e.target.value)}
                  required
                />
              </label>
              <label className={`${styles.field} ${styles.wide}`}>
                <span>Next due date</span>
                <input
                  type="date"
                  className={styles.input}
                  aria-label="Edit next due date"
                  value={editNextDue}
                  onChange={(e) => setEditNextDue(e.target.value)}
                  required
                />
              </label>
            </div>
            <p className={styles.help}>
              {parsedEditDue
                ? `Next reminder on ${formatDateLabel(parsedEditDue)} · ${formatFrequencyInterval(editFrequency, parsedEditInterval)} · Reminder only.`
                : 'Choose a valid due date.'}
            </p>
          </fieldset>
          <footer className={styles.footer}>
            <Button type="submit" disabled={p.pending || !editValid}>
              {p.pending ? 'Saving…' : 'Save changes'}
            </Button>
          </footer>
        </form>
      )}
      <RecurringMetrics metrics={metrics} />
      <div className={styles.detailColumns}>
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Next reminders</h2>
          <p className={styles.subtitle}>Upcoming dates, not confirmed payments.</p>
          {dates.length ? (
            <ol className={`${styles.ledger} ${styles.timeline}`} role="list">
              {dates.map((at) => (
                <li key={at} className={styles.moneyRow}>
                  <span className={styles.identity}>
                    <span className={styles.tile}>
                      <CalendarDays size={17} aria-hidden="true" />
                    </span>
                    <span className={styles.rowText}>
                      <strong>{formatDateLabel(at)}</strong>
                      <small>In {Math.max(1, Math.ceil((at - now) / 86400000))} days</small>
                    </span>
                  </span>
                  <strong
                    className={`${styles.amount} ${isIncome ? styles.income : styles.expense}`}
                  >
                    {amount}
                  </strong>
                </li>
              ))}
            </ol>
          ) : (
            <FinanceEmptyState
              kind="recurring"
              compact
              title={r.enabled ? 'No upcoming reminder date' : 'Reminder paused'}
              description={
                r.enabled
                  ? 'A valid upcoming date is not available for this schedule.'
                  : 'Resume this reminder to see upcoming dates.'
              }
            />
          )}
        </section>
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Recurring details</h2>
          <dl className={styles.details}>
            <dt>Type</dt>
            <dd>{isIncome ? 'Recurring income' : 'Recurring expense'}</dd>
            <dt>Category</dt>
            <dd>{resolvedCategory || 'Unassigned'}</dd>
            <dt>Account</dt>
            <dd>{accountDisplay}</dd>
            <dt>Frequency</dt>
            <dd>{formatFrequencyInterval(r.frequency, r.interval)}</dd>
            <dt>Next due</dt>
            <dd>{r.enabled ? (next ? formatDateLabel(next) : 'Not set') : 'Paused'}</dd>
            <dt>Behavior</dt>
            <dd>{r.autoCreate ? 'Automatic transaction' : 'Reminder only'}</dd>
            {(r.template?.note || p.note) && (
              <>
                <dt>Note</dt>
                <dd>{r.template?.note || p.note}</dd>
              </>
            )}
          </dl>
        </section>
      </div>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Transaction history</h2>
        <p className={styles.subtitle}>Recorded transactions linked to this reminder.</p>
        {linkedTransactions.length ? (
          <ul className={styles.ledger} role="list">
            {linkedTransactions.map((tx) => {
              const txIncome = tx.type === 'income';
              const statusLabel = tx.status
                ? tx.status[0]!.toUpperCase() + tx.status.slice(1)
                : 'Posted';
              const content = (
                <span className={styles.moneyRow}>
                  <span className={styles.rowText}>
                    <strong>
                      {tx.title || (txIncome ? 'Recorded income' : 'Recorded payment')}
                    </strong>
                    <small>
                      {tx.occurredAt ? formatDateLabel(tx.occurredAt) : '—'} · {statusLabel}
                    </small>
                    <small>
                      {tx.categoryName || resolvedCategory || 'Unassigned'} ·{' '}
                      {tx.accountName || resolvedAccountName || 'Account unavailable'}
                    </small>
                  </span>
                  <strong
                    className={`${styles.amount} ${txIncome ? styles.income : styles.expense}`}
                  >
                    {txIncome ? '+' : '−'}
                    {txAmountText(tx)}
                  </strong>
                </span>
              );
              return (
                <li key={tx.id}>
                  {openTransaction ? (
                    <button
                      type="button"
                      className={styles.openRow}
                      onClick={() => openTransaction(tx.id)}
                    >
                      {content}
                      <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />
                    </button>
                  ) : (
                    <div className={styles.readOnlyRow}>{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className={styles.empty}>
            No recorded transactions linked to this reminder yet.
            {p.onRecord && (
              <>
                {' Use '}
                <strong>{isIncome ? 'Record income' : 'Record payment'}</strong> when you want to
                log a cycle.
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
