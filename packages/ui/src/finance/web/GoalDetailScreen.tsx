'use client';
import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus } from 'lucide-react';
import { Button, CustomSelect, Input } from '@finapp/ui/web';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import { formatTransactionDate } from '../datetime';
import { formatMinor } from '../money';
import { formatGoalReminderLabel } from '../goalForm';
import { buildGoalAnalyticsModel } from '../goalAnalytics';
import type { GoalOverviewItem } from './GoalsOverviewScreen';
import { Panel, Bar, Trend, Milestones, ContributionTable } from './GoalsParts';
import s from './Goals.module.css';
export type GoalHistoryItem = {
  id: string;
  occurredAt: number;
  amount: bigint;
  accountId?: string;
};
export type ContributionUpdateInput = {
  amount: string;
  accountId?: string;
};
export type GoalDetailScreenProps = {
  goal: GoalOverviewItem;
  available: boolean;
  history: readonly GoalHistoryItem[];
  loading: boolean;
  error?: string;
  actionError?: string;
  saving: boolean;
  onContribute: (amount: string, accountId?: string) => boolean | void | Promise<boolean | void>;
  onUpdateContribution?: (
    contributionId: string,
    patch: ContributionUpdateInput,
  ) => boolean | void | Promise<boolean | void>;
  onRemoveContribution?: (contributionId: string) => boolean | void | Promise<boolean | void>;
  onIconChange: (icon?: string) => void;
  onEdit: () => void;
  onAnalytics: () => void;
  onRetry: () => void;
  accounts?: readonly { id: string; name: string }[];
  accountOptions?: readonly { id: string; name: string }[];
};
function resolvePickerAccountId(
  accountId: string | undefined,
  pickerOptions: readonly { id: string; name: string }[],
  allAccounts: readonly { id: string; name: string }[],
): string {
  if (!accountId) return '';
  if (pickerOptions.some((a) => a.id === accountId)) return accountId;
  const matched = allAccounts.find((a) => a.id === accountId);
  if (!matched) return '';
  return pickerOptions.find((a) => a.name === matched.name)?.id ?? '';
}
export function GoalDetailScreen(p: GoalDetailScreenProps) {
  const g = p.goal;
  const pickerAccounts = React.useMemo(() => {
    if (p.accountOptions) return p.accountOptions;
    const seen = new Set<string>();
    return (p.accounts ?? []).filter((account) => {
      if (seen.has(account.id)) return false;
      seen.add(account.id);
      return true;
    });
  }, [p.accountOptions, p.accounts]);
  const defaultAccountId = React.useMemo(
    () => resolvePickerAccountId(g.accountId, pickerAccounts, p.accounts ?? []),
    [g.accountId, pickerAccounts, p.accounts],
  );
  const [amount, setAmount] = React.useState('');
  const [sourceAccountId, setSourceAccountId] = React.useState(defaultAccountId);
  const [showContribution, setShowContribution] = React.useState(false);
  const [feedback, setFeedback] = React.useState('');
  const contributionFormId = React.useId();
  const contributionTrigger = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!showContribution) {
      setSourceAccountId(defaultAccountId);
    }
  }, [defaultAccountId, showContribution]);

  async function handleContribute(e: React.FormEvent) {
    e.preventDefault();
    if (p.saving || !amount.trim()) return;
    setFeedback('');
    const result = await p.onContribute(amount, sourceAccountId || undefined);
    if (result !== false) {
      setAmount('');
      setSourceAccountId(defaultAccountId);
      setShowContribution(false);
      setFeedback('Contribution recorded.');
      contributionTrigger.current?.focus({ preventScroll: true });
    }
  }

  async function handleUpdateContribution(
    contributionId: string,
    patch: ContributionUpdateInput,
  ): Promise<boolean> {
    if (!p.onUpdateContribution) return false;
    setFeedback('');
    const result = await p.onUpdateContribution(contributionId, patch);
    if (result !== false) {
      setFeedback('Contribution updated.');
      return true;
    }
    return false;
  }

  async function handleRemoveContribution(contributionId: string): Promise<boolean> {
    if (!p.onRemoveContribution) return false;
    setFeedback('');
    const result = await p.onRemoveContribution(contributionId);
    if (result !== false) {
      setFeedback('Contribution removed.');
      return true;
    }
    return false;
  }

  const ready = !p.loading && !p.error && p.available;
  const m = ready
    ? buildGoalAnalyticsModel({
        contributions: p.history,
        accounts: p.accounts ?? [],
        target: g.target,
        targetDate: g.targetDate,
        now: Date.now(),
      })
    : null;
  const remaining = g.target > g.saved ? g.target - g.saved : 0n;
  const targetDate = g.targetDate ? formatTransactionDate(g.targetDate, false, 'UTC') : undefined;
  const goalStatus = g.completed
    ? 'Achieved'
    : g.targetDate && g.targetDate < Date.now()
      ? 'Past target date'
      : 'Active';

  return (
    <div className={s.page}>
      <header className={s.routeHeader}>
        <Link className={s.back} href="/goals">
          <ArrowLeft size={16} aria-hidden="true" /> Goals
        </Link>
        <div className={s.titleRow}>
          {ready && (
            <span
              className={s.tile}
              style={{ '--tile': g.color } as React.CSSProperties}
              aria-hidden="true"
            >
              <EntityIcon value={g.icon ?? 'lucide:Target'} size={22} />
            </span>
          )}
          <div>
            <h1 className={s.heading}>{g.name}</h1>
            {ready && (
              <p className={s.subtitle}>
                {goalStatus} · {targetDate ? `Target date ${targetDate}` : 'No target date'}
              </p>
            )}
          </div>
        </div>
      </header>
      {p.loading ? (
        <p className={s.muted} role="status">
          Loading goal…
        </p>
      ) : p.error ? (
        <Panel title="Goal unavailable">
          <p role="alert">{p.error}</p>
          <Button onPress={p.onRetry}>Retry</Button>
        </Panel>
      ) : !m ? (
        <Panel title="Goal unavailable">
          <p className={s.muted}>It may have been archived or is not saved on this device.</p>
        </Panel>
      ) : (
        <>
          <section className={s.progressSummary} aria-label="Savings progress">
            <div className={s.progressHeader}>
              <div>
                <span className={s.muted}>Saved</span>
                <div className={s.balanceLine}>
                  <strong className={s.balance}>{formatMinor(g.saved, g.currency)}</strong>
                  <span className={s.muted}>of {formatMinor(g.target, g.currency)}</span>
                </div>
              </div>
              <strong>{g.percent}%</strong>
            </div>
            <Bar value={g.percent} label={`${g.name} progress`} />
            <div className={s.progressHeader}>
              <span className={s.muted}>{formatMinor(remaining, g.currency)} remaining</span>
              {g.monthlyContributionMinor !== undefined && (
                <span className={s.muted}>
                  {formatMinor(g.monthlyContributionMinor, g.currency)} / mo planned
                </span>
              )}
            </div>
          </section>
          <div className={s.actions}>
            <Button
              ref={contributionTrigger}
              aria-expanded={showContribution}
              aria-controls={showContribution ? contributionFormId : undefined}
              onPress={() => {
                setFeedback('');
                setShowContribution((value) => !value);
              }}
            >
              {showContribution ? (
                'Close contribution form'
              ) : (
                <>
                  <Plus size={16} aria-hidden="true" /> Add contribution
                </>
              )}
            </Button>
            <Button variant="outline" onPress={p.onEdit}>
              Edit goal
            </Button>
            <Button variant="outline" onPress={p.onAnalytics}>
              Analytics
            </Button>
          </div>
          {p.actionError && (
            <p className={s.error} role="alert">
              {p.actionError}
            </p>
          )}
          {feedback && !p.actionError && (
            <p className={s.status} role="status">
              {feedback}
            </p>
          )}
          {showContribution && (
            <Panel
              title="Record a contribution"
              description="This records savings progress without moving money."
            >
              <form
                id={contributionFormId}
                className={s.contributionForm}
                onSubmit={(event) => void handleContribute(event)}
              >
                <label className={s.field}>
                  Amount ({g.currency})
                  <Input
                    name="amount"
                    placeholder="0"
                    inputMode="decimal"
                    value={amount}
                    onChangeText={setAmount}
                    required
                  />
                </label>
                <div className={s.field}>
                  <span>Source account</span>
                  <CustomSelect
                    aria-label="Source account"
                    value={sourceAccountId}
                    onChange={(event) => setSourceAccountId(event.currentTarget.value)}
                  >
                    <option value="">Manual contribution</option>
                    {pickerAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <Button type="submit" disabled={p.saving || !amount.trim()}>
                  {p.saving ? 'Saving…' : 'Add contribution'}
                </Button>
              </form>
            </Panel>
          )}
          <div className={s.detailGrid}>
            <div className={s.stack}>
              <Panel
                title="Contribution history"
                action={
                  p.history.length > 0 ? (
                    <span className={s.muted}>
                      {p.history.length} {p.history.length === 1 ? 'entry' : 'entries'}
                    </span>
                  ) : undefined
                }
              >
                <ContributionTable
                  history={p.history}
                  currency={g.currency}
                  accounts={p.accounts}
                  accountOptions={pickerAccounts}
                  saving={p.saving}
                  onUpdateContribution={
                    p.onUpdateContribution ? handleUpdateContribution : undefined
                  }
                  onRemoveContribution={
                    p.onRemoveContribution ? handleRemoveContribution : undefined
                  }
                />
              </Panel>
              <Panel
                title="Savings trend"
                description="Recorded contributions over the last six months."
              >
                <Trend rows={m.months} currency={g.currency} />
                <dl className={s.financialList}>
                  <div>
                    <dt>Monthly average</dt>
                    <dd>
                      {m.averageMonthly === null
                        ? 'No history'
                        : formatMinor(m.averageMonthly, g.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt>Projected completion</dt>
                    <dd>
                      {m.forecastDate
                        ? new Date(m.forecastDate).toLocaleDateString(undefined, {
                            month: 'short',
                            year: 'numeric',
                          })
                        : 'Not enough history'}
                    </dd>
                  </div>
                </dl>
                <p className={s.muted}>
                  {m.requiredMonthly === null
                    ? 'Set a target date and record contributions to estimate your pace.'
                    : `${formatMinor(m.requiredMonthly, g.currency)} per month needed to meet your target date.`}
                </p>
              </Panel>
            </div>
            <div className={s.stack}>
              <Panel
                title="Goal details"
                action={
                  <EntityIconPicker
                    mode="all"
                    value={g.icon}
                    onChange={p.onIconChange}
                    label="Change icon"
                  />
                }
              >
                <dl className={s.financialList}>
                  <div>
                    <dt>Goal type</dt>
                    <dd>{g.goalType ?? 'Savings goal'}</dd>
                  </div>
                  <div>
                    <dt>Linked account</dt>
                    <dd>
                      {p.accounts?.find((account) => account.id === g.accountId)?.name ??
                        'No linked account'}
                    </dd>
                  </div>
                  <div>
                    <dt>Reminder</dt>
                    <dd>{formatGoalReminderLabel(g.reminderFrequency)}</dd>
                  </div>
                  <div>
                    <dt>Priority</dt>
                    <dd className={s.priority}>{g.priority ?? 'Not set'}</dd>
                  </div>
                </dl>
                {g.notes && <p className={s.notes}>{g.notes}</p>}
              </Panel>
              <Panel title="Milestones">
                <Milestones
                  saved={g.saved}
                  target={g.target}
                  currency={g.currency}
                  rows={m.milestones}
                />
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
