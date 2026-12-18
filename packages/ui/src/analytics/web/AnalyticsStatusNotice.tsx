'use client';

import React from 'react';
import { Button, Typography, useTheme } from '@finapp/ui/web';
import { resolveAnalyticsStatusNotice, type AnalyticsStatusNoticeInput } from '../statusNotice';

export type AnalyticsStatusNoticeProps = AnalyticsStatusNoticeInput & {
  onRetry?: () => void;
};

export function AnalyticsStatusNotice({ onRetry, ...state }: AnalyticsStatusNoticeProps) {
  const { tokens } = useTheme();
  const notice = resolveAnalyticsStatusNotice(state);
  if (!notice) return null;

  return (
    <div
      role={notice.role}
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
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
    </div>
  );
}
