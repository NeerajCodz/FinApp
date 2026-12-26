'use client';
import React from 'react';
import { Plus, ChevronRight } from 'lucide-react';
import { Button, CustomSelect } from '@finapp/ui/web';
import { formatTransactionDate } from '../datetime';
import { formatGoalReminderLabel } from '../goalForm';
import { formatMinor } from '../money';
import { EntityIcon } from './EntityIconPicker';
import { Bar, Panel } from './GoalsParts';
import s from './Goals.module.css';

export type GoalOverviewItem = {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  saved: bigint;
  target: bigint;
  currency: string;
  percent: number;
  targetDate?: number;
  completed: boolean;
  monthlyContributionMinor?: bigint;
  goalType?: string;
  notes?: string;
  priority?: 'low' | 'medium' | 'high';
  accountId?: string;
  reminderFrequency?: 'none' | 'weekly' | 'monthly';
};
export type GoalsOverviewScreenProps = {
  goals: readonly GoalOverviewItem[];
  totalSaved: bigint | null;
  currencyCount: number;
  loading: boolean;
  error?: boolean;
  connected: boolean;
  defaultCurrency?: string;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onRetry: () => void;
  onSetCurrency: () => void;
  onAnalytics?: () => void;
};
function GoalRow({
  goal,
  onOpen,
  now,
}: {
  goal: GoalOverviewItem;
  onOpen: (id: string) => void;
  now: number;
}) {
  const overdue = !goal.completed && goal.targetDate !== undefined && goal.targetDate < now;
  const remaining = goal.target > goal.saved ? goal.target - goal.saved : 0n;

  return (
    <li>
      <button type="button" className={s.goalRow} onClick={() => onOpen(goal.id)}>
        <span
          className={s.tile}
          style={{ '--tile': goal.color } as React.CSSProperties}
          aria-hidden="true"
        >
          <EntityIcon value={goal.icon ?? 'lucide:Target'} size={20} />
        </span>
        <span className={s.goalIdentity}>
          <strong>{goal.name}</strong>
          <span className={overdue ? s.warning : s.muted}>
            {goal.completed ? 'Achieved' : overdue ? 'Past target date' : 'Active'}
            {goal.targetDate ? ` · ${formatTransactionDate(goal.targetDate, false, 'UTC')}` : ''}
          </span>
          {(goal.notes || goal.goalType) && (
            <span className={s.goalNote}>{goal.notes || goal.goalType}</span>
          )}
        </span>
        <span className={s.goalBalance}>
          <strong>{formatMinor(goal.saved, goal.currency)}</strong>
          <span className={s.muted}>of {formatMinor(goal.target, goal.currency)}</span>
        </span>
        <ChevronRight aria-hidden="true" size={16} className={s.goalChevron} />
        <span className={s.goalProgress}>
          <span className={s.bar} aria-hidden="true">
            <span
              className={s.barFill}
              style={{ width: `${Math.max(0, Math.min(100, goal.percent))}%` }}
            />
          </span>
          <span className={s.muted}>{goal.percent}% saved</span>
          {!goal.completed && (
            <span className={s.goalRemaining}>{formatMinor(remaining, goal.currency)} left</span>
          )}
        </span>
      </button>
    </li>
  );
}

