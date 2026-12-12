import React from 'react';
import {
  buildCategoryCreateWrite,
  type CategoryProfileRecord,
  type CommitCategoryWrite,
} from './categoryForm';
import { describeSyncError } from './syncErrors';

export type UseCategoryCreateControllerOptions = {
  userId: string | null | undefined;
  profiles: readonly CategoryProfileRecord[];
  commitWrite: CommitCategoryWrite;
  onCreated: (id: string) => void;
};

export function useCategoryCreateController({
  userId,
  profiles,
  commitWrite,
  onCreated,
}: UseCategoryCreateControllerOptions) {
  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string>();
  const [kind, setKind] = React.useState<'expense' | 'income'>('expense');
  const [color, setColor] = React.useState<string>();
  const [limitValue, setLimitValue] = React.useState('');
  const [alertValue, setAlertValue] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const saveLock = React.useRef(false);
  const currency = String(profiles[0]?.defaultCurrency ?? 'INR');

  async function submit() {
    const trimmedName = name.trim();
    if (!trimmedName || saveLock.current) return;
    if (!userId) {
      setError('Sign in to create a category.');
      return;
    }
    saveLock.current = true;
    setPending(true);
    setError(null);
    try {
      const { record, payload } = buildCategoryCreateWrite({
        userId,
        name: trimmedName,
        icon,
        kind,
        color,
        notes,
        limitValue,
        alertValue,
        currency,
      });
      const id = await commitWrite(userId, 'category', 'category.create', record, payload);
      onCreated(id);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not create this category.'));
    } finally {
      saveLock.current = false;
      setPending(false);
    }
  }

  return {
    currency,
    pending,
    error,
    submit,
    formProps: {
      mode: 'create' as const,
      name,
      icon,
      kind,
      color,
      currency,
      limitValue,
      onLimitChange: setLimitValue,
      alertValue,
      onAlertChange: setAlertValue,
      notes,
      onNotesChange: setNotes,
      pending,
      error,
      onNameChange: setName,
      onIconChange: setIcon,
      onKindChange: setKind,
      onColorChange: setColor,
      onSubmit: () => void submit(),
    },
  };
}
