import React from 'react';
import { View } from 'react-native';
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, ReceiptText } from '@finapp/ui/icons/native';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';
import type { TransactionComparison } from '../../finance/transactionComparison';

export type ActivityMetric = {
  label: string;
  value: string;
  color: string;
  icon?: 'spent' | 'income' | 'net' | 'transactions';
  delta?: TransactionComparison | null;
  subtitle?: string;
};

const icons = {
  spent: ArrowDownRight,
  income: ArrowUpRight,
  net: ArrowLeftRight,
  transactions: ReceiptText,
};

export function ActivitySummary({ metrics }: { metrics: readonly ActivityMetric[] }) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {metrics.map((metric) => {
        const Icon = icons[metric.icon ?? 'transactions'];
        const caption = metric.delta?.label ?? metric.subtitle;
        const captionColor =
          metric.delta?.tone === 'positive'
            ? tokens.income
            : metric.delta?.tone === 'negative'
              ? tokens.expense
              : tokens.foregroundMuted;
        return (
          <View
            key={metric.label}
            accessible
            accessibilityLabel={
              caption
                ? `${metric.label}, ${metric.value}, ${caption}`
                : `${metric.label}, ${metric.value}`
            }
            style={{
              flexGrow: 1,
              flexBasis: '45%',
              minWidth: 0,
              gap: 6,
              padding: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceRaised,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: tokens.surfaceSubtle,
                }}
              >
                <Icon size={17} color={tokens.primary} />
              </View>
              <Text
                style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 13, lineHeight: 17 }}
              >
                {metric.label}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={{
                color: metric.color,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 22,
                lineHeight: 28,
                fontVariant: ['tabular-nums'],
              }}
            >
              {metric.value}
            </Text>
            {caption ? (
              <Text style={{ color: captionColor, fontSize: 12, lineHeight: 16 }}>{caption}</Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
