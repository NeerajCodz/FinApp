import { goalTargetInput } from './goalEditor';
import { parseMinor } from './money';

export { goalTargetInput };

export type GoalWriteEntity = 'goal' | 'goalContribution';
export type GoalWriteOptions = {
  recordId?: string;
  clientMutationId?: string;
  dependencies?: readonly string[];
  baseUpdatedAt?: number;
  deviceId?: string;
};
export type CommitGoalWrite = (
  userId: string,
  entityType: GoalWriteEntity,
  operation: string,
  record: Record<string, unknown> & { id?: string; _id?: string },
  payload: Record<string, unknown>,
  options?: GoalWriteOptions,
) => Promise<string>;

export type GoalFormValues = {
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

export type GoalRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
  ownerId?: string;
  name?: string;
  targetAmountMinor?: bigint | number | string;
  currency?: string;
  targetDate?: number;
  icon?: string;
  color?: string;
  goalType?: string;
  monthlyContributionMinor?: bigint | number | string;
  accountId?: string;
  priority?: 'low' | 'medium' | 'high';
  notes?: string;
  reminderFrequency?: 'none' | 'weekly' | 'monthly';
  archivedAt?: number;
  updatedAt?: number;
};

export type GoalAccountRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
  name?: string;
  currency?: string;
  archivedAt?: number;
};

export type GoalContributionRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
  goalId?: string;
  amountMinor?: bigint | number | string;
  occurredAt?: number;
  accountId?: string;
  deletedAt?: number;
  updatedAt?: number;
};

export type GoalAccountOption = { id: string; name: string };
export type GoalHistoryEntry = {
  id: string;
  occurredAt: number;
  amount: bigint;
  accountId?: string;
};

export function formatGoalReminderLabel(frequency?: 'none' | 'weekly' | 'monthly'): string {
  if (frequency === 'weekly') return 'Weekly reminder';
  if (frequency === 'monthly') return 'Monthly reminder';
  return 'No reminder';
}

export function safeMinor(value: unknown): bigint {
  try {
    return BigInt(String(value ?? 0));
  } catch {
    return 0n;
  }
}

export function goalAliases(goal: GoalRecord | undefined): string[] {
  return [goal?.id, goal?._id, goal?.cloudId].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
}

export function findGoalById(
  goals: readonly GoalRecord[],
  routeId?: string,
): GoalRecord | undefined {
  return routeId
    ? goals.find((item) => [item.id, item._id, item.cloudId].includes(routeId))
    : undefined;
}

export function activeGoalAccounts(
  accounts: readonly GoalAccountRecord[],
  currency?: string,
): GoalAccountOption[] {
  return accounts
    .filter((account) => account.archivedAt === undefined && account.currency === currency)
    .map((account) => ({
      id: String(account.id ?? account._id ?? ''),
      name: account.name ?? 'Account',
    }))
    .filter((account) => account.id);
}

export function deriveGoalHistory(
  contributions: readonly GoalContributionRecord[],
  goal?: GoalRecord,
): { history: GoalHistoryEntry[]; saved: bigint } {
  const aliases = goalAliases(goal);
  const history = contributions
    .filter(
      (entry) =>
        entry.deletedAt === undefined &&
        typeof entry.goalId === 'string' &&
        aliases.includes(entry.goalId),
    )
    .sort((left, right) => Number(right.occurredAt ?? 0) - Number(left.occurredAt ?? 0))
    .map((entry) => ({
      id: String(entry.id ?? entry._id ?? ''),
      occurredAt: Number(entry.occurredAt ?? 0),
      amount: safeMinor(entry.amountMinor),
      accountId: typeof entry.accountId === 'string' ? entry.accountId : undefined,
    }));
  return { history, saved: history.reduce((sum, entry) => sum + entry.amount, 0n) };
}

