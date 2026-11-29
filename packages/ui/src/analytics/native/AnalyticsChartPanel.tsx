import React, { type ReactNode } from 'react';
import { View } from 'react-native';
import { Text, Typography, useTheme } from '@finapp/ui/native';
import { ChartTypeSelect, type ChartTypeOption } from './ChartTypeSelect';

/** Native twin of the web analytics card: title, caption, optional chart type and action. */
export function AnalyticsChartPanel({
  title,
  description,
  chartType,
  chartTypes,
  onChartTypeChange,
  action,
  children,
}: {
  title: string;
  description: string;
  chartType?: string;
  chartTypes?: readonly ChartTypeOption[];
  onChartTypeChange?: (value: string) => void;
  /** Native only: trailing link such as "View all" (web renders it inline in the card). */
  action?: ReactNode;
  children: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        gap: 12,
        padding: 16,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.card,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flexShrink: 1, minWidth: 0, gap: 4 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: tokens.foreground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 17,
              lineHeight: 22,
              letterSpacing: -0.2,
            }}
          >
            {title}
          </Text>
          <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
            {description}
          </Typography>
        </View>
        {chartType && chartTypes && onChartTypeChange ? (
          <ChartTypeSelect
            label={title}
            value={chartType}
            options={chartTypes}
            onChange={onChartTypeChange}
          />
        ) : null}
        {action}
      </View>
      {children}
    </View>
  );
}
