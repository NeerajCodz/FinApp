'use client';
import { ArrowLeft, ChevronDown } from 'lucide-react';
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
import { Bar, Panel, Trend, ContributionTable } from './GoalsParts';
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
      <span>{label}</span>
      <input
        name={key}
        type={key === 'targetDate' ? 'date' : 'text'}
        inputMode={key === 'name' || key === 'targetDate' ? undefined : 'decimal'}
        value={v[key] ?? ''}
        onChange={(event) => set(key, event.currentTarget.value)}
        required={key === 'name' || key === 'target'}
        placeholder={
          key === 'name' ? 'e.g. Emergency fund' : key === 'targetDate' ? undefined : '0'
        }
      />
      {hint && <small>{hint}</small>}
    </label>
  );

  const goalType = (
    <div className={s.field}>
      <span>Goal type</span>
      <CustomSelect
        aria-label="Goal type"
        value={v.goalType ?? ''}
        onChange={(event) => set('goalType', event.currentTarget.value || undefined)}
      >
        <option value="">Select goal type</option>
        {GOAL_EDITOR_TYPES.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </CustomSelect>
    </div>
  );

  const forecastLabel = forecast
    ? forecast.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
    : 'No monthly amount set';

  return (
    <div className={`${s.page} ${s.editorPage}`}>
      <header className={s.routeHeader}>
        <button type="button" className={s.back} onClick={p.onCancel}>
          <ArrowLeft size={16} aria-hidden="true" /> {editing ? 'Back' : 'Goals'}
        </button>
        <h1 className={s.heading}>{p.screenTitle}</h1>
        {editing && !p.status && <p className={s.subtitle}>{p.title}</p>}
      </header>
      {p.status ? (
        <Panel title={p.title}>
          <p role={p.status === 'error' ? 'alert' : 'status'}>{resolvedStatusMessage}</p>
          {p.status === 'error' && p.onRetry && <Button onPress={p.onRetry}>Retry</Button>}
        </Panel>
      ) : (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              p.onSave?.(v);
            }}
            className={s.stack}
            autoComplete="off"
          >
            {!editing && (
              <details className={s.templates}>
                <summary>
                  Start from a template <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className={s.actions}>
                  {GOAL_EDITOR_TEMPLATES.map(({ type, icon }) => (
                    <Button key={type} variant="outline" onPress={() => applyTemplate(type, icon)}>
                      <span aria-hidden="true">
                        <EntityIcon value={icon} size={16} />
                      </span>
                      {type}
                    </Button>
                  ))}
                </div>
              </details>
            )}
            <Panel title="Savings target">
              <div className={s.fields}>
                {field('Goal name', 'name')}
                {field(`Target amount (${p.currency})`, 'target')}
                {field('Target date (optional)', 'targetDate')}
                {field(
                  `Monthly contribution (${p.currency})`,
                  'monthlyContribution',
                  'Planned amount; transfers are manual.',
                )}
                {editing ? (
                  <label className={s.field}>
                    <span>Current saved amount</span>
                    <input readOnly value={formatMinor(saved, currency)} />
                    <small>Record a contribution to change saved progress.</small>
                  </label>
                ) : (
                  <>
                    {field(
                      `Starting savings (${p.currency})`,
                      'initialSaved',
                      'Records an opening contribution.',
                    )}
                    {goalType}
                  </>
                )}
              </div>
            </Panel>
            <Panel title={editing ? 'Additional settings' : 'Preferences'}>
              <div className={s.fields}>
                {editing && goalType}
                <div className={s.field}>
                  <span>Linked account</span>
                  <CustomSelect
                    aria-label="Linked account"
                    value={v.accountId ?? ''}
                    onChange={(event) => set('accountId', event.currentTarget.value || undefined)}
                  >
                    <option value="">No linked account</option>
                    {p.accounts?.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </CustomSelect>
                  <small>Labels contributions without moving money.</small>
                </div>
                <div className={s.field}>
                  <span>Reminder frequency</span>
                  <CustomSelect
                    aria-label="Reminder frequency"
                    value={v.reminderFrequency ?? 'none'}
                    onChange={(event) =>
                      set(
                        'reminderFrequency',
                        event.currentTarget.value as GoalEditorValues['reminderFrequency'],
                      )
                    }
                  >
                    <option value="none">None</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </CustomSelect>
                  <small>Saved as a preference.</small>
                </div>
                <div className={s.field}>
                  <span>Priority</span>
                  <CustomSelect
                    aria-label="Priority"
                    value={v.priority ?? 'low'}
                    onChange={(event) =>
                      set('priority', event.currentTarget.value as GoalEditorValues['priority'])
                    }
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </CustomSelect>
                </div>
                <label className={`${s.field} ${s.full}`}>
                  <span>Notes (optional)</span>
                  <textarea
                    name="notes"
                    rows={2}
                    maxLength={500}
                    value={v.notes ?? ''}
                    onChange={(event) => set('notes', event.currentTarget.value)}
                  />
                  <small>{v.notes?.length ?? 0}/500</small>
                </label>
                <div className={`${s.actions} ${s.full}`}>
                  <EntityIconPicker
                    mode="all"
                    value={v.icon}
                    onChange={(icon) => set('icon', icon)}
                    label={editing ? 'Change icon' : 'Choose icon'}
                  />
                  <EntityColorPicker
                    value={v.color}
                    onChange={(color) => set('color', color)}
                    label="Goal color"
                  />
                </div>
              </div>
            </Panel>
            {p.error && (
              <p role="alert" className={s.error}>
                {p.error}
              </p>
            )}
            <div className={s.editorActions}>
              <div className={s.actions}>
                <Button type="submit" disabled={!canSave}>
                  {submitLabel}
                </Button>
                <Button variant="outline" onPress={p.onCancel}>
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
          {editing && (
            <>
              <div className={s.secondaryGrid}>
                <Panel
                  title="Progress preview"
                  action={
                    p.onAnalytics && (
                      <Button variant="outline" onPress={p.onAnalytics}>
                        Analytics
                      </Button>
                    )
                  }
                >
                  <div className={s.progressHeader}>
                    <strong>{progressPercent}% saved</strong>
                    <span className={s.muted}>{formatMinor(remaining, currency)} remaining</span>
                  </div>
                  <Bar value={progressPercent} label="Progress with the edited target" />
                  <dl className={s.financialList}>
                    <div>
                      <dt>Days left</dt>
                      <dd>{daysLeft ?? 'No target date'}</dd>
                    </div>
                    <div>
                      <dt>Estimated completion</dt>
                      <dd>{forecastLabel}</dd>
                    </div>
                  </dl>
                  <p className={s.muted}>Estimate uses the planned monthly contribution.</p>
                </Panel>
                <Panel title="Savings trend">
                  <Trend rows={model.months} currency={currency} />
                </Panel>
              </div>
              <Panel title="Recent contributions">
                <ContributionTable history={history} currency={currency} accounts={p.accounts} />
              </Panel>
            </>
          )}
        </>
      )}
    </div>
  );
}
