import React from 'react';
import { View } from 'react-native';
import { homeCopy, homePeriodOptions } from '@finapp/ui/home';
import { Button, Input, Sheet, Text, Typography, useTheme } from '@finapp/ui/native';

const copy = homeCopy.period;

/** Native twin of the web dashboard's SpendingPeriodSheet: the same options and custom-date flow. */
export function SpendingPeriodSheet({
  visible,
  period,
  customDate,
  dateError,
  onClose,
  onSelectPeriod,
  onDateChange,
  onApplyDate,
}: {
  visible: boolean;
  period: string;
  customDate: string;
  dateError: string;
  onClose: () => void;
  onSelectPeriod: (period: string) => void;
  onDateChange: (value: string) => void;
  onApplyDate: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={copy.title}>
      <View style={{ gap: 8 }}>
        {homePeriodOptions.map((option) => (
          <Button
            key={option}
            variant={period === option ? 'primary' : 'ghost'}
            onPress={() => onSelectPeriod(option)}
            style={{ justifyContent: 'flex-start', minHeight: 54 }}
          >
            {option}
          </Button>
        ))}
        {period === 'Custom date' && (
          <View style={{ gap: 10, marginTop: 8 }}>
            <Text style={{ color: tokens.foregroundMuted }}>{copy.customHint}</Text>
            <Input
              accessibilityLabel={copy.customLabel}
              placeholder={copy.customPlaceholder}
              value={customDate}
              onChangeText={onDateChange}
              keyboardType="numbers-and-punctuation"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {!!dateError && <Typography style={{ color: tokens.expense }}>{dateError}</Typography>}
            <Button size="lg" disabled={!customDate.trim()} onPress={onApplyDate}>
              {copy.apply}
            </Button>
          </View>
        )}
      </View>
    </Sheet>
  );
}
