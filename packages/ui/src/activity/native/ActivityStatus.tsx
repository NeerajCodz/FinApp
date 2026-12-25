import React from 'react';
import { View } from 'react-native';
import { Button } from '../../native/button';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';

/** Native twin of the web Activity status line (refreshing, offline or failed range loads). */
export function ActivityStatus({
  message,
  alert = false,
  onRetry,
}: {
  message: string;
  alert?: boolean;
  onRetry?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ minHeight: 26, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          backgroundColor: alert ? tokens.warning : tokens.primary,
        }}
      />
      <Text
        accessibilityRole={alert ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}
      >
        {message}
      </Text>
      {onRetry && (
        <Button size="sm" variant="outline" onPress={onRetry} style={{ minHeight: 44 }}>
          Retry
        </Button>
      )}
    </View>
  );
}
