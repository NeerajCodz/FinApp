import React from 'react';
import { View } from 'react-native';
import { ArrowLeftRight, ChartLineUp } from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';
import { activityCardStyle } from './ActivityCard';

/** Shortcuts beside the activity list (adding a transaction is the app-wide + button). */
export function ActivityActions({
  onOpenTransactions,
  onOpenAnalytics,
}: {
  onOpenTransactions: () => void;
  onOpenAnalytics: () => void;
}) {
  const { tokens } = useTheme();
  const links = [
    { label: 'Analytics', Icon: ChartLineUp, onPress: onOpenAnalytics },
    { label: 'Transactions', Icon: ArrowLeftRight, onPress: onOpenTransactions },
  ];
  return (
    <View style={activityCardStyle(tokens)}>
      <View style={{ gap: 8 }}>
        {links.map(({ label, Icon, onPress }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            style={({ pressed }) => ({
              minHeight: 40,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 10,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: pressed ? tokens.primary : tokens.borderSubtle,
              backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
            })}
          >
            <Icon size={17} color={tokens.primary} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, lineHeight: 17 }}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
