import React from 'react';
import { View } from 'react-native';
import { Bell, Calendar, Lightbulb, Target, TrendingUp } from 'lucide-react-native';
import { ArrowLeft, CaretRight } from '@finapp/ui/icons/native';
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
import { parseMinor } from '@convex/shared/money';
import { DateTimePicker } from './DateTimePicker';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIcon, EntityIconPicker } from './EntityIconPicker';
import type { GoalEditorProps, GoalEditorValues } from '../web/GoalEditor';
import { formatMinor } from '../money';
import { buildGoalAnalyticsModel } from '../goalAnalytics';
import { Panel, Ring, Trend, ContributionTable } from './GoalsParts';

export type { GoalEditorProps, GoalEditorValues } from '../web/GoalEditor';

const goalTypes = ['Emergency Fund', 'Travel', 'Gadget', 'Education', 'House', 'Other'];
const templateIcons = [
  'lucide:Shield',
  'lucide:Plane',
  'lucide:Laptop',
  'lucide:GraduationCap',
  'lucide:House',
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

/** Native twin of the web goal editor: same panels, fields, hints and actions. */
export function GoalEditor(p: GoalEditorProps) {
  const { tokens } = useTheme();
  const [v, setV] = React.useState<GoalEditorValues>({
    name: '',
    target: '',
    targetDate: '',
    priority: 'low',
    reminderFrequency: 'monthly',
    ...p.initial,
  });
  const initialKey = JSON.stringify(p.initial);
  React.useEffect(() => {
    const parsedInitial = initialKey
      ? (JSON.parse(initialKey) as Partial<GoalEditorValues>)
      : undefined;
    setV({
      name: '',
      target: '',
      targetDate: '',
      priority: 'low',
      reminderFrequency: 'monthly',
      ...parsedInitial,
    });
  }, [initialKey]);
  const set = <K extends keyof GoalEditorValues>(key: K, value: GoalEditorValues[K]) =>
    setV((old) => ({ ...old, [key]: value }));
  const [dateSheetOpen, setDateSheetOpen] = React.useState(false);
  const editing = Boolean(p.onArchive) || p.screenTitle.toLowerCase().includes('edit');
  const currency = p.currency || 'INR';
  const history = p.history ?? [];
  let target = 0n;
  let monthly = 0n;
  try {
    if (p.currency) {
      target = parseMinor(v.target || '0', p.currency);
      monthly = parseMinor(v.monthlyContribution || '0', p.currency);
    }
  } catch {
    // Incomplete amounts preview as zero until the input parses.
  }
  const saved = p.saved ?? 0n;
  const parsedTargetDate = parseLocalDateInput(v.targetDate);
  const targetAt = /^\d{4}-\d{2}-\d{2}$/.test(v.targetDate)
    ? new Date(`${v.targetDate}T23:59:59`).getTime()
    : undefined;
  const pickerValue = parsedTargetDate ?? defaultTargetDateTimestamp();
  const model = buildGoalAnalyticsModel({
    contributions: history,
    accounts: p.accounts ?? [],
    target,
    targetDate: targetAt,
    now: Date.now(),
  });
  const remaining = target > saved ? target - saved : 0n;
  const forecast =
    monthly > 0n
      ? new Date(Date.now() + Number((remaining + monthly - 1n) / monthly) * 30 * 86400000)
      : null;
  const muted = { fontSize: 12, lineHeight: 17, color: tokens.foregroundMuted };

  const field = (
    label: string,
    key: 'name' | 'target' | 'monthlyContribution' | 'initialSaved',
    hint?: string,
  ) => (
    <View style={{ gap: 6 }}>
      <Typography variant="label" style={{ marginBottom: 0, color: tokens.foreground }}>
        {label}
      </Typography>
      <Input
        accessibilityLabel={label}
        keyboardType={
          ['target', 'monthlyContribution', 'initialSaved'].includes(key)
            ? 'decimal-pad'
            : undefined
        }
        value={v[key] ?? ''}
        onChangeText={(text) => set(key, text)}
        maxLength={key === 'name' ? 80 : undefined}
        placeholder={key === 'name' ? 'e.g. Europe Trip, Emergency Fund' : '0'}
      />
      {!!hint && <Text style={muted}>{hint}</Text>}
    </View>
  );
  const selectField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: { value: string; label: string }[],
    hint?: string,
  ) => (
    <View style={{ gap: 6 }}>
      <NativeSelect label={label} value={value} onChange={onChange} options={options} />
      {!!hint && <Text style={muted}>{hint}</Text>}
    </View>
  );
  const goalTypeSelect = selectField(
    'Goal type',
    v.goalType ?? '',
    (value) => set('goalType', value || undefined),
    [{ value: '', label: 'Select goal type' }, ...goalTypes.map((t) => ({ value: t, label: t }))],
  );
  const settings = (
    <View style={{ gap: 14 }}>
      {selectField(
        'Linked account',
        v.accountId ?? '',
        (value) => set('accountId', value || undefined),
        [
          { value: '', label: 'No linked account' },
          ...(p.accounts ?? []).map((a) => ({ value: a.id, label: a.name })),
        ],
        'Used to label contributions; money is not moved automatically.',
      )}
      {selectField(
        'Reminder frequency',
        v.reminderFrequency ?? 'none',
        (value) => set('reminderFrequency', value as GoalEditorValues['reminderFrequency']),
        [
          { value: 'none', label: 'None' },
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
        ],
        'Saved reminder preference. Automatic transfers are unavailable.',
      )}
      {selectField(
        'Priority',
        v.priority ?? 'low',
        (value) => set('priority', value as GoalEditorValues['priority']),
        [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
        ],
      )}
      {editing && goalTypeSelect}
      <View style={{ gap: 6 }}>
        <Typography variant="label" style={{ marginBottom: 0, color: tokens.foreground }}>
          Notes (optional)
        </Typography>
        <Input
          accessibilityLabel="Notes (optional)"
          multiline
          maxLength={500}
          placeholder="Add details, motivations, or notes for this goal."
          value={v.notes ?? ''}
          onChangeText={(notes) => set('notes', notes)}
          style={{ minHeight: 72, textAlignVertical: 'top' }}
        />
        <Text style={muted}>{v.notes?.length ?? 0}/500</Text>
      </View>
    </View>
  );
  const tile = (children: React.ReactNode, size = 44, tone = tokens.primary) => (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 10,
        backgroundColor: `${tone}26`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </View>
  );
  const between = (label: string, value: string | number) => (
    <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
      <Text style={{ fontSize: 13, color: tokens.foregroundMuted }}>{label}</Text>
      <Text style={{ fontSize: 13, fontFamily: 'Manrope_700Bold' }}>{value}</Text>
    </View>
  );

  return (
    <>
      <View style={{ gap: 13 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to goals"
          onPress={p.onCancel}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}
        >
          <ArrowLeft size={16} color={tokens.foregroundMuted} />
          <Text style={{ fontSize: 13, color: tokens.foregroundMuted }}>
            {editing ? 'Goals › Edit' : 'Goals'}
          </Text>
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {editing &&
            tile(
              <EntityIcon
                value={v.icon ?? 'lucide:Target'}
                size={28}
                color={v.color ?? tokens.primary}
              />,
              56,
              v.color ?? tokens.primary,
            )}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Typography variant="title">
              {editing ? v.name || p.screenTitle : p.screenTitle}
            </Typography>
            <Text style={{ color: tokens.foregroundMuted }}>{p.description}</Text>
          </View>
        </View>
        {p.status ? (
          <Panel title={p.title}>
            <Text
              accessibilityRole={p.status === 'error' ? 'alert' : undefined}
              style={{ color: p.status === 'error' ? tokens.destructive : tokens.foreground }}
            >
              {p.statusMessage ??
                (p.status === 'loading'
                  ? 'Loading goal…'
                  : p.status === 'error'
                    ? 'Goal details could not be loaded.'
                    : 'Goal unavailable.')}
            </Text>
            {p.status === 'error' && p.onRetry && <Button onPress={p.onRetry}>Retry</Button>}
          </Panel>
        ) : (
          <>
            <Panel
              title="Goal details"
              description={
                editing
                  ? 'Update the basic information for your goal.'
                  : 'Fill in the details below to create your savings goal.'
              }
              action={
                <EntityIconPicker
                  mode="all"
                  value={v.icon}
                  onChange={(icon) => set('icon', icon)}
                  label={editing ? 'Change icon' : 'Choose icon'}
                />
              }
            >
              <View style={{ gap: 14 }}>
                {field('Goal name', 'name', 'Give your goal a clear and motivating name.')}
                {!editing && goalTypeSelect}
                {field(`Target amount (${p.currency})`, 'target', 'How much do you want to save?')}
                <View style={{ gap: 6 }}>
                  <Typography variant="label" style={{ marginBottom: 0, color: tokens.foreground }}>
                    Target date (optional)
                  </Typography>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      parsedTargetDate !== undefined
                        ? `Target date (optional): ${formatTargetDateLabel(parsedTargetDate)}`
                        : 'Target date (optional): Select target date'
                    }
                    accessibilityHint="Opens calendar to pick a target date"
                    onPress={() => setDateSheetOpen(true)}
                    style={({ pressed }) => ({
                      minHeight: 56,
                      paddingHorizontal: 16,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor:
                        dateSheetOpen || pressed
                          ? tokens.ring
                          : parsedTargetDate !== undefined
                            ? tokens.primary
                            : tokens.borderSubtle,
                      backgroundColor: dateSheetOpen ? tokens.surfaceRaised : tokens.input,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    })}
                  >
                    <Calendar
                      size={18}
                      color={
                        parsedTargetDate !== undefined || dateSheetOpen
                          ? tokens.primary
                          : tokens.foregroundMuted
                      }
                    />
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 15,
                        lineHeight: 22,
                        color:
                          parsedTargetDate !== undefined
                            ? tokens.foreground
                            : tokens.foregroundDisabled,
                      }}
                    >
                      {parsedTargetDate !== undefined
                        ? formatTargetDateLabel(parsedTargetDate)
                        : 'Select target date'}
                    </Text>
                  </Pressable>
                  <Text style={muted}>When do you want to reach this goal?</Text>
                </View>
                {editing ? (
                  <View style={{ gap: 6 }}>
                    <Typography
                      variant="label"
                      style={{ marginBottom: 0, color: tokens.foreground }}
                    >
                      Current saved amount
                    </Typography>
                    <Input
                      accessibilityLabel="Current saved amount"
                      editable={false}
                      value={formatMinor(saved, currency)}
                    />
                    <Text style={muted}>Change saved progress by recording contributions.</Text>
                  </View>
                ) : (
                  field(
                    `Current saved amount (${p.currency})`,
                    'initialSaved',
                    'Creates an actual opening contribution.',
                  )
                )}
                {field(
                  `Monthly contribution (${p.currency})`,
                  'monthlyContribution',
                  'Your planned savings amount; transfers are manual.',
                )}
                <EntityColorPicker
                  value={v.color}
                  onChange={(color) => set('color', color)}
                  label="Goal color"
                />
              </View>
              {!editing && (
                <View
                  style={{
                    paddingTop: 14,
                    marginTop: 4,
                    borderTopWidth: 1,
                    borderColor: tokens.borderSubtle,
                  }}
                >
                  {settings}
                </View>
              )}
            </Panel>
            {editing && (
              <Panel title="Additional settings" description="Configure preferences for this goal.">
                {settings}
              </Panel>
            )}
            {editing ? (
              <>
                <Panel
                  title="Goal progress"
                  action={
                    p.onAnalytics ? (
                      <Button size="sm" variant="outline" onPress={p.onAnalytics}>
                        View analytics
                      </Button>
                    ) : undefined
                  }
                >
                  <Ring
                    segments={[
                      { amount: saved },
                      { amount: remaining, color: tokens.surfaceRaised },
                    ]}
                    value={`${target > 0n ? Number((saved * 100n) / target) : 0}%`}
                    label={formatMinor(saved, currency)}
                  />
                  <View style={{ gap: 9 }}>
                    {between('Target amount', formatMinor(target, currency))}
                    {between('Target date', v.targetDate || 'Not set')}
                    {between('Amount remaining', formatMinor(remaining, currency))}
                    {between(
                      'Days left',
                      targetAt !== undefined
                        ? Math.max(0, Math.ceil((targetAt - Date.now()) / 86400000))
                        : '—',
                    )}
                  </View>
                </Panel>
                <Panel
                  title="Projected finish"
                  description="Based on your planned monthly contribution."
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Calendar size={22} color={tokens.primary} />
                    <View>
                      <Text style={muted}>Estimated completion</Text>
                      <Text style={{ fontSize: 14, fontFamily: 'Manrope_700Bold' }}>
                        {forecast
                          ? forecast.toLocaleDateString(undefined, {
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'Set a monthly contribution'}
                      </Text>
                    </View>
                  </View>
                </Panel>
                <Panel title="Savings trend" description="Actual recorded monthly contributions.">
                  <Trend rows={model.months} currency={currency} />
                </Panel>
                <Panel
                  title="Recent contributions"
                  description="Your latest contributions to this goal."
                >
                  <ContributionTable history={history} currency={currency} accounts={p.accounts} />
                </Panel>
              </>
            ) : (
              <>
                <Panel
                  title="Goal creation tips"
                  description="Set yourself up for success with these tips."
                >
                  {(
                    [
                      [Target, 'Be specific', 'A clear goal is easier to achieve.'],
                      [TrendingUp, 'Set a realistic target', 'Consider your income and expenses.'],
                      [
                        Bell,
                        'Make it consistent',
                        'Choose a monthly amount and record each contribution.',
                      ],
                      [
                        Lightbulb,
                        'Track your progress',
                        'Check in regularly and celebrate milestones.',
                      ],
                    ] as const
                  ).map(([Icon, title, text]) => (
                    <View
                      key={title}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                    >
                      {tile(<Icon size={22} color={tokens.primary} />)}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Manrope_700Bold' }}>{title}</Text>
                        <Text style={muted}>{text}</Text>
                      </View>
                    </View>
                  ))}
                </Panel>
                <Panel
                  title="Popular goal templates"
                  description="Get started quickly with these common goals."
                >
                  {goalTypes.slice(0, 5).map((type, i) => (
                    <Pressable
                      key={type}
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${type} template`}
                      onPress={() =>
                        setV((old) => ({
                          ...old,
                          name: type,
                          goalType: type,
                          icon: templateIcons[i],
                        }))
                      }
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}
                    >
                      {tile(
                        <EntityIcon value={templateIcons[i]!} size={21} color={tokens.primary} />,
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 13, fontFamily: 'Manrope_700Bold' }}>{type}</Text>
                        <Text style={muted}>Plan a savings target for {type.toLowerCase()}.</Text>
                      </View>
                      <CaretRight size={16} color={tokens.foregroundSubtle} />
                    </Pressable>
                  ))}
                </Panel>
              </>
            )}
            {!!p.error && (
              <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
                {p.error}
              </Text>
            )}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button
                style={{ flex: 1 }}
                disabled={p.saving || !p.currency || !v.name.trim() || !v.target.trim()}
                onPress={() => {
                  if (v.name.trim() && v.target.trim() && p.currency) p.onSave?.(v);
                }}
              >
                {p.saving ? 'Saving…' : editing ? 'Save changes' : 'Create goal'}
              </Button>
              <Button variant="outline" style={{ flex: 1 }} onPress={p.onCancel}>
                Cancel
              </Button>
            </View>
            {!!p.onArchive && (
              <Button variant="outline" disabled={p.saving} onPress={p.onArchive}>
                Archive goal
              </Button>
            )}
          </>
        )}
      </View>
      <Sheet visible={dateSheetOpen} title="Target date" onClose={() => setDateSheetOpen(false)}>
        <DateTimePicker
          value={pickerValue}
          onChange={(timestamp) => set('targetDate', formatLocalDateInput(timestamp))}
        />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <Button
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => {
              set('targetDate', '');
              setDateSheetOpen(false);
            }}
          >
            Clear
          </Button>
          <Button style={{ flex: 1 }} onPress={() => setDateSheetOpen(false)}>
            Done
          </Button>
        </View>
      </Sheet>
    </>
  );
}
