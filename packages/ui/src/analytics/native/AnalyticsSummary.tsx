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

/** Native twin of the web summary: two-column metric cards with a tinted icon and value. */
export function AnalyticsSummary({ metrics }: AnalyticsSummaryProps) {
  const rows: AnalyticsMetric[][] = [];
  for (let index = 0; index < metrics.length; index += 2)
    rows.push(metrics.slice(index, index + 2));
  return (
    <View accessibilityLabel="Analytics summary" style={{ gap: 10 }}>
      {rows.map((row, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 10 }}>
          {row.map((item) => (
            <MetricCard key={item.label} item={item} />
          ))}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </View>
  );
}

function MetricCard({ item }: { item: AnalyticsMetric }) {
  const { tokens } = useTheme();
  const Icon = icons[item.icon ?? 'transactions'];
  return (
    <View
      accessible
      accessibilityLabel={[item.label, item.value, item.detail].filter(Boolean).join(', ')}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 116,
        justifyContent: 'center',
        gap: 8,
        padding: 14,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.surfaceSubtle,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon size={20} color={item.color} />
        <Typography
          variant="caption"
          numberOfLines={1}
          style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 11 }}
        >
          {item.label}
        </Typography>
      </View>
      <View style={{ paddingLeft: 28, gap: 6 }}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            color: item.color,
            fontFamily: 'SpaceGrotesk_600SemiBold',
            fontSize: 22,
            lineHeight: 27,
            letterSpacing: -0.7,
            fontVariant: ['tabular-nums'],
          }}
        >
          {item.value}
        </Text>
        {item.detail ? (
          <Typography variant="caption" style={{ color: tokens.foregroundMuted, lineHeight: 15 }}>
            {item.detail}
          </Typography>
        ) : null}
      </View>
    </View>
  );
}
