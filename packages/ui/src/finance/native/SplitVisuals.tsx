import React from 'react';
import { View } from 'react-native';
import { StatusPill, Typography, useTheme, type VisualTone } from '@finapp/ui/native';
import type { AllocationTone } from '../groupExpenseDraft';
import { GroupAvatar } from './GroupPrimitives';

export function allocationVisualTone(tone: AllocationTone): VisualTone {
  return tone === 'positive' ? 'income' : tone === 'warning' ? 'warning' : 'destructive';
}

/** One person's line in a split: avatar, name, optional detail, amount and status. */
export function MemberShareRow({
  name,
  avatarId,
  avatarUrl,
  detail,
  amount,
  status,
  children,
}: {
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
  detail?: string;
  amount?: string;
  status?: { label: string; tone: VisualTone };
  children?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      <GroupAvatar name={name} avatarId={avatarId} avatarUrl={avatarUrl} size={38} />
      <View style={{ flex: 1, gap: 4 }}>
        <Typography variant="label" numberOfLines={1}>
          {name}
        </Typography>
        {detail ? <Typography variant="caption">{detail}</Typography> : null}
        {status ? <StatusPill label={status.label} tone={status.tone} /> : null}
      </View>
      {children}
      {amount ? (
        <Typography variant="label" style={{ fontVariant: ['tabular-nums'] }}>
          {amount}
        </Typography>
      ) : null}
    </View>
  );
}
