'use client';
import React from 'react';
import { ArrowLeft, Lightbulb, Target, Calendar, TrendingUp, Bell } from 'lucide-react';
import { Button, CustomSelect } from '@finapp/ui/web';
import { formatMinor } from '../money';
import {
  GOAL_EDITOR_TEMPLATES,
  GOAL_EDITOR_TYPES,
  useGoalEditorViewModel,
  type GoalEditorProps,
  type GoalEditorValues,
} from '../useGoalEditorViewModel';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import { Panel, Ring, Trend, ContributionTable } from './GoalsParts';
import s from './Goals.module.css';

export type { GoalEditorProps, GoalEditorValues } from '../useGoalEditorViewModel';

export function GoalEditor(p: GoalEditorProps) {
  const {
    values: v,
    setField: set,
    applyTemplate,
    editing,
    currency,
    history,
    target,
    saved,
    model,
    remaining,
    progressPercent,
    daysLeft,
    forecast,
    canSave,
    submitLabel,
    resolvedStatusMessage,
  } = useGoalEditorViewModel(p);
  const field = (
    label: string,
    key: 'name' | 'target' | 'targetDate' | 'monthlyContribution' | 'initialSaved',
    hint?: string,
  ) => (
    <label className={s.field}>
      {label}
      <input
        type={key === 'targetDate' ? 'date' : 'text'}
        inputMode={
          ['target', 'monthlyContribution', 'initialSaved'].includes(key) ? 'decimal' : undefined
        }
        value={v[key] ?? ''}
        onChange={(e) => set(key, e.target.value)}
        required={key === 'name' || key === 'target'}
        placeholder={key === 'name' ? 'e.g. Europe Trip, Emergency Fund' : '0'}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
  const settings = (
    <div className={s.fields}>
      <label className={s.field}>
        Linked account
        <CustomSelect
          value={v.accountId ?? ''}
          onChange={(e) => set('accountId', e.target.value || undefined)}
        >
          <option value="">No linked account</option>
          {p.accounts?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </CustomSelect>
        <small>Used to label contributions; money is not moved automatically.</small>
      </label>
      <label className={s.field}>
        Reminder frequency
        <CustomSelect
          value={v.reminderFrequency ?? 'none'}
          onChange={(e) =>
            set('reminderFrequency', e.target.value as GoalEditorValues['reminderFrequency'])
          }
        >
          <option value="none">None</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </CustomSelect>
        <small>Saved reminder preference. Automatic transfers are unavailable.</small>
      </label>
      <label className={s.field}>
        Priority
        <CustomSelect
          value={v.priority ?? 'low'}
          onChange={(e) => set('priority', e.target.value as GoalEditorValues['priority'])}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </CustomSelect>
      </label>
      {editing && (
        <label className={s.field}>
          Goal type
          <CustomSelect
            value={v.goalType ?? ''}
            onChange={(e) => set('goalType', e.target.value || undefined)}
          >
            <option value="">Select goal type</option>
            {GOAL_EDITOR_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </CustomSelect>
        </label>
      )}
      <label className={`${s.field} ${s.full}`}>
        Notes (optional)
        <textarea
          rows={2}
          maxLength={500}
          value={v.notes ?? ''}
          onChange={(e) => set('notes', e.target.value)}
          placeholder="Add details, motivations, or notes for this goal."
        />
        <small>{v.notes?.length ?? 0}/500</small>
      </label>
    </div>
  );
  return (
    <div className={s.page}>
      <button className={s.back} onClick={p.onCancel}>
        <ArrowLeft size={16} /> Goals {editing ? '› Edit' : ''}
      </button>
      <header className={s.header}>
        <div className={s.actions}>
          {editing && (
            <span
              className={`${s.tile} ${s.heroTile}`}
              style={{ '--tile': v.color } as React.CSSProperties}
            >
              <EntityIcon value={v.icon ?? 'lucide:Target'} size={30} />
            </span>
          )}
          <div>
            <h1 className={s.heading}>{editing ? v.name || p.screenTitle : p.screenTitle}</h1>
            <p className={s.subtitle}>{p.description}</p>
          </div>
        </div>
      </header>
      {p.status ? (
        <Panel title={p.title}>
          <p role={p.status === 'error' ? 'alert' : 'status'}>{resolvedStatusMessage}</p>
          {p.status === 'error' && p.onRetry && <Button onPress={p.onRetry}>Retry</Button>}
        </Panel>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            p.onSave?.(v);
          }}
          className={s.stack}
        >
          <div className={s.two}>
            <div className={s.stack}>
              <Panel
                title="Goal details"
                description={
                  editing
                    ? 'Update the basic information for your goal.'
                    : 'Fill in the details below to create your savings goal.'
                }
                action={
                  <EntityIconPicker
                    mode="all"
                    value={v.icon}
                    onChange={(icon) => set('icon', icon)}
                    label={editing ? 'Change icon' : 'Choose icon'}
                  />
                }
              >
                <div className={s.fields}>
                  {field('Goal name', 'name', 'Give your goal a clear and motivating name.')}
                  {!editing && (
                    <label className={s.field}>
                      Goal type
                      <CustomSelect
                        value={v.goalType ?? ''}
                        onChange={(e) => set('goalType', e.target.value || undefined)}
                      >
                        <option value="">Select goal type</option>
                        {GOAL_EDITOR_TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </CustomSelect>
                    </label>
                  )}
                  {field(
                    `Target amount (${p.currency})`,
                    'target',
                    'How much do you want to save?',
                  )}
                  {field(
                    'Target date (optional)',
                    'targetDate',
                    'When do you want to reach this goal?',
                  )}
                  {editing ? (
                    <label className={s.field}>
                      Current saved amount
                      <input readOnly value={formatMinor(saved, currency)} />
                      <small>Change saved progress by recording contributions.</small>
                    </label>
                  ) : (
                    field(
                      `Current saved amount (${p.currency})`,
                      'initialSaved',
                      'Creates an actual opening contribution.',
                    )
                  )}
                  {field(
                    `Monthly contribution (${p.currency})`,
                    'monthlyContribution',
                    'Your planned savings amount; transfers are manual.',
                  )}
                  <div className={s.full}>
                    <EntityColorPicker
                      value={v.color}
                      onChange={(color) => set('color', color)}
                      label="Goal color"
                    />
                  </div>
                </div>
                {!editing && <div className={s.divider}>{settings}</div>}
              </Panel>
              {editing && (
                <Panel
                  title="Additional settings"
                  description="Configure preferences for this goal."
                >
                  {settings}
                </Panel>
              )}
            </div>
            <aside className={s.stack}>
              {editing ? (
                <>
                  <Panel
                    title="Goal progress"
                    action={
                      p.onAnalytics && (
                        <Button variant="outline" onPress={p.onAnalytics}>
                          View analytics
                        </Button>
                      )
                    }
                  >
                    <div className={s.ringLayout}>
                      <Ring
                        segments={[
                          { amount: saved },
                          { amount: remaining, color: 'var(--finapp-surface-raised)' },
                        ]}
                        value={`${progressPercent}%`}
                        label={formatMinor(saved, currency)}
                      />
                      <div className={s.legend}>
                        <div className={s.between}>
                          <span>Target amount</span>
                          <strong>{formatMinor(target, currency)}</strong>
                        </div>
                        <div className={s.between}>
                          <span>Target date</span>
                          <strong>{v.targetDate || 'Not set'}</strong>
                        </div>
                        <div className={s.between}>
                          <span>Amount remaining</span>
                          <strong>{formatMinor(remaining, currency)}</strong>
                        </div>
                        <div className={s.between}>
                          <span>Days left</span>
                          <strong>{daysLeft ?? '—'}</strong>
                        </div>
                      </div>
                    </div>
                  </Panel>
                  <Panel
                    title="Projected finish"
                    description="Based on your planned monthly contribution."
                  >
                    <div className={s.row}>
                      <Calendar className={s.positive} />
                      <span>
                        Estimated completion
                        <br />
                        <strong>
                          {forecast
                            ? forecast.toLocaleDateString(undefined, {
                                month: 'short',
                                year: 'numeric',
                              })
                            : 'Set a monthly contribution'}
                        </strong>
                      </span>
                    </div>
                  </Panel>
                  <Panel title="Savings trend" description="Actual recorded monthly contributions.">
                    <Trend rows={model.months} currency={currency} />
                  </Panel>
                </>
              ) : (
                <>
                  <Panel
                    title="Goal creation tips"
                    description="Set yourself up for success with these tips."
                  >
                    {[
                      [Target, 'Be specific', 'A clear goal is easier to achieve.'],
                      [TrendingUp, 'Set a realistic target', 'Consider your income and expenses.'],
                      [
                        Bell,
                        'Make it consistent',
                        'Choose a monthly amount and record each contribution.',
                      ],
                      [
                        Lightbulb,
                        'Track your progress',
                        'Check in regularly and celebrate milestones.',
                      ],
                    ].map(([Icon, title, text]) => {
                      const I = Icon as typeof Target;
                      return (
                        <div className={s.row} key={String(title)}>
                          <span className={s.tile}>
                            <I size={25} />
                          </span>
                          <span>
                            <strong>{String(title)}</strong>
                            <br />
                            <span className={s.muted}>{String(text)}</span>
                          </span>
                        </div>
                      );
                    })}
                  </Panel>
                  <Panel
                    title="Popular goal templates"
                    description="Get started quickly with these common goals."
                  >
                    {GOAL_EDITOR_TEMPLATES.map(({ type, icon }) => (
                      <button
                        key={type}
                        type="button"
                        className={s.linkButton}
                        style={{ width: '100%' }}
                        onClick={() => applyTemplate(type, icon)}
                      >
                        <div className={s.row} style={{ width: '100%' }}>
                          <span className={s.tile}>
                            <EntityIcon value={icon} size={23} />
                          </span>
                          <span className={s.grow}>
                            <strong>{type}</strong>
                            <br />
                            <span className={s.muted}>
                              Plan a savings target for {type.toLowerCase()}.
                            </span>
                          </span>
                          <span>›</span>
                        </div>
                      </button>
                    ))}
                  </Panel>
                </>
              )}
            </aside>
          </div>
          {editing && (
            <Panel
              title="Recent contributions"
              description="Your latest contributions to this goal."
            >
              <ContributionTable history={history} currency={currency} accounts={p.accounts} />
            </Panel>
          )}
          {p.error && (
            <p role="alert" className={s.error}>
              {p.error}
            </p>
          )}
          <div className={s.between}>
            <div className={s.actions}>
              <Button type="submit" disabled={!canSave}>
                {submitLabel}
              </Button>
              <Button type="button" variant="outline" onPress={p.onCancel}>
                Cancel
              </Button>
            </div>
            {p.onArchive && (
              <Button type="button" variant="outline" disabled={p.saving} onPress={p.onArchive}>
                Archive goal
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
