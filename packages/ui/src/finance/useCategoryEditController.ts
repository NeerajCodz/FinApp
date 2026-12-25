import React from 'react';
import {
  buildCategoryEditWrites,
  categoryAliases,
  computeCategoryMonthlySpentMinor,
  findCategoryByRouteId,
  findUserProfile,
  formatCategoryLimitInput,
  type CategoryProfileRecord,
  type CategoryRecord,
  type CategoryTransactionRecord,
  type CommitCategoryWrite,
} from './categoryForm';
import { deriveFormActivity } from './formActivity';
import { describeSyncError } from './syncErrors';

export type UseCategoryEditControllerOptions = {
  userId: string | null | undefined;
  routeId: string | undefined;
  categories: readonly CategoryRecord[];
  profiles: readonly CategoryProfileRecord[];
  transactions: readonly CategoryTransactionRecord[];
  accounts: readonly (Record<string, unknown> & { id?: string; _id?: string })[];
  commitWrite: CommitCategoryWrite;
  onSaved: (routeId: string) => void;
};

export function useCategoryEditController({
  userId,
  routeId,
  categories,
  profiles,
  transactions,
  accounts,
  commitWrite,
  onSaved,
}: UseCategoryEditControllerOptions) {
  const category = findCategoryByRouteId(categories, routeId, userId);
  const profile = findUserProfile(profiles, userId);
  const currency = category?.limitCurrency ?? String(profile?.defaultCurrency ?? 'INR');

  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string>();
  const [kind, setKind] = React.useState<'expense' | 'income'>('expense');
  const [color, setColor] = React.useState<string>();
  const [notes, setNotes] = React.useState('');
  const [alertValue, setAlertValue] = React.useState('');
  const [limitValue, setLimitValue] = React.useState('');
  const [defaultDraft, setDefaultDraft] = React.useState<boolean>();
  const [pending, setPending] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const saveLock = React.useRef(false);

  const latestCategorySnapshotRef = React.useRef({ category, currency });
  latestCategorySnapshotRef.current = { category, currency };

  React.useEffect(() => {
    const { category: currentCategory, currency: currentCurrency } =
      latestCategorySnapshotRef.current;
    setName(currentCategory?.name ?? '');
    setIcon(currentCategory?.icon);
    setKind(currentCategory?.kind === 'income' ? 'income' : 'expense');
    setColor(currentCategory?.color);
    setNotes(currentCategory?.notes ?? '');
    setAlertValue(
      typeof currentCategory?.limitAlertPercent === 'number'
        ? String(currentCategory.limitAlertPercent)
        : '',
    );
    setLimitValue(formatCategoryLimitInput(currentCategory?.monthlyLimitMinor, currentCurrency));
    setDefaultDraft(undefined);
  }, [category?.id, category?._id]);

  const activity = deriveFormActivity(
    transactions,
    categories,
    accounts,
    category,
    'categoryId',
    userId,
  );
  const aliases = categoryAliases(category);
  const spentMinor = computeCategoryMonthlySpentMinor(transactions, { category, currency, userId });
  const defaultField = kind === 'expense' ? 'defaultExpenseCategoryId' : 'defaultIncomeCategoryId';
  const isDefault = defaultDraft ?? aliases.includes(String(profile?.[defaultField] ?? ''));
  const monthlyLimitMinor =
    category?.monthlyLimitMinor === undefined ? undefined : BigInt(category.monthlyLimitMinor);

  async function save() {
    if (!userId || !category || !routeId || saveLock.current || !name.trim()) return;
    setFormError(null);
    let steps: ReturnType<typeof buildCategoryEditWrites>;
    try {
      steps = buildCategoryEditWrites({
        category,
        profile,
        name,
        icon,
        kind,
        color,
        notes,
        limitValue,
        alertValue,
        currency,
        defaultDraft,
      });
    } catch (cause) {
      setFormError(
        describeSyncError(
          cause,
          cause instanceof Error ? cause.message : 'Could not update this category.',
        ),
      );
      return;
    }
    saveLock.current = true;
    setPending(true);
    try {
      for (const step of steps) {
        await commitWrite(
          userId,
          step.entityType,
          step.operation,
          step.record,
          step.payload,
          step.options,
        );
      }
      onSaved(routeId);
    } catch (cause) {
      setFormError(describeSyncError(cause, 'Could not update this category.'));
    } finally {
      saveLock.current = false;
      setPending(false);
    }
  }

  return {
    category,
    spentMinor,
    pending,
    error: formError,
    save,
    formProps: {
      mode: 'edit' as const,
      name,
      icon,
      kind,
      color,
      currency,
      notes,
      onNotesChange: setNotes,
      limitValue,
      onLimitChange: setLimitValue,
      alertValue,
      onAlertChange: setAlertValue,
      limitAlertPercent: category?.limitAlertPercent,
      isDefault,
      onDefaultChange: profile ? setDefaultDraft : undefined,
      spentMinor,
      monthlyLimitMinor,
      activity,
      pending,
      error: formError,
      onNameChange: setName,
      onIconChange: setIcon,
      onKindChange: setKind,
      onColorChange: setColor,
      onSubmit: () => void save(),
    },
  };
}
