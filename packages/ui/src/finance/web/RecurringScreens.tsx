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
import {
  Button,
  CustomSelect,
  InteractiveTableRow,
  InteractiveTableRowAction,
} from '@finapp/ui/web';
import { CurrencyInput } from './CurrencyInput';
import { formatMinor } from '../money';
import { nextOccurrence, type Recurrence } from '@convex/recurring/domain';
import { FinanceEmptyState } from './FinanceEmptyState';
import styles from './Transactions.module.css';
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
      .slice()
      .sort((a, b) => Number(a.nextOccurrence ?? 0) - Number(b.nextOccurrence ?? 0)),
    active = visible.filter((r) => r.enabled);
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
        .includes(query.trim().toLocaleLowerCase()) &&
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
  const metrics = [
    {
      label: 'Total recurring',
      value: String(visible.length),
      note: `${visible.filter((r) => r.template?.type !== 'income').length} expenses · ${visible.filter((r) => r.template?.type === 'income').length} income`,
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
      note: `${currency ?? ''} · estimated from active reminders`,
      icon: ArrowDownRight,
    },
    {
      label: 'Monthly income',
      value: currency
        ? formatMinor(
            income.reduce((sum, r) => sum + estimate(r, 1), 0n),
            currency,
          )
        : '—',
      note: `${currency ?? ''} · estimated from active reminders`,
      icon: ArrowUpRight,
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
        <div>
          <h1 className={styles.heading}>Recurring</h1>
          <p className={styles.subtitle}>Manage your subscriptions, bills and recurring income.</p>
        </div>
        <label className={styles.search}>
          <Search size={19} />
          <input
            aria-label="Search recurring"
            className={styles.input}
            placeholder="Search recurring…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>
      <section className={styles.metrics}>
        {metrics.map(({ label, value, note, icon: Icon }) => (
          <div className={styles.metric} key={label}>
            <span className={styles.tile}>
              <Icon size={28} />
            </span>
            <div>
              <p>{label}</p>
              <strong
                className={
                  label === 'Monthly expenses'
                    ? styles.expense
                    : label === 'Monthly income'
                      ? styles.income
                      : undefined
                }
              >
                {value}
              </strong>
              <small>{note}</small>
            </div>
          </div>
        ))}
      </section>
      {p.connected === false && (
        <p className={styles.help}>Offline: showing reminders saved on this device.</p>
      )}
      {p.actionError && (
        <p role="alert" className={styles.error}>
          {p.actionError}
        </p>
      )}
      {adding && (
        <form className={`${styles.panel} ${styles.form}`} onSubmit={submit}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>New recurring reminder</h2>
            <Button type="button" variant="ghost" onPress={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
          <p className={styles.help}>{schedulePreview}</p>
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
            <div className={styles.field}>
              <span>Amount</span>
              <CurrencyInput
                currency={account?.currency ?? 'INR'}
                value={amount}
                onChangeText={setAmount}
              />
            </div>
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
      <section className={styles.panel}>
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.sectionTitle}>Your recurring transactions</h2>
            <p className={styles.subtitle}>
              View and manage all your subscriptions, bills and recurring income.
            </p>
          </div>
          <div className={styles.tabs}>
            {(['all', 'expenses', 'income', 'active'] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className={`${styles.typeButton} ${filter === f ? styles.activeTab : ''}`}
                onClick={() => setFilter(f)}
              >
                {f[0]!.toUpperCase() + f.slice(1)} (
                {f === 'all'
                  ? visible.length
                  : f === 'active'
                    ? active.length
                    : visible.filter((r) =>
                        f === 'income'
                          ? r.template?.type === 'income'
                          : r.template?.type !== 'income',
                      ).length}
                )
              </button>
            ))}
          </div>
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
          <div style={{ overflowX: 'auto' }}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Merchant / Title</th>
                  <th scope="col">Category</th>
                  <th scope="col">Account</th>
                  <th scope="col">Frequency</th>
                  <th scope="col">Next due</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Amount
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="finapp-sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayed.map((r, index) => {
                  const at = upcoming(r, now, 1)[0] ?? r.nextOccurrence;
                  const categoryLabel =
                    resolveCategoryName(p.categories, r.template?.categoryId) ?? 'Unassigned';
                  const title = r.name || 'Recurring reminder';
                  return (
                    <InteractiveTableRow key={r.id} onActivate={() => p.onOpen(r.id)}>
                      <td>{index + 1}</td>
                      <td>
                        <InteractiveTableRowAction
                          aria-label={`Open ${title}`}
                          onClick={() => p.onOpen(r.id)}
                        >
                          <span className={styles.identity}>
                            <span className={styles.tile} style={{ width: 36, height: 36 }}>
                              <Repeat2 size={19} aria-hidden="true" />
                            </span>
                            <span>
                              <strong>{title}</strong>
                              <small>
                                {r.template?.type === 'income'
                                  ? 'Recurring income'
                                  : 'Recurring expense'}
                              </small>
                            </span>
                          </span>
                        </InteractiveTableRowAction>
                      </td>
                      <td>{categoryLabel}</td>
                      <td>
                        {p.accounts.find(
                          (a) =>
                            a.id === r.template?.accountId || a.cloudId === r.template?.accountId,
                        )?.name ?? 'Account unavailable'}
                      </td>
                      <td>
                        {r.interval && r.interval > 1 ? `Every ${r.interval} ` : ''}
                        {r.frequency ?? 'Not set'}
                      </td>
                      <td>{r.enabled ? (at ? formatDateLabel(at) : 'Not set') : 'Paused'}</td>
                      <td
                        className={`${styles.amount} ${r.template?.type === 'income' ? styles.income : styles.expense}`}
                      >
                        {r.template?.type === 'income' ? '+' : '−'}
                        {amountText(r)}
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={p.pending}
                          aria-label={`${r.enabled ? 'Pause' : 'Resume'} ${r.name ?? 'reminder'}`}
                          className={`${styles.badge} ${!r.enabled ? styles.paused : ''}`}
                          style={{ border: 0, cursor: 'pointer' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            p.onToggle(r);
                          }}
                        >
                          {r.enabled ? 'Active' : 'Paused'}
                        </button>
                      </td>
                      <td>
                        <ChevronRight size={17} aria-hidden="true" />
                      </td>
                    </InteractiveTableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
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
      {!adding && (
        <button
          className={styles.fab}
          disabled={p.loading || !!p.error || p.pending}
          onClick={() => setAdding(true)}
          aria-label="Add recurring reminder"
        >
          <Plus size={30} />
        </button>
      )}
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
        <button className={styles.back} onClick={p.onBack}>
          <ArrowLeft size={17} />
          Back to Recurring
        </button>
        <section className={styles.panel}>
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

  const metrics = [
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
      value: r.enabled ? 'Active · Reminder only' : 'Paused · Reminder only',
      note: r.template?.currency
        ? `${formatMinor(estimate(r, 12), r.template.currency)} yearly estimate`
        : 'Reminder only',
      icon: Repeat2,
      tone: r.enabled ? styles.income : undefined,
    },
  ];
  const linkedTransactions = p.transactions ?? [];

  return (
    <div className={styles.page}>
      <button className={styles.back} onClick={p.onBack}>
        <ArrowLeft size={17} />
        Back to Recurring
      </button>
      <header className={styles.header}>
        <div className={styles.identity}>
          <span className={styles.tile} style={{ width: 56, height: 56 }}>
            <Repeat2 size={28} />
          </span>
          <div>
            <h1 className={styles.heading}>{r.name || 'Recurring reminder'}</h1>
            <p className={styles.subtitle}>
              {normalized} schedule · {isIncome ? 'Recurring income' : 'Recurring expense'}
              {resolvedCategory ? ` · ${resolvedCategory}` : ''}
            </p>
          </div>
        </div>
        <div className={styles.controls}>
          {p.onRecord && (
            <Button disabled={p.pending} onPress={openRecord}>
              {isIncome ? 'Record income' : 'Record payment'}
            </Button>
          )}
          {p.onUpdate && (
            <Button variant="outline" disabled={p.pending} onPress={openEdit}>
              Edit reminder
            </Button>
          )}
          <Button variant="outline" disabled={p.pending} onPress={() => p.onToggle(r)}>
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
        <form className={`${styles.panel} ${styles.form}`} onSubmit={submitRecord}>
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
            <div className={styles.field}>
              <span>Amount</span>
              <CurrencyInput
                currency={r.template?.currency ?? p.accountCurrency ?? 'INR'}
                value={recordAmount}
                onChangeText={setRecordAmount}
              />
            </div>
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
        <form className={`${styles.panel} ${styles.form}`} onSubmit={submitEdit}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Edit reminder</h2>
            <Button type="button" variant="ghost" onPress={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
          <p className={styles.help}>
            {parsedEditDue
              ? `Next reminder on ${formatDateLabel(parsedEditDue)} · ${formatFrequencyInterval(editFrequency, parsedEditInterval)} · Reminder only.`
              : 'Choose a valid due date.'}
          </p>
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
            <div className={styles.field}>
              <span>Amount</span>
              <CurrencyInput
                currency={editAccount?.currency ?? r.template?.currency ?? 'INR'}
                value={editAmount}
                onChangeText={setEditAmount}
              />
            </div>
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
            <label className={styles.field}>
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
            <label className={`${styles.field} ${styles.wide}`}>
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
          <footer className={styles.footer}>
            <Button type="submit" disabled={p.pending || !editValid}>
              {p.pending ? 'Saving…' : 'Save changes'}
            </Button>
          </footer>
        </form>
      )}
      <section
        className={styles.metrics}
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}
      >
        {metrics.map(({ label, value, note, icon: Icon, tone }) => (
          <div className={styles.metric} key={label}>
            <span className={styles.tile}>
              <Icon size={24} />
            </span>
            <div>
              <p>{label}</p>
              <strong className={tone} style={{ fontSize: 22 }}>
                {value}
              </strong>
              <small>{note}</small>
            </div>
          </div>
        ))}
      </section>
      <div className={styles.twoColumns}>
        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>Recurring details</h2>
          <dl className={styles.details}>
            <dt>Type</dt>
            <dd>{isIncome ? 'Recurring income' : 'Recurring expense'}</dd>
            <dt>Category</dt>
            <dd>
              {resolvedCategory ? (
                <span className={styles.chip}>{resolvedCategory}</span>
              ) : (
                'Unassigned'
              )}
            </dd>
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
        <section className={styles.panel}>
          <h2 className={styles.sectionTitle}>Next reminders</h2>
          {dates.length ? (
            dates.map((at) => (
              <div key={at} className={styles.upcomingRow}>
                <CalendarDays size={22} />
                <span>
                  {formatDateLabel(at)}
                  <small className={styles.help} style={{ display: 'block', marginTop: 5 }}>
                    In {Math.max(1, Math.ceil((at - now) / 86400000))} days
                  </small>
                </span>
                <strong className={isIncome ? styles.income : styles.expense}>{amount}</strong>
              </div>
            ))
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
      </div>
      <section className={styles.panel}>
        <h2 className={styles.sectionTitle}>Transaction history</h2>
        <p className={styles.subtitle}>Recorded transactions linked to this reminder</p>
        {linkedTransactions.length ? (
          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Account</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {linkedTransactions.map((tx) => {
                  const txIncome = tx.type === 'income';
                  const statusLabel = tx.status
                    ? tx.status[0]!.toUpperCase() + tx.status.slice(1)
                    : 'Posted';
                  return (
                    <tr
                      key={tx.id}
                      tabIndex={p.onOpenTransaction ? 0 : undefined}
                      onClick={p.onOpenTransaction ? () => p.onOpenTransaction!(tx.id) : undefined}
                      onKeyDown={
                        p.onOpenTransaction
                          ? (e) => {
                              if (e.key === 'Enter') p.onOpenTransaction!(tx.id);
                            }
                          : undefined
                      }
                    >
                      <td>{tx.occurredAt ? formatDateLabel(tx.occurredAt) : '—'}</td>
                      <td>{tx.categoryName || resolvedCategory || 'Unassigned'}</td>
                      <td>{tx.accountName || resolvedAccountName || 'Account unavailable'}</td>
                      <td>
                        <span className={styles.badge}>{statusLabel}</span>
                      </td>
                      <td
                        className={`${styles.amount} ${txIncome ? styles.income : styles.expense}`}
                      >
                        {txIncome ? '+' : '−'}
                        {txAmountText(tx)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.empty}>
            No recorded transactions linked to this reminder yet. Use{' '}
            <strong>{isIncome ? 'Record income' : 'Record payment'}</strong> when you want to log a
            cycle.
          </div>
        )}
      </section>
    </div>
  );
}
