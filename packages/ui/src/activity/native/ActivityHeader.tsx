import React from 'react';
import { TextInput, View } from 'react-native';
import { ChartLineUp, MagnifyingGlass, Plus, X } from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';

/** Native twin of the web Activity header: title, search and the round analytics action. */
export function ActivityHeader({
  query,
  onQueryChange,
  onClearQuery,
  onOpenAnalytics,
  onAddTransaction,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  onClearQuery: () => void;
  onOpenAnalytics: () => void;
  onAddTransaction?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 15 }}>
      <View style={{ gap: 8 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: 'SpaceGrotesk_600SemiBold',
            fontSize: 36,
            lineHeight: 40,
            letterSpacing: -1.6,
          }}
        >
          Activity
        </Text>
        <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
          Track and manage all your transactions in one place.
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 9,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 11,
            paddingHorizontal: 12,
            backgroundColor: tokens.surfaceSubtle,
          }}
        >
          <MagnifyingGlass size={17} color={tokens.foregroundMuted} />
          <TextInput
            accessibilityLabel="Search transactions"
            placeholder="Search transactions"
            placeholderTextColor={tokens.foregroundSubtle}
            selectionColor={tokens.primary}
            cursorColor={tokens.primary}
            value={query}
            onChangeText={onQueryChange}
            returnKeyType="search"
            style={{
              flex: 1,
              minWidth: 0,
              paddingVertical: 12,
              color: tokens.foreground,
              fontFamily: 'Manrope_400Regular',
              fontSize: 14,
            }}
          />
          {query.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={onClearQuery}
              style={{
                width: 26,
                height: 26,
                borderRadius: 13,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={15} color={tokens.foregroundMuted} />
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={onAddTransaction ? 'Add transaction' : 'Open analytics'}
          onPress={onAddTransaction ?? onOpenAnalytics}
          style={({ pressed }) => ({
            width: 52,
            height: 52,
            borderRadius: 26,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: tokens.primary,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          {onAddTransaction ? (
            <Plus size={25} color={tokens.primaryForeground} />
          ) : (
            <ChartLineUp size={20} color={tokens.primaryForeground} />
          )}
        </Pressable>
      </View>
    </View>
  );
}
