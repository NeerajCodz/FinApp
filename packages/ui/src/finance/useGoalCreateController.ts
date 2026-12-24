import React from 'react';
import { resolveDefaultCurrency } from './defaultCurrency';
import {
  activeGoalAccounts,
  buildGoalCreateWrite,
  buildGoalInitialContributionWrite,
  type CommitGoalWrite,
  type GoalAccountRecord,
  type GoalFormValues,
} from './goalForm';
import { describeSyncError } from './syncErrors';

export type UseGoalCreateControllerOptions = {
  userId: string | null | undefined;
  profiles: readonly object[];
  settings: readonly object[];
  accounts: readonly GoalAccountRecord[];
  commitWrite: CommitGoalWrite;
  onCreated: (goalId: string) => void;
};

export function useGoalCreateController({
  userId,
  profiles,
  settings,
  accounts,
  commitWrite,
  onCreated,
}: UseGoalCreateControllerOptions) {
  const currency = resolveDefaultCurrency(profiles, settings) ?? '';
  const accountOptions = activeGoalAccounts(accounts, currency);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const saveLock = React.useRef(false);

  async function save(values: GoalFormValues) {
    if (!userId || !currency || saveLock.current) return;
    setError('');
    let built: ReturnType<typeof buildGoalCreateWrite>;
    try {
      built = buildGoalCreateWrite({
        userId,
        values,
        currency,
        accounts,
      });
    } catch (cause) {
      setError(
        describeSyncError(
          cause,
          cause instanceof Error ? cause.message : 'Could not save this goal.',
        ),
      );
      return;
    }
    saveLock.current = true;
    setSaving(true);
    try {
      const { record, payload, options, initialSavedMinor } = built;
      const goalId = await commitWrite(userId, 'goal', 'goal.create', record, payload, options);
      if (initialSavedMinor > 0n) {
        const accountId = typeof payload.accountId === 'string' ? payload.accountId : undefined;
        const accountDependency = options.dependencies?.find((dep) => dep.startsWith('account:'));
        const contribution = buildGoalInitialContributionWrite({
          userId,
          goalId,
          amountMinor: initialSavedMinor,
          currency,
          accountId,
          accountDependency,
        });
        await commitWrite(
          userId,
          'goalContribution',
          'goal.contribute',
          contribution.record,
          contribution.payload,
          contribution.options,
        );
      }
      onCreated(goalId);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not save this goal.'));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return { currency, accounts: accountOptions, saving, error, save };
}