export function buildGoalEditorInitial(goal: GoalRecord): GoalFormValues {
  const currency = goal.currency ?? 'INR';
  return {
    name: goal.name ?? '',
    target: goalTargetInput(BigInt(String(goal.targetAmountMinor ?? 0)), currency),
    targetDate: goal.targetDate ? new Date(goal.targetDate).toISOString().slice(0, 10) : '',
    icon: goal.icon,
    color: goal.color,
    goalType: goal.goalType,
    monthlyContribution:
      goal.monthlyContributionMinor !== undefined
        ? goalTargetInput(safeMinor(goal.monthlyContributionMinor), currency)
        : '',
    accountId: goal.accountId,
    priority: goal.priority ?? 'low',
    notes: goal.notes ?? '',
    reminderFrequency: goal.reminderFrequency ?? 'monthly',
  };
}

function findActiveGoalAccount(
  accounts: readonly GoalAccountRecord[],
  accountId: string | undefined,
  currency: string,
) {
  if (!accountId) return undefined;
  const selectedAccount = accounts.find(
    (account) =>
      [account.id, account._id, account.cloudId].includes(accountId) &&
      account.archivedAt === undefined,
  );
  if (!selectedAccount) throw new Error('Choose an active account.');
  if (selectedAccount.currency && selectedAccount.currency !== currency) {
    throw new Error('The linked account must use the goal currency.');
  }
  return selectedAccount;
}

function validateGoalFields(
  values: GoalFormValues,
  currency: string,
  accounts: readonly GoalAccountRecord[],
  now: number,
  existingTargetDate?: number,
) {
  const targetAmountMinor = parseMinor(values.target, currency);
  const monthlyContributionMinor = values.monthlyContribution
    ? parseMinor(values.monthlyContribution, currency)
    : null;
  if (targetAmountMinor <= 0n) throw new Error('Enter a positive target amount.');
  if (monthlyContributionMinor !== null && monthlyContributionMinor < 0n) {
    throw new Error('Monthly contribution cannot be negative.');
  }
  const existingDateInput =
    existingTargetDate !== undefined ? new Date(existingTargetDate).toISOString().slice(0, 10) : '';
  const isUnchangedTargetDate =
    existingTargetDate !== undefined &&
    Boolean(values.targetDate) &&
    values.targetDate === existingDateInput;
  const targetDate = isUnchangedTargetDate
    ? existingTargetDate
    : values.targetDate
      ? new Date(`${values.targetDate}T23:59:59`).getTime()
      : null;
  if (
    targetDate !== null &&
    (!Number.isFinite(targetDate) || (!isUnchangedTargetDate && targetDate <= now))
  ) {
    throw new Error('Choose a future target date.');
  }
  const selectedAccount = findActiveGoalAccount(accounts, values.accountId, currency);
  return { targetAmountMinor, monthlyContributionMinor, targetDate, selectedAccount };
}

export function buildGoalCreateWrite(input: {
  userId: string;
  values: GoalFormValues;
  currency: string;
  accounts: readonly GoalAccountRecord[];
  now?: number;
}) {
  const now = input.now ?? Date.now();
  const { values, currency } = input;
  const { targetAmountMinor, monthlyContributionMinor, targetDate, selectedAccount } =
    validateGoalFields(values, currency, input.accounts, now);
  const initialSavedMinor = values.initialSaved ? parseMinor(values.initialSaved, currency) : 0n;
  if (initialSavedMinor < 0n) throw new Error('Current saved amount cannot be negative.');
  const payload: Record<string, unknown> = {
    name: values.name.trim(),
    targetAmountMinor,
    currency,
    ...(targetDate !== null ? { targetDate } : {}),
    ...(values.icon ? { icon: values.icon } : {}),
    ...(values.color ? { color: values.color } : {}),
    ...(values.goalType ? { goalType: values.goalType } : {}),
    ...(monthlyContributionMinor !== null ? { monthlyContributionMinor } : {}),
    ...(selectedAccount
      ? { accountId: String(selectedAccount.id ?? selectedAccount._id ?? '') }
      : {}),
    ...(values.priority ? { priority: values.priority } : {}),
    ...(values.notes?.trim() ? { notes: values.notes.trim() } : {}),
    ...(values.reminderFrequency ? { reminderFrequency: values.reminderFrequency } : {}),
  };
  const dependencies =
    selectedAccount && !selectedAccount.cloudId && !selectedAccount._id
      ? [`account:${String(selectedAccount.id)}`]
      : [];
  return {
    record: { ownerId: input.userId, ...payload, createdAt: now, updatedAt: now },
    payload,
    options: { dependencies } as GoalWriteOptions,
    initialSavedMinor,
  };
}

