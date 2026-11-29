import React from 'react';
import { Button, Input, Sheet, Text, Typography, useTheme } from '@finapp/ui/web';
import { homeCopy, homePeriodOptions } from '@finapp/ui/home';

const copy = homeCopy.period;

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
      <div style={{ display: 'grid', gap: 8 }}>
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
          <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
            <Text style={{ color: tokens.foregroundMuted }}>{copy.customHint}</Text>
            <Input
              accessibilityLabel={copy.customLabel}
              placeholder={copy.customPlaceholder}
              value={customDate}
              onChangeText={onDateChange}
            />
            {!!dateError && <Typography style={{ color: tokens.expense }}>{dateError}</Typography>}
            <Button size="lg" disabled={!customDate.trim()} onPress={onApplyDate}>
              {copy.apply}
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
