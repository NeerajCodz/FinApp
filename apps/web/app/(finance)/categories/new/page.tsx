'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { CategoryFormScreen } from '@finapp/ui/finance';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { SignInGate } from '../../_personal';
import { useLocalRecords } from '@/lib/offline/hooks';
import { parseMinor } from '@convex/shared/money';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

export default function NewCategoryPage() {
  const router = useRouter();
  const { userId } = useBrowserSync();
  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string>();
  const [kind, setKind] = React.useState<'expense' | 'income'>('expense');
  const [color, setColor] = React.useState<string>();
  const { records: profiles } = useLocalRecords<LocalRecord>('profile');
  const currency = String(profiles[0]?.defaultCurrency ?? 'INR');
  const [limitValue, setLimitValue] = React.useState('');
  const [alertValue, setAlertValue] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function create() {
    const trimmedName = name.trim();
    if (!userId || pending || !trimmedName) return;
    setPending(true);
    setError(null);
    try {
      const now = Date.now();
      const monthlyLimitMinor = limitValue.trim() ? parseMinor(limitValue, currency) : undefined;
      if (monthlyLimitMinor !== undefined && monthlyLimitMinor <= 0n)
        throw new Error('Enter a positive monthly limit.');
      const alertText = alertValue.trim();
      const alertPercent = alertText ? Number(alertText) : null;
      if (
        alertPercent !== null &&
        (!Number.isFinite(alertPercent) || alertPercent < 1 || alertPercent > 100)
      )
        throw new Error('Enter an alert level from 1 to 100%.');
      const record: LocalRecord = {
        ownerId: userId,
        name: trimmedName,
        ...(icon ? { icon } : {}),
        kind,
        ...(color ? { color } : {}),
        notes: notes.trim() || undefined,
        ...(monthlyLimitMinor !== undefined
          ? {
              monthlyLimitMinor,
              limitCurrency: currency,
              ...(alertPercent !== null ? { limitAlertPercent: alertPercent } : {}),
            }
          : {}),
        isSystem: false,
        sortOrder: now,
        createdAt: now,
        updatedAt: now,
      };
      const id = await commitLocalWrite(userId, 'category', 'category.create', record, {
        name: trimmedName,
        ...(icon ? { icon } : {}),
        kind,
        ...(color ? { color } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(monthlyLimitMinor !== undefined
          ? {
              monthlyLimitMinor,
              limitCurrency: currency,
              ...(alertPercent !== null ? { limitAlertPercent: alertPercent } : {}),
            }
          : {}),
      });
      router.replace(`/category/${encodeURIComponent(id)}`);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not create this category.'));
    } finally {
      setPending(false);
    }
  }

  if (!userId)
    return (
      <SignInGate eyebrow="NEW CATEGORY" title="Give activity a home.">
        Sign in to add a category to your finance records.
      </SignInGate>
    );
  return (
    <div className="finance-page finance-page--narrow">
      <CategoryFormScreen
        mode="create"
        name={name}
        icon={icon}
        kind={kind}
        color={color}
        currency={currency}
        limitValue={limitValue}
        onLimitChange={setLimitValue}
        alertValue={alertValue}
        onAlertChange={setAlertValue}
        notes={notes}
        onNotesChange={setNotes}
        pending={pending}
        error={error}
        onNameChange={setName}
        onIconChange={setIcon}
        onKindChange={setKind}
        onColorChange={setColor}
        onSubmit={() => void create()}
        onBack={() => router.push('/categories')}
      />
    </div>
  );
}