export function GoalsOverviewScreen(p: GoalsOverviewScreenProps) {
  const [filter, setFilter] = React.useState('active');
  const [sort, setSort] = React.useState('progress');
  const currency = p.goals[0]?.currency ?? p.defaultCurrency ?? 'INR';
  const hasGoals = p.goals.length > 0;
  const ready = !p.loading && !p.error;
  const totalSaved = p.currencyCount <= 1 ? p.totalSaved : null;
  const targets =
    totalSaved !== null ? p.goals.reduce((total, goal) => total + goal.target, 0n) : 0n;
  const totalPercent =
    totalSaved !== null && targets > 0n ? Number((totalSaved * 100n) / targets) : 0;
  const activeCount = p.goals.reduce((count, goal) => count + Number(!goal.completed), 0);
  const visible = p.goals
    .filter(
      (goal) => filter === 'all' || (filter === 'completed' ? goal.completed : !goal.completed),
    )
    .sort((a, b) =>
      sort === 'date'
        ? (a.targetDate ?? Infinity) - (b.targetDate ?? Infinity)
        : b.percent - a.percent,
    );
  const planned = p.goals.filter(
    (goal) => !goal.completed && (goal.monthlyContributionMinor ?? 0n) > 0n,
  );
  const milestones = p.goals.filter((goal) => goal.percent >= 25);
  const now = Date.now();
  const addGoal = (
    <Button onPress={p.defaultCurrency ? p.onAdd : p.onSetCurrency}>
      {p.defaultCurrency ? <Plus size={16} aria-hidden="true" /> : null}
      {p.defaultCurrency ? 'Add goal' : 'Set default currency'}
    </Button>
  );

  return (
    <div className={s.page}>
      <header className={s.header}>
        <h1 className={s.heading}>Goals</h1>
        <div className={s.actions}>
          {(!ready || hasGoals) && addGoal}
          {p.onAnalytics && (
            <Button variant="outline" onPress={p.onAnalytics}>
              Goal analytics
            </Button>
          )}
        </div>
      </header>
      {p.loading ? (
        <p className={s.muted} role="status">
          Loading saved goals…
        </p>
      ) : p.error ? (
        <Panel title="Goals unavailable">
          <p role="alert">Saved goals could not be loaded.</p>
          <Button onPress={p.onRetry}>Retry</Button>
        </Panel>
      ) : !hasGoals ? (
        <Panel title="No goals yet">
          <p className={s.muted}>Set a savings target and track your contributions here.</p>
          {addGoal}
        </Panel>
      ) : (
        <>
          <div className={s.overviewSummary}>
            <div>
              <span className={s.muted}>Total saved</span>
              {totalSaved !== null ? (
                <div className={s.balanceLine}>
                  <strong className={s.balance}>{formatMinor(totalSaved, currency)}</strong>
                  <span className={s.muted}>
                    of {formatMinor(targets, currency)} in targets · {totalPercent}%
                  </span>
                </div>
              ) : (
                <p className={s.summaryNote}>
                  {p.currencyCount} currencies · totals aren’t combined
                </p>
              )}
            </div>
            <p className={s.summaryNote}>
              {activeCount} active · {p.goals.length - activeCount} achieved
              {!p.connected && ' · Offline'}
            </p>
            {totalSaved !== null && targets > 0n && (
              <div className={s.full}>
                <Bar value={totalPercent} label="Progress across all goals" />
              </div>
            )}
          </div>
          <section className={s.stack} aria-label="Goal directory">
            <div className={s.toolbar}>
              <CustomSelect
                aria-label="Goal status"
                value={filter}
                onChange={(event) => setFilter(event.currentTarget.value)}
              >
                <option value="active">Active goals</option>
                <option value="all">All goals</option>
                <option value="completed">Achieved goals</option>
              </CustomSelect>
              <CustomSelect
                aria-label="Sort goals"
                value={sort}
                onChange={(event) => setSort(event.currentTarget.value)}
              >
                <option value="progress">Progress</option>
                <option value="date">Target date</option>
              </CustomSelect>
            </div>
            {visible.length ? (
              <ul className={s.goalList}>
                {visible.map((goal) => (
                  <GoalRow key={goal.id} goal={goal} onOpen={p.onOpen} now={now} />
                ))}
              </ul>
            ) : (
              <p className={s.muted} role="status">
                No goals match this status.
              </p>
            )}
          </section>
          <div className={s.secondaryGrid}>
            <Panel
              title="Planned contributions"
              description="Monthly savings you’ve planned; money isn’t moved automatically."
            >
              {planned.length ? (
                <dl className={s.financialList}>
                  {planned.map((goal) => (
                    <div key={goal.id}>
                      <dt>
                        {goal.name}
                        <span className={s.muted}>
                          {formatGoalReminderLabel(goal.reminderFrequency)}
                        </span>
                      </dt>
                      <dd>{formatMinor(goal.monthlyContributionMinor!, goal.currency)} / mo</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className={s.muted}>No monthly contributions planned.</p>
              )}
            </Panel>
            <Panel title="Milestones reached">
              {milestones.length ? (
                <dl className={s.financialList}>
                  {milestones.map((goal) => (
                    <div key={goal.id}>
                      <dt>{goal.name}</dt>
                      <dd>{Math.min(100, Math.floor(goal.percent / 25) * 25)}%</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className={s.muted}>Your first milestone starts at 25%.</p>
              )}
            </Panel>
          </div>
        </>
      )}
      {!p.connected && (!ready || !hasGoals) && (
        <p className={s.muted}>Offline · showing saved goals</p>
      )}
    </div>
  );
}
