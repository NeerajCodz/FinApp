import React from 'react';
import { parseMinor } from '@convex/shared/money';
import { buildGoalAnalyticsModel } from './goalAnalytics';

export type GoalEditorValues = {
  name: string;
  target: string;
  targetDate: string;
  icon?: string;
  color?: string;
  goalType?: string;
  monthlyContribution?: string;
  initialSaved?: string;
  accountId?: string;
  priority?: 'low' | 'medium' | 'high';
  notes?: string;
  reminderFrequency?: 'none' | 'weekly' | 'monthly';
};

export type GoalEditorProps = {
  title: string;
  screenTitle: string;
  description: string;
  currency: string;
  initial?: Partial<GoalEditorValues>;
  saving: boolean;
  error?: string;
  status?: 'loading' | 'error' | 'unavailable';
  statusMessage?: string;
  onSave?: (values: GoalEditorValues) => void;
  onCancel: () => void;
  onRetry?: () => void;
  onArchive?: () => void;
  accounts?: readonly { id: string; name: string }[];
  history?: readonly { id: string; occurredAt: number; amount: bigint; accountId?: string }[];
  saved?: bigint;
  onAnalytics?: () => void;
};

export const GOAL_EDITOR_TYPES = [
  'Emergency Fund',
  'Travel',
  'Gadget',
  'Education',
  'House',
  'Other',
] as const;

export const GOAL_EDITOR_TEMPLATES = [
  { type: 'Emergency Fund', icon: 'lucide:Shield' },
  { type: 'Travel', icon: 'lucide:Plane' },
  { type: 'Gadget', icon: 'lucide:Laptop' },
  { type: 'Education', icon: 'lucide:GraduationCap' },
  { type: 'House', icon: 'lucide:House' },
] as const;

const DAY_MS = 86_400_000;

export function initialGoalEditorValues(initial?: Partial<GoalEditorValues>): GoalEditorValues {
  return {
    name: '',
    target: '',
    targetDate: '',
    priority: 'low',
    reminderFrequency: 'monthly',
    ...initial,
  };
}

export function parseGoalTargetDateAt(targetDate: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return undefined;
  const timestamp = new Date(`${targetDate}T23:59:59`).getTime();
  return Number.isNaN(timestamp) ? undefined : timestamp;
}

export function deriveGoalEditorViewModel(params: {
  values: GoalEditorValues;
  currency: string;
  saved?: bigint;
  history?: GoalEditorProps['history'];
  accounts?: GoalEditorProps['accounts'];
  onArchive?: GoalEditorProps['onArchive'];
  screenTitle: string;
  saving: boolean;
  status?: GoalEditorProps['status'];
  statusMessage?: string;
  now?: number;
}) {
  const now = params.now ?? Date.now();
  const editing = Boolean(params.onArchive) || params.screenTitle.toLowerCase().includes('edit');
  const currency = params.currency || 'INR';
  const history = params.history ?? [];

  let target = 0n;
  let monthly = 0n;
  try {
    if (params.currency) {
      target = parseMinor(params.values.target || '0', params.currency);
      monthly = parseMinor(params.values.monthlyContribution || '0', params.currency);
    }
  } catch {
    // Incomplete amounts preview as zero until the input parses.
  }

  const saved = params.saved ?? 0n;
  const targetAt = parseGoalTargetDateAt(params.values.targetDate);
  const model = buildGoalAnalyticsModel({
    contributions: history,
    accounts: params.accounts ?? [],
    target,
    targetDate: targetAt,
    now,
  });

  const remaining = target > saved ? target - saved : 0n;
  const progressPercent = target > 0n ? Number((saved * 100n) / target) : 0;
  const daysLeft =
    targetAt !== undefined ? Math.max(0, Math.ceil((targetAt - now) / DAY_MS)) : null;
  const forecast =
    monthly > 0n
      ? new Date(now + Number((remaining + monthly - 1n) / monthly) * 30 * DAY_MS)
      : null;

  const canSave =
    !params.saving &&
    Boolean(params.currency) &&
    Boolean(params.values.name.trim()) &&
    Boolean(params.values.target.trim());
  const submitLabel = params.saving ? 'Saving…' : editing ? 'Save changes' : 'Create goal';
  const resolvedStatusMessage =
    params.statusMessage ??
    (params.status === 'loading'
      ? 'Loading goal…'
      : params.status === 'error'
        ? 'Goal details could not be loaded.'
        : 'Goal unavailable.');

  return {
    editing,
    currency,
    history,
    target,
    monthly,
    saved,
    targetAt,
    model,
    remaining,
    progressPercent,
    daysLeft,
    forecast,
    canSave,
    submitLabel,
    resolvedStatusMessage,
  };
}

export function useGoalEditorViewModel(p: GoalEditorProps) {
  const [values, setValues] = React.useState<GoalEditorValues>(() =>
    initialGoalEditorValues(p.initial),
  );
  const initialKey = JSON.stringify(p.initial);
  React.useEffect(() => {
    setValues(initialGoalEditorValues(initialKey ? JSON.parse(initialKey) : undefined));
  }, [initialKey]);

  const setField = <K extends keyof GoalEditorValues>(key: K, value: GoalEditorValues[K]) =>
    setValues((old) => ({ ...old, [key]: value }));

  const applyTemplate = (type: string, icon: string) =>
    setValues((old) => ({
      ...old,
      name: type,
      goalType: type,
      icon,
    }));

  const derived = deriveGoalEditorViewModel({
    values,
    currency: p.currency,
    saved: p.saved,
    history: p.history,
    accounts: p.accounts,
    onArchive: p.onArchive,
    screenTitle: p.screenTitle,
    saving: p.saving,
    status: p.status,
    statusMessage: p.statusMessage,
  });

  const submit = () => {
    if (values.name.trim() && values.target.trim() && p.currency) {
      p.onSave?.(values);
    }
  };

  return {
    ...derived,
    values,
    setValues,
    setField,
    applyTemplate,
    submit,
  };
}
