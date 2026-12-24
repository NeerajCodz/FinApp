import React from 'react';
import { View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { Button, NativeSelect, Text, Typography, useTheme } from '@finapp/ui/native';
import { CaretRight, Plus } from '@finapp/ui/icons/native';
import { EntityIcon } from './EntityIconPicker';
import { formatMinor } from '../money';
import { formatGoalReminderLabel } from '../goalForm';
import { formatTransactionDate } from '../datetime';
import { Trophy } from 'lucide-react-native';
import type { GoalsOverviewScreenProps } from '../web/GoalsOverviewScreen';
import { Page, Columns, Panel, Metrics, Bar, Ring, Legend } from './GoalsParts';
import { FinanceEmptyState } from './FinanceEmptyState';
export type { GoalOverviewItem, GoalsOverviewScreenProps } from '../web/GoalsOverviewScreen';
export function GoalsOverviewScreen(p: GoalsOverviewScreenProps) {
  const { tokens } = useTheme();
  const [filter, setFilter] = React.useState('active');
  const [sort, setSort] = React.useState('progress');
  const currency = p.goals[0]?.currency ?? p.defaultCurrency ?? 'INR';
  const targets = p.goals.reduce((n, g) => n + g.target, 0n);
  const visible = p.goals
    .filter((g) => filter === 'all' || (filter === 'completed' ? g.completed : !g.completed))
    .slice()
    .sort((a, b) =>
      sort === 'date'
        ? (a.targetDate ?? Infinity) - (b.targetDate ?? Infinity)
        : b.percent - a.percent,
    );
  const primaryAction = p.defaultCurrency ? p.onAdd : p.onSetCurrency;
  return (
    <Page>
      <View style={{ gap: 4 }}>
        <Typography variant="title">Goals</Typography>
        <Text style={{ color: tokens.foregroundMuted }}>
          Track savings, targets, and progress for every goal.
        </Text>
      </View>
      <View style={{ gap: 10 }}>
        {!!p.onAnalytics && (
          <Button variant="outline" onPress={p.onAnalytics}>
            Goal analytics
          </Button>
        )}
        <NativeSelect
          label="Goal status"
          hideLabel
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'active', label: 'Active goals' },
            { value: 'all', label: 'All goals' },
            { value: 'completed', label: 'Achieved goals' },
          ]}
        />
        <Button onPress={primaryAction}>
          <Plus size={16} color={tokens.primaryForeground} />
          {p.defaultCurrency ? 'Add goal' : 'Set default currency'}
        </Button>
      </View>
      {p.loading ? (
        <Panel title="Your goals">
          <Text accessibilityLiveRegion="polite">Loading saved goals…</Text>
        </Panel>
      ) : p.error ? (
        <Panel title="Goals unavailable">
          <Text accessibilityRole="alert">Saved goals could not be loaded.</Text>
          <Button onPress={p.onRetry}>Retry</Button>
        </Panel>
      ) : !p.goals.length ? (
        <FinanceEmptyState
          kind="goal"
          title="No goals yet"
          description="What are you looking forward to? Set a target and build progress one contribution at a time."
          action={
            <Button onPress={primaryAction}>
              {p.defaultCurrency ? 'Create a goal' : 'Set default currency'}
            </Button>
          }
        />
      ) : (
        <>
          <Metrics
            items={[
              {
                label: 'Total saved',
                value:
                  p.totalSaved !== null
                    ? formatMinor(p.totalSaved, currency)
                    : `${p.currencyCount} currencies`,
                detail: 'Recorded contributions',
              },
              {
                label: 'Goal targets',
                value:
                  p.currencyCount <= 1 ? formatMinor(targets, currency) : 'Multiple currencies',
                detail: 'Across all saved goals',
              },
              {
                label: 'Active goals',
                value: p.goals.filter((g) => !g.completed).length,
                detail: 'Savings in progress',
              },
              {
                label: 'Achieved goals',
                value: p.goals.filter((g) => g.completed).length,
                detail: 'Targets reached',
              },
            ]}
          />
          <Columns>
            <Panel
              title={`Your Goals (${visible.length})`}
              action={
                <NativeSelect
                  label="Sort goals"
                  hideLabel
                  style={{ minWidth: 190 }}
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'progress', label: 'Sort by: Progress' },
                    { value: 'date', label: 'Sort by: Target date' },
                  ]}
                />
              }
            >
              {visible.map((g) => {
                const overdue = !g.completed && !!g.targetDate && g.targetDate < Date.now();
                const badgeTone = overdue ? tokens.warning : tokens.primary;
                return (
                  <Pressable
                    key={g.id}
                    onPress={() => p.onOpen(g.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${g.name}`}
                    style={{
                      padding: 13,
                      gap: 10,
                      borderWidth: 1,
                      borderColor: tokens.borderSubtle,
                      borderRadius: 10,
                      backgroundColor: tokens.surfaceSubtle,
                    }}
                  >
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                      <View
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 10,
                          backgroundColor: `${g.color ?? tokens.primary}26`,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <EntityIcon
                          value={g.icon ?? 'lucide:Target'}
                          size={26}
                          color={g.color ?? tokens.primary}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{ flex: 1, fontSize: 15, fontFamily: 'Manrope_700Bold' }}
                          >
                            {g.name}
                          </Text>
                          <View
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 999,
                              backgroundColor: `${badgeTone}22`,
                            }}
                          >
                            <Text style={{ fontSize: 11, color: badgeTone }}>
                              {g.completed ? 'Achieved' : overdue ? 'Past target date' : 'Active'}
                            </Text>
                          </View>
                        </View>
                        <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                          {g.notes ?? g.goalType ?? 'Savings goal'}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 13, marginTop: 6 }}>
                          <View>
                            <Text style={{ fontSize: 12 }}>
                              {formatMinor(
                                g.target > g.saved ? g.target - g.saved : 0n,
                                g.currency,
                              )}
                            </Text>
                            <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                              Remaining
                            </Text>
                          </View>
                          {g.monthlyContributionMinor !== undefined && (
                            <View>
                              <Text style={{ fontSize: 12 }}>
                                {formatMinor(g.monthlyContributionMinor, g.currency)}
                              </Text>
                              <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                                Monthly contribution
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    </View>
                    <View style={{ gap: 8 }}>
                      <View
                        style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}
                      >
                        <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                          <Text style={{ fontSize: 12, fontFamily: 'Manrope_700Bold' }}>
                            {formatMinor(g.saved, g.currency)}
                          </Text>
                          {` / ${formatMinor(g.target, g.currency)}`}
                        </Text>
                        <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                          {g.targetDate
                            ? `Due ${formatTransactionDate(g.targetDate, false, 'UTC')}`
                            : 'No target date'}
                        </Text>
                      </View>
                      <Bar value={g.percent} />
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                          {g.percent}%
                        </Text>
                        <Button size="sm" variant="outline" onPress={() => p.onOpen(g.id)}>
                          {'View goal'}
                          <CaretRight size={14} color={tokens.foreground} />
                        </Button>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {!visible.length && (
                <FinanceEmptyState
                  kind="search"
                  compact
                  title="No goals in this view"
                  description="Choose a different goal status or search term to see goals."
                />
              )}
            </Panel>
            <View style={{ gap: 13 }}>
              <Panel title="Goal progress">
                {p.currencyCount <= 1 ? (
                  <>
                    <Ring
                      segments={p.goals.map((g) => ({ amount: g.saved, color: g.color }))}
                      value={formatMinor(p.totalSaved ?? 0n, currency)}
                      label={`Total saved · ${targets > 0n ? Number(((p.totalSaved ?? 0n) * 100n) / targets) : 0}% of target`}
                    />
                    <Legend
                      rows={p.goals.map((g) => ({ name: g.name, amount: g.saved, color: g.color }))}
                      currency={currency}
                    />
                  </>
                ) : (
                  <Text style={{ color: tokens.foregroundMuted }}>
                    Totals stay separate across currencies.
                  </Text>
                )}
              </Panel>
              <Panel
                title="Planned contributions"
                description="Monthly amounts you have chosen; transfers are not automatic."
              >
                {p.goals.some((g) => !g.completed && (g.monthlyContributionMinor ?? 0n) > 0n) ? (
                  p.goals
                    .filter((g) => !g.completed && (g.monthlyContributionMinor ?? 0n) > 0n)
                    .map((g) => (
                      <View
                        key={g.id}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                      >
                        <View
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 9,
                            backgroundColor: `${g.color ?? tokens.primary}26`,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <EntityIcon
                            value={g.icon ?? 'lucide:Target'}
                            size={18}
                            color={g.color ?? tokens.primary}
                          />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: 13 }}>{g.name}</Text>
                          <Text style={{ fontSize: 11, color: tokens.foregroundMuted }}>
                            {formatGoalReminderLabel(g.reminderFrequency)}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 13, fontFamily: 'Manrope_700Bold' }}>
                          {formatMinor(g.monthlyContributionMinor!, g.currency)}
                        </Text>
                      </View>
                    ))
                ) : (
                  <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                    Set a monthly contribution when editing a goal.
                  </Text>
                )}
              </Panel>
              <Panel title="Recent milestones">
                {p.goals
                  .filter((g) => g.percent >= 25)
                  .map((g) => (
                    <View
                      key={g.id}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                    >
                      <Trophy size={22} color={tokens.warning} />
                      <Text style={{ flex: 1, fontSize: 13 }}>
                        Reached {Math.min(100, Math.floor(g.percent / 25) * 25)}% of {g.name}
                      </Text>
                      <Text style={{ fontSize: 13, color: tokens.primary }}>
                        {formatMinor(g.saved, g.currency)}
                      </Text>
                    </View>
                  ))}
                {!p.goals.some((g) => g.percent >= 25) && (
                  <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                    Your first milestone starts at 25%.
                  </Text>
                )}
              </Panel>
            </View>
          </Columns>
        </>
      )}
      {!p.connected && (
        <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
          Offline · showing saved goals
        </Text>
      )}
    </Page>
  );
}
