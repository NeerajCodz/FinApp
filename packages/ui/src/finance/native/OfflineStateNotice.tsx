import React from 'react';
import { View } from 'react-native';
import { WifiOff } from 'lucide-react-native';
import { Pressable, Text, useTheme } from '@finapp/ui/native';

export type OfflineStateNoticeProps = {
  title?: string;
  description: string;
  onRetry?: () => void | Promise<void>;
  retryLabel?: string;
  compact?: boolean;
};

/** Inline offline status notice for online-backed sections and screens on native. */
export function OfflineStateNotice({
  title = 'You are offline',
  description,
  onRetry,
  retryLabel = 'Retry connection',
  compact = false,
}: OfflineStateNoticeProps) {
  const { tokens } = useTheme();
  const [checking, setChecking] = React.useState(false);

  const handleRetry = async () => {
    if (!onRetry || checking) return;
    setChecking(true);
    try {
      await onRetry();
    } finally {
      setChecking(false);
    }
  };

  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${title}. ${description}`}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        paddingVertical: compact ? 12 : 16,
        paddingHorizontal: compact ? 12 : 16,
        borderWidth: compact ? 0 : 1,
        borderColor: tokens.borderSubtle,
        borderRadius: compact ? 12 : 16,
        backgroundColor: compact ? 'transparent' : tokens.card,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 200 }}>
        <View
          importantForAccessibility="no-hide-descendants"
          style={{
            width: compact ? 36 : 40,
            height: compact ? 36 : 40,
            borderRadius: compact ? 9 : 10,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceSubtle,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <WifiOff size={compact ? 18 : 20} color={tokens.foregroundMuted} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: '600' }}>{title}</Text>
          <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
            {description}
          </Text>
        </View>
      </View>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={checking ? 'Checking connection' : retryLabel}
          accessibilityState={{ disabled: checking, busy: checking }}
          disabled={checking}
          onPress={() => void handleRetry()}
          style={({ pressed }) => ({
            minHeight: 36,
            paddingHorizontal: 14,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.surfaceSubtle,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: checking ? 0.65 : pressed ? 0.8 : 1,
          })}
        >
          <Text style={{ color: tokens.foreground, fontSize: 13, fontWeight: '600' }}>
            {checking ? 'Checking…' : retryLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
