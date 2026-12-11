import React from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { CategoryFormScreen, deriveFormActivity } from '@finapp/ui/finance';
import { Button, Typography, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import { parseMinor } from '@/lib/money';
import type { LocalRecord } from '@/local/repository';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
type Category = LocalRecord & {
  name?: string;
  icon?: string;
  kind?: 'expense' | 'income';
  color?: string;
  notes?: string;
  limitAlertPercent?: number;
  monthlyLimitMinor?: bigint;
  limitCurrency?: string;
  isSystem?: boolean;
  archivedAt?: number;
  updatedAt?: number;
};
export default function EditCategoryScreen() {
  const { id: routeId } = useLocalSearchParams<{ id: string }>();
  const { userId } = useLocalSync();
  const { tokens } = useTheme();
  const { data: records = [], loading, error } = useLocalRecords<Category>(userId, 'category');
  const { data: profiles = [] } = useLocalRecords<LocalRecord>(userId, 'profile');
  const { data: transactions = [] } = useLocalRecords<LocalRecord>(userId, 'transaction');
  const { data: accounts = [] } = useLocalRecords<LocalRecord>(userId, 'account');
  const category = records.find(
    (record) =>
      (record.ownerId === undefined || record.ownerId === userId) &&
      [record.id, record._id, record.cloudId].includes(routeId),
  );
  const profile = profiles.find(
    (record) => record.ownerId === undefined || record.ownerId === userId,
  );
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
  const [formError, setFormError] = React.useState<string>();
  React.useEffect(() => {
    setName(category?.name ?? '');
    setIcon(category?.icon);
    setKind(category?.kind === 'income' ? 'income' : 'expense');
    setColor(category?.color);
    setNotes(category?.notes ?? '');
    setAlertValue(
      typeof category?.limitAlertPercent === 'number' ? String(category.limitAlertPercent) : '',
    );
    const digits =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    const scale = 10n ** BigInt(digits);
    const minor =
      category?.monthlyLimitMinor === undefined ? undefined : BigInt(category.monthlyLimitMinor);
    setLimitValue(
      minor === undefined
        ? ''
        : `${minor / scale}${digits ? '.' + (minor % scale).toString().padStart(digits, '0') : ''}`,
    );
  }, [category?.id, category?._id]);
  const activity = deriveFormActivity(
    transactions,
    records,
    accounts,
    category,
    'categoryId',
    userId,
  );
  const now = new Date();
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const aliases = [category?.id, category?._id, category?.cloudId];
  const spentMinor = transactions
    .filter(
      (row) =>
        (row.ownerId === undefined || row.ownerId === userId) &&
        aliases.includes(row.categoryId as string) &&
        row.status === 'posted' &&
        row.deletedAt === undefined &&
        row.type === 'expense' &&
        row.currency === currency &&
        Number(row.occurredAt) >= monthStart &&
        Number(row.occurredAt) < monthEnd,
    )
    .reduce((sum, row) => sum + BigInt(String(row.amountMinor ?? 0)), 0n);
  const defaultField = kind === 'expense' ? 'defaultExpenseCategoryId' : 'defaultIncomeCategoryId';
  async function save() {
    if (!userId || !category || pending || !name.trim()) return;
    setPending(true);
    setFormError(undefined);
    try {
      const amountMinor = limitValue.trim() ? parseMinor(limitValue, currency) : null;
      if (amountMinor !== null && amountMinor <= 0n)
        throw new Error('Enter a positive monthly limit.');
      const alertText = alertValue.trim();
      const alertPercent = alertText ? Number(alertText) : null;
      if (
        alertPercent !== null &&
        (!Number.isFinite(alertPercent) || alertPercent < 1 || alertPercent > 100)
      )
        throw new Error('Enter an alert level from 1 to 100%.');
      const categoryId = String(category._id ?? category.cloudId ?? category.id ?? '');
      const recordId = String(category.id ?? category._id ?? categoryId);
      const dependencies = !category._id && !category.cloudId ? [`category:${categoryId}`] : [];
      const options = { recordId, dependencies, baseUpdatedAt: category.updatedAt };
      let updated: LocalRecord = { ...category };
      if (name.trim() !== category.name) {
        updated = { ...updated, name: name.trim() };
        await commitLocalWrite(
          userId,
          'category',
          'category.rename',
          updated,
          { categoryId, name: name.trim() },
          options,
        );
      }
      if ((icon ?? '') !== (category.icon ?? '')) {
        updated = { ...updated, icon };
        await commitLocalWrite(
          userId,
          'category',
          'category.setIcon',
          updated,
          { categoryId, icon: icon ?? null },
          options,
        );
      }
      updated = { ...updated, kind, color, notes: notes.trim() || undefined };
      await commitLocalWrite(
        userId,
        'category',
        'category.setPreferences',
        updated,
        { categoryId, kind, color: color ?? null, notes: notes.trim() || null },
        options,
      );
      if (
        amountMinor !==
          (category.monthlyLimitMinor === undefined ? null : BigInt(category.monthlyLimitMinor)) ||
        (amountMinor !== null && alertPercent !== (category.limitAlertPercent ?? null))
      ) {
        updated = {
          ...updated,
          monthlyLimitMinor: amountMinor ?? undefined,
          limitCurrency: amountMinor === null ? undefined : currency,
          limitAlertPercent: amountMinor === null ? undefined : (alertPercent ?? undefined),
        };
        await commitLocalWrite(
          userId,
          'category',
          'category.setLimit',
          updated,
          {
            categoryId,
            amountMinor,
            ...(amountMinor === null ? {} : { currency, alertPercent }),
          },
          options,
        );
      }
      if (profile && defaultDraft !== undefined) {
        const nextId = defaultDraft ? categoryId : null;
        await commitLocalWrite(
          userId,
          'profile',
          'user.defaultCategory',
          { ...profile, [defaultField]: nextId ?? undefined },
          { transactionType: kind, categoryId: nextId },
          { recordId: String(profile.id ?? profile._id), dependencies: nextId ? dependencies : [] },
        );
      }
      router.replace(`/category/${encodeURIComponent(routeId)}` as never);
    } catch (cause) {
      setFormError(describeSyncError(cause, 'Could not update this category.'));
    } finally {
      setPending(false);
    }
  }
  if (
    !userId ||
    loading ||
    error ||
    !category ||
    category.archivedAt !== undefined ||
    category.isSystem
  )
    return (
      <View
        style={{
          flex: 1,
          padding: 24,
          gap: 16,
          justifyContent: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Typography>
          {!userId
            ? 'Sign in to edit a private category.'
            : loading
              ? 'Loading category…'
              : error
                ? `Category could not be opened: ${String(error)}`
                : 'This category could not be found or cannot be edited.'}
        </Typography>
        <Button onPress={() => router.replace('/categories' as never)}>Back to categories</Button>
      </View>
    );
  return (
    <CategoryFormScreen
      mode="edit"
      name={name}
      icon={icon}
      kind={kind}
      color={color}
      currency={currency}
      notes={notes}
      onNotesChange={setNotes}
      limitValue={limitValue}
      onLimitChange={setLimitValue}
      alertValue={alertValue}
      onAlertChange={setAlertValue}
      limitAlertPercent={category.limitAlertPercent}
      isDefault={defaultDraft ?? aliases.includes(profile?.[defaultField] as string)}
      onDefaultChange={profile ? setDefaultDraft : undefined}
      spentMinor={spentMinor}
      monthlyLimitMinor={
        category.monthlyLimitMinor === undefined ? undefined : BigInt(category.monthlyLimitMinor)
      }
      activity={activity}
      onOpenTransaction={(id) => router.push(`/transaction/${encodeURIComponent(id)}` as never)}
      onViewTransactions={() => router.push(`/category/${encodeURIComponent(routeId)}` as never)}
      onOpenAnalytics={() => router.push('/categories/analytics' as never)}
      pending={pending}
      error={formError}
      onNameChange={setName}
      onIconChange={setIcon}
      onKindChange={setKind}
      onColorChange={setColor}
      onSubmit={() => void save()}
      onBack={() => router.replace('/categories' as never)}
    />
  );
}
