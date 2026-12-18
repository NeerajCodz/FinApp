import React from 'react';
import {
  activeGoalAccounts,
  buildGoalArchiveWrite,
  buildGoalEditorInitial,
  buildGoalUpdateWrite,
  deriveGoalHistory,
  findGoalById,
  type CommitGoalWrite,
  type GoalAccountRecord,
  type GoalContributionRecord,
  type GoalFormValues,
  type GoalRecord,
} from './goalForm';
import { describeSyncError } from './syncErrors';

export type UseGoalEditControllerOptions = {
  userId: string | null | undefined;
  routeId: string | undefined;
  goals: readonly GoalRecord[];
  accounts: readonly GoalAccountRecord[];
  contributions: readonly GoalContributionRecord[];
  commitWrite: CommitGoalWrite;
  confirmArchive: (goalName: string) => boolean | Promise<boolean>;
  onSaved: (goalId: string) => void;
  onArchived: () => void;
};

export function useGoalEditController({
  userId,
  routeId,
  goals,
  accounts,
  contributions,
  commitWrite,
  confirmArchive,
  onSaved,
  onArchived,
}: UseGoalEditControllerOptions) {
  const goal = findGoalById(goals, routeId);
  const { history, saved } = deriveGoalHistory(contributions, goal);
  const accountOptions = activeGoalAccounts(accounts, goal?.currency);
  const initial = goal ? buildGoalEditorInitial(goal) : undefined;
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const saveLock = React.useRef(false);

  async function save(values: GoalFormValues) {
    if (!userId || !goal || saveLock.current) return;
    setError('');
    let built: ReturnType<typeof buildGoalUpdateWrite>;
    try {
      built = buildGoalUpdateWrite({
        values,
        goal,
        accounts,
        savedMinor: saved,
      });
    } catch (cause) {
      setError(
        describeSyncError(
          cause,
          cause instanceof Error ? cause.message : 'Could not update this goal.',
        ),
      );
      return;
    }
    saveLock.current = true;
    setSaving(true);
    try {
      const { goalId, record, payload, options } = built;
      await commitWrite(userId, 'goal', 'goal.update', record, payload, options);
      onSaved(goalId);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update this goal.'));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function archive() {
    if (!userId || !goal || saveLock.current) return;
    const confirmed = await confirmArchive(goal.name ?? 'this goal');
    if (!confirmed || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      const { record, payload, options } = buildGoalArchiveWrite(goal);
      await commitWrite(userId, 'goal', 'goal.archive', record, payload, options);
      onArchived();
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not archive this goal.'));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return {
    goal,
    currency: goal?.currency ?? '',
    accounts: accountOptions,
    history,
    saved,
    initial,
    saving,
    error,
    save,
    archive,
  };
}
