import React from 'react';
import { View } from 'react-native';
import { ArrowLeft } from '@finapp/ui/icons/native';
import { Button, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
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
  goalChartColors,
} from './GoalsParts';

export type { GoalAnalyticsPanelProps, GoalTrendMonth } from '../goalAnalytics';

/** Native twin of the web goal analytics page: same sections, copy and order. */
export function GoalAnalyticsPanel(p: GoalAnalyticsPanelProps) {
  const { tokens } = useTheme();
  const m = p.insights;
  const chartColors = [tokens.primary, ...goalChartColors(tokens.chart)];
  const { history, sources, sourceRows, cumulative, forecast, stacked, metrics } =
    deriveGoalAnalyticsPanelViewModel(p, chartColors);
  const muted = { fontSize: 12, lineHeight: 18, color: tokens.foregroundMuted };

  return (
    <View style={{ gap: 13 }}>
      {!!p.onBack && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to goals"
          onPress={p.onBack}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}
        >
          <ArrowLeft size={18} color={tokens.foregroundMuted} />
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, fontSize: 13, color: tokens.foregroundMuted }}
          >
            {`Goals › ${p.name} › Analytics`}
          </Text>
        </Pressable>
      )}
      <View style={{ gap: 6 }}>
        <Typography variant="title">Goal analytics</Typography>
        <Text style={{ color: tokens.foregroundMuted }}>
          Track your progress, analyze contributions, and stay on top of your goal.
        </Text>
      </View>
      <View
        style={{
          alignSelf: 'flex-start',
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.background,
        }}
      >
        <Text style={{ fontSize: 13 }}>
          {p.name} · {p.percent}% complete
        </Text>
      </View>
      {p.loading ? (
        <Text accessibilityLiveRegion="polite" style={muted}>
          Loading goal analytics…
        </Text>
      ) : p.error ? (
        <Panel title="Analytics unavailable">
          <Text accessibilityRole="alert">{p.error}</Text>
          {!!p.onRetry && <Button onPress={p.onRetry}>Retry</Button>}
        </Panel>
      ) : p.available === false ? (
        <Panel title="Goal unavailable">
          <Text>No saved goal available.</Text>
        </Panel>
      ) : (
        <>
          <Metrics items={metrics} />
          <Panel title="Saved vs Target" description="Your progress towards the goal">
            <Ring
              segments={[
                { amount: p.saved, name: 'Saved' },
                { amount: p.remaining, color: tokens.surfaceRaised, name: 'Remaining' },
              ]}
              value={`${p.percent}%`}
              label="Completed"
            />
            <View style={{ gap: 8 }}>
              {[
                { label: 'Saved amount', amount: p.saved },
                { label: 'Remaining amount', amount: p.remaining },
                { label: 'Target amount', amount: p.target },
              ].map((row) => (
                <View key={row.label}>
                  <Text style={muted}>{row.label}</Text>
                  <Text style={{ fontSize: 14, fontFamily: 'Manrope_700Bold' }}>
                    {formatMinor(row.amount, p.currency)}
                  </Text>
                </View>
              ))}
            </View>
            <View
              style={{
                padding: 12,
                borderRadius: 10,
                backgroundColor: tokens.surfaceRaised,
              }}
            >
              <Text style={{ fontSize: 12, lineHeight: 18 }}>
                {m?.onTrackScore !== null && m?.onTrackScore !== undefined
                  ? `${m.onTrackScore}% of the pace needed to meet your target date.`
                  : 'Set a target date and record contributions to estimate your pace.'}
              </Text>
            </View>
          </Panel>
          <Panel
            title="Monthly contributions"
            description="Amount contributed to this goal over time"
          >
            <Bars rows={stacked} currency={p.currency} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {sourceRows.map((r, i) => (
                <View key={r.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: r.color ?? chartColors[i % chartColors.length],
                    }}
                  />
                  <Text style={{ fontSize: 11, color: tokens.foregroundMuted }}>{r.name}</Text>
                </View>
              ))}
            </View>
          </Panel>
          <Panel title="Contribution sources" description="Which accounts fund this goal">
            <Ring
              segments={sourceRows}
              value={formatMinor(p.saved, p.currency)}
              label="Total contributed"
            />
            <Legend rows={sourceRows} currency={p.currency} />
          </Panel>
          <Panel
            title="Projected completion"
            description="Based on your current contribution trend"
          >
            <Trend
              rows={forecast ? [...cumulative, forecast] : cumulative}
              target={p.target}
              currency={p.currency}
            />
            <Text style={muted}>
              {forecast
                ? 'Last point is a projection; earlier points are recorded savings.'
                : 'Record more contributions to estimate completion.'}
            </Text>
          </Panel>
          <Panel
            title="Pace vs Target"
            description="Monthly contributions compared with the required pace"
          >
            <Bars rows={p.months} target={m?.requiredMonthly ?? undefined} currency={p.currency} />
            <Text style={muted}>
              {m?.requiredMonthly
                ? `${formatMinor(m.requiredMonthly, p.currency)} / month required to meet target date.`
                : 'No future target date set.'}
            </Text>
          </Panel>
          <Panel title="Milestones" description="Track key milestones on your journey">
            <Milestones
              saved={p.saved}
              target={p.target}
              currency={p.currency}
              rows={m?.milestones}
            />
          </Panel>
          <Panel title="Recent contributions" description="Your latest contributions to this goal">
            <ContributionTable history={history} currency={p.currency} accounts={sources} />
          </Panel>
        </>
      )}
    </View>
  );
}
