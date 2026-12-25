'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Banknote, CreditCard, Landmark, Lock, Wallet } from 'lucide-react';
import { Button, Sheet } from '@finapp/ui/web';
import { formatMinorSafe } from '../money';
import { describeSyncError } from '../syncErrors';
import {
  DEFAULT_QUICK_ACCOUNT_TYPE,
  QUICK_ACCOUNT_TYPES,
  type QuickAccountCreateHandler,
  type QuickAccountType,
} from '../quickAccount';
import styles from './QuickAccountSheet.module.css';

export type QuickAccountSheetProps = {
  visible: boolean;
  currency: string;
  onClose: () => void;
  onCreateAccount: QuickAccountCreateHandler;
  onCreated?: (accountId: string) => void;
};

const typeIcons: Record<QuickAccountType, typeof Landmark> = {
  cash: Banknote,
  bank: Landmark,
  card: CreditCard,
  wallet: Wallet,
};

export function QuickAccountSheet({
  visible,
  currency,
  onClose,
  onCreateAccount,
  onCreated,
}: QuickAccountSheetProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<QuickAccountType>(DEFAULT_QUICK_ACCOUNT_TYPE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const saveLock = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (visible) {
      setName('');
      setType(DEFAULT_QUICK_ACCOUNT_TYPE);
      setSaving(false);
      setError('');
      saveLock.current = false;
    }
  }, [visible]);

  const code = currency.trim().toUpperCase();
  const trimmedName = name.trim();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current || saving) return;
    if (!trimmedName) {
      setError('Enter an account name.');
      nameInputRef.current?.focus();
      return;
    }
    saveLock.current = true;
    setSaving(true);
    setError('');
    try {
      const createdId = await onCreateAccount({ name: trimmedName, type });
      onCreated?.(createdId);
      onClose();
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not create this account.'));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return (
    <Sheet
      visible={visible}
      title={`New ${code} account`}
      descriptionId={descriptionId}
      initialFocusRef={nameInputRef}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className={styles.form} onSubmit={(event) => void handleSubmit(event)} noValidate>
        <p id={descriptionId} className={styles.subtitle}>
          Add an account in {code} to record settlements and splits.
        </p>

        <div className={styles.currencyPill} aria-label={`Currency: ${code}, locked to group`}>
          <Lock size={14} aria-hidden="true" />
          <span>Currency: {code} (locked to group)</span>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={inputId}>
            Account name
          </label>
          <input
            ref={nameInputRef}
            id={inputId}
            type="text"
            className={styles.input}
            placeholder="e.g. Travel Cash"
            value={name}
            maxLength={80}
            disabled={saving}
            data-invalid={error && !trimmedName ? '' : undefined}
            onChange={(event) => {
              setName(event.currentTarget.value);
              if (error) setError('');
            }}
          />
        </div>

        <div className={styles.field}>
          <span className={styles.label}>Account type</span>
          <div className={styles.typeGrid} role="radiogroup" aria-label="Account type">
            {QUICK_ACCOUNT_TYPES.map((option) => {
              const Icon = typeIcons[option.value];
              const active = type === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={styles.typeTile}
                  data-active={active || undefined}
                  disabled={saving}
                  onClick={() => setType(option.value)}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <p className={styles.helper}>
          Opening balance starts at {formatMinorSafe(0n, code)}. You can edit details later in
          Accounts.
        </p>

        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}

        <Button type="submit" size="lg" disabled={saving || !trimmedName} style={{ width: '100%' }}>
          {saving ? 'Creating…' : 'Create and select account'}
        </Button>
      </form>
    </Sheet>
  );
}
