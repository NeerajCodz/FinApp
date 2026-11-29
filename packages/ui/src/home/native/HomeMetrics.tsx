import React from 'react';
import { View } from 'react-native';
import { ArrowDownRight, ArrowUpRight, CalendarClock, Wallet } from '@finapp/ui/icons/native';
import { Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@finapp/ui/finance/money';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const copy = homeCopy.metrics;

export function HomeMetrics({ data, currency }: { data: HomeDashboardData; currency: string }) {
  const { tokens } = useTheme();
  const items = [
    { ...copy.balance, amount: data.balanceMinor, icon: Wallet, tint: tokens.primary },
    { ...copy.spent, amount: data.spentMinor, icon: ArrowDownRight, tint: tokens.expense },
    { ...copy.income, amount: data.incomeMinor, icon: ArrowUpRight, tint: tokens.income },
    { ...copy.net, amount: data.netMinor, icon: ArrowUpRight, tint: tokens.foreground },
    {
      label: copy.bills.label,
      note: copy.bills.note(data.upcomingBillsCount),
      amount: data.upcomingBillsMinor,
      icon: CalendarClock,
      tint: tokens.primary,
    },
  ];
  return (
    <View
      accessibilityLabel={copy.label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}
    >
      {items.map(({ label, amount, note, icon: Icon, tint }, index) => (
        <View
          key={label}
          style={{
            // Two per row; the odd one out (upcoming bills) spans the full width.
            width: index === items.length - 1 ? '100%' : '48.8%',
            minHeight: 108,
            justifyContent: 'space-between',
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 16,
            padding: 13,
            backgroundColor: tokens.card,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 4,
            }}
          >
            <Typography variant="caption" numberOfLines={1} style={{ flex: 1 }}>
              {label}
            </Typography>
            <Icon size={16} color={tint} />
          </View>
          <Typography
            variant="heading"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{ fontSize: 18, letterSpacing: -0.6 }}
          >
            {formatMinor(amount, currency)}
          </Typography>
          <Typography variant="caption" numberOfLines={1}>
            {note}
          </Typography>
        </View>
      ))}
    </View>
  );
}
