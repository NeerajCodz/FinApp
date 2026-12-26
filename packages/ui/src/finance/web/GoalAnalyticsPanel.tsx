'use client';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@finapp/ui/web';
import { formatMinor } from '../money';
import { deriveGoalAnalyticsPanelViewModel, type GoalAnalyticsPanelProps } from '../goalAnalytics';
import { Bar, Panel, Bars, Trend, Milestones, ContributionTable, chartColors } from './GoalsParts';
import s from './Goals.module.css';

export type { GoalAnalyticsPanelProps, GoalTrendMonth } from '../goalAnalytics';

export function GoalAnalyticsPanel(p: GoalAnalyticsPanelProps) {
  return (
    <div className={s.page}>
      <header className={s.routeHeader}>
        {p.onBack && (
          <button type="button" className={s.back} onClick={p.onBack}>
            <ArrowLeft size={16} aria-hidden="true" /> Back
          </button>
        )}
        <h1 className={s.heading}>Goal analytics</h1>
        <p className={s.subtitle}>{p.name}</p>
      </header>
      {p.loading ? (
        <p className={s.muted} role="status">
          Loading goal analytics…
        </p>
      ) : p.error ? (
        <Panel title="Analytics unavailable">
          <p role="alert">{p.error}</p>
          {p.onRetry && <Button onPress={p.onRetry}>Retry</Button>}
        </Panel>
      ) : p.available === false ? (
        <Panel title="Goal unavailable">
          <p className={s.muted}>No saved goal available.</p>
        </Panel>
      ) : (
        <AnalyticsReport {...p} />
      )}
    </div>
  );
}

function AnalyticsReport(p: GoalAnalyticsPanelProps) {
  const m = p.insights;
  const { history, sources, sourceRows, cumulative, forecast, stacked, metrics } =
    deriveGoalAnalyticsPanelViewModel(p, chartColors);
  const sourceTotal = sourceRows.reduce((total, source) => total + source.amount, 0n);
  const hasMonthlyContributions = p.months.some((month) => month.amount > 0n);
  const requiredMonthly = m?.requiredMonthly;

  return (
    <>
      <section className={s.progressSummary} aria-label="Savings progress">
        <div className={s.progressHeader}>
          <div>
            <span className={s.muted}>Saved</span>
            <div className={s.balanceLine}>
              <strong className={s.balance}>{formatMinor(p.saved, p.currency)}</strong>
              <span className={s.muted}>of {formatMinor(p.target, p.currency)}</span>
            </div>
          </div>
          <strong>{p.percent}%</strong>
        </div>
        <Bar value={p.percent} label={`${p.name} progress`} />
      </section>
      <dl className={s.analyticsMetrics}>
        {metrics.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>
              <strong>{item.value}</strong>
              {item.detail && <span className={s.muted}>{item.detail}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className={s.secondaryGrid}>
        <Panel title="Monthly contributions">
          {hasMonthlyContributions ? (
            <Bars rows={stacked} currency={p.currency} />
          ) : (
            <p className={s.muted}>No contributions in the last six months.</p>
          )}
        </Panel>
        <Panel title="Projected completion">
          <Trend
            rows={forecast ? [...cumulative, forecast] : cumulative}
            target={p.target}
            currency={p.currency}
          />
          <p className={s.muted}>
            {forecast
              ? 'The last point is a projection; earlier points are recorded savings.'
              : 'Record more contributions to estimate completion.'}
          </p>
        </Panel>
        <Panel title="Contribution sources">
          {sourceRows.length ? (
            <dl className={s.financialList}>
              {sourceRows.map((source, index) => (
                <div key={sources[index]?.id ?? source.name}>
                  <dt>
                    <i
                      className={s.dot}
                      aria-hidden="true"
                      style={{
                        background:
                          source.color ??
                          chartColors[(index < sources.length ? index : 3) % chartColors.length],
                      }}
                    />
                    {source.name}
                  </dt>
                  <dd>
                    {formatMinor(source.amount, p.currency)}
                    <span className={s.muted}>
                      {sourceTotal > 0n ? Number((source.amount * 100n) / sourceTotal) : 0}%
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className={s.muted}>No contribution sources yet.</p>
          )}
        </Panel>
        <Panel title="Pace vs target">
          {hasMonthlyContributions && (
            <Bars rows={p.months} target={requiredMonthly ?? undefined} currency={p.currency} />
          )}
          <p className={s.muted}>
            {requiredMonthly == null
              ? 'No future target date set.'
              : `${formatMinor(requiredMonthly, p.currency)} / month needed to meet the target date.`}
          </p>
        </Panel>
        <Panel title="Milestones">
          <Milestones
            saved={p.saved}
            target={p.target}
            currency={p.currency}
            rows={m?.milestones}
          />
        </Panel>
      </div>
      <Panel title="Recent contributions">
        <ContributionTable history={history} currency={p.currency} accounts={sources} />
      </Panel>
    </>
  );
}
