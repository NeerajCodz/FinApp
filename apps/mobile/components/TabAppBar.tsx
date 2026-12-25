import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react-native';
import { FinanceBrand } from '@finapp/ui/finance';
import { Pressable, Text, useTheme } from '@finapp/ui/native';
import { useUnreadNotificationCount } from '@/hooks/useNotifications';
import { useLocalSync } from '@/providers/LocalSyncProvider';

/** Web `.finance-status-button`: a 38px rounded square with an optional count badge. */
function StatusButton({
  label,
  onPress,
  badge = 0,
  children,
}: {
  label: string;
  onPress: () => void;
  badge?: number;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 48,
        height: 48,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: pressed ? tokens.primary : tokens.border,
        backgroundColor: tokens.surfaceSubtle,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      {children}
      {badge > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -6,
            right: -6,
            minWidth: 20,
            height: 20,
            paddingHorizontal: 6,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: tokens.primary,
          }}
        >
          <Text
            style={{
              color: tokens.primaryForeground,
              fontFamily: 'SpaceGrotesk_700Bold',
              fontSize: 11,
              lineHeight: 13,
            }}
          >
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * The phone app bar the web shell shows above every tab (`FinanceWorkspace` mobile header):
 * the finapp wordmark on the left, then sync status and the notifications bell with its unread
 * badge, over a hairline border. It owns the top safe-area inset.
 */
export function TabAppBar() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, isConnected, isSyncing, failedEntries, conflicts, syncError } = useLocalSync();
  const unread = useUnreadNotificationCount(userId);
  const attention = Boolean(syncError) || failedEntries.length > 0 || conflicts.length > 0;
  const SyncIcon = !isConnected ? CloudOff : attention ? CloudAlert : isSyncing ? RefreshCw : Cloud;
  const syncLabel = !isConnected
    ? 'Offline — sync status'
    : attention
      ? 'Sync needs attention'
      : isSyncing
        ? 'Syncing'
        : 'Synced';
  const syncColor = !isConnected
    ? tokens.foregroundMuted
    : attention
      ? tokens.warning
      : tokens.foreground;
  return (
    <View
      style={{
        paddingTop: insets.top,
        backgroundColor: tokens.background,
        borderBottomWidth: 1,
        borderBottomColor: tokens.borderSubtle,
      }}
    >
      <View
        style={{
          minHeight: 60,
          paddingVertical: 6,
          paddingHorizontal: 18,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Finapp overview"
          onPress={() => router.navigate('/(tabs)' as never)}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <FinanceBrand />
        </Pressable>
        <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <StatusButton label={syncLabel} onPress={() => router.push('/settings/sync' as never)}>
            <SyncIcon size={19} color={syncColor} />
          </StatusButton>
          <StatusButton
            label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
            badge={unread}
            onPress={() => router.push('/notifications' as never)}
          >
            <Bell size={19} color={tokens.foreground} />
          </StatusButton>
        </View>
      </View>
    </View>
  );
}
