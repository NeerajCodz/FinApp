import React from 'react';
import { View } from 'react-native';
import { ArrowDownRight, ArrowUpRight, TrendUp, Wallet } from '@finapp/ui/icons/native';
import { Text, useTheme } from '@finapp/ui/native';
import { withAlpha } from '../../tokens';
import { formatMinor } from '@finapp/ui/finance/money';
import { accountBalanceUnavailable } from '../../finance/accountBalances';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const copy = homeCopy.metrics;

/**
 * Phone-first summary: one lime-tinted balance card and three compact period figures
 * (Spent, Income, Net) in a single row.
 */
export function HomeMetrics({ data, currency }: { data: HomeDashboardData; currency: string }) {
  const { tokens } = useTheme();
  const tiles = [
    {
      label: copy.spent.short,
      amount: data.spentMinor,
      icon: ArrowDownRight,
      tint: tokens.expense,
    },
    {
      label: copy.income.short,
      amount: data.incomeMinor,
      icon: ArrowUpRight,
      tint: tokens.primary,
    },
    { label: copy.net.short, amount: data.netMinor, icon: ArrowUpRight, tint: tokens.primary },
  ];
  return (
    <View accessibilityLabel={copy.label} style={{ gap: 8 }}>
      {/* Balance: one row, lime like the web balance tile. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: withAlpha(tokens.primary, 0.3),
          backgroundColor: withAlpha(tokens.primary, 0.07),
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Wallet size={16} color={tokens.primary} />
            <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
              {copy.balance.label}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              color: tokens.primary,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 26,
              lineHeight: 32,
              letterSpacing: -0.9,
            }}
          >
            {data.balanceMinor === null
              ? accountBalanceUnavailable
              : formatMinor(data.balanceMinor, currency)}
          </Text>
        </View>
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: withAlpha(tokens.primary, 0.14),
          }}
        >
          <TrendUp size={18} color={tokens.primary} />
        </View>
      </View>

      {/* Period figures: three compact tiles in one row. */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {tiles.map(({ label, amount, icon: Icon, tint }) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label} ${formatMinor(amount, currency)}`}
            style={{
              flex: 1,
              minWidth: 0,
              gap: 4,
              paddingHorizontal: 10,
              paddingVertical: 10,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: tokens.border,
              backgroundColor: tokens.card,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon size={13} color={tint} />
              <Text
                numberOfLines={1}
                style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 11, lineHeight: 14 }}
              >
                {label}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                color: tokens.foreground,
                fontFamily: 'SpaceGrotesk_500Medium',
                fontSize: 16,
                lineHeight: 20,
                letterSpacing: -0.6,
              }}
            >
              {formatMinor(amount, currency)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
