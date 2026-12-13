import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Banknote, CreditCard, Landmark, Lock, Wallet } from 'lucide-react-native';
import { Button, Input, Sheet, Text, Typography, useTheme } from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';
import { layoutTokens, space, withAlpha } from '../../tokens';
import { formatMinorSafe } from '../money';
import { describeSyncError } from '../syncErrors';
import {
  DEFAULT_QUICK_ACCOUNT_TYPE,
  QUICK_ACCOUNT_TYPES,
  type QuickAccountCreateHandler,
  type QuickAccountType,
} from '../quickAccount';

export type QuickAccountSheetProps = {
  visible: boolean;
  currency: string;
  onClose: () => void;
  onCreateAccount: QuickAccountCreateHandler;
  onCreated?: (accountId: string) => void;
};

type IconComponent = React.ComponentType<{ size?: number; color?: string }>;

const typeIcons: Record<QuickAccountType, IconComponent> = {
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
  const { tokens } = useTheme();
  const [name, setName] = useState('');
  const [type, setType] = useState<QuickAccountType>(DEFAULT_QUICK_ACCOUNT_TYPE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const saveLock = useRef(false);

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

  async function handleSubmit() {
    if (saveLock.current || saving) return;
    if (!trimmedName) {
      setError('Enter an account name.');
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
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <View style={{ gap: space.lg }}>
        <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
          Add an account in {code} to record settlements and splits.
        </Typography>

        <View
          accessibilityLabel={`Currency: ${code}, locked to group`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            gap: space.sm,
            paddingHorizontal: space.md,
            paddingVertical: 6,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceSubtle,
          }}
        >
          <Lock size={14} color={tokens.foregroundMuted} />
          <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
            Currency: {code} (locked to group)
          </Typography>
        </View>

        <View style={{ gap: 6 }}>
          <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
            Account name
          </Typography>
          <Input
            accessibilityLabel="Account name"
            placeholder="e.g. Travel Cash"
            value={name}
            onChangeText={(value) => {
              setName(value);
              if (error) setError('');
            }}
            maxLength={80}
            autoFocus={visible}
            editable={!saving}
            error={Boolean(error && !trimmedName)}
            returnKeyType="done"
            onSubmitEditing={() => void handleSubmit()}
            style={{ minHeight: 46, borderRadius: 10 }}
          />
        </View>

        <View style={{ gap: 6 }}>
          <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
            Account type
          </Typography>
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: space.sm }}>
            {QUICK_ACCOUNT_TYPES.map((option) => {
              const Icon = typeIcons[option.value];
              const active = type === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected: active, disabled: saving }}
                  disabled={saving}
                  onPress={() => setType(option.value)}
                  style={{
                    flex: 1,
                    minHeight: 68,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: space.sm,
                    paddingHorizontal: 4,
                    borderRadius: layoutTokens.radiusControl,
                    borderWidth: 1,
                    borderColor: active ? tokens.primary : tokens.borderSubtle,
                    backgroundColor: active
                      ? withAlpha(tokens.primary, 0.12)
                      : tokens.surfaceSubtle,
                    opacity: saving ? 0.5 : 1,
                  }}
                >
                  <Icon size={18} color={active ? tokens.primary : tokens.foregroundMuted} />
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      color: active ? tokens.primary : tokens.foregroundMuted,
                    }}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Typography
          variant="caption"
          style={{ color: tokens.foregroundMuted, fontVariant: ['tabular-nums'] }}
        >
          Opening balance starts at {formatMinorSafe(0n, code)}. You can edit details later in
          Accounts.
        </Typography>

        {error ? (
          <Typography
            accessibilityRole="alert"
            variant="small"
            style={{ color: tokens.destructive }}
          >
            {error}
          </Typography>
        ) : null}

        <Button
          size="lg"
          disabled={saving || !trimmedName}
          onPress={() => void handleSubmit()}
          accessibilityLabel={saving ? 'Creating account' : 'Create and select account'}
        >
          {saving ? 'Creating…' : 'Create and select account'}
        </Button>
      </View>
    </Sheet>
  );
}
