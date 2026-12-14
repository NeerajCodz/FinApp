'use client';
import { Button } from '@finapp/ui/web';
import { formatMinor } from '../money';
import { deriveGoalAnalyticsPanelViewModel, type GoalAnalyticsPanelProps } from '../goalAnalytics';
import {
  Panel,
  Metrics,
  Ring,
  Legend,
  Bars,
  Trend,
  Milestones,
  ContributionTable,
  chartColors,
} from './GoalsParts';
import s from './Goals.module.css';
export type { GoalAnalyticsPanelProps, GoalTrendMonth } from '../goalAnalytics';
export function GoalAnalyticsPanel(p: GoalAnalyticsPanelProps) {
  const m = p.insights;
  const { history, sources, sourceRows, cumulative, forecast, stacked, metrics } =
    deriveGoalAnalyticsPanelViewModel(p, chartColors);
  return (
    <div className={s.page}>
      {p.onBack && (
        <button className={s.back} onClick={p.onBack}>
          ‹ Goals › {p.name} › Analytics
        </button>
      )}
      <header className={s.header}>
        <div>
          <h1 className={s.heading}>Goal analytics</h1>
          <p className={s.subtitle}>
            Track your progress, analyze contributions, and stay on top of your goal.
          </p>
        </div>
        <span className={s.choice}>
          {p.name} · {p.percent}% complete
        </span>
      </header>
      {p.loading ? (
        <p role="status">Loading goal analytics…</p>
      ) : p.error ? (
        <Panel title="Analytics unavailable">
          <p role="alert">{p.error}</p>
          {p.onRetry && <Button onPress={p.onRetry}>Retry</Button>}
        </Panel>
      ) : p.available === false ? (
        <Panel title="Goal unavailable">
          <p>No saved goal available.</p>
        </Panel>
      ) : (
        <>
          <Metrics items={metrics} />
          <div className={s.three}>
            <Panel title="Saved vs Target" description="Your progress towards the goal">
              <div className={s.ringLayout}>
                <Ring
                  segments={[
                    { amount: p.saved, name: 'Saved' },
                    {
                      amount: p.remaining,
                      color: 'var(--finapp-surface-raised)',
                      name: 'Remaining',
                    },
                  ]}
                  value={`${p.percent}%`}
                  label="Completed"
                />
                <div className={s.legend}>
                  <div>
                    Saved amount
                    <br />
                    <strong>{formatMinor(p.saved, p.currency)}</strong>
                  </div>
                  <div>
                    Remaining amount
                    <br />
                    <strong>{formatMinor(p.remaining, p.currency)}</strong>
                  </div>
                  <div>
                    Target amount
                    <br />
                    <strong>{formatMinor(p.target, p.currency)}</strong>
                  </div>
                </div>
              </div>
              <div className={s.insight}>
                {m?.onTrackScore !== null && m?.onTrackScore !== undefined
                  ? `${m.onTrackScore}% of the pace needed to meet your target date.`
                  : 'Set a target date and record contributions to estimate your pace.'}
              </div>
            </Panel>
            <Panel
              title="Monthly contributions"
              description="Amount contributed to this goal over time"
            >
              <Bars rows={stacked} currency={p.currency} />
              <div className={s.axis}>
                {sourceRows.map((r, i) => (
                  <span key={r.name}>
                    <i
                      className={s.dot}
                      style={{ background: r.color ?? chartColors[i % chartColors.length] }}
                    />
                    {r.name}
                  </span>
                ))}
              </div>
            </Panel>
            <Panel title="Contribution sources" description="Which accounts fund this goal">
              <div className={s.ringLayout}>
                <Ring
                  segments={sourceRows}
                  value={formatMinor(p.saved, p.currency)}
                  label="Total contributed"
                />
                <Legend rows={sourceRows} currency={p.currency} />
              </div>
            </Panel>
          </div>
          <div className={s.equalThree}>
            <Panel
              title="Projected completion"
              description="Based on your current contribution trend"
            >
              <Trend
                rows={forecast ? [...cumulative, forecast] : cumulative}
                target={p.target}
                currency={p.currency}
              />
              <p className={s.muted}>
                {forecast
                  ? 'Last point is a projection; earlier points are recorded savings.'
                  : 'Record more contributions to estimate completion.'}
              </p>
            </Panel>
            <Panel
              title="Pace vs Target"
              description="Monthly contributions compared with the required pace"
            >
              <Bars
                rows={p.months}
                target={m?.requiredMonthly ?? undefined}
                currency={p.currency}
              />
              <p className={s.muted}>
                {m?.requiredMonthly
                  ? `${formatMinor(m.requiredMonthly, p.currency)} / month required to meet target date.`
                  : 'No future target date set.'}
              </p>
            </Panel>
            <Panel title="Milestones" description="Track key milestones on your journey">
              <Milestones
                saved={p.saved}
                target={p.target}
                currency={p.currency}
                rows={m?.milestones}
              />
            </Panel>
          </div>
          <Panel title="Recent contributions" description="Your latest contributions to this goal">
            <ContributionTable history={history} currency={p.currency} accounts={sources} />
          </Panel>
        </>
      )}
    </div>
  );
}
