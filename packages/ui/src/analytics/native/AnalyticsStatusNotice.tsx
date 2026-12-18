import React from 'react';
import { View } from 'react-native';
import { Button, Typography, useTheme } from '@finapp/ui/native';
import { resolveAnalyticsStatusNotice, type AnalyticsStatusNoticeInput } from '../statusNotice';

export type AnalyticsStatusNoticeProps = AnalyticsStatusNoticeInput & {
  onRetry?: () => void;
};

export function AnalyticsStatusNotice({ onRetry, ...state }: AnalyticsStatusNoticeProps) {
  const { tokens } = useTheme();
  const notice = resolveAnalyticsStatusNotice(state);
  if (!notice) return null;

  return (
    <View
      accessibilityRole={notice.role === 'alert' ? 'alert' : 'text'}
      style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
    >
      <Typography
        variant="caption"
        style={{ color: notice.isDestructive ? tokens.destructive : tokens.foregroundMuted }}
      >
        {notice.message}
      </Typography>
      {notice.showRetry && onRetry ? (
        <Button size="sm" variant="outline" onPress={onRetry}>
          Retry
        </Button>
      ) : null}
    </View>
  );
}
