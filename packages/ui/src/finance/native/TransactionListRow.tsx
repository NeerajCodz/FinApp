import React from 'react';
import { View } from 'react-native';
import { CaretRight } from '@finapp/ui/icons/native';
import { formatMinor } from '@convex/shared/money';
import { Pressable, Text, useTheme } from '@finapp/ui/native';
import { signedMinor } from '../money';
import type { TransactionTableItem } from '../types';
import { CategoryIcon } from './CategoryIcon';

export const TransactionListRow = React.memo(function TransactionListRow({
  item,
  subtitle,
  status,
  onSelect,
}: {
  item: TransactionTableItem;
  subtitle?: string;
  status?: string;
  onSelect?: (id: string) => void;
}) {
  const { tokens } = useTheme();
  const detail =
    subtitle ??
    [item.note || item.merchant || item.category, item.date].filter(Boolean).join(' · ');
  const amount = formatMinor(signedMinor(item.amountMinor, item.type), item.currency);
  const label = [item.title, status, item.category, item.account, item.date, amount]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityRole={onSelect ? 'button' : undefined}
      accessibilityLabel={onSelect ? label : undefined}
      onPress={onSelect ? () => onSelect(item.id) : undefined}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        minHeight: 60,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 10,
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <CategoryIcon label={item.category} icon={item.categoryIcon} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text numberOfLines={1} style={{ fontFamily: 'Manrope_600SemiBold', fontSize: 14 }}>
          {item.title}
        </Text>
        <Text
          numberOfLines={1}
          style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}
        >
          {detail}
        </Text>
        {status ? (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
            {status}
          </Text>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        style={{
          maxWidth: '43%',
          flexShrink: 1,
          textAlign: 'right',
          fontFamily: 'SpaceGrotesk_600SemiBold',
          fontVariant: ['tabular-nums'],
          fontSize: 15,
          lineHeight: 20,
        }}
      >
        {amount}
      </Text>
      {onSelect ? <CaretRight size={16} color={tokens.foregroundSubtle} /> : null}
    </Pressable>
  );
});
