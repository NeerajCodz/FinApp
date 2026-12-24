'use client';
import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Pencil, Target, Lightbulb } from 'lucide-react';
import { Button, CustomSelect, Input } from '@finapp/ui/web';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import { formatMinor } from '../money';
import { formatGoalReminderLabel } from '../goalForm';
import { buildGoalAnalyticsModel } from '../goalAnalytics';
import type { GoalOverviewItem } from './GoalsOverviewScreen';
import { Panel, Metrics, Bar, Trend, Milestones, ContributionTable } from './GoalsParts';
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

  const m = buildGoalAnalyticsModel({
    contributions: p.history,
    accounts: p.accounts ?? [],
    target: g.target,
    targetDate: g.targetDate,
    now: Date.now(),
  });
  return (
    <div className={s.page}>
      <Link className={s.back} href="/goals">
        <ArrowLeft size={16} /> Goals › {g.name}
      </Link>
      <header className={s.header}>
        <div className={s.actions}>
          <span
            className={`${s.tile} ${s.heroTile}`}
            style={{ '--tile': g.color } as React.CSSProperties}
          >
            <EntityIcon value={g.icon ?? 'lucide:Target'} size={33} />
          </span>
          <div>
            <h1 className={s.heading}>{g.name}</h1>
            <p className={s.subtitle}>
              {g.notes ?? 'Track every contribution toward your savings goal.'}
            </p>
          </div>
        </div>
        {p.available && (
          <div className={s.actions}>
            <Button variant="outline" onPress={p.onEdit}>
              <Pencil size={16} /> Edit goal
            </Button>
            <Button
              onPress={() => {
                setFeedback('');
                setShowContribution((v) => !v);
              }}
            >
              <Plus size={16} /> Add contribution
            </Button>
            <Button variant="outline" onPress={p.onAnalytics}>
              Analytics
            </Button>
          </div>
        )}
      </header>
      {p.loading ? (
        <p role="status">Loading goal…</p>
      ) : p.error ? (
        <Panel title="Goal unavailable">
          <p role="alert">{p.error}</p>
          <Button onPress={p.onRetry}>Retry</Button>
        </Panel>
      ) : !p.available ? (
        <Panel title="Goal unavailable">
          <p className={s.muted}>It may have been archived or is not saved on this device.</p>
        </Panel>
      ) : (
        <>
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
              description="This tracks progress; it does not move money between accounts."
            >
              <form className={s.contributionForm} onSubmit={(e) => void handleContribute(e)}>
                <label className={s.field}>
                  Amount
                  <Input
                    aria-label={`Amount in ${g.currency}`}
                    placeholder={`Amount · ${g.currency}`}
                    inputMode="decimal"
                    value={amount}
                    onChangeText={setAmount}
                    required
                  />
                </label>
                <label className={s.field}>
                  Source account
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
                </label>
                <Button type="submit" disabled={p.saving || !amount.trim()}>
                  {p.saving ? 'Saving…' : 'Add contribution'}
                </Button>
              </form>
            </Panel>
          )}
          <Metrics
            items={[
              {
                label: 'Target amount',
                value: formatMinor(g.target, g.currency),
                detail: g.goalType ?? 'Savings goal',
              },
              {
                label: 'Saved so far',
                value: formatMinor(g.saved, g.currency),
                detail: `${g.percent}% of target`,
              },
              {
                label: 'Remaining',
                value: formatMinor(g.target > g.saved ? g.target - g.saved : 0n, g.currency),
                detail: `${Math.max(0, 100 - g.percent)}% left to go`,
              },
              {
                label: 'Monthly contribution',
                value:
                  g.monthlyContributionMinor !== undefined
                    ? formatMinor(g.monthlyContributionMinor, g.currency)
                    : 'Not set',
                detail: 'Planned, manual transfers',
              },
              {
                label: 'Projected completion',
                value: m.forecastDate
                  ? new Date(m.forecastDate).toLocaleDateString(undefined, {
                      month: 'short',
                      year: 'numeric',
                    })
                  : 'Not enough history',
                detail: 'At recorded savings pace',
              },
              {
                label: 'Avg. monthly progress',
                value:
                  m.averageMonthly === null
                    ? 'No history'
                    : formatMinor(m.averageMonthly, g.currency),
                detail: 'Last six calendar months',
              },
            ]}
          />
          <div className={s.two}>
            <div className={s.stack}>
              <Panel title="Goal progress">
                <Bar value={g.percent} large label={`${g.name} progress`} />
                <div className={s.between}>
                  <span>
                    <strong>{formatMinor(g.saved, g.currency)}</strong>
                    <br />
                    <span className={s.muted}>Saved so far</span>
                  </span>
                  <span>
                    <strong>{formatMinor(g.target, g.currency)}</strong>
                    <br />
                    <span className={s.muted}>Target amount · {g.percent}%</span>
                  </span>
                </div>
              </Panel>
              <Panel title="Milestones" description="Track your progress with key milestones.">
                <Milestones
                  saved={g.saved}
                  target={g.target}
                  currency={g.currency}
                  rows={m.milestones}
                />
              </Panel>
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
            </div>
            <aside className={s.stack}>
              <Panel
                title="Savings trend"
                description="Recorded contributions over the last six months."
              >
                <Trend rows={m.months} currency={g.currency} />
                <div className={`${s.between} ${s.divider}`}>
                  <span className={s.muted}>Monthly average</span>
                  <strong>
                    {m.averageMonthly === null
                      ? 'No history'
                      : formatMinor(m.averageMonthly, g.currency)}
                  </strong>
                </div>
              </Panel>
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
                <div className={s.fields}>
                  {[
                    ['Goal type', g.goalType ?? 'Savings goal'],
                    [
                      'Linked account',
                      p.accounts?.find((a) => a.id === g.accountId)?.name ?? 'No linked account',
                    ],
                    [
                      'Target date',
                      g.targetDate ? new Date(g.targetDate).toLocaleDateString() : 'Not set',
                    ],
                    ['Reminder preference', formatGoalReminderLabel(g.reminderFrequency)],
                    ['Priority', g.priority ?? 'Not set'],
                    ['Notes', g.notes ?? 'No notes'],
                  ].map(([label, value]) => (
                    <div key={label} className={s.row}>
                      <Target size={19} className={s.positive} />
                      <span>
                        <span className={s.muted}>{label}</span>
                        <br />
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel title="Insights & recommendations">
                <div className={s.insight}>
                  <Lightbulb size={23} className={s.warning} />
                  <span>
                    <strong>
                      {m.onTrackScore === null
                        ? 'Build your savings history'
                        : m.onTrackScore >= 100
                          ? 'On track'
                          : 'Review your savings pace'}
                    </strong>
                    <br />
                    <span className={s.muted}>
                      {m.requiredMonthly === null
                        ? 'Record contributions to see a pace and completion forecast.'
                        : `${formatMinor(m.requiredMonthly, g.currency)} per month needed to meet your target date.`}
                    </span>
                  </span>
                </div>
                <div className={s.insight}>
                  <Target size={23} className={s.positive} />
                  <span>
                    Contributions are separate from account balances. Record each saving after
                    moving money yourself.
                  </span>
                </div>
              </Panel>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