export function buildGoalInitialContributionWrite(input: {
  userId: string;
  goalId: string;
  amountMinor: bigint;
  currency: string;
  accountId?: string;
  accountDependency?: string;
  occurredAt?: number;
}) {
  const occurredAt = input.occurredAt ?? Date.now();
  return {
    record: {
      ownerId: input.userId,
      goalId: input.goalId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      ...(input.accountId ? { accountId: input.accountId } : {}),
      occurredAt,
      createdAt: occurredAt,
    },
    payload: {
      goalId: input.goalId,
      amountMinor: input.amountMinor,
      ...(input.accountId ? { accountId: input.accountId } : {}),
    },
    options: {
      dependencies: [
        `goal:${input.goalId}`,
        ...(input.accountDependency ? [input.accountDependency] : []),
      ],
    } as GoalWriteOptions,
  };
}

export function buildGoalContributionCreateWrite(input: {
  userId: string;
  goal: GoalRecord;
  amount: string;
  accountId?: string;
  accounts: readonly GoalAccountRecord[];
  now?: number;
}) {
  const now = input.now ?? Date.now();
  const currency = input.goal.currency ?? 'INR';
  const amountMinor = parseMinor(input.amount, currency);
  if (amountMinor <= 0n) throw new Error('Enter a positive contribution amount.');
  const selectedAccount = findActiveGoalAccount(input.accounts, input.accountId, currency);
  const accountId = selectedAccount
    ? String(selectedAccount.id ?? selectedAccount._id ?? '')
    : undefined;
  const goalId = String(input.goal.id ?? input.goal._id ?? input.goal.cloudId ?? '');
  return {
    record: {
      ownerId: input.userId,
      goalId,
      amountMinor,
      currency,
      ...(accountId ? { accountId } : {}),
      occurredAt: now,
      createdAt: now,
    },
    payload: {
      goalId,
      amountMinor,
      ...(accountId ? { accountId } : {}),
    },
    options: {
      dependencies: [
        ...(!input.goal._id && !input.goal.cloudId ? [`goal:${goalId}`] : []),
        ...(selectedAccount && !selectedAccount._id && !selectedAccount.cloudId
          ? [`account:${accountId}`]
          : []),
      ],
    } as GoalWriteOptions,
  };
}

export function buildGoalContributionUpdateWrite(input: {
  goal: GoalRecord;
  contribution: GoalContributionRecord;
  amount: string;
  accountId?: string;
  accounts: readonly GoalAccountRecord[];
  now?: number;
}) {
  const currency = input.goal.currency ?? 'INR';
  const amountMinor = parseMinor(input.amount, currency);
  if (amountMinor <= 0n) throw new Error('Enter a positive contribution amount.');
  const selectedAccount = findActiveGoalAccount(input.accounts, input.accountId, currency);
  const accountId = selectedAccount
    ? String(selectedAccount.id ?? selectedAccount._id ?? '')
    : null;
  const contributionId = String(
    input.contribution.id ?? input.contribution._id ?? input.contribution.cloudId ?? '',
  );
  const nextRecord: Record<string, unknown> = {
    ...input.contribution,
    amountMinor,
    accountId: accountId ?? undefined,
  };
  return {
    contributionId,
    record: nextRecord,
    payload: {
      contributionId,
      amountMinor,
      accountId,
    },
    options: {
      recordId: contributionId,
      dependencies: [
        ...(!input.contribution._id && !input.contribution.cloudId
          ? [`goalContribution:${contributionId}`]
          : []),
        ...(selectedAccount && !selectedAccount._id && !selectedAccount.cloudId
          ? [`account:${accountId}`]
          : []),
      ],
      baseUpdatedAt: input.contribution.updatedAt,
    } as GoalWriteOptions,
  };
}

