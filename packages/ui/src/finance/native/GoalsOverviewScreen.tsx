import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, NativeSelect, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { CaretRight, ChartBar } from '@finapp/ui/icons/native';
import { formatTransactionDate } from '../datetime';
import { formatGoalReminderLabel } from '../goalForm';
import { formatMinor } from '../money';
import type { GoalsOverviewScreenProps } from '../web/GoalsOverviewScreen';
import { EntityIcon } from './EntityIconPicker';
import { Bar, Page } from './GoalsParts';

export type { GoalOverviewItem, GoalsOverviewScreenProps } from '../web/GoalsOverviewScreen';

const statusOptions = [
  { value: 'active', label: 'Active goals' },
  { value: 'all', label: 'All goals' },
  { value: 'completed', label: 'Achieved goals' },
];
const sortOptions = [
  { value: 'progress', label: 'Sort by progress' },
  { value: 'date', label: 'Sort by target date' },
];

export function GoalsOverviewScreen(p: GoalsOverviewScreenProps) {
  const { tokens } = useTheme();
  const [filter, setFilter] = React.useState('active');
  const [sort, setSort] = React.useState('progress');
  const currency = p.goals[0]?.currency ?? p.defaultCurrency ?? 'INR';
  const canTotal = p.currencyCount === 1 && p.totalSaved !== null;
  const target = canTotal ? p.goals.reduce((total, goal) => total + goal.target, 0n) : 0n;
  const totalSaved = p.totalSaved ?? 0n;
  const achieved = p.goals.filter((goal) => goal.completed).length;
  const visible = p.goals
    .filter(
      (goal) => filter === 'all' || (filter === 'completed' ? goal.completed : !goal.completed),
    )
    .sort((a, b) =>
      sort === 'date'
        ? (a.targetDate ?? Number.MAX_VALUE) - (b.targetDate ?? Number.MAX_VALUE)
        : b.percent - a.percent,
    );
  const planned = p.goals.filter(
    (goal) => !goal.completed && (goal.monthlyContributionMinor ?? 0n) > 0n,
  );
  const milestones = p.goals.filter((goal) => goal.percent >= 25);
  const now = Date.now();
  const muted = [styles.caption, { color: tokens.foregroundMuted }];
  const divider = { borderColor: tokens.borderSubtle };
  const primaryAction = p.defaultCurrency ? p.onAdd : p.onSetCurrency;

  return (
    <Page>
      <View style={styles.content}>
        <View style={styles.wrapRow}>
          <Typography variant="title" accessibilityRole="header" style={styles.grow}>
            Goals
          </Typography>
          {p.onAnalytics ? (
            <Button
              variant="ghost"
              size="icon"
              accessibilityLabel="Goal analytics"
              onPress={p.onAnalytics}
              style={styles.iconAction}
            >
              <ChartBar size={20} color={tokens.foregroundMuted} />
            </Button>
          ) : null}
          <Button onPress={primaryAction}>
            {p.defaultCurrency ? 'Add goal' : 'Set default currency'}
          </Button>
        </View>

        {!p.connected ? <Text style={muted}>Offline · showing saved goals</Text> : null}

        {p.loading ? (
          <Text accessibilityLiveRegion="polite" style={muted}>
            Loading saved goals...
          </Text>
        ) : p.error ? (
          <View style={styles.section}>
            <Text accessibilityRole="alert">Saved goals could not be loaded.</Text>
            <Button variant="outline" onPress={p.onRetry} style={styles.start}>
              Retry
            </Button>
          </View>
        ) : p.goals.length === 0 ? (
          <Text style={muted}>No goals yet. Add a goal to start tracking your savings.</Text>
        ) : (
          <>
            <View style={[styles.summary, divider]}>
              {canTotal ? (
                <>
                  <Text style={muted}>Total saved</Text>
                  <Typography variant="heading" style={styles.balance}>
                    {formatMinor(totalSaved, currency)}
                  </Typography>
                  <Text style={muted}>of {formatMinor(target, currency)} in goal targets</Text>
                </>
              ) : (
                <Text style={muted}>
                  {`Savings are tracked in ${p.currencyCount} currencies and shown separately.`}
                </Text>
              )}
              <Text style={muted}>
                {`${p.goals.length - achieved} active · ${achieved} achieved`}
              </Text>
            </View>
            <View style={styles.filters}>
              <NativeSelect
                label="Goal status"
                hideLabel
                style={styles.filter}
                value={filter}
                onChange={setFilter}
                options={statusOptions}
              />
              <NativeSelect
                label="Sort goals"
                hideLabel
                style={styles.filter}
                value={sort}
                onChange={setSort}
                options={sortOptions}
              />
            </View>
            <View>
              {visible.map((goal) => {
                const overdue =
                  !goal.completed && goal.targetDate !== undefined && goal.targetDate < now;
                const status = goal.completed ? 'Achieved' : overdue ? 'Past due' : 'Active';
                const due = goal.targetDate
                  ? `Due ${formatTransactionDate(goal.targetDate, false, 'UTC')}`
                  : undefined;
                const saved = formatMinor(goal.saved, goal.currency);
                const targetAmount = formatMinor(goal.target, goal.currency);
                const tone = goal.color ?? tokens.primary;
                return (
                  <Pressable
                    key={goal.id}
                    onPress={() => p.onOpen(goal.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${goal.name}, ${status}, ${saved} saved of ${targetAmount}, ${goal.percent}% complete${due ? `, ${due}` : ''}`}
                    accessibilityHint="Opens goal details"
                    style={({ pressed }) => [
                      styles.goalRow,
                      divider,
                      pressed ? { backgroundColor: tokens.surfaceSubtle } : null,
                    ]}
                  >
                    <View style={styles.goalTitle}>
                      <EntityIcon value={goal.icon ?? 'lucide:Target'} color={tone} size={22} />
                      <Text style={[styles.grow, styles.goalName]}>{goal.name}</Text>
                      <CaretRight size={16} color={tokens.foregroundMuted} />
                    </View>
                    <View style={styles.spread}>
                      <Text style={muted}>{due ?? goal.goalType ?? 'No target date'}</Text>
                      <Text
                        style={[
                          muted,
                          styles.amount,
                          {
                            color: goal.completed
                              ? tokens.positive
                              : overdue
                                ? tokens.warning
                                : tokens.foregroundMuted,
                          },
                        ]}
                      >
                        {status}
                      </Text>
                    </View>
                    <View
                      importantForAccessibility="no-hide-descendants"
                      accessibilityElementsHidden
                    >
                      <Bar value={goal.percent} tone={tone} />
                    </View>
                    <View style={styles.spread}>
                      <Text style={[styles.amount, styles.saved]}>{saved}</Text>
                      <Text style={[muted, styles.amount]}>of {targetAmount}</Text>
                    </View>
                  </Pressable>
                );
              })}
              {visible.length === 0 ? <Text style={muted}>No goals with this status.</Text> : null}
            </View>
          </>
        )}

        {!p.loading && !p.error && p.goals.length > 0 ? (
          <View style={styles.section}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Planned contributions
            </Typography>
            {planned.length > 0 ? (
              <>
                <Text style={muted}>
                  Monthly amounts are planned, not transferred automatically.
                </Text>
                {planned.map((goal) => (
                  <View key={goal.id} style={[styles.detailRow, divider]}>
                    <View style={styles.rowLabel}>
                      <Text>{goal.name}</Text>
                      <Text style={muted}>{formatGoalReminderLabel(goal.reminderFrequency)}</Text>
                    </View>
                    <Text style={[styles.amount, styles.saved]}>
                      {formatMinor(goal.monthlyContributionMinor ?? 0n, goal.currency)}
                    </Text>
                  </View>
                ))}
              </>
            ) : (
              <Text style={muted}>Set a monthly amount when editing a goal.</Text>
            )}
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Recent milestones
            </Typography>
            {milestones.length > 0 ? (
              milestones.map((goal) => (
                <View key={goal.id} style={[styles.detailRow, divider]}>
                  <Text style={styles.rowLabel}>{goal.name}</Text>
                  <Text style={[muted, styles.amount]}>
                    {`${Math.min(100, Math.floor(goal.percent / 25) * 25)}% reached`}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={muted}>Your first milestone starts at 25%.</Text>
            )}
          </View>
        ) : null}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 12 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  start: { alignSelf: 'flex-start' },
  iconAction: { height: 48, minHeight: 48, minWidth: 48 },
  summary: { paddingVertical: 8, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  section: { gap: 6 },
  sectionTitle: { fontSize: 18 },
  balance: { fontSize: 26, lineHeight: 34, fontVariant: ['tabular-nums'] },
  caption: { fontSize: 13, lineHeight: 18, maxWidth: '100%' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 },
  filter: { flexGrow: 1, flexBasis: 138, minWidth: 0 },
  goalRow: {
    gap: 6,
    minHeight: 48,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  goalTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  goalName: { fontWeight: '700' },
  spread: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    columnGap: 10,
    rowGap: 2,
  },
  detailRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'baseline',
    columnGap: 10,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flexGrow: 1, flexShrink: 1, flexBasis: '45%', minWidth: 0 },
  amount: { maxWidth: '100%', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  saved: { fontWeight: '700' },
});
