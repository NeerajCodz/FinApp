import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Calendar } from 'lucide-react-native';
import { ArrowLeft } from '@finapp/ui/icons/native';
import {
  Button,
  Input,
  NativeSelect,
  Pressable,
  Sheet,
  Text,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { DateTimePicker } from './DateTimePicker';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import { formatMinor } from '../money';
import {
  GOAL_EDITOR_TEMPLATES,
  GOAL_EDITOR_TYPES,
  useGoalEditorViewModel,
  type GoalEditorProps,
  type GoalEditorValues,
} from '../useGoalEditorViewModel';
import { Bar, Trend, ContributionTable } from './GoalsParts';

export type { GoalEditorProps, GoalEditorValues } from '../useGoalEditorViewModel';

const goalTypes = [
  { value: '', label: 'Select goal type' },
  ...GOAL_EDITOR_TYPES.map((type) => ({ value: type, label: type })),
];
const reminderOptions = [
  { value: 'none', label: 'None' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];
const priorityOptions = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

function formatLocalDateInput(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDateInput(value: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    return undefined;
  }
  return date.getTime();
}

function defaultTargetDateTimestamp(now = Date.now()): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12, 0, 0, 0).getTime();
}

function formatTargetDateLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function GoalEditor(p: GoalEditorProps) {
  const { tokens } = useTheme();
  const {
    values: v,
    setField: set,
    applyTemplate,
    submit,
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
  const [dateSheetOpen, setDateSheetOpen] = React.useState(false);
  const [templatesOpen, setTemplatesOpen] = React.useState(false);
  const targetDate = parseLocalDateInput(v.targetDate);
  const dateLabel = targetDate === undefined ? 'Select date' : formatTargetDateLabel(targetDate);
  const currencyLabel = p.currency ? ` (${p.currency})` : '';
  const muted = [styles.caption, { color: tokens.foregroundMuted }];
  const divider = { borderColor: tokens.borderSubtle };

  const field = (
    label: string,
    key: 'name' | 'target' | 'monthlyContribution' | 'initialSaved',
    hint?: string,
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Input
        accessibilityLabel={label}
        keyboardType={key === 'name' ? undefined : 'decimal-pad'}
        value={v[key] ?? ''}
        onChangeText={(text) => set(key, text)}
        maxLength={key === 'name' ? 80 : undefined}
        placeholder={key === 'name' ? 'e.g. Emergency Fund' : '0'}
        style={styles.input}
      />
      {hint ? <Text style={muted}>{hint}</Text> : null}
    </View>
  );

  return (
    <View style={styles.content}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to goals"
        onPress={p.onCancel}
        style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
      >
        <ArrowLeft size={18} color={tokens.foregroundMuted} />
        <Text style={muted}>Goals</Text>
      </Pressable>
      <View style={styles.spread}>
        <Typography variant="title" accessibilityRole="header" style={styles.heading}>
          {p.screenTitle}
        </Typography>
        {!editing && !p.status ? (
          <Button
            variant="ghost"
            accessibilityState={{ expanded: templatesOpen }}
            onPress={() => setTemplatesOpen((open) => !open)}
            style={styles.linkButton}
          >
            Templates
          </Button>
        ) : null}
      </View>
      {p.status ? (
        <View style={styles.section}>
          <Text
            accessibilityRole={p.status === 'error' ? 'alert' : undefined}
            accessibilityLiveRegion={p.status === 'loading' ? 'polite' : undefined}
            style={p.status === 'error' ? { color: tokens.destructive } : muted}
          >
            {resolvedStatusMessage}
          </Text>
          {p.status === 'error' && p.onRetry ? (
            <Button variant="outline" style={styles.start} onPress={p.onRetry}>
              Retry
            </Button>
          ) : null}
        </View>
      ) : (
        <>
          {!editing && templatesOpen ? (
            <View style={styles.wrap}>
              {GOAL_EDITOR_TEMPLATES.map(({ type, icon }) => (
                <Pressable
                  key={type}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${type} template`}
                  onPress={() => {
                    applyTemplate(type, icon);
                    setTemplatesOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.template,
                    {
                      borderColor: tokens.borderSubtle,
                      backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
                    },
                  ]}
                >
                  <EntityIcon value={icon} size={18} color={tokens.primary} />
                  <Text style={styles.templateLabel}>{type}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.section}>
            {field('Goal name', 'name')}
            {field(`Target amount${currencyLabel}`, 'target')}
            <View style={styles.wrap}>
              <NativeSelect
                label="Goal type"
                value={v.goalType ?? ''}
                onChange={(value) => set('goalType', value || undefined)}
                options={goalTypes}
                style={styles.halfField}
              />
              <View style={[styles.field, styles.halfField]}>
                <Text style={styles.label}>Target date (optional)</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Target date: ${dateLabel}`}
                  accessibilityHint="Opens the calendar"
                  accessibilityState={{ expanded: dateSheetOpen }}
                  onPress={() => setDateSheetOpen(true)}
                  style={({ pressed }) => [
                    styles.dateInput,
                    {
                      borderColor: pressed || dateSheetOpen ? tokens.ring : tokens.borderSubtle,
                      backgroundColor: tokens.input,
                    },
                  ]}
                >
                  <Calendar size={18} color={tokens.primary} />
                  <Text style={styles.templateLabel}>{dateLabel}</Text>
                </Pressable>
              </View>
            </View>
            {!editing
              ? field(
                  `Starting savings${currencyLabel}`,
                  'initialSaved',
                  'Records an opening contribution.',
                )
              : null}
            {field(
              `Monthly contribution${currencyLabel}`,
              'monthlyContribution',
              'Planned amount; transfers are manual.',
            )}
          </View>

          <View style={[styles.section, styles.ruledSection, divider]}>
            <Typography variant="heading" accessibilityRole="header" style={styles.sectionTitle}>
              Preferences
            </Typography>
            <NativeSelect
              label="Linked account"
              value={v.accountId ?? ''}
              onChange={(value) => set('accountId', value || undefined)}
              options={[
                { value: '', label: 'No linked account' },
                ...(p.accounts ?? []).map((account) => ({
                  value: account.id,
                  label: account.name,
                })),
              ]}
            />
            <View style={styles.wrap}>
              <NativeSelect
                label="Reminder frequency"
                value={v.reminderFrequency ?? 'none'}
                onChange={(value) =>
                  set('reminderFrequency', value as GoalEditorValues['reminderFrequency'])
                }
                options={reminderOptions}
                style={styles.halfField}
              />
              <NativeSelect
                label="Priority"
                value={v.priority ?? 'low'}
                onChange={(value) => set('priority', value as GoalEditorValues['priority'])}
                options={priorityOptions}
                style={styles.halfField}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Notes (optional)</Text>
              <Input
                accessibilityLabel="Notes (optional)"
                multiline
                maxLength={500}
                value={v.notes ?? ''}
                onChangeText={(notes) => set('notes', notes)}
                style={styles.notes}
              />
              {v.notes ? <Text style={muted}>{v.notes.length}/500</Text> : null}
            </View>
            <View style={styles.wrap}>
              <EntityIconPicker
                mode="all"
                value={v.icon}
                onChange={(icon) => set('icon', icon)}
                label="Goal icon"
              />
              <EntityColorPicker
                value={v.color}
                onChange={(color) => set('color', color)}
                label="Goal color"
              />
            </View>
          </View>
          {p.error ? (
            <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
              {p.error}
            </Text>
          ) : null}
          <View style={styles.wrap}>
            <Button style={styles.halfField} disabled={!canSave} onPress={submit}>
              {submitLabel}
            </Button>
            <Button variant="outline" style={styles.halfField} onPress={p.onCancel}>
              Cancel
            </Button>
          </View>

          {editing ? (
            <>
              <View style={[styles.section, styles.ruledSection, divider]}>
                <View style={styles.spread}>
                  <Typography
                    variant="heading"
                    accessibilityRole="header"
                    style={styles.sectionTitle}
                  >
                    Goal progress
                  </Typography>
                  {p.onAnalytics ? (
                    <Button variant="ghost" onPress={p.onAnalytics} style={styles.linkButton}>
                      Analytics
                    </Button>
                  ) : null}
                </View>
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel="Goal progress"
                  accessibilityValue={{
                    min: 0,
                    max: 100,
                    now: Math.max(0, Math.min(100, progressPercent)),
                  }}
                >
                  <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                    <Bar value={progressPercent} tone={v.color} />
                  </View>
                </View>
                {[
                  ['Saved', formatMinor(saved, currency)],
                  ['Remaining', formatMinor(remaining, currency)],
                  ['Days left', daysLeft ?? 'No target date'],
                  [
                    'Projected finish',
                    forecast
                      ? forecast.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
                      : 'Set a monthly contribution',
                  ],
                ].map(([label, value]) => (
                  <View key={label} style={[styles.keyValue, divider]}>
                    <Text style={[muted, styles.rowLabel]}>{label}</Text>
                    <Text style={styles.amount}>{value}</Text>
                  </View>
                ))}
                <Text style={muted}>
                  Record contributions from the goal to update saved progress.
                </Text>
              </View>
              <View style={[styles.section, styles.ruledSection, divider]}>
                <Typography
                  variant="heading"
                  accessibilityRole="header"
                  style={styles.sectionTitle}
                >
                  Savings trend
                </Typography>
                <Trend rows={model.months} currency={currency} />
              </View>
              <View style={[styles.section, styles.ruledSection, divider]}>
                <Typography
                  variant="heading"
                  accessibilityRole="header"
                  style={styles.sectionTitle}
                >
                  Recent contributions
                </Typography>
                <ContributionTable history={history} currency={currency} accounts={p.accounts} />
              </View>
            </>
          ) : null}
          {p.onArchive ? (
            <Button
              variant="outline"
              style={styles.start}
              disabled={p.saving}
              onPress={p.onArchive}
            >
              Archive goal
            </Button>
          ) : null}
        </>
      )}
      <Sheet visible={dateSheetOpen} title="Target date" onClose={() => setDateSheetOpen(false)}>
        <DateTimePicker
          value={targetDate ?? defaultTargetDateTimestamp()}
          onChange={(timestamp) => set('targetDate', formatLocalDateInput(timestamp))}
        />
        <View style={styles.wrap}>
          <Button
            variant="outline"
            style={styles.halfField}
            onPress={() => {
              set('targetDate', '');
              setDateSheetOpen(false);
            }}
          >
            Clear
          </Button>
          <Button style={styles.halfField} onPress={() => setDateSheetOpen(false)}>
            Done
          </Button>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', gap: 12 },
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
  heading: { flexGrow: 1, flexShrink: 1, maxWidth: '100%' },
  sectionTitle: { fontSize: 18, maxWidth: '100%' },
  section: { gap: 10, minWidth: 0 },
  ruledSection: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  caption: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, fontWeight: '600' },
  field: { gap: 4 },
  input: { minHeight: 48, paddingHorizontal: 12 },
  notes: { minHeight: 68, paddingHorizontal: 12, textAlignVertical: 'top' },
  halfField: { flexGrow: 1, flexBasis: 152, maxWidth: '100%', minWidth: 0 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 },
  spread: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  linkButton: { paddingHorizontal: 8 },
  dateInput: {
    minHeight: 48,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  template: {
    minHeight: 48,
    borderRadius: 10,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    gap: 6,
  },
  templateLabel: { flexShrink: 1, minWidth: 0 },
  keyValue: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'baseline',
    columnGap: 12,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flexGrow: 1, flexShrink: 1, flexBasis: '45%', minWidth: 0 },
  amount: { maxWidth: '100%', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
