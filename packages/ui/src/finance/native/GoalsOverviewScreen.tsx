import React from 'react';
import { View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { Button, Text, Typography, useTheme } from '@finapp/ui/native';
import { EntityIcon } from './EntityIconPicker';
import { formatMinor } from '../money';
import type { GoalsOverviewScreenProps } from '../web/GoalsOverviewScreen';
import { Page, Columns, Panel, Metrics, Bar, Ring, Legend } from './GoalsParts';
import { FinanceEmptyState } from './FinanceEmptyState';
export type { GoalOverviewItem, GoalsOverviewScreenProps } from '../web/GoalsOverviewScreen';
export function GoalsOverviewScreen(p: GoalsOverviewScreenProps) {
  const { tokens } = useTheme();
  const [active, setActive] = React.useState(true);
  const currency = p.goals[0]?.currency ?? p.defaultCurrency ?? 'INR';
  const targets = p.goals.reduce((n, g) => n + g.target, 0n);
  const visible = p.goals.filter((g) => !active || !g.completed);
  return (
    <Page>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="title">Goals</Typography>
        {!!p.defaultCurrency && <Button onPress={p.onAdd}>＋ Add goal</Button>}
      </View>
      <Text style={{ color: tokens.foregroundMuted }}>
        Track savings, targets, and progress for every goal.
      </Text>
      {p.loading ? (
        <Text>Loading saved goals…</Text>
      ) : p.error ? (
        <Panel title="Goals unavailable">
          <Text>Saved goals could not be loaded.</Text>
          <Button onPress={p.onRetry}>Retry</Button>
        </Panel>
      ) : !p.goals.length ? (
        <FinanceEmptyState
          kind="goal"
          title="Start a savings goal."
          description="Set a target and record contributions to follow progress over time."
          action={
            <Button onPress={p.defaultCurrency ? p.onAdd : p.onSetCurrency}>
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
              },
              {
                label: 'Goal targets',
                value:
                  p.currencyCount <= 1 ? formatMinor(targets, currency) : 'Multiple currencies',
              },
              { label: 'Active goals', value: p.goals.filter((g) => !g.completed).length },
              { label: 'Achieved goals', value: p.goals.filter((g) => g.completed).length },
            ]}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button variant={active ? 'primary' : 'outline'} onPress={() => setActive(true)}>
              Active goals
            </Button>
            <Button variant={!active ? 'primary' : 'outline'} onPress={() => setActive(false)}>
              All goals
            </Button>
            {!!p.onAnalytics && (
              <Button variant="outline" onPress={p.onAnalytics}>
                Analytics
              </Button>
            )}
          </View>
          <Columns>
            <Panel title={`Your Goals (${visible.length})`}>
              {visible.map((g) => (
                <Pressable
                  key={g.id}
                  onPress={() => p.onOpen(g.id)}
                  accessibilityRole="button"
                  style={{
                    padding: 14,
                    gap: 10,
                    borderWidth: 1,
                    borderColor: tokens.borderSubtle,
                    borderRadius: 10,
                    backgroundColor: tokens.surfaceSubtle,
                  }}
                >
                  <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                    <View
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 10,
                        backgroundColor: g.color ?? tokens.surfaceRaised,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <EntityIcon
                        value={g.icon ?? 'lucide:Target'}
                        size={28}
                        color={tokens.primary}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Typography variant="bodyLarge">{g.name}</Typography>
                      <Text style={{ fontSize: 12, color: tokens.foregroundMuted }}>
                        {g.notes ?? g.goalType ?? 'Savings goal'}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 11,
                        color: g.completed ? tokens.primary : tokens.foregroundMuted,
                      }}
                    >
                      {g.completed ? 'Achieved' : 'Active'}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12 }}>
                      {formatMinor(g.saved, g.currency)} / {formatMinor(g.target, g.currency)}
                    </Text>
                    <Text style={{ fontSize: 12 }}>{g.percent}%</Text>
                  </View>
                  <Bar value={g.percent} />
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 11, color: tokens.foregroundMuted }}>
                      {formatMinor(g.target > g.saved ? g.target - g.saved : 0n, g.currency)}{' '}
                      remaining
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.foregroundMuted }}>
                      {g.targetDate
                        ? new Date(g.targetDate).toLocaleDateString()
                        : 'No target date'}
                    </Text>
                  </View>
                  {g.monthlyContributionMinor !== undefined && (
                    <Text style={{ fontSize: 12 }}>
                      Monthly contribution {formatMinor(g.monthlyContributionMinor, g.currency)}
                    </Text>
                  )}
                </Pressable>
              ))}
              {!visible.length && (
                <FinanceEmptyState
                  kind="goal"
                  title={active ? 'No active goals.' : 'No achieved goals yet.'}
                  description={
                    active
                      ? 'Add a goal or switch to all goals to review completed milestones.'
                      : 'Completed goals will appear here once you reach their targets.'
                  }
                  compact
                  action={active ? <Button onPress={p.onAdd}>Add goal</Button> : undefined}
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
                      label={`${targets > 0n ? Number(((p.totalSaved ?? 0n) * 100n) / targets) : 0}% of target`}
                    />
                    <Legend
                      rows={p.goals.map((g) => ({ name: g.name, amount: g.saved, color: g.color }))}
                      currency={currency}
                    />
                  </>
                ) : (
                  <Text>Totals stay separate across currencies.</Text>
                )}
              </Panel>
              <Panel title="Planned contributions">
                {p.goals
                  .filter((g) => !g.completed && (g.monthlyContributionMinor ?? 0n) > 0n)
                  .map((g) => (
                    <View
                      key={g.id}
                      style={{ flexDirection: 'row', justifyContent: 'space-between' }}
                    >
                      <Text style={{ fontSize: 12 }}>{g.name}</Text>
                      <Text style={{ fontSize: 12 }}>
                        {formatMinor(g.monthlyContributionMinor!, g.currency)}
                      </Text>
                    </View>
                  ))}
                <Text style={{ fontSize: 11, color: tokens.foregroundMuted }}>
                  Planned amounts only. Transfers are manual.
                </Text>
              </Panel>
              <Panel title="Recent milestones">
                {p.goals
                  .filter((g) => g.percent >= 25)
                  .map((g) => (
                    <Text key={g.id} style={{ fontSize: 12, color: tokens.primary }}>
                      Reached {Math.min(100, Math.floor(g.percent / 25) * 25)}% of {g.name}
                    </Text>
                  ))}
                {!p.goals.some((g) => g.percent >= 25) && (
                  <Text>Your first milestone starts at 25%.</Text>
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
