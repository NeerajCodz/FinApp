import React from 'react';
import { View } from 'react-native';
import { ArrowLeftRight, CreditCard, FileText, PiggyBank, Wallet } from 'lucide-react-native';
import { Text, Typography, useTheme } from '@finapp/ui/native';

export type AnalyticsMetric = {
  label: string;
  value: string;
  color: string;
  detail?: string;
  icon?: 'spent' | 'income' | 'net' | 'savings' | 'transactions';
};

type AnalyticsSummaryProps = {
  metrics: AnalyticsMetric[];
};

const icons = {
  spent: CreditCard,
  income: Wallet,
  net: ArrowLeftRight,
  savings: PiggyBank,
  transactions: FileText,
};

export function AnalyticsSummary({ metrics }: AnalyticsSummaryProps) {
  return (
    <View accessibilityLabel="Analytics summary">
      {metrics.map((item, index) => (
        <MetricRow key={item.label} item={item} primary={index === 0} />
      ))}
    </View>
  );
}

function MetricRow({ item, primary }: { item: AnalyticsMetric; primary: boolean }) {
  const { tokens } = useTheme();
  const Icon = icons[item.icon ?? 'transactions'];
  return (
    <View
      accessible
      accessibilityLabel={
        item.detail
          ? `${item.label}, ${item.value}, ${item.detail}`
          : `${item.label}, ${item.value}`
      }
      style={{
        flexDirection: primary ? 'column' : 'row',
        flexWrap: primary ? 'nowrap' : 'wrap',
        alignItems: primary ? 'stretch' : 'center',
        columnGap: 10,
        rowGap: 2,
        paddingVertical: primary ? 8 : 5,
        borderTopWidth: primary ? 0 : 1,
        borderTopColor: tokens.borderSubtle,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, flexGrow: 1 }}>
        <Icon size={16} color={item.color} />
        <View style={{ flexShrink: 1, minWidth: 0 }}>
          <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
            {item.label}
          </Typography>
          {item.detail ? <Typography variant="caption">{item.detail}</Typography> : null}
        </View>
      </View>
      <Text
        style={{
          flexShrink: 1,
          maxWidth: '100%',
          marginLeft: primary ? 0 : 'auto',
          textAlign: primary ? 'left' : 'right',
          color: item.color,
          fontFamily: 'SpaceGrotesk_600SemiBold',
          fontSize: primary ? 28 : 16,
          lineHeight: primary ? 34 : 22,
          fontVariant: ['tabular-nums'],
        }}
      >
        {item.value}
      </Text>
    </View>
  );
}
