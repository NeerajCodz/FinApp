import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ArrowLeft } from '@finapp/ui/icons/native';
import { Button, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '../money';
import { deriveGoalAnalyticsPanelViewModel, type GoalAnalyticsPanelProps } from '../goalAnalytics';
import { Bar, Bars, Trend, Milestones, ContributionTable, goalChartColors } from './GoalsParts';

export type { GoalAnalyticsPanelProps, GoalTrendMonth } from '../goalAnalytics';

export function GoalAnalyticsPanel(p: GoalAnalyticsPanelProps) {
  const { tokens } = useTheme();
  const m = p.insights;
  const tone = p.color ?? tokens.primary;
  const chartColors = [tone, ...goalChartColors(tokens.chart)];
  const { history, sources, sourceRows, cumulative, forecast, stacked, metrics } =
    deriveGoalAnalyticsPanelViewModel(p, chartColors);
  const muted = [styles.caption, { color: tokens.foregroundMuted }];
  const divider = { borderColor: tokens.borderSubtle };

  return (
    <View style={styles.content}>
      {p.onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back from goal analytics"
          onPress={p.onBack}
          style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
        >
          <ArrowLeft size={18} color={tokens.foregroundMuted} />
          <Text style={muted}>Back</Text>
        </Pressable>
      ) : null}
      <View style={styles.section}>
        <Typography accessibilityRole="header" variant="title">
          Goal analytics
        </Typography>
        {!p.loading && !p.error && p.available !== false ? (
          <Text style={muted}>{p.name}</Text>
        ) : null}
      </View>
      {p.loading ? (
        <Text accessibilityLiveRegion="polite" style={muted}>
          Loading goal analytics…
        </Text>
      ) : p.error ? (
        <View style={styles.section}>
          <Text accessibilityRole="alert">{p.error}</Text>
          {p.onRetry ? (
            <Button variant="outline" onPress={p.onRetry} style={styles.start}>
              Retry
            </Button>
          ) : null}
        </View>
      ) : p.available === false ? (
        <Text style={muted}>No saved goal available.</Text>
      ) : (
        <>
          <View style={styles.section}>
            <View style={styles.spread}>
              <Typography variant="heading" style={styles.balance}>
                {formatMinor(p.saved, p.currency)} saved
              </Typography>
              <Text style={[muted, styles.amount]}>{p.percent}%</Text>
            </View>
            <View
              accessible
              accessibilityLabel="Goal progress"
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: Math.max(0, Math.min(100, p.percent)) }}
            >
              <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <Bar value={p.percent} tone={tone} />
              </View>
            </View>
            <View style={styles.spread}>
              <Text style={muted}>Target</Text>
              <Text style={styles.amount}>{formatMinor(p.target, p.currency)}</Text>
            </View>
            <View style={styles.spread}>
              <Text style={muted}>Remaining</Text>
              <Text style={styles.amount}>{formatMinor(p.remaining, p.currency)}</Text>
            </View>
          </View>

          <View style={[styles.section, styles.ruledSection, divider]}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Monthly contributions
            </Typography>
            <Bars rows={stacked} currency={p.currency} />
            {sourceRows.length > 0 ? (
              <>
                <Typography variant="heading" accessibilityRole="header" style={styles.subheading}>
                  Contribution sources
                </Typography>
                {sourceRows.map((source, index) => (
                  <View key={`${index}:${source.name}`} style={[styles.keyValue, divider]}>
                    <View style={styles.sourceLabel}>
                      <View
                        style={[
                          styles.dot,
                          {
                            backgroundColor:
                              source.color ??
                              chartColors[
                                (index < sources.length ? index : 3) % chartColors.length
                              ],
                          },
                        ]}
                      />
                      <Text style={styles.sourceName}>{source.name}</Text>
                    </View>
                    <Text style={styles.amount}>{formatMinor(source.amount, p.currency)}</Text>
                  </View>
                ))}
              </>
            ) : null}
          </View>

          <View style={[styles.section, styles.ruledSection, divider]}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Savings pace
            </Typography>
            {metrics
              .filter((metric) => metric.label !== 'Remaining amount')
              .map((metric) => (
                <View key={metric.label} style={[styles.keyValue, divider]}>
                  <View style={styles.rowLabel}>
                    <Text style={muted}>{metric.label}</Text>
                    {metric.detail ? <Text style={muted}>{metric.detail}</Text> : null}
                  </View>
                  <Text style={styles.amount}>{metric.value}</Text>
                </View>
              ))}
            <Text style={muted}>
              {m?.requiredMonthly === null || m?.requiredMonthly === undefined
                ? 'No required monthly amount.'
                : `${formatMinor(m.requiredMonthly, p.currency)} per month needed to reach the target by its due date.`}
            </Text>
            <Bars rows={p.months} target={m?.requiredMonthly ?? undefined} currency={p.currency} />
          </View>

          <View style={[styles.section, styles.ruledSection, divider]}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Projected completion
            </Typography>
            <Trend
              rows={forecast ? [...cumulative, forecast] : cumulative}
              target={p.target}
              currency={p.currency}
            />
            <Text style={muted}>
              {forecast
                ? 'Last point is projected; earlier points are recorded savings.'
                : 'Record more contributions to estimate completion.'}
            </Text>
          </View>

          <View style={[styles.section, styles.ruledSection, divider]}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Milestones
            </Typography>
            <Milestones
              saved={p.saved}
              target={p.target}
              currency={p.currency}
              rows={m?.milestones}
            />
          </View>

          <View style={[styles.section, styles.ruledSection, divider]}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Recent contributions
            </Typography>
            <ContributionTable history={history} currency={p.currency} accounts={sources} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 12 },
  start: { alignSelf: 'flex-start' },
  back: {
    alignSelf: 'flex-start',
    minHeight: 48,
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pressed: { opacity: 0.72 },
  section: { gap: 6, minWidth: 0 },
  ruledSection: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 18 },
  subheading: { fontSize: 15 },
  caption: { fontSize: 13, lineHeight: 18 },
  balance: { fontSize: 26, lineHeight: 34, maxWidth: '100%', fontVariant: ['tabular-nums'] },
  amount: { maxWidth: '100%', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  spread: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 10,
    rowGap: 2,
  },
  keyValue: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    columnGap: 12,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flexGrow: 1, flexShrink: 1, flexBasis: '45%', minWidth: 0 },
  sourceLabel: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '45%',
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sourceName: { flex: 1, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: 4, borderCurve: 'continuous' },
});
