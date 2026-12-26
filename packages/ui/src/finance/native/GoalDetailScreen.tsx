import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  Input,
  NativeSelect,
  Pressable,
  Text,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { ArrowLeft } from '@finapp/ui/icons/native';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import { formatMinor } from '../money';
import { formatGoalReminderLabel } from '../goalForm';
import { buildGoalAnalyticsModel } from '../goalAnalytics';
import type {
  ContributionUpdateInput,
  GoalDetailScreenProps as WebProps,
} from '../web/GoalDetailScreen';
import { Page, Bar, Trend, Milestones, ContributionTable } from './GoalsParts';

export type { GoalHistoryItem } from '../web/GoalDetailScreen';
export type GoalDetailScreenProps = WebProps & { onBack: () => void };
function resolvePickerAccountId(
  accountId: string | undefined,
  pickerOptions: readonly { id: string; name: string }[],
  allAccounts: readonly { id: string; name: string }[],
): string {
  if (!accountId) return '';
  if (pickerOptions.some((a) => a.id === accountId)) return accountId;
  const matched = allAccounts.find((a) => a.id === accountId);
  if (!matched) return '';
  return pickerOptions.find((a) => a.name === matched.name)?.id ?? '';
}
export function GoalDetailScreen(p: GoalDetailScreenProps) {
  const { tokens } = useTheme();
  const g = p.goal;
  const pickerAccounts = React.useMemo(() => {
    if (p.accountOptions) return p.accountOptions;
    const seen = new Set<string>();
    return (p.accounts ?? []).filter((account) => {
      if (seen.has(account.id)) return false;
      seen.add(account.id);
      return true;
    });
  }, [p.accountOptions, p.accounts]);
  const defaultAccountId = React.useMemo(
    () => resolvePickerAccountId(g.accountId, pickerAccounts, p.accounts ?? []),
    [g.accountId, pickerAccounts, p.accounts],
  );
  const [amount, setAmount] = React.useState('');
  const [sourceAccountId, setSourceAccountId] = React.useState(defaultAccountId);
  const [contribute, setContribute] = React.useState(false);
  const [feedback, setFeedback] = React.useState('');

  React.useEffect(() => {
    if (!contribute) {
      setSourceAccountId(defaultAccountId);
    }
  }, [defaultAccountId, contribute]);

  async function handleContribute() {
    if (p.saving || !amount.trim()) return;
    setFeedback('');
    const result = await p.onContribute(amount, sourceAccountId || undefined);
    if (result !== false) {
      setAmount('');
      setSourceAccountId(defaultAccountId);
      setContribute(false);
      setFeedback('Contribution recorded.');
    }
  }

  async function handleUpdateContribution(
    contributionId: string,
    patch: ContributionUpdateInput,
  ): Promise<boolean> {
    if (!p.onUpdateContribution) return false;
    setFeedback('');
    const result = await p.onUpdateContribution(contributionId, patch);
    if (result !== false) {
      setFeedback('Contribution updated.');
      return true;
    }
    return false;
  }

  async function handleRemoveContribution(contributionId: string): Promise<boolean> {
    if (!p.onRemoveContribution) return false;
    setFeedback('');
    const result = await p.onRemoveContribution(contributionId);
    if (result !== false) {
      setFeedback('Contribution removed.');
      return true;
    }
    return false;
  }

  const selectOptions = [
    { value: '', label: 'Manual contribution' },
    ...pickerAccounts.map((account) => ({ value: account.id, label: account.name })),
  ];
  const now = Date.now();
  const m = buildGoalAnalyticsModel({
    contributions: p.history,
    accounts: p.accounts ?? [],
    target: g.target,
    targetDate: g.targetDate,
    now,
  });
  const tone = g.color ?? tokens.primary;
  const overdue = !g.completed && g.targetDate !== undefined && g.targetDate < now;
  const status = g.completed ? 'Achieved' : overdue ? 'Past due' : 'Active';
  const date = g.targetDate ? new Date(g.targetDate).toLocaleDateString() : undefined;
  const muted = [styles.caption, { color: tokens.foregroundMuted }];
  const divider = { borderColor: tokens.borderSubtle };
  const actionMessage = p.actionError ? (
    <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
      {p.actionError}
    </Text>
  ) : feedback ? (
    <Text accessibilityLiveRegion="polite" style={{ color: tokens.primary }}>
      {feedback}
    </Text>
  ) : null;
  const contributionButtonLabel = contribute ? 'Close form' : 'Add contribution';

  return (
    <Page>
      <View style={styles.content}>
        <View style={styles.spread}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to goals"
            onPress={p.onBack}
            style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
          >
            <ArrowLeft size={18} color={tokens.foregroundMuted} />
            <Text style={muted}>Goals</Text>
          </Pressable>
          {!p.loading && !p.error && p.available ? (
            <View style={styles.actions}>
              <Button variant="ghost" onPress={p.onEdit} style={styles.secondaryAction}>
                Edit goal
              </Button>
              <Button variant="ghost" onPress={p.onAnalytics} style={styles.secondaryAction}>
                Analytics
              </Button>
            </View>
          ) : null}
        </View>
        {p.loading ? (
          <Text accessibilityLiveRegion="polite" style={muted}>
            Loading goal...
          </Text>
        ) : p.error ? (
          <View style={styles.section}>
            <Typography variant="title" accessibilityRole="header">
              Goal unavailable
            </Typography>
            <Text accessibilityRole="alert">{p.error}</Text>
            <Button variant="outline" onPress={p.onRetry} style={styles.start}>
              Retry
            </Button>
          </View>
        ) : !p.available ? (
          <View style={styles.section}>
            <Typography variant="title" accessibilityRole="header">
              Goal unavailable
            </Typography>
            <Text style={muted}>It may have been archived or is not saved on this device.</Text>
          </View>
        ) : (
          <>
            <View style={styles.titleRow}>
              <EntityIcon value={g.icon ?? 'lucide:Target'} size={25} color={tone} />
              <Typography variant="title" accessibilityRole="header" style={styles.title}>
                {g.name}
              </Typography>
            </View>
            <View style={styles.section}>
              <View style={styles.spread}>
                <Text style={muted}>{date ? `Due ${date}` : 'No target date'}</Text>
                <Text
                  style={[
                    styles.caption,
                    {
                      color: g.completed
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
              <View style={styles.spread}>
                <Typography variant="heading" style={styles.balance}>
                  {formatMinor(g.saved, g.currency)} saved
                </Typography>
                <Text style={[muted, styles.amount]}>{g.percent}%</Text>
              </View>
              <View
                accessible
                accessibilityLabel="Goal progress"
                accessibilityRole="progressbar"
                accessibilityValue={{
                  min: 0,
                  max: 100,
                  now: Math.max(0, Math.min(100, g.percent)),
                }}
              >
                <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                  <Bar value={g.percent} tone={tone} />
                </View>
              </View>
              <View style={styles.spread}>
                <Text style={muted}>Target</Text>
                <Text style={styles.amount}>{formatMinor(g.target, g.currency)}</Text>
              </View>
              <View style={styles.spread}>
                <Text style={muted}>Remaining</Text>
                <Text style={styles.amount}>{formatMinor(m.remaining, g.currency)}</Text>
              </View>
            </View>

            <Button
              variant={contribute ? 'outline' : 'primary'}
              accessibilityLabel={contribute ? 'Close contribution form' : undefined}
              accessibilityState={{ expanded: contribute }}
              onPress={() => {
                setFeedback('');
                setContribute((open) => !open);
              }}
              style={styles.start}
            >
              {contributionButtonLabel}
            </Button>
            {contribute ? (
              <View style={[styles.section, styles.ruledSection, divider]}>
                <Typography
                  variant="heading"
                  accessibilityRole="header"
                  style={styles.sectionTitle}
                >
                  Record contribution
                </Typography>
                {actionMessage}
                <Input
                  accessibilityLabel={`Amount in ${g.currency}`}
                  keyboardType="decimal-pad"
                  value={amount}
                  onChangeText={setAmount}
                  placeholder={`Amount · ${g.currency}`}
                  style={styles.input}
                />
                <NativeSelect
                  label="Source account"
                  value={sourceAccountId}
                  onChange={setSourceAccountId}
                  options={selectOptions}
                />
                <Text style={muted}>Records savings progress without moving money.</Text>
                <Button
                  disabled={p.saving || !amount.trim()}
                  onPress={() => void handleContribute()}
                  style={styles.start}
                >
                  {p.saving ? 'Saving…' : 'Record contribution'}
                </Button>
              </View>
            ) : null}

            <View style={[styles.section, styles.ruledSection, divider]}>
              <View style={styles.spread}>
                <Typography
                  variant="heading"
                  accessibilityRole="header"
                  style={styles.sectionTitle}
                >
                  Contribution history
                </Typography>
                {p.history.length > 0 ? <Text style={muted}>{p.history.length}</Text> : null}
              </View>
              {!contribute ? actionMessage : null}
              <ContributionTable
                history={p.history}
                currency={g.currency}
                accounts={p.accounts}
                accountOptions={pickerAccounts}
                saving={p.saving}
                onUpdateContribution={p.onUpdateContribution ? handleUpdateContribution : undefined}
                onRemoveContribution={p.onRemoveContribution ? handleRemoveContribution : undefined}
              />
            </View>

            <View style={[styles.section, styles.ruledSection, divider]}>
              <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
                Savings trend
              </Typography>
              <Text style={muted}>Last six months of recorded contributions</Text>
              <Trend rows={m.months} currency={g.currency} />
              {[
                [
                  'Avg. monthly contribution',
                  m.averageMonthly === null
                    ? 'No history'
                    : formatMinor(m.averageMonthly, g.currency),
                ],
                [
                  'Projected completion',
                  m.forecastDate
                    ? new Date(m.forecastDate).toLocaleDateString(undefined, {
                        month: 'short',
                        year: 'numeric',
                      })
                    : 'Not enough history',
                ],
                [
                  'Monthly amount needed',
                  m.requiredMonthly === null
                    ? 'Not available'
                    : formatMinor(m.requiredMonthly, g.currency),
                ],
                [
                  'Savings pace',
                  m.onTrackScore === null
                    ? 'Not available'
                    : m.onTrackScore >= 100
                      ? 'On track'
                      : 'Below target pace',
                ],
              ].map(([label, value]) => (
                <View key={label} style={[styles.keyValue, divider]}>
                  <Text style={[muted, styles.rowLabel]}>{label}</Text>
                  <Text style={styles.amount}>{value}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.section, styles.ruledSection, divider]}>
              <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
                Milestones
              </Typography>
              <Milestones
                saved={g.saved}
                target={g.target}
                currency={g.currency}
                rows={m.milestones}
              />
            </View>

            <View style={[styles.section, styles.ruledSection, divider]}>
              <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
                Goal details
              </Typography>
              {[
                ['Goal type', g.goalType ?? 'Savings goal'],
                [
                  'Linked account',
                  p.accounts?.find((account) => account.id === g.accountId)?.name ??
                    'No linked account',
                ],
                [
                  'Planned monthly contribution',
                  g.monthlyContributionMinor === undefined
                    ? 'Not set'
                    : formatMinor(g.monthlyContributionMinor, g.currency),
                ],
                ['Reminder', formatGoalReminderLabel(g.reminderFrequency)],
                ['Priority', g.priority ?? 'Not set'],
                ['Notes', g.notes ?? 'No notes'],
              ].map(([label, value]) => (
                <View key={label} style={[styles.keyValue, divider]}>
                  <Text style={[muted, styles.rowLabel]}>{label}</Text>
                  <Text style={styles.amount}>{value}</Text>
                </View>
              ))}
              <EntityIconPicker
                mode="all"
                value={g.icon}
                onChange={p.onIconChange}
                label="Change goal icon"
              />
            </View>
          </>
        )}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 10 },
  start: { alignSelf: 'flex-start' },
  back: { minHeight: 48, minWidth: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pressed: { opacity: 0.72 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 4 },
  secondaryAction: { paddingHorizontal: 8 },
  section: { gap: 8, minWidth: 0 },
  ruledSection: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontSize: 18, maxWidth: '100%', flexShrink: 1 },
  spread: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 2,
  },
  caption: { fontSize: 13, lineHeight: 18 },
  balance: { fontSize: 26, lineHeight: 34, maxWidth: '100%', fontVariant: ['tabular-nums'] },
  amount: { maxWidth: '100%', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  rowLabel: { flexGrow: 1, flexShrink: 1, flexBasis: '45%', minWidth: 0 },
  keyValue: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'baseline',
    columnGap: 12,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: { minHeight: 48 },
});