export function buildGoalContributionRemoveWrite(
  contribution: GoalContributionRecord,
  now = Date.now(),
) {
  const contributionId = String(contribution.id ?? contribution._id ?? contribution.cloudId ?? '');
  return {
    contributionId,
    record: { ...contribution, deletedAt: now },
    payload: { contributionId },
    options: {
      recordId: contributionId,
      dependencies:
        contribution._id || contribution.cloudId ? [] : [`goalContribution:${contributionId}`],
      baseUpdatedAt: contribution.updatedAt,
    } as GoalWriteOptions,
  };
}

export function buildGoalUpdateWrite(input: {
  values: GoalFormValues;
  goal: GoalRecord;
  accounts: readonly GoalAccountRecord[];
  savedMinor?: bigint;
  now?: number;
}) {
  const now = input.now ?? Date.now();
  const { values, goal } = input;
  const currency = goal.currency ?? 'INR';
  const { targetAmountMinor, monthlyContributionMinor, targetDate, selectedAccount } =
    validateGoalFields(values, currency, input.accounts, now, goal.targetDate);
  const goalId = String(goal.id ?? goal._id ?? goal.cloudId ?? '');
  const accountId = selectedAccount
    ? String(selectedAccount.id ?? selectedAccount._id ?? '')
    : null;
  const notes = values.notes?.trim() || null;
  const goalType = values.goalType || null;
  const priority = values.priority ?? 'low';
  const reminderFrequency = values.reminderFrequency ?? 'none';
  const completedAt =
    input.savedMinor !== undefined
      ? input.savedMinor >= targetAmountMinor
        ? typeof goal.completedAt === 'number'
          ? goal.completedAt
          : now
        : undefined
      : goal.completedAt;
  return {
    goalId,
    record: {
      ...goal,
      name: values.name.trim(),
      targetAmountMinor,
      completedAt,
      targetDate: targetDate ?? undefined,
      icon: values.icon,
      color: values.color,
      goalType: goalType ?? undefined,
      monthlyContributionMinor: monthlyContributionMinor ?? undefined,
      accountId: accountId ?? undefined,
      priority,
      notes: notes ?? undefined,
      reminderFrequency,
    },
    payload: {
      goalId,
      name: values.name.trim(),
      targetAmountMinor,
      targetDate,
      icon: values.icon ?? null,
      color: values.color ?? null,
      goalType,
      monthlyContributionMinor,
      accountId,
      priority,
      notes,
      reminderFrequency,
    },
    options: {
      recordId: goalId,
      dependencies: [
        ...(!goal._id && !goal.cloudId ? [`goal:${goalId}`] : []),
        ...(selectedAccount && !selectedAccount._id && !selectedAccount.cloudId
          ? [`account:${accountId}`]
          : []),
      ],
      baseUpdatedAt: goal.updatedAt,
    } as GoalWriteOptions,
  };
}

export function buildGoalArchiveWrite(goal: GoalRecord, now = Date.now()) {
  const goalId = String(goal.id ?? goal._id ?? goal.cloudId ?? '');
  return {
    goalId,
    record: { ...goal, archivedAt: now },
    payload: { goalId },
    options: {
      recordId: goalId,
      dependencies: goal._id || goal.cloudId ? [] : [`goal:${goalId}`],
      baseUpdatedAt: goal.updatedAt,
    } as GoalWriteOptions,
  };
}
