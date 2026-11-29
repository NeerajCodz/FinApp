import React from 'react';
import { View } from 'react-native';
import { ArrowDownRight, ArrowUpRight, CalendarClock, Wallet } from '@finapp/ui/icons/native';
import { Text, useTheme } from '@finapp/ui/native';
import { withAlpha } from '../../tokens';
import { formatMinor } from '@finapp/ui/finance/money';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const copy = homeCopy.metrics;

export function HomeMetrics({ data, currency }: { data: HomeDashboardData; currency: string }) {
  const { tokens } = useTheme();
  const items = [
    { ...copy.balance, amount: data.balanceMinor, icon: Wallet, tint: tokens.foregroundMuted },
    { ...copy.spent, amount: data.spentMinor, icon: ArrowDownRight, tint: tokens.expense },
    { ...copy.income, amount: data.incomeMinor, icon: ArrowUpRight, tint: tokens.primary },
    { ...copy.net, amount: data.netMinor, icon: ArrowUpRight, tint: tokens.primary },
    {
      label: copy.bills.label,
      note: copy.bills.note(data.upcomingBillsCount),
      amount: data.upcomingBillsMinor,
      icon: CalendarClock,
      tint: tokens.foregroundMuted,
    },
  ];
  return (
    <View
      accessibilityLabel={copy.label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 7 }}
    >
      {items.map(({ label, amount, note, icon: Icon, tint }, index) => {
        // The balance tile is lifted with a lime border, tint and amount, as on the web.
        const balance = index === 0;
        return (
          <View
            key={label}
            style={{
              // Two per row, like the web phone grid (upcoming bills sits alone on the last row).
              width: '48.9%',
              minHeight: 108,
              justifyContent: 'space-between',
              gap: 15,
              borderWidth: 1,
              borderColor: balance ? withAlpha(tokens.primary, 0.3) : tokens.border,
              borderRadius: 17,
              padding: 13,
              backgroundColor: tokens.card,
              overflow: 'hidden',
            }}
          >
            {balance ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: withAlpha(tokens.primary, 0.07),
                }}
              />
            ) : null}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text
                numberOfLines={1}
                style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 11.5, lineHeight: 15 }}
              >
                {label}
              </Text>
              <Icon size={16} color={tint} />
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                color: balance ? tokens.primary : tokens.foreground,
                fontFamily: 'SpaceGrotesk_500Medium',
                fontSize: 17,
                lineHeight: 22,
                letterSpacing: -0.9,
              }}
            >
              {formatMinor(amount, currency)}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: tokens.foregroundSubtle, fontSize: 10, lineHeight: 13 }}
            >
              {note}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
