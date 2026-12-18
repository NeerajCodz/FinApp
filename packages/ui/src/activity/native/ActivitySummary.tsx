import React from 'react';
import { View } from 'react-native';
import { ArrowLeftRight, CreditCard, FileText, Wallet } from 'lucide-react-native';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';

import type { TransactionComparison } from '../../finance/transactionComparison';

export type ActivityMetric = {
  label: string;
  value: string;
  color: string;
  spark: readonly number[];
  icon?: 'spent' | 'income' | 'net' | 'transactions';
  delta?: TransactionComparison | null;
  subtitle?: string;
};

const icons = { spent: CreditCard, income: Wallet, net: ArrowLeftRight, transactions: FileText };

/** Native twin of the web Activity summary: a 2x2 grid of tinted metric cards with sparks. */
export function ActivitySummary({ metrics }: { metrics: readonly ActivityMetric[] }) {
  const { tokens } = useTheme();
  return (
    <View
      accessibilityLabel="Activity summary"
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}
    >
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
              minHeight: 124,
              padding: 12,
              gap: 8,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceSubtle,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    bottom: 0,
                    left: 0,
                    backgroundColor: metric.color,
                    opacity: 0.12,
                  }}
                />
                <Icon size={18} color={metric.color} strokeWidth={1.8} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Text
                  numberOfLines={1}
                  style={{ color: tokens.foregroundMuted, fontSize: 11, lineHeight: 15 }}
                >
                  {metric.label}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  style={{
                    fontFamily: 'SpaceGrotesk_600SemiBold',
                    fontSize: 20,
                    lineHeight: 24,
                    letterSpacing: -0.6,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {metric.value}
                </Text>
                {!!caption && (
                  <Text
                    numberOfLines={2}
                    style={{ color: captionColor, fontSize: 11, lineHeight: 15 }}
                  >
                    {caption}
                  </Text>
                )}
              </View>
            </View>
            <View
              style={{
                marginTop: 'auto',
                height: 26,
                flexDirection: 'row',
                alignItems: 'flex-end',
                justifyContent: 'flex-end',
                gap: 3,
              }}
            >
              {metric.spark.slice(-6).map((height, index) => (
                <View
                  key={index}
                  style={{
                    width: 5,
                    height: `${Math.min(100, Math.max(0, height))}%`,
                    minHeight: 1,
                    borderTopLeftRadius: 2,
                    borderTopRightRadius: 2,
                    backgroundColor: metric.color,
                    opacity: 0.65,
                  }}
                />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
