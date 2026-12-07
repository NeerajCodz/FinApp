import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '@finapp/ui/native';
import { FinappLogo } from './FinappLogo';

type FinanceSyncTone = 'connected' | 'syncing' | 'attention' | 'idle';

const syncLabels: Record<FinanceSyncTone, string> = {
  connected: 'All changes synced',
  syncing: 'Syncing changes',
  attention: 'Sync needs attention',
  idle: 'Sign in to sync',
};

export function FinanceBrand({ syncTone }: { syncTone?: FinanceSyncTone }) {
  const { tokens } = useTheme();
  const statusColor =
    syncTone === 'syncing'
      ? tokens.warning
      : syncTone === 'attention'
        ? tokens.destructive
        : syncTone === 'idle'
          ? tokens.foregroundSubtle
          : tokens.primary;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={syncTone ? `Finapp. ${syncLabels[syncTone]}` : 'Finapp'}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}
    >
      <FinappLogo size={32} decorative />
      <Text
        numberOfLines={1}
        style={{
          color: tokens.foreground,
          fontFamily: 'SpaceGrotesk_700Bold',
          fontSize: 24,
          lineHeight: 28,
          letterSpacing: -1.3,
        }}
      >
        finapp
      </Text>
      {syncTone ? (
        <View
          accessible={false}
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: statusColor,
            shadowColor: statusColor,
            shadowOpacity: syncTone === 'idle' ? 0 : 0.34,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 0 },
          }}
        />
      ) : null}
    </View>
  );
}
